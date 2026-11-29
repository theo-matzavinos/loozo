// What stages, middleware and handlers see of an HTTP RPC's body: `handleRequest` moves it
// into the scope's request and reads it there before any stage (SPEC §HTTP request checks).
import "@angular/compiler";
import assert from "node:assert/strict";
import { test } from "node:test";
import { middleware } from "../dist/server/index.js";
import { handleRpc } from "../dist/server/generated.js";
import { application as bind } from "./fixtures/application.mjs";

const origin = "http://127.0.0.1";
const options = { allowedHosts: ["127.0.0.1"] };

// Turns a string into a number, so a raw input can't pass for the validated one.
const numeric = {
  "~standard": {
    version: 1,
    vendor: "test",
    validate: (value) => {
      if (typeof value !== "string") {
        return { issues: [{ message: "Expected a string" }] };
      }

      return { value: Number(value) };
    },
  },
};

function post(procedure, body) {
  return new Request(`${origin}/_rpc/body/${procedure}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body,
    duplex: "half",
  });
}

function twoChunks() {
  const encoder = new TextEncoder();

  return new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('{"input":'));
      controller.enqueue(encoder.encode('"7"}'));
      controller.close();
    },
  });
}

// Each callback runs `observe` with its name and arguments and pushes what it returns.
function observedApplication(observe, { stageFails = false } = {}) {
  const log = [];

  function record(name, args) {
    log.push({ name, request: args.request, ...observe(name, args) });
  }

  const app = bind("request-body", {
    context: (args) => {
      record("stage", args);

      if (stageFails) {
        args.request.clone();
      }

      return {};
    },
    namespaces: {
      body: {
        use: [
          middleware(async (args) => {
            record("route middleware", args);

            return args.next();
          }),
        ],
        build: ({ query }) => ({
          read: query({
            input: numeric,
            use: [
              middleware(async (args) => {
                record("procedure middleware", args);

                return args.next();
              }),
            ],
            handler: async (args) => {
              record("handler", args);

              return null;
            },
          }),
        }),
      },
    },
  });

  return { app, log };
}

async function call(observe, setup) {
  const { app, log } = observedApplication(observe, setup);
  const reply = await handleRpc(app, post("read", '{"input":"7"}'), options);

  return { log, status: reply.status, body: await reply.json() };
}

function bodyState(_, args) {
  return { bodyUsed: args.request.bodyUsed };
}

function inputState(_, args) {
  return { hasInput: Object.hasOwn(args, "input"), input: args.input };
}

function cloneState(_, args) {
  try {
    args.request.clone();

    return { cloneThrew: null };
  } catch (error) {
    return { cloneThrew: error.constructor.name };
  }
}

test("over HTTP, the stage, both middleware and the handler run once each, in order, and the call answers", async () => {
  const { log, status } = await call(() => ({}));

  assert.deepEqual(
    log.map(({ name }) => name),
    ["stage", "route middleware", "procedure middleware", "handler"],
  );
  assert.equal(status, 200);
});

test("over HTTP, the dispatch reads the incoming request's own streamed body, leaving no unread copy", async () => {
  const { app } = observedApplication(() => ({}));
  const request = post("read", twoChunks());
  const reply = await handleRpc(app, request, options);

  assert.deepEqual(
    { status: reply.status, bodyUsed: request.bodyUsed },
    { status: 200, bodyUsed: true },
  );
});

test("over HTTP, every callback gets the same scope request", async () => {
  const { log } = await call(() => ({}));
  const [first, ...rest] = log;

  for (const entry of rest) {
    assert.equal(entry.request, first.request, entry.name);
  }
});

test("over HTTP, every callback gets the request with its body already read", async () => {
  const { log } = await call(bodyState);

  assert.deepEqual(
    log.map(({ name, bodyUsed }) => [name, bodyUsed]),
    [
      ["stage", true],
      ["route middleware", true],
      ["procedure middleware", true],
      ["handler", true],
    ],
  );
});

test("over HTTP, only procedure middleware and the handler get the validated input", async () => {
  const { log } = await call(inputState);

  assert.deepEqual(
    log.map(({ name, hasInput, input }) => [name, hasInput, input]),
    [
      ["stage", false, undefined],
      ["route middleware", true, undefined],
      ["procedure middleware", true, 7],
      ["handler", true, 7],
    ],
  );
});

test("over HTTP, cloning the request throws TypeError in every callback", async () => {
  const { log, status } = await call(cloneState);

  assert.deepEqual(
    log.map(({ name, cloneThrew }) => [name, cloneThrew]),
    [
      ["stage", "TypeError"],
      ["route middleware", "TypeError"],
      ["procedure middleware", "TypeError"],
      ["handler", "TypeError"],
    ],
  );
  assert.equal(status, 200);
});

test("over HTTP, reading the request's body in a handler rejects with TypeError", async () => {
  const reading = bind("request-body-text", {
    namespaces: {
      body: {
        build: ({ query }) => ({
          read: query({
            input: numeric,
            handler: async ({ request }) => {
              try {
                await request.text();

                return "read";
              } catch (error) {
                return error.constructor.name;
              }
            },
          }),
        }),
      },
    },
  });
  const reply = await handleRpc(reading, post("read", '{"input":"7"}'), options);
  const result = await reply.json();

  assert.deepEqual({ status: reply.status, result }, { status: 200, result: "TypeError" });
});

test("over HTTP, a stage that clones the request fails the call with INTERNAL after it ran", async (t) => {
  t.mock.method(console, "error", () => undefined);

  const { log, status, body } = await call(() => ({}), { stageFails: true });

  assert.deepEqual(
    { trace: log.map(({ name }) => name), status, code: body?.error?.code },
    { trace: ["stage"], status: 500, code: "INTERNAL" },
  );
});

const unusable = [
  {
    name: "read whole",
    prepare: async () => {
      const request = post("read", '{"input":"7"}');

      await request.text();

      return request;
    },
    state: { bodyUsed: true, locked: true },
  },
  {
    name: "read partly, its reader released",
    prepare: async () => {
      const request = post("read", twoChunks());
      const reader = request.body.getReader();

      await reader.read();
      reader.releaseLock();

      return request;
    },
    state: { bodyUsed: true, locked: false },
  },
  {
    name: "locked by a reader that read nothing",
    prepare: async () => {
      const request = post("read", '{"input":"7"}');

      request.body.getReader();

      return request;
    },
    state: { bodyUsed: false, locked: true },
  },
  {
    name: "cancelled before any read",
    prepare: async () => {
      const request = post("read", '{"input":"7"}');

      await request.body.cancel();

      return request;
    },
    state: { bodyUsed: true, locked: false },
  },
];

for (const { name, prepare, state } of unusable) {
  test(`over HTTP, a body ${name} fails scope creation with INTERNAL before any stage`, async (t) => {
    t.mock.method(console, "error", () => undefined);

    const { app, log } = observedApplication(() => ({}));
    const request = await prepare();

    assert.deepEqual({ bodyUsed: request.bodyUsed, locked: request.body.locked }, state);

    const reply = await handleRpc(app, request, options);
    const body = await reply.json();

    assert.deepEqual(
      { status: reply.status, code: body?.error?.code, stages: log.length },
      { status: 500, code: "INTERNAL", stages: 0 },
    );
  });
}
