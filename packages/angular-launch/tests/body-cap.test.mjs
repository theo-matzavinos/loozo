// HandleOptions.maxBodyBytes: handleRequest refuses an RPC body larger than the cap with
// PAYLOAD_TOO_LARGE before any stage, reading no more than the cap (SPEC §HTTP request checks).
import "@angular/compiler";
import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { handleRpc } from "../dist/server/generated.js";
import { application } from "./fixtures/application.mjs";

const origin = "http://test";
const defaultCap = 10 * 1024 * 1024;
const tooLarge = {
  error: { code: "PAYLOAD_TOO_LARGE", message: "RPC payload too large", data: null },
};
const invalidInput = {
  error: { code: "INVALID_INPUT", message: "Invalid RPC input", data: { issues: [] } },
};
const forbidden = { error: { code: "FORBIDDEN", message: "RPC forbidden", data: null } };

// A query and a mutation whose stage counts, sets a cookie and passes; each returns its input.
function counted() {
  const seen = { stages: 0, holds: 0 };
  const echo = {
    "~standard": { version: 1, vendor: "test", validate: (value) => ({ value }) },
  };
  const app = application("body-cap", {
    context: ({ response }) => {
      seen.stages += 1;
      response.setCookie("staged", "yes");

      return {};
    },
    namespaces: {
      cap: {
        build: ({ query, mutation }) => ({
          read: query({ input: echo, handler: ({ input }) => input }),
          write: mutation({ input: echo, handler: ({ input }) => input }),
        }),
      },
    },
  });
  const options = (extra = {}) => ({
    allowedHosts: ["test"],
    waitUntil: () => {
      seen.holds += 1;
    },
    ...extra,
  });

  return { app, seen, options };
}

// `{"input":"xx…"}` of exactly `size` bytes.
function envelopeOf(size) {
  const shell = '{"input":""}';

  return `{"input":"${"x".repeat(size - shell.length)}"}`;
}

function post(body, headers = {}, procedure = "read") {
  return new Request(`${origin}/_rpc/cap/${procedure}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin, ...headers },
    body,
    duplex: "half",
  });
}

/** A body of `chunks` chunks of `size` bytes, counting what's asked of it. */
function source({ chunks, size, fail = false }) {
  const counts = { pulls: 0, cancels: 0 };
  const text = new TextEncoder().encode('{"input":"');
  let sent = 0;
  const stream = new ReadableStream(
    {
      pull(controller) {
        counts.pulls += 1;

        if (fail && sent === 1) {
          controller.error(new Error("client left"));

          return;
        }

        if (sent === chunks) {
          controller.close();

          return;
        }

        const chunk = new Uint8Array(size).fill(0x78);

        if (sent === 0) {
          chunk.set(text);
        }

        sent += 1;
        controller.enqueue(chunk);
      },
      cancel() {
        counts.cancels += 1;
      },
    },
    { highWaterMark: 0 },
  );

  return { stream, counts };
}

// The body's cancel crosses the scope's request transfer asynchronously: wait for it.
async function cancelled(counts) {
  for (let attempt = 0; attempt < 100 && counts.cancels === 0; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }

  assert.equal(counts.cancels, 1, "the body was cancelled");
}

async function quietly(run) {
  const previous = console.error;

  console.error = () => {};

  try {
    return await run();
  } finally {
    console.error = previous;
  }
}

function assertRefusedBeforeStages(response, seen) {
  assert.equal(seen.stages, 0, "no stage ran");
  assert.equal(seen.holds, 0, "waitUntil wasn't called");
  assert.equal(response.headers.has("set-cookie"), false, "no cookie");
}

test("maxBodyBytes that isn't a positive safe integer rejects with RangeError on any request", async () => {
  const { app } = counted();

  for (const maxBodyBytes of [
    0,
    -1,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    Number.MAX_SAFE_INTEGER + 1,
    null,
    "100",
  ]) {
    await assert.rejects(
      handleRpc(app, post(envelopeOf(20)), { allowedHosts: ["test"], maxBodyBytes }),
      RangeError,
      String(maxBodyBytes),
    );
    // Before the path check: a page request rejects too.
    await assert.rejects(
      handleRpc(app, new Request(`${origin}/page`), { allowedHosts: ["test"], maxBodyBytes }),
      RangeError,
      String(maxBodyBytes),
    );
  }

  const unset = await handleRpc(app, post(envelopeOf(20)), {
    allowedHosts: ["test"],
    maxBodyBytes: undefined,
  });

  assert.equal(unset.status, 200);
});

test("the default cap accepts a body of exactly 10 MiB and refuses one byte more", async () => {
  const { app, seen, options } = counted();
  const atCap = await handleRpc(app, post(envelopeOf(defaultCap)), options());

  assert.equal(atCap.status, 200);
  assert.equal((await atCap.json()).length, defaultCap - 12);

  const before = seen.stages;
  const over = await handleRpc(app, post(envelopeOf(defaultCap + 1)), options());

  assert.equal(over.status, 413);
  assert.deepEqual(await over.json(), tooLarge);
  assert.equal(seen.stages, before);
});

test("a custom cap moves the edge, for queries and mutations alike", async () => {
  for (const procedure of ["read", "write"]) {
    const { app, seen, options } = counted();
    const atCap = await handleRpc(
      app,
      post(envelopeOf(100), {}, procedure),
      options({ maxBodyBytes: 100 }),
    );

    assert.equal(atCap.status, 200, procedure);

    const over = await handleRpc(
      app,
      post(envelopeOf(101), {}, procedure),
      options({ maxBodyBytes: 100 }),
    );

    assert.equal(over.status, 413, procedure);
    assert.deepEqual(await over.json(), tooLarge);
    assert.equal(seen.stages, 1, procedure);
  }
});

test("a declared length over the cap is refused at once, without pulling the body", async () => {
  const { app, seen, options } = counted();
  const { stream, counts } = source({ chunks: 4, size: 64 });
  const request = post(stream, { "content-length": "101" });
  const response = await handleRpc(app, request, options({ maxBodyBytes: 100 }));

  assert.equal(response.status, 413);
  assert.deepEqual(await response.json(), tooLarge);
  assert.deepEqual(counts, { pulls: 0, cancels: 0 });
  assert.equal(request.bodyUsed, false);
  assertRefusedBeforeStages(response, seen);
});

test("a declared length that isn't only digits is left to the capped read", async () => {
  const { app, options } = counted();

  for (const length of ["+500", "5e2", "500, 500"]) {
    const response = await handleRpc(
      app,
      post(envelopeOf(20), { "content-length": length }),
      options({ maxBodyBytes: 100 }),
    );

    assert.equal(response.status, 200, length);
  }
});

// Counts the reads Launch's capped reader makes, apart from what the source is asked for.
function countReads(t) {
  const reads = { count: 0 };
  const read = Object.getOwnPropertyDescriptor(ReadableStreamDefaultReader.prototype, "read").value;

  t.mock.method(ReadableStreamDefaultReader.prototype, "read", function (...args) {
    reads.count += 1;

    return read.apply(this, args);
  });

  return reads;
}

test("without a declared length, the read stops at the chunk that crosses the cap and the body is cancelled", async (t) => {
  const { app, seen, options } = counted();
  // 64-byte chunks against a 150-byte cap: the third crosses it.
  const { stream, counts } = source({ chunks: 10, size: 64 });
  const reads = countReads(t);
  const response = await handleRpc(app, post(stream), options({ maxBodyBytes: 150 }));
  // Before reading the reply, whose own body reads count too.
  const capped = reads.count;

  assert.equal(response.status, 413);
  assert.deepEqual(await response.json(), tooLarge);
  // The capped reader read exactly the three chunks up to the one that crossed the cap.
  assert.equal(capped, 3);
  await cancelled(counts);
  // Once the cancel landed, the source was asked for those three and at most the one pull
  // already issued through the scope's request transfer.
  assert.ok(counts.pulls >= 3 && counts.pulls <= 4, `pulls: ${counts.pulls}`);
  assertRefusedBeforeStages(response, seen);
});

// The reader's own cancel, not the source's: on Node the scope's request pipes the source
// through a TransformStream, whose cancel settles whatever the source's does.
function stubReaderCancel(t, settle) {
  const calls = [];

  t.mock.method(ReadableStreamDefaultReader.prototype, "cancel", function (reason) {
    calls.push(reason);

    return settle();
  });

  return calls;
}

test("a cancel that never settles doesn't hold back the refusal", async (t) => {
  const { app, seen, options } = counted();
  const { stream } = source({ chunks: 10, size: 64 });
  const calls = stubReaderCancel(t, () => new Promise(() => {}));
  const response = await handleRpc(app, post(stream), options({ maxBodyBytes: 100 }));

  assert.equal(response.status, 413);
  assert.equal(calls.length, 1);
  assertRefusedBeforeStages(response, seen);
});

test("a cancel that rejects still answers 413, with no unhandled rejection", async (t) => {
  const { app, seen, options } = counted();
  const unhandled = [];
  const listener = (reason) => unhandled.push(reason);

  process.on("unhandledRejection", listener);

  try {
    const { stream } = source({ chunks: 10, size: 64 });
    const calls = stubReaderCancel(t, () => Promise.reject(new Error("cancel failed")));
    const response = await handleRpc(app, post(stream), options({ maxBodyBytes: 100 }));

    assert.equal(response.status, 413);
    assert.equal(calls.length, 1);
    assertRefusedBeforeStages(response, seen);

    // Unhandled rejections are reported after the microtask queue drains.
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual(unhandled, []);
  } finally {
    process.off("unhandledRejection", listener);
  }
});

// A body whose stream yields `chunk` and ends.
function oneChunk(chunk) {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(chunk);
      controller.close();
    },
  });
}

const envelopeBytes = () => new TextEncoder().encode('{"input":"x"}');

for (const [label, chunk] of /** @type {[string, () => unknown][]} */ ([
  ["an ArrayBuffer", () => envelopeBytes().buffer],
  ["a DataView", () => new DataView(envelopeBytes().buffer)],
  // Complete JSON of an even length, so only the chunk's kind refuses it.
  ["a Uint16Array", () => new Uint16Array(new TextEncoder().encode('{"input":"xy"}').buffer)],
])) {
  test(`a body that streams ${label} is INVALID_INPUT before any stage, as text() refuses it`, async () => {
    const { app, seen, options } = counted();
    const response = await handleRpc(app, post(oneChunk(chunk())), options());

    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), invalidInput);
    assertRefusedBeforeStages(response, seen);
  });
}

test("a body that streams a Uint8Array from another realm is read, as text() reads it", async () => {
  const { app, options } = counted();
  const foreign = runInNewContext("new Uint8Array(bytes)", { bytes: [...envelopeBytes()] });

  assert.equal(foreign instanceof Uint8Array, false);

  const response = await handleRpc(app, post(oneChunk(foreign)), options());

  assert.equal(response.status, 200);
  assert.equal(await response.json(), "x");
});

test("a body that fails while it's read is INVALID_INPUT before any stage", async () => {
  const { app, seen, options } = counted();
  const { stream } = source({ chunks: 10, size: 16, fail: true });
  const response = await handleRpc(app, post(stream), options({ maxBodyBytes: 1000 }));

  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), invalidInput);
  assertRefusedBeforeStages(response, seen);
});

// Each check that refuses a request comes before the size check: an oversized request it
// refuses gets its own refusal, not the 413. One test per check, so each has its own control.
const big = envelopeOf(200);
const declared = { "content-length": "200" };

for (const [
  label,
  request,
  status,
  body,
] of /** @type {[string, () => Request, number, unknown][]} */ ([
  [
    "a host that isn't allowed",
    () =>
      new Request("http://elsewhere.test/_rpc/cap/read", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://elsewhere.test",
          ...declared,
        },
        body: big,
      }),
    400,
    "Host not allowed",
  ],
  [
    "a GET",
    () =>
      new Request(`${origin}/_rpc/cap/read`, {
        headers: { "content-type": "application/json", origin, ...declared },
      }),
    400,
    invalidInput,
  ],
  [
    "a text/plain body",
    () => post(big, { ...declared, "content-type": "text/plain" }),
    400,
    invalidInput,
  ],
  [
    "an unlisted cross-site origin",
    () => post(big, { ...declared, "sec-fetch-site": "cross-site", origin: "https://evil.test" }),
    403,
    forbidden,
  ],
])) {
  test(`the size check comes after the refusal of ${label}`, async () => {
    const { app, seen, options } = counted();
    const response = await quietly(() => handleRpc(app, request(), options({ maxBodyBytes: 100 })));

    assert.equal(response.status, status);

    if (typeof body === "string") {
      assert.equal(await response.text(), body);
    } else {
      assert.deepEqual(await response.json(), body);
    }

    assertRefusedBeforeStages(response, seen);
  });
}

test("the size check comes before parsing: an oversized body that isn't JSON is 413", async () => {
  const { app, seen, options } = counted();
  const response = await handleRpc(app, post("x".repeat(200)), options({ maxBodyBytes: 100 }));

  assert.equal(response.status, 413);
  assertRefusedBeforeStages(response, seen);
});

// The bytes of `text`, one per chunk, with `empties` empty chunks before each.
function fragmented(text, empties) {
  const bytes = new TextEncoder().encode(text);
  let index = 0;
  let pending = empties;

  return new ReadableStream(
    {
      pull(controller) {
        if (index === bytes.length) {
          controller.close();

          return;
        }

        if (pending > 0) {
          pending -= 1;
          controller.enqueue(new Uint8Array(0));

          return;
        }

        controller.enqueue(bytes.subarray(index, index + 1));
        index += 1;
        pending = empties;
      },
    },
    { highWaterMark: 0 },
  );
}

// Counts the JSON decoder's reads, one per block Launch holds plus the final flush, and records
// each block's backing buffer size.
function countDecodes(t) {
  const decodes = { count: 0, buffers: [] };
  const decode = Object.getOwnPropertyDescriptor(TextDecoder.prototype, "decode").value;

  t.mock.method(TextDecoder.prototype, "decode", function (...args) {
    decodes.count += 1;

    if (args[0] instanceof Uint8Array) {
      decodes.buffers.push(args[0].buffer.byteLength);
    }

    return decode.apply(this, args);
  });

  return decodes;
}

test("a body at exactly the cap in one-byte chunks, between empty ones, is held as one block and read", async (t) => {
  const { app, options } = counted();
  const decodes = countDecodes(t);
  const response = await handleRpc(
    app,
    post(fragmented(envelopeOf(200), 5)),
    options({ maxBodyBytes: 200 }),
  );
  // Before reading the reply, which may decode too.
  const held = decodes.count;

  assert.equal(response.status, 200);
  assert.equal((await response.json()).length, 200 - 12);
  // One block of 200 bytes, then the flush: not one entry per chunk, empty ones included.
  assert.equal(held, 2);
});

test("the same fragmented body one byte over the cap is refused", async () => {
  const { app, seen, options } = counted();
  const response = await handleRpc(
    app,
    post(fragmented(envelopeOf(201), 5)),
    options({ maxBodyBytes: 200 }),
  );

  assert.equal(response.status, 413);
  assert.deepEqual(await response.json(), tooLarge);
  assertRefusedBeforeStages(response, seen);
});

test("a small body holds one small block, not a 64 KiB one", async (t) => {
  const { app, options } = counted();
  const decodes = countDecodes(t);
  const response = await handleRpc(app, post(envelopeOf(20)), options());
  const buffers = [...decodes.buffers];

  assert.equal(response.status, 200);
  assert.deepEqual(buffers, [256]);
});

test("a body at a cap just past 64 KiB holds no more block capacity than the cap", async (t) => {
  const { app, options } = counted();
  const decodes = countDecodes(t);
  const cap = 64 * 1024 + 1;
  const response = await handleRpc(
    app,
    post(fragmented(envelopeOf(cap), 0)),
    options({ maxBodyBytes: cap }),
  );
  const capacity = decodes.buffers.reduce((total, size) => total + size, 0);

  assert.equal(response.status, 200);
  assert.ok(capacity <= cap, `${capacity} bytes of blocks for a ${cap}-byte cap`);
});

test("a 70,000-byte body in one-byte chunks is held in blocks that double up to 64 KiB", async (t) => {
  const { app, options } = counted();
  const decodes = countDecodes(t);
  const response = await handleRpc(app, post(fragmented(envelopeOf(70_000), 0)), options());
  const buffers = [...decodes.buffers];

  assert.equal(response.status, 200);
  assert.equal((await response.json()).length, 70_000 - 12);
  // 256, then each block as large as the bytes so far, up to 64 KiB: ten blocks, not 70,000.
  assert.equal(buffers[0], 256);

  for (let index = 1; index < buffers.length; index += 1) {
    assert.ok(buffers[index] >= buffers[index - 1], "blocks don't shrink");
    assert.ok(buffers[index] <= 64 * 1024, "blocks stay within 64 KiB");
  }

  assert.equal(buffers.length, 10);
});

// A Uint8Array subclass whose own `byteLength` isn't its real length.
function misreported(bytes, byteLength) {
  class Misreported extends Uint8Array {
    get byteLength() {
      return byteLength;
    }
  }

  return Misreported.from(bytes);
}

test("the cap counts a chunk's real bytes, not a subclass's byteLength: an overstated one is read", async () => {
  const { app, options } = counted();
  const response = await handleRpc(
    app,
    post(oneChunk(misreported(envelopeBytes(), 1_000_000))),
    options({ maxBodyBytes: 100 }),
  );

  assert.equal(response.status, 200);
  assert.equal(await response.json(), "x");
});

test("the cap counts a chunk's real bytes, not a subclass's byteLength: an understated one is refused", async () => {
  const { app, seen, options } = counted();
  const response = await handleRpc(
    app,
    post(oneChunk(misreported(new TextEncoder().encode(envelopeOf(200)), 1))),
    options({ maxBodyBytes: 100 }),
  );

  assert.equal(response.status, 413);
  assertRefusedBeforeStages(response, seen);
});
