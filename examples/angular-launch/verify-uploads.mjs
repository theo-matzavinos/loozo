// The upload page's checks, shared by verify.mjs (Node) and verify-runtimes.mjs (Deno and
// workerd): file inputs through the generated client, the schema's refusal, the body cap, and a
// chunked upload without a declared length.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer, request as httpRequest } from "node:http";

const mebibyte = 1024 * 1024;
const tooLarge = { code: "PAYLOAD_TOO_LARGE", message: "RPC payload too large", data: null };

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function statusText(page) {
  return page.locator("#upload-status").textContent();
}

// Puts `files` in the page's file input as the browser's own Files, with exact names, types and
// timestamps, as a user's choice would, and tells Angular.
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

// Uploads what's chosen and returns the status the call settles to, once the page shows it
// without scrolling sideways at the context's 320 px width.
async function upload(page) {
  const request = uploadRequest(page);

  try {
    // Both are awaited together, so whichever fails first rejects here: a deadline that fires
    // while the click still waits can't become an unhandled rejection.
    await Promise.all([page.locator("#upload").click({ timeout: 30_000 }), request.settled]);
  } finally {
    request.stop();
  }

  // The page set "Uploading …" before it sent the request.
  await page.waitForFunction(
    () => !(document.getElementById("upload-status")?.textContent ?? "").startsWith("Uploading"),
  );

  const status = await statusText(page);

  await assertFits(page, status);

  return status;
}

/**
 * The page's next upload request finishing or failing, within `ms`: otherwise it rejects,
 * naming the upload, so a click that sends nothing fails here instead of at CI's job limit.
 * `stop()` removes the listeners and the timer, whatever happened.
 */
function uploadRequest(page, ms = 30_000) {
  let stop = () => {};
  const settled = new Promise((resolve, reject) => {
    function done(request) {
      if (request.url().endsWith("/_rpc/uploads/add")) {
        stop();
        resolve();
      }
    }

    const timer = setTimeout(() => {
      stop();
      reject(
        new Error(
          `The upload's /_rpc/uploads/add request didn't finish or fail within ${ms} ms: the click sent none, or it hung`,
        ),
      );
    }, ms);

    stop = () => {
      clearTimeout(timer);
      page.off("requestfinished", done);
      page.off("requestfailed", done);
    };
    page.on("requestfinished", done);
    page.on("requestfailed", done);
  });

  return { settled, stop: () => stop() };
}

// The page doesn't scroll sideways.
async function assertFits(page, state) {
  const width = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));

  assert.ok(width.scroll <= width.client, `${state}: ${width.scroll} px wide in ${width.client}`);
}

// A frame Launch could answer, served by the browser instead of the host.
function frame(status, error) {
  return { status, contentType: "application/json", body: JSON.stringify({ error }) };
}

/**
 * Submits the server-rendered upload form before the app runs: its Upload button is disabled
 * until hydration, so neither Enter nor a click submits it natively, which would put the label
 * and file names in the URL.
 */
async function verifyBeforeHydration({ base, browser, checks }) {
  const context = await browser.newContext();

  try {
    await context.addCookies([{ name: "proof-user", value: "alice", url: base }]);

    const page = await context.newPage();
    // Document loads only: the router's own same-document URL update at hydration isn't one,
    // while a native submit loads the page again with the fields in its query.
    const documents = [];

    page.on("request", (request) => {
      if (request.resourceType() === "document") {
        documents.push(request.url());
      }
    });
    // Hold the app's scripts back, so the form is the server's until then.
    await page.route(/\/(main|chunk)[^/]*\.js$/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });
    await page.goto(`${base}/uploads`, { waitUntil: "commit" });
    await page.locator("#upload").waitFor();

    const disabledBeforeHydration = await page.locator("#upload").isDisabled();

    await page.locator("#upload-label").fill("Before hydration");
    await page.locator("#upload-files").setInputFiles({
      name: "early.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("early"),
    });
    await page.locator("#upload-label").press("Enter");
    await page.locator("#upload").click({ force: true });
    await page.waitForFunction(() => !document.getElementById("upload").disabled);
    assert.equal(page.url(), `${base}/uploads`);
    assert.deepEqual(documents, [`${base}/uploads`]);
    assert.equal(disabledBeforeHydration, true);
    checks.push(
      "before hydration the upload form doesn't submit natively: Enter and a click leave the URL without a query string",
    );
  } finally {
    await context.close();
  }
}

/**
 * A chunked upload over `count` bytes with no Content-Length, sent with Node's http client and
 * never ended: what reaches the client after Launch refuses it.
 */
export function chunkedUpload(base, { origin, count = 12 * mebibyte }) {
  return new Promise((resolve) => {
    const chunk = Buffer.alloc(64 * 1024, 0x78);
    let sent = 0;
    let finished = false;
    const request = httpRequest(`${base}/_rpc/uploads/add`, {
      method: "POST",
      headers: { "content-type": "application/json", origin, cookie: "proof-user=alice" },
    });
    const timer = setTimeout(() => finish({ outcome: "timeout", sent }), 15_000);

    function finish(result) {
      if (finished) {
        return;
      }

      finished = true;
      clearTimeout(timer);
      request.destroy();
      resolve(result);
    }

    request.on("response", (response) => {
      let body = "";

      response.setEncoding("utf8");
      response.on("data", (text) => {
        body += text;
      });
      response.on("end", () =>
        finish({ outcome: "response", status: response.statusCode, body, sent }),
      );
      response.on("error", (error) =>
        finish({ outcome: "response error", status: response.statusCode, error: String(error) }),
      );
    });
    request.on("error", (error) => finish({ outcome: "error", error: String(error), sent }));

    // Writes until `count`, waiting whenever the socket is full; never ends the body.
    function pump() {
      while (!finished && sent < count) {
        sent += chunk.length;

        if (!request.write(chunk)) {
          request.once("drain", pump);

          return;
        }
      }
    }

    pump();
  });
}

function replies(stats, status) {
  return stats.rpcReplies[status] ?? 0;
}

/**
 * Drives /uploads in Chromium against `base`: exact metadata and bytes, the schema's refusal, an
 * 11 MiB refusal and a valid upload after it, then a chunked over-cap upload. `refusalWithin`
 * bounds the 11 MiB refusal's arrival; `frameWithoutLength` expects the chunked upload's 413
 * frame to reach the client.
 */
export async function verifyUploads({
  base,
  browser,
  stats,
  checks,
  refusalWithin,
  frameWithoutLength,
}) {
  await verifyBeforeHydration({ base, browser, checks });

  const origin = new URL(base).origin;
  // A narrow phone: every state must fit without scrolling sideways.
  const context = await browser.newContext({ viewport: { width: 320, height: 720 } });
  const errors = [];
  const sent = [];
  // The saved-files list the app reads again after every upload, settled or refused: each
  // read runs the stages once, as its own request.
  let listReads = 0;

  await context.addCookies([{ name: "proof-user", value: "alice", url: base }]);

  const page = await context.newPage();

  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("request", (request) => {
    if (request.url().endsWith("/_rpc/uploads/add")) {
      sent.push(request.headers()["content-type"]);
    }

    if (request.url().endsWith("/_rpc/uploads/last")) {
      listReads += 1;
    }
  });

  try {
    await page.goto(`${base}/uploads`, { waitUntil: "networkidle" });
    await assertFits(page, "the empty form");
    await page.locator("#upload-label").fill("Q3 report");

    // Names a multipart part header would mangle or a host would refuse, exact timestamps and an
    // empty type, all through the envelope.
    const files = [
      {
        name: "résumé ✓.pdf",
        type: "application/pdf",
        lastModified: 1764412345678,
        bytes: [37, 80, 68, 70, 0, 255, 1, 2],
      },
      { name: "", type: "", lastModified: 1764412345999, bytes: [110, 111, 116, 101, 115] },
    ];
    const before = await stats();

    await choose(page, files);

    const saved = await upload(page);

    assert.ok(saved.startsWith("Saved résumé ✓.pdf"), saved);

    const rows = await page.locator("#upload-files-saved li").evaluateAll((items) =>
      items.map((item) => ({
        name: item.querySelector(".upload-name").textContent,
        size: Number(item.querySelector(".upload-size").dataset.bytes),
        type: item.querySelector(".upload-type").textContent,
        lastModified: Number(item.querySelector(".upload-modified").dataset.modified),
        sha256: item.querySelector(".upload-sha256").textContent,
      })),
    );

    assert.deepEqual(
      rows,
      files.map(({ name, type, lastModified, bytes }) => ({
        name,
        size: bytes.length,
        type: type || "no type",
        lastModified,
        sha256: sha256(Buffer.from(bytes)),
      })),
    );
    assert.equal(
      (await page.locator("#upload-middleware").textContent()).trim(),
      "Middleware saw files",
    );
    assert.match(sent.at(-1), /^multipart\/form-data; boundary=/);
    assert.equal((await stats()).uploadCalls - before.uploadCalls, 1);
    checks.push(
      "uploads a non-ASCII-named and an empty-named file as multipart: the schema, middleware and handler get Files with exact names, types, timestamps, sizes and SHA-256",
    );

    // Over the schema's 5 MB, under the 10 MiB cap.
    await page.locator("#upload-files").setInputFiles({
      name: "big.bin",
      mimeType: "application/octet-stream",
      buffer: Buffer.alloc(6 * mebibyte, 1),
    });
    assert.equal(await upload(page), "files.0: Each file must be at most 5 MB");
    checks.push("a 6 MiB file is refused by the schema with its issue at files.0");

    // Over the cap: refused before any stage.
    const beforeRefusal = await stats();
    const readsBefore = listReads;

    await page.locator("#upload-files").setInputFiles({
      name: "huge.bin",
      mimeType: "application/octet-stream",
      buffer: Buffer.alloc(11 * mebibyte, 2),
    });

    const started = Date.now();
    const refused = await upload(page);
    const elapsed = Date.now() - started;
    const afterRefusal = await stats();

    assert.equal(refused, "Those files are over the 10 MB upload limit.");
    // Only the list's reread after the refusal ran a stage.
    assert.equal(
      afterRefusal.contexts - beforeRefusal.contexts,
      listReads - readsBefore,
      "a stage ran for the refused upload",
    );
    assert.equal(replies(afterRefusal, 413) - replies(beforeRefusal, 413), 1);
    assert.equal(afterRefusal.uploadCalls, beforeRefusal.uploadCalls);

    if (refusalWithin !== undefined) {
      assert.ok(elapsed < refusalWithin, `the 413 took ${elapsed} ms`);
    }

    checks.push(`an 11 MiB upload gets PAYLOAD_TOO_LARGE in ${elapsed} ms, before any stage`);

    // The same page uploads again after the refusal.
    await page.locator("#upload-files").setInputFiles({
      name: "after.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("after the refusal"),
    });
    assert.ok((await upload(page)).startsWith("Saved after.txt"));
    checks.push("the same page uploads again after the refusal");

    // Every recognized failure shows text, and so does one the transport cut short.
    for (const [label, answer] of [
      [
        "INVALID_INPUT without issues",
        (route) =>
          route.fulfill(
            frame(400, {
              code: "INVALID_INPUT",
              message: "Invalid RPC input",
              data: { issues: [] },
            }),
          ),
      ],
      [
        "INVALID_INPUT whose only issue is blank",
        (route) =>
          route.fulfill(
            frame(400, {
              code: "INVALID_INPUT",
              message: "Invalid RPC input",
              data: { issues: [{ path: [], message: " " }] },
            }),
          ),
      ],
      [
        "FORBIDDEN",
        (route) =>
          route.fulfill(frame(403, { code: "FORBIDDEN", message: "RPC forbidden", data: null })),
      ],
      ["a reset connection", (route) => route.abort("connectionreset")],
    ]) {
      await page.route(`${base}/_rpc/uploads/add`, answer);
      assert.equal(await upload(page), "Upload failed. Try again.", label);
      await page.unroute(`${base}/_rpc/uploads/add`);
    }

    checks.push(
      "an INVALID_INPUT without issues or with only a blank one, a FORBIDDEN and a reset connection each show the generic failure text",
    );
    checks.push("every upload state fits a 320 px viewport without scrolling sideways");

    // A chunked upload with no Content-Length: Launch's own decision is counted on the server;
    // whether the frame reaches the client is the host's.
    const beforeChunked = await stats();
    const chunked = await chunkedUpload(base, { origin });
    const afterChunked = await stats();

    assert.equal(afterChunked.contexts, beforeChunked.contexts, "a stage ran");
    assert.equal(
      replies(afterChunked, 413) - replies(beforeChunked, 413),
      1,
      JSON.stringify(chunked),
    );

    if (frameWithoutLength) {
      assert.equal(chunked.outcome, "response", JSON.stringify(chunked));
      assert.equal(chunked.status, 413);
      assert.deepEqual(JSON.parse(chunked.body), { error: tooLarge });
    }

    checks.push(
      `a chunked over-cap upload without Content-Length is refused before any stage (client saw: ${chunked.outcome}${chunked.status ? ` ${chunked.status}` : ""})`,
    );
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}

/**
 * Posts a real HTML multipart form from a page on another port to the upload RPC, with the
 * user's cookie: refused by the same-origin check before any stage, though it needs no
 * preflight.
 */
export async function verifyCrossSiteForm({ base, browser, stats, checks }) {
  const target = `${base}/_rpc/uploads/add`;
  const attacker = createServer((_, response) => {
    response.setHeader("content-type", "text/html");
    response.end(`<!doctype html>
<form method="post" enctype="multipart/form-data" action="${target}">
  <input type="hidden" name="envelope" value='{"input":{"label":"x","files":[null]},"files":[{"path":["files",0],"name":"a","type":"","lastModified":0}]}' />
  <input type="file" name="file" />
</form>`);
  });

  // A failure to listen rejects instead of leaving the verifier waiting.
  await new Promise((resolve, reject) => {
    attacker.once("error", reject);
    attacker.listen(0, "127.0.0.1", resolve);
  });

  const context = await browser.newContext();

  try {
    await context.addCookies([{ name: "proof-user", value: "alice", url: base }]);

    const page = await context.newPage();

    await page.goto(`http://127.0.0.1:${attacker.address().port}/`);

    const before = await stats();
    const [response] = await Promise.all([
      page.waitForResponse((candidate) => candidate.url() === target),
      page.evaluate(() => document.forms[0].submit()),
    ]);
    const after = await stats();

    assert.equal(response.status(), 403);
    assert.equal((await response.json()).error.code, "FORBIDDEN");
    assert.equal(after.contexts, before.contexts, "a stage ran");
    assert.equal(after.uploadCalls, before.uploadCalls);
    checks.push(
      "a cross-site HTML multipart form post to the upload RPC is FORBIDDEN before any stage",
    );
  } finally {
    await context.close();
    attacker.close();
  }
}
