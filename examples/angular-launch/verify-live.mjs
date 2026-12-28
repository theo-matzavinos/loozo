// The /live page's checks, shared by verify.mjs (Node) and verify-runtimes.mjs (Deno and
// workerd): a followed stream, a channel, their raw clients, and websocket upgrades.
import assert from "node:assert/strict";
import { request as httpRequest } from "node:http";

// Rejects with a labelled error unless `promise` settles within `ms`.
export function bounded(promise, ms, label) {
  let timer;

  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} took over ${ms} ms`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

// Polls `read` until it returns true or `ms` pass; resolves to the milliseconds taken, or -1,
// also when the read that returned true finished past the deadline.
export async function within(ms, read) {
  const started = Date.now();

  while (Date.now() - started < ms) {
    const isMet = await read();
    const elapsed = Date.now() - started;

    if (isMet && elapsed <= ms) {
      return elapsed;
    }

    if (isMet) {
      return -1;
    }

    await new Promise((resolve) => setTimeout(resolve, 20));
  }

  return -1;
}

// A websocket upgrade over raw HTTP: the status, headers and body of a refusal, or 101. The
// whole exchange, body included, has 10 s.
export function rawUpgrade(base, path, headers, { key = "dGhlIHNhbXBsZSBub25jZQ==" } = {}) {
  return new Promise((resolve, reject) => {
    const sent = httpRequest(`${base}${path}`, {
      headers: {
        connection: "Upgrade",
        upgrade: "websocket",
        "sec-websocket-version": "13",
        ...(key === null ? {} : { "sec-websocket-key": key }),
        ...headers,
      },
      signal: AbortSignal.timeout(10_000),
    });

    sent.on("upgrade", (response, socket) => {
      socket.destroy();
      resolve({ status: response.statusCode, headers: response.headers, body: "" });
    });
    sent.on("response", (response) => {
      let body = "";

      response.setEncoding("utf8");
      response.on("data", (chunk) => (body += chunk));
      response.on("error", reject);
      response.on("end", () =>
        resolve({ status: response.statusCode, headers: response.headers, body }),
      );
    });
    sent.on("error", reject);
    sent.end();
  });
}

export const addChannel = `/_rpc/live/add?input=${encodeURIComponent("null")}`;

// Waits until the page's own channel is open and has sent its first list.
export function channelOpen(page) {
  return page.waitForFunction(() =>
    document.getElementById("live-channel")?.textContent.startsWith("Add channel open: "),
  );
}

/**
 * Drives /live as alice in `context`, whose `proof-user` cookie it changes and restores. `add`
 * adds a todo of hers over a separate RPC. Page errors go to `errors`. Returns the page, still
 * following its stream with its channel open.
 */
export async function verifyLive({ base, context, stats, add, checks, errors }) {
  const origin = new URL(base).origin;
  const page = await context.newPage();
  // Runs a browser helper with a deadline: they wait on the network.
  const run = (helper, ...args) =>
    bounded(page.evaluate(helper, ...args), 30_000, "a browser helper");
  const listShows = (title) =>
    page.waitForFunction(
      (text) => document.getElementById("live-list")?.textContent.includes(text),
      title,
    );

  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(`${base}/live`);
  await page.waitForFunction(() => document.getElementById("live-status")?.textContent === "Live");
  assert.equal(await run(() => globalThis.__launchStable), true);

  const streamed = `Streamed ${crypto.randomUUID()}`;

  assert.equal((await add(streamed)).status, 200);
  await listShows(streamed);
  checks.push("a page follows a stream after hydration, stays stable and shows a write");

  // The channel's own values, not the stream's: its status line counts the list it last sent.
  await channelOpen(page);

  const sent = `Over the channel ${crypto.randomUUID()}`;
  const beforeSend = await stats();

  await page.locator("#live-title").fill(sent);
  await page.keyboard.press("Enter");
  await listShows(sent);

  const listed = await page.locator("#live-list li").count();

  await page.waitForFunction(
    (count) =>
      document.getElementById("live-channel")?.textContent ===
      `Add channel open: the server has ${count} todos.`,
    listed,
  );
  assert.equal(await page.locator("#live-title").inputValue(), "");
  assert.equal((await stats()).addCalls - beforeSend.addCalls, 1);
  assert.equal(await run(() => globalThis.__launchStable), true);
  checks.push("a page adds a title over its channel and shows the reply");

  // The raw channel callable: the list first, then one per title sent alongside reading; break
  // closes the socket.
  const beforeRaw = await stats();
  const raw = await run(() =>
    globalThis.__launchChannel([`Raw ${crypto.randomUUID()}`, `Raw ${crypto.randomUUID()}`]),
  );

  assert.deepEqual(raw, { lists: [listed, listed + 1, listed + 2], outcome: "closed" });
  assert.notEqual(
    await within(5_000, async () => (await stats()).channelsReturned > beforeRaw.channelsReturned),
    -1,
    "the channel's handler didn't return within 5 s of the break",
  );

  const afterRaw = await stats();

  assert.equal(afterRaw.channelsStarted - beforeRaw.channelsStarted, 1);
  assert.equal(afterRaw.channelsAborted - beforeRaw.channelsAborted, 1);
  assert.equal(afterRaw.channelsReturned - beforeRaw.channelsReturned, 1);
  assert.equal(afterRaw.addCalls - beforeRaw.addCalls, 2);
  checks.push("the raw channel client reads while sending, and break ends the handler");

  assert.deepEqual(await run(() => globalThis.__launchChannel(["   "])), {
    lists: [listed + 2],
    outcome:
      'RpcError:INVALID_INPUT:400:{"issues":[{"path":["title"],"message":"Title must contain 1–200 characters"}]}',
  });
  checks.push("a refused channel message ends the call with its INVALID_INPUT issues");

  // +authenticated's stage covers the channel too: a caller without a user is accepted, then
  // sent to sign in over the socket, and the handler never runs.
  const beforeSignedOut = await stats();

  await context.addCookies([{ name: "proof-user", value: "nobody", url: base }]);
  assert.deepEqual(await run(() => globalThis.__launchChannel(["Unseen"])), {
    lists: [],
    outcome: "RpcRedirect:/sign-in",
  });
  await context.addCookies([{ name: "proof-user", value: "alice", url: base }]);

  const afterSignedOut = await stats();

  assert.equal(afterSignedOut.signedInChecks - beforeSignedOut.signedInChecks, 1);
  assert.equal(afterSignedOut.channelsStarted, beforeSignedOut.channelsStarted);
  checks.push("a signed-out channel is redirected over the socket without running its handler");

  assert.deepEqual(
    await run(() => globalThis.__launchTicks({ count: 3, everyMs: 10, fail: false })),
    {
      values: [
        { tick: 0, user: "alice" },
        { tick: 1, user: "alice" },
        { tick: 2, user: "alice" },
      ],
      outcome: "ended",
    },
  );
  assert.deepEqual(
    await run(() => globalThis.__launchTicks({ count: 1, everyMs: 10, fail: true })),
    { values: [{ tick: 0, user: "alice" }], outcome: "RpcError:STOPPED:409:The ticks stopped" },
  );
  checks.push("a stream ends, and rejects with its declared error");

  // The caller leaves while the handler waits on its next 1 s timer: the host starts it as soon
  // as it drains the first value, long before the browser's break arrives. workerd cancels
  // that timer unless the Worker hands Launch its waitUntil.
  const beforeBreak = await stats();
  const broken = await run(() =>
    globalThis.__launchTicks({ count: 1000, everyMs: 1_000, fail: false }, 1),
  );

  assert.equal(broken.values.length, 1);

  const aborted = await within(
    10_000,
    async () => (await stats()).streamsAborted > beforeBreak.streamsAborted,
  );

  assert.notEqual(aborted, -1, "the stream's signal didn't abort within 10 s");

  // Resuming and returning share one 10 s window, from when the abort was seen.
  const abortSeen = Date.now();
  const left = () => 10_000 - (Date.now() - abortSeen);

  assert.equal(
    (await stats()).streamsAbortedWhileWaiting - beforeBreak.streamsAbortedWhileWaiting,
    1,
    "the abort landed outside the handler's timer, so this run doesn't test resuming from it",
  );

  const resumed = await within(
    left(),
    async () => (await stats()).streamsResumedAfterAbort > beforeBreak.streamsResumedAfterAbort,
  );

  assert.notEqual(resumed, -1, "the handler's timer didn't fire within 10 s of the abort");

  const returned = await within(
    left(),
    async () => (await stats()).streamsReturned > beforeBreak.streamsReturned,
  );

  assert.notEqual(returned, -1, "the stream's handler didn't return within 10 s of the abort");

  const afterBreak = await stats();

  assert.equal(afterBreak.streamsAborted - beforeBreak.streamsAborted, 1);
  assert.equal(afterBreak.streamsResumedAfterAbort - beforeBreak.streamsResumedAfterAbort, 1);
  assert.equal(afterBreak.streamsReturned - beforeBreak.streamsReturned, 1);
  checks.push(
    `break aborts a waiting stream handler in ${aborted} ms; its timer fires ${resumed} ms later and it returns ${returned} ms after that`,
  );

  // Refusals are plain HTTP answers, before any stage; an accepted upgrade carries the call's
  // cookies.
  const beforeRefusals = await stats();
  const foreign = await rawUpgrade(base, addChannel, {
    origin: "http://evil.example",
    cookie: "proof-user=alice",
  });
  const malformed = await rawUpgrade(base, "/_rpc/live/add", {
    origin,
    cookie: "proof-user=alice",
  });

  assert.equal(foreign.status, 403);
  assert.equal(JSON.parse(foreign.body).error.code, "FORBIDDEN");
  assert.equal(malformed.status, 400);
  assert.equal(JSON.parse(malformed.body).error.code, "INVALID_INPUT");

  const beforeAccepted = await stats();

  assert.equal(beforeAccepted.contexts, beforeRefusals.contexts, "a stage ran");
  checks.push("foreign-origin and input-less upgrades are refused over HTTP before any stage");

  // Only this call cleans up after a 200 ms timer once its socket closed, which it does at once.
  // Its middleware counts it settled, then finishes the cleanup.
  const accepted = await rawUpgrade(base, addChannel, {
    origin,
    cookie: "proof-user=alice",
    "x-proof-slow-cleanup": "1",
  });
  const cleaned = await within(
    5_000,
    async () =>
      (await stats()).channelCleanupsAfterClose > beforeAccepted.channelCleanupsAfterClose,
  );

  assert.equal(accepted.status, 101);
  assert.deepEqual(accepted.headers["set-cookie"], [
    "proof-channel=alice; Path=/; HttpOnly; Secure; SameSite=Lax",
  ]);
  assert.notEqual(
    cleaned,
    -1,
    "the accepted upgrade's middleware didn't finish its cleanup within 5 s of its socket closing",
  );
  assert.ok((await stats()).channelCallsSettled > beforeAccepted.channelCallsSettled);
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.equal(
    (await stats()).channelCleanupsAfterClose - beforeAccepted.channelCleanupsAfterClose,
    1,
  );
  checks.push(
    `an accepted upgrade's 101 carries the call's cookie, and its middleware finishes a 200 ms cleanup ${cleaned} ms after the socket closes`,
  );

  return page;
}
