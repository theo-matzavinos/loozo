import assert from "node:assert/strict";
import { createWriteStream } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { verifyFiles } from "./verify-files.mjs";
import {
  addChannel,
  bounded,
  channelOpen,
  rawUpgrade,
  verifyLive,
  within,
} from "./verify-live.mjs";
import { verifyUploads } from "./verify-uploads.mjs";

// Runs the platform-neutral build (`ng run todos:build:neutral`) on Deno, in its default and
// upcoming abort modes, and on Cloudflare's workerd through `wrangler dev`, and drives each in
// Chromium: pages, RPCs, streams and channels, and what a handler sees when its caller leaves.

const require = createRequire(
  new URL("../../packages/angular-launch/package.json", import.meta.url),
);
const { chromium } = require("playwright");
// Wrangler's exports don't include its CLI; the example's own install does.
const wrangler = fileURLToPath(new URL("node_modules/wrangler/bin/wrangler.js", import.meta.url));
const [evidence, extra] = process.argv.slice(2);

if (!evidence || extra !== undefined || !isAbsolute(evidence)) {
  throw new Error("Usage: node verify-runtimes.mjs /absolute/absent-evidence");
}

// Each runtime is stopped through its process group, which Node can't signal on Windows.
if (process.platform === "win32") {
  throw new Error("verify-runtimes.mjs runs on Linux and macOS only");
}

await mkdir(evidence);

const here = fileURLToPath(new URL(".", import.meta.url));
const deno = process.env.DENO ?? "deno";
const denoArgs = ["run", "--allow-net", "--allow-read", "--allow-env"];

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();

    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();

      probe.close(() => resolve(port));
    });
  });
}

const allRuntimes = [
  {
    name: "deno",
    deno: true,
    start: async () => [deno, [...denoArgs, "runtimes/deno.mjs"], /LAUNCH_READY (\S+)/],
  },
  {
    name: "deno-no-legacy-abort",
    deno: true,
    start: async () => [
      deno,
      [...denoArgs, "--unstable-no-legacy-abort", "runtimes/deno.mjs"],
      /LAUNCH_READY (\S+)/,
    ],
  },
  {
    name: "workerd",
    deno: false,
    start: async () => [
      process.execPath,
      [
        wrangler,
        "dev",
        "--config",
        "runtimes/wrangler.jsonc",
        "--ip",
        "127.0.0.1",
        "--port",
        String(await freePort()),
      ],
      /Ready on (http:\/\/\S+)/,
    ],
  },
];
// RUNTIMES=deno,workerd runs only those, for working on one runtime.
const only = process.env.RUNTIMES?.split(",");
const unknown = only?.filter((name) => !allRuntimes.some((runtime) => runtime.name === name));

assert.deepEqual(
  unknown ?? [],
  [],
  `RUNTIMES names unknown runtimes; choose from ${allRuntimes.map(({ name }) => name).join(", ")}`,
);

const runtimes = allRuntimes.filter((runtime) => !only || only.includes(runtime.name));

// Every runtime still running, so a failure, a timeout or Ctrl-C stops them all.
const running = new Set();

async function stopAll() {
  await Promise.all([...running].map((server) => server.stop()));
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    void stopAll().finally(() => process.exit(130));
  });
}

// Starts a runtime in its own process group and resolves once it is listening; its output goes
// to `<name>.log` in the evidence directory. The returned `stop()` ends the whole group and
// waits for it, escalating to SIGKILL after 10 s.
async function serve(runtime) {
  const [command, args, ready] = await runtime.start();
  const output = createWriteStream(join(evidence, `${runtime.name}.log`));
  const child = spawn(command, args, {
    cwd: here,
    detached: true,
    env: { ...process.env, NO_COLOR: "1", WRANGLER_SEND_METRICS: "false" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const pipesClosed = new Promise((resolve) => {
    child.once("close", resolve);
    child.once("error", resolve);
  });

  // Signals the whole group, whether or not its leader is still alive; false once it's gone.
  function signalGroup(signal) {
    if (child.pid === undefined) {
      return false;
    }

    try {
      process.kill(-child.pid, signal);

      return true;
    } catch (error) {
      if (error.code === "ESRCH") {
        return false;
      }

      throw error;
    }
  }

  const groupGone = (ms) => within(ms, () => !signalGroup(0));

  async function teardown() {
    signalGroup("SIGTERM");

    if ((await groupGone(10_000)) === -1) {
      signalGroup("SIGKILL");
      await groupGone(5_000);
    }

    // A survivor that held the pipes is gone too; don't wait on them past that.
    child.stdout.destroy();
    child.stderr.destroy();
    await bounded(pipesClosed, 5_000, `closing ${runtime.name}'s output`).catch(() => {});
    output.end();
    // Only now: a Ctrl-C during the stop waits for it through stopAll().
    running.delete(server);
  }

  let stopping;
  const server = {
    base: "",
    // Every caller, the signal handler included, shares one teardown.
    stop: () => (stopping ??= teardown()),
  };

  running.add(server);
  child.stdout.pipe(output, { end: false });
  child.stderr.pipe(output, { end: false });

  try {
    server.base = await bounded(
      new Promise((resolve, reject) => {
        let text = "";

        child.once("error", reject);
        child.once("exit", (code) => reject(new Error(`${runtime.name} exited with ${code}`)));
        child.stdout.on("data", (chunk) => {
          // oxlint-disable-next-line no-control-regex -- strips terminal colors
          text += String(chunk).replace(/\u001b\[[0-9;]*m/g, "");

          const match = ready.exec(text);

          if (match) {
            resolve(match[1]);
          }
        });
      }),
      120_000,
      `starting ${runtime.name}`,
    );
  } catch (error) {
    await server.stop();

    throw error;
  }

  return server;
}

// Fetches `url` and reads its whole body within `ms`.
async function fetchText(url, init, ms) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(ms) });

  return { status: response.status, text: await response.text() };
}

// Pushes each check to `checks` as it passes, so a failing runtime's report shows how far it got.
async function verify(runtime, base, browser, checks) {
  const origin = new URL(base).origin;
  const stats = async () => JSON.parse((await fetchText(`${base}/__proof/stats`, {}, 10_000)).text);
  const add = async (title, headers = {}) => {
    const { status, text } = await fetchText(
      `${base}/_rpc/todos/add`,
      {
        method: "POST",
        headers: {
          origin,
          "content-type": "application/json",
          cookie: "proof-user=alice",
          ...headers,
        },
        body: JSON.stringify({ input: { title } }),
      },
      10_000,
    );

    return { status, body: JSON.parse(text) };
  };
  const { status, text: html } = await fetchText(
    `${base}/todos`,
    { headers: { cookie: "proof-user=alice" } },
    30_000,
  );

  assert.equal(status, 200, html);

  // The rendered list, not the transferred state that hydration reads.
  const list = /<ul id="todo-list"[^>]*>([\s\S]*?)<\/ul>/.exec(html)?.[1] ?? "";

  assert.match(list, /<span>alice: Review todos<\/span>/);
  await writeFile(join(evidence, `${runtime.name}-todos.html`), html);
  checks.push("server-renders a page with the user's todos");

  const title = `Over RPC ${crypto.randomUUID()}`;
  const { status: addedStatus, body: todo } = await add(title);

  assert.equal(addedStatus, 200, JSON.stringify(todo));
  assert.deepEqual({ title: todo.title, completed: todo.completed }, { title, completed: false });

  const foreign = await add("Never", { origin: "http://evil.example" });

  assert.equal(foreign.status, 403);
  assert.equal(foreign.body.error.code, "FORBIDDEN");
  checks.push("answers a same-origin RPC with its result and refuses a cross-origin one");

  const context = await browser.newContext();
  const errors = [];

  context.setDefaultTimeout(30_000);
  await context.addCookies([{ name: "proof-user", value: "alice", url: base }]);

  const live = await verifyLive({ base, context, stats, add, checks, errors });

  // Closing a page with a channel open ends that call on the server; `live`'s stays open.
  const leaving = await context.newPage();

  await leaving.goto(`${base}/live`);
  await channelOpen(leaving);

  const beforeLeaving = await stats();

  await leaving.close();

  const closed = await within(
    5_000,
    async () => (await stats()).channelsReturned > beforeLeaving.channelsReturned,
  );

  assert.notEqual(closed, -1, "the channel's handler didn't return within 5 s of the page closing");
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.equal((await stats()).channelsReturned - beforeLeaving.channelsReturned, 1);
  assert.ok((await live.locator("#live-channel").textContent()).startsWith("Add channel open: "));
  checks.push(`closing a page ends its open channel's handler in ${closed} ms`);

  // Deno requires Sec-WebSocket-Key, which Launch doesn't check: the host refuses the handshake
  // after Launch started the call, and must end it.
  if (runtime.deno) {
    const before = await stats();
    const keyless = await rawUpgrade(
      base,
      addChannel,
      { origin, cookie: "proof-user=alice" },
      { key: null },
    );

    assert.equal(keyless.status, 400);
    assert.notEqual(
      await within(
        5_000,
        async () => (await stats()).channelCallsSettled > before.channelCallsSettled,
      ),
      -1,
      "the refused handshake's call didn't end within 5 s",
    );
    await new Promise((resolve) => setTimeout(resolve, 500));

    const after = await stats();

    assert.equal(after.channelCallsSettled - before.channelCallsSettled, 1);
    assert.equal(after.channelsStarted, before.channelsStarted);
    checks.push(
      "refuses a handshake Deno can't complete with 400 and ends its call without running the handler",
    );
  }

  assert.deepEqual(errors, []);
  await context.close();

  // workerd under wrangler dev may drop the 413 frame of a body without a declared length.
  await verifyUploads({ base, browser, stats, checks, frameWithoutLength: runtime.deno });
  await verifyFiles({ base, browser, checks, evidence, label: runtime.name });
}

const report = {};
let failure;
const browser = await chromium.launch();

try {
  for (const runtime of runtimes) {
    const server = await serve(runtime);

    const checks = [];

    report[runtime.name] = checks;

    try {
      await verify(runtime, server.base, browser, checks);
    } finally {
      await server.stop();
    }
  }

  await writeFile(
    join(evidence, "report.json"),
    JSON.stringify({ success: true, report }, null, 2),
  );
  console.log(JSON.stringify({ success: true, report, evidence }, null, 2));
} catch (error) {
  failure = error;
  await writeFile(
    join(evidence, "report.json"),
    JSON.stringify({ success: false, report, error: String(error), stack: error.stack }, null, 2),
  );
} finally {
  await stopAll();
  await browser.close();
}

if (failure) {
  throw failure;
}
