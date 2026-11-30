// The saved-files checks, shared by verify.mjs (Node) and verify-runtimes.mjs (Deno and workerd):
// a file procedure's preview, download and Blob call, its headers, server rendering and a
// replaced file; and, on Node, the site and destination checks against a cross-port page and a
// browser cache.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";

// A 1×1 PNG, named as a multipart part header would mangle it.
const png = {
  name: "résumé ✓.png",
  type: "image/png",
  lastModified: 1764412345678,
  bytes: [
    ...Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    ),
  ],
};
// Claimed as HTML: the example serves what the bytes are, plain text.
const notes = {
  name: "notes.txt",
  type: "text/html",
  lastModified: 1764412345999,
  bytes: [...Buffer.from("notes ✓\n<script>alert(1)</script>\n")],
};
const fileVary = "Cookie, Sec-Fetch-Site, Sec-Fetch-Dest";
const missing = (id) => ({ error: { code: "MISSING", message: "No such file", data: { id } } });

// Reads a whole response from Node within 30 seconds.
async function read(url, init = {}) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });

  return { status: response.status, headers: response.headers, text: await response.text() };
}

function sha256(bytes) {
  return createHash("sha256").update(Buffer.from(bytes)).digest("hex");
}

export function fileUrl(procedure, input) {
  return `/_rpc/uploads/${procedure}?input=${encodeURIComponent(JSON.stringify(input))}`;
}

function choose(page, files) {
  return page.evaluate((chosen) => {
    const transfer = new DataTransfer();

    for (const { name, type, lastModified, bytes } of chosen) {
      transfer.items.add(new File([new Uint8Array(bytes)], name, { type, lastModified }));
    }

    const input = document.getElementById("upload-files");

    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }, files);
}

// Uploads `files` as `label` and waits until the saved list shows `count` rows.
async function upload(page, label, files) {
  await page.locator("#upload-label").fill(label);
  await choose(page, files);
  await page.locator("#upload").click();
  await page.waitForFunction(() =>
    document.getElementById("upload-status")?.textContent?.startsWith("Saved"),
  );
  await page.waitForFunction(
    (names) => {
      const shown = [...document.querySelectorAll("#saved-files .saved-name")].map(
        (name) => name.textContent,
      );

      return JSON.stringify(shown) === JSON.stringify(names);
    },
    files.map(({ name }) => name),
  );
}

function savedRows(page) {
  return page.locator("#saved-files li").evaluateAll((items) =>
    items.map((item) => ({
      id: item.dataset.id,
      type: item.dataset.type,
      name: item.querySelector(".saved-name").textContent,
    })),
  );
}

// Waits for `promise`, failing with `what` once `ms` pass.
async function within(promise, ms, what) {
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timed out after ${ms} ms waiting for ${what}`)), ms);
  });

  try {
    return await Promise.race([promise, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

// The saved-files status, without the whitespace around it in the markup.
async function statusText(page) {
  const text = await page.locator("#saved-status").textContent();

  return text.trim();
}

// Waits until the status describes a finished Check of `name`, and returns it.
async function settledCheck(page, name) {
  await page.waitForFunction((checked) => {
    const text = (document.getElementById("saved-status")?.textContent ?? "").trim();

    return text.includes(checked) && !text.startsWith("Checking");
  }, name);

  return statusText(page);
}

// Clicks a row's Check and returns the status it settles to.
async function check(page, name) {
  await page.getByRole("button", { name: `Check ${name}` }).click();

  return settledCheck(page, name);
}

function ngState(html) {
  const match = /<script id="ng-state" type="application\/json">(.*?)<\/script>/s.exec(html);

  assert.ok(match, "transfer state exists");

  return JSON.parse(match[1]);
}

/**
 * Drives /uploads' saved files as bob in Chromium against `base`: preview, headers, server
 * rendering, download, Check, a replaced file and another user's id. The rendered page goes to
 * `<evidence>/<label>-uploads-ssr.html`. Returns bob's current file id, for `verifyFileGates`.
 */
export async function verifyFiles({ base, browser, checks, evidence, label }) {
  const context = await browser.newContext({ acceptDownloads: true });
  const errors = [];
  const cookie = "proof-user=bob";

  await context.addCookies([{ name: "proof-user", value: "bob", url: base }]);

  try {
    const page = await context.newPage();

    page.on("pageerror", (error) => errors.push(String(error)));
    await page.goto(`${base}/uploads`, { waitUntil: "networkidle" });

    // The preview is a plain <img> of the file URL, loaded by the browser itself.
    const previewed = page.waitForResponse((response) =>
      response.url().includes("/_rpc/uploads/content?"),
    );

    await upload(page, "Saved files", [png, notes]);

    const preview = await previewed;
    const rows = await savedRows(page);
    const [image, text] = rows;

    assert.deepEqual(
      rows.map(({ name, type }) => ({ name, type })),
      [
        { name: png.name, type: "image/png" },
        { name: notes.name, type: "text/plain; charset=utf-8" },
      ],
    );
    await page.waitForFunction(() => {
      const previews = document.querySelectorAll("#saved-files .saved-preview");

      return previews.length === 1 && previews[0].complete && previews[0].naturalWidth > 0;
    });

    const sent = await preview.request().allHeaders();
    const headers = await preview.allHeaders();

    assert.equal(preview.url(), `${base}${fileUrl("content", { id: image.id })}`);
    assert.equal(sent["sec-fetch-site"], "same-origin");
    assert.equal(sent["sec-fetch-dest"], "image");
    assert.equal(preview.status(), 200);
    assert.deepEqual(
      {
        type: headers["content-type"],
        length: headers["content-length"],
        disposition: headers["content-disposition"],
        cache: headers["cache-control"],
        vary: headers.vary,
        nosniff: headers["x-content-type-options"],
        csp: headers["content-security-policy"],
      },
      {
        type: "image/png",
        length: String(png.bytes.length),
        disposition:
          "inline; filename=\"r_sum_ _.png\"; filename*=UTF-8''r%C3%A9sum%C3%A9%20%E2%9C%93.png",
        cache: "private, no-store",
        vary: fileVary,
        nosniff: "nosniff",
        csp: "sandbox",
      },
    );
    checks.push(
      "a saved PNG previews through a plain <img> of its file URL (same-origin, image) with Launch's file headers: type, length, encoded name, private no-store, Vary on Cookie and Fetch Metadata, nosniff, sandbox",
    );

    // The served type is the example's, from the bytes, not the claimed text/html.
    const served = await read(`${base}${fileUrl("content", { id: text.id })}`, {
      headers: { cookie },
    });

    assert.equal(served.status, 200);
    assert.equal(served.headers.get("content-type"), "text/plain; charset=utf-8");
    assert.equal(served.text, Buffer.from(notes.bytes).toString("utf8"));
    checks.push("a text file claimed as text/html is served as text/plain from its bytes");

    // Server rendering: the page HTML holds the file URL and the list's state, never a file.
    const rendered = await read(`${base}/uploads`, { headers: { cookie } });

    await writeFile(join(evidence, `${label}-uploads-ssr.html`), rendered.text);
    assert.equal(rendered.status, 200);
    assert.ok(
      rendered.text.includes(`src="${fileUrl("content", { id: image.id })}"`),
      "the SSR HTML previews the file URL",
    );

    const state = JSON.stringify(ngState(rendered.text));

    assert.ok(state.includes(image.id) && state.includes(sha256(png.bytes)), "the list's state");
    assert.ok(!state.includes("/_rpc/uploads/content"), "no file URL in the transfer state");
    assert.ok(!state.includes(Buffer.from(png.bytes).toString("base64")), "no file bytes");
    checks.push(
      "after a reload the server-rendered page holds the file URL, and its transfer state holds the saved rows but no file or file result",
    );

    await page.reload({ waitUntil: "networkidle" });
    assert.equal(
      await check(page, png.name),
      `${png.name}: ${png.bytes.length.toLocaleString("en-US")} bytes, SHA-256 matches`,
    );
    assert.equal(
      await check(page, notes.name),
      `${notes.name}: ${notes.bytes.length.toLocaleString("en-US")} bytes, SHA-256 matches`,
    );
    checks.push("after a reload, Check fetches each file as a Blob whose SHA-256 matches its row");

    // Two overlapping Checks: the earlier one's response is held until the later Check has
    // finished, then released, and the status is read once the earlier Check has finished too.
    const finished = () =>
      page.locator("#saved-status").evaluate((status) => Number(status.dataset.finishedChecks));
    const slowUrl = `${base}${fileUrl("content", { id: image.id })}`;
    const slowStarted = Promise.withResolvers();
    const releaseSlow = Promise.withResolvers();
    const isSlow = (url) => url.href === slowUrl;

    await page.route(isSlow, async (route) => {
      slowStarted.resolve();
      await releaseSlow.promise;
      await route.continue();
    });

    // Every wait here is bounded, and the held request is released however the scenario
    // ends, so a regression fails this row instead of hanging the run.
    try {
      const finishedBefore = await finished();

      await page.getByRole("button", { name: `Check ${png.name}` }).click();
      await within(slowStarted.promise, 10_000, `the Check of ${png.name} to request its file`);

      const later = await check(page, notes.name);

      assert.equal(await finished(), finishedBefore + 1, "only the later Check finished");
      releaseSlow.resolve();
      await page.waitForFunction(
        (count) =>
          Number(document.getElementById("saved-status")?.dataset.finishedChecks) === count,
        finishedBefore + 2,
        { timeout: 10_000 },
      );
      assert.equal(
        later,
        `${notes.name}: ${notes.bytes.length.toLocaleString("en-US")} bytes, SHA-256 matches`,
      );
      assert.equal(await statusText(page), later);
    } finally {
      releaseSlow.resolve();
      await page.unroute(isSlow);
    }

    checks.push("of two overlapping Checks, the status keeps the later one's result");

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name: `Download ${png.name}` }).click(),
    ]);
    const saved = await readFile(await download.path());

    assert.equal(download.suggestedFilename(), png.name);
    assert.deepEqual([...saved], png.bytes);
    checks.push(`<a download> saves ${png.name} byte-exact`);

    // A second upload replaces the first: a tab still listing the first gets MISSING.
    const fresh = await context.newPage();

    fresh.on("pageerror", (error) => errors.push(String(error)));
    await fresh.goto(`${base}/uploads`, { waitUntil: "networkidle" });

    // An image again, which verifyFileGates embeds.
    const second = { ...png, name: "second.png" };

    await upload(fresh, "Replacement", [second]);

    const [current] = await savedRows(fresh);

    assert.equal(await check(page, png.name), `${png.name} is no longer stored`);

    const stale = await read(`${base}${fileUrl("content", { id: image.id })}`, {
      headers: { cookie },
    });

    assert.equal(stale.status, 404);
    assert.deepEqual(JSON.parse(stale.text), missing(image.id));
    assert.equal(stale.headers.get("content-security-policy"), "sandbox");
    checks.push(
      "a second upload replaces the first: the stale row's Check shows its MISSING text, and its old URL answers 404 MISSING",
    );

    // Another user's cookie never reaches bob's file.
    const foreign = await read(`${base}${fileUrl("content", { id: current.id })}`, {
      headers: { cookie: "proof-user=alice" },
    });

    assert.equal(foreign.status, 404);
    assert.deepEqual(JSON.parse(foreign.text), missing(current.id));
    checks.push("another user's cookie gets MISSING for bob's file id");
    assert.deepEqual(errors, []);

    return { id: current.id };
  } finally {
    await context.close();
  }
}

// Serves `body` as HTML on a free loopback port: a page of the same site on another port.
async function otherPort(body) {
  const server = createServer((_, response) => {
    response.setHeader("content-type", "text/html");
    response.end(body);
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() };
}

function replies(stats, status) {
  return stats.rpcReplies[status] ?? 0;
}

/**
 * Node only: a page on another port can't embed bob's file, even after the app cached it, and a
 * <script src> of a cached script file is refused rather than run. These pages and contexts use
 * no request routing, which would turn off Chromium's HTTP cache. `output()` returns the server's
 * output so far, where its refusals are logged.
 */
export async function verifyFileGates({ base, browser, stats, checks, id, output }) {
  const context = await browser.newContext();

  await context.addCookies([{ name: "proof-user", value: "bob", url: base }]);

  try {
    const content = `${base}${fileUrl("content", { id })}`;
    const cached = `${base}${fileUrl("cached", { id })}`;
    const script = `${base}${fileUrl("script", null)}`;
    const app = await context.newPage();

    // A document on the app's origin that makes no calls of its own, so the counters below see
    // only the requests these rows make.
    await app.goto(`${base}/__proof/stats`);

    // Embedding from another port of the same site: refused before any stage.
    const embed = async (url) => {
      const page = await otherPort(`<!doctype html><img id="embed" src="${url}" />`);
      const tab = await context.newPage();

      try {
        const before = await stats();
        // Chromium blocks the refusal's JSON for an <img> (ORB), so the page sees no response:
        // the server's counters tell what it answered.
        const logged = output().length;

        await Promise.all([
          tab.waitForRequest((candidate) => candidate.url() === url),
          tab.goto(page.url),
        ]);
        const loaded = await tab.evaluate(
          () =>
            new Promise((resolve) => {
              const image = document.getElementById("embed");

              if (image.complete) {
                resolve(image.naturalWidth > 0);

                return;
              }

              image.onload = () => resolve(true);
              image.onerror = () => resolve(false);
            }),
        );
        const after = await stats();

        return {
          log: output().slice(logged).trim(),
          loaded,
          stages: after.contexts - before.contexts,
          refused: replies(after, 403) - replies(before, 403),
          cachedCalls: after.cachedFileCalls - before.cachedFileCalls,
        };
      } finally {
        await tab.close();
        page.close();
      }
    };

    assert.deepEqual(await embed(content), {
      log: "Launch refused a cross-site file request: Sec-Fetch-Site is same-site",
      loaded: false,
      stages: 0,
      refused: 1,
      cachedCalls: 0,
    });
    checks.push(
      "a page on another port embedding bob's file URL sends Sec-Fetch-Site same-site and gets 403 before any stage",
    );

    // The app caches a file for a minute; the other port's embed still reaches the server.
    const primed = await stats();
    const loadedOnApp = await app.evaluate(
      (url) =>
        new Promise((resolve) => {
          const image = new Image();

          image.onload = () => resolve(image.naturalWidth > 0);
          image.onerror = () => resolve(false);
          image.src = url;
        }),
      cached,
    );

    assert.equal(loadedOnApp, true);
    assert.equal((await stats()).cachedFileCalls - primed.cachedFileCalls, 1);
    assert.deepEqual(await embed(cached), {
      log: "Launch refused a cross-site file request: Sec-Fetch-Site is same-site",
      loaded: false,
      stages: 0,
      refused: 1,
      cachedCalls: 0,
    });
    checks.push(
      "a file the app cached for a minute is still refused to the other port: its Vary on Sec-Fetch-Site sends the embed to the server, 403",
    );

    // Two reads of a cacheable script file through its generated callable (HttpClient) reach the
    // server once; a <script src> of it then reaches the server, gets 403 and runs nothing. The
    // page is /uploads, whose route has the callable; it's idle once loaded.
    const reader = await context.newPage();

    await reader.goto(`${base}/uploads`, { waitUntil: "networkidle" });
    await reader.evaluate(() => globalThis.__launchStable);

    const beforeReads = await stats();
    const reads = [
      await reader.evaluate(() => globalThis.__launchScriptFile()),
      await reader.evaluate(() => globalThis.__launchScriptFile()),
    ];
    const afterReads = await stats();

    assert.ok(
      reads.every((read) => read.startsWith("text/javascript window.__launchFileScript")),
      reads,
    );
    assert.equal(afterReads.scriptFileCalls - beforeReads.scriptFileCalls, 1, "a cache hit");

    const ran = await reader.evaluate(
      (url) =>
        new Promise((resolve) => {
          const element = document.createElement("script");

          element.onload = () => resolve({ loaded: true, marker: window.__launchFileScript });
          element.onerror = () => resolve({ loaded: false, marker: window.__launchFileScript });
          element.src = url;
          document.head.append(element);
        }),
      script,
    );
    const afterScript = await stats();

    await reader.close();
    assert.deepEqual(ran, { loaded: false, marker: undefined });
    assert.equal(replies(afterScript, 403) - replies(afterReads, 403), 1, "reached the server");
    assert.equal(afterScript.scriptFileCalls, afterReads.scriptFileCalls);
    assert.equal(afterScript.contexts, afterReads.contexts);
    checks.push(
      "two reads of a cacheable script file through its generated callable reach the server once; a <script src> of it then misses the cache (Vary on Sec-Fetch-Dest), gets 403 and runs nothing",
    );
  } finally {
    await context.close();
  }
}
