import "@angular/compiler";
import { Effect, Layer, ManagedRuntime } from "effect";
import { defineRoute as effectRoot } from "@loozo/angular-launch/effect";
import { createEffectExecution } from "@loozo/angular-launch/_effect";
import { bindApplication } from "@loozo/angular-launch/_server";
import { effectMiddleware } from "@loozo/angular-launch/server";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, request as httpRequest } from "node:http";
import { Duplex } from "node:stream";
import { test } from "node:test";
import { WebSocket as NodeWebSocket, WebSocketServer } from "ws";
import { createEnvironmentInjector, PLATFORM_ID, runInInjectionContext } from "@angular/core";
import { HttpClient } from "@angular/common/http";
import { forbidden, middleware, notFound, redirect } from "../dist/server/index.js";
import {
  createRequestScope,
  handleChannelUpgrade,
  handleRpc,
  runProcedure,
} from "../dist/server/generated.js";
import { bound } from "./fixtures/application.mjs";
import { elsewhere } from "./fixtures/destinations.mjs";
import { createUpgradeHandler } from "../dist/node/index.js";
import { injectClient } from "../dist/remote-client.js";
import { REDIRECT_TRANSLATOR } from "../dist/redirect-translation.js";
import { RpcError, RpcNotFound, RpcRedirect } from "../dist/index.js";

let contexts = 0;
let failingContext = false;
const application = {
  id: "launch-channel-test-app",
  context: ({ request }) => {
    contexts += 1;

    if (failingContext) {
      throw new Error("Private context failure");
    }

    return { user: request.headers.get("cookie") };
  },
};

function schema(check, message) {
  return {
    "~standard": {
      version: 1,
      vendor: "test",
      validate: (value) => {
        if (!check(value)) {
          return { issues: [{ message }] };
        }

        return { value };
      },
    },
  };
}

const nullSchema = schema((value) => value === null, "Expected null");
const roomSchema = schema(
  (value) => typeof value === "object" && value !== null && typeof value.room === "string",
  "Expected a room",
);
const textSchema = schema(
  (value) => typeof value === "object" && value !== null && typeof value.text === "string",
  "Expected a text",
);
const anySchema = schema(() => true, "");
const signedIn = middleware(async ({ context, next }) => {
  if (context.user === null) {
    throw forbidden();
  }

  return next();
});

// The server side of a WHATWG WebSocket, driven by the test as the client.
class FakeSocket extends EventTarget {
  readyState = 1;
  bufferedAmount = 0;
  sent = [];
  closedWith;

  send(frame) {
    this.sent.push(frame);
  }

  close(code) {
    if (this.readyState === 3) {
      return;
    }

    this.readyState = 3;
    this.closedWith = code;
    this.dispatchEvent(new Event("close"));
  }

  receive(data) {
    if (typeof data === "string") {
      this.dispatchEvent(new MessageEvent("message", { data }));

      return;
    }

    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(data) }));
  }

  // The client goes away.
  leave() {
    this.readyState = 3;
    this.dispatchEvent(new Event("close"));
  }

  frames() {
    return this.sent.map((frame) => JSON.parse(frame));
  }
}

// A browser socket that opens when the test says, for the client's own queue.
class BrowserSocket extends FakeSocket {
  static created = [];
  readyState = 0;

  constructor() {
    super();
    BrowserSocket.created.push(this);
  }

  open() {
    this.readyState = 1;
    this.dispatchEvent(new Event("open"));
  }
}

function upgradeRequest(
  path,
  input = null,
  {
    cookie = "alice",
    origin = "http://test",
    host = "test",
    method = "GET",
    upgrade = "websocket",
    query,
    signal,
  } = {},
) {
  const headers = { connection: "Upgrade" };

  if (upgrade !== null) {
    headers.upgrade = upgrade;
  }

  if (origin !== null) {
    headers.origin = origin;
  }

  if (cookie !== null) {
    headers.cookie = cookie;
  }

  let search = query;

  if (search === undefined) {
    search = `?input=${encodeURIComponent(JSON.stringify(input))}`;
  }

  return new Request(`http://${host}${path}${search}`, { method, headers, signal });
}

function handle(namespaces, request, options = {}) {
  return handleChannelUpgrade(bound(application, namespaces), request, {
    allowedHosts: ["test"],
    ...options,
  });
}

async function accepted(namespaces, request, options = {}) {
  const upgrade = await handle(namespaces, request, options);

  assert.ok(upgrade !== null && !(upgrade instanceof Response), "Expected an upgrade");

  const socket = new FakeSocket();

  upgrade.accept(socket);

  return { upgrade, socket };
}

async function until(check, what = "the condition") {
  for (let attempt = 0; attempt < 400; attempt += 1) {
    if (check()) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 5));
  }

  assert.fail(`Timed out waiting for ${what}`);
}

function settle() {
  return new Promise((resolve) => setTimeout(resolve, 20));
}

async function logged(run) {
  const entries = [];
  const previous = console.error;

  console.error = (...args) => entries.push(args);

  try {
    await run();
  } finally {
    console.error = previous;
  }

  return entries;
}

const internal = {
  status: 500,
  error: { code: "INTERNAL", message: "Internal server error", data: null },
};
const malformed = {
  status: 400,
  error: { code: "INVALID_INPUT", message: "Invalid RPC input", data: { issues: [] } },
};

test("a channel sends its values, reads validated messages in order, puts the call's cookies on the 101 and ends", async () => {
  const namespaces = {
    chat: {
      use: [
        middleware(async ({ response, next }) => {
          response.setCookie("seen", "1");
          response.headers.set("x-call", "yes");

          return next();
        }),
      ],
      build: ({ channel }) => ({
        talk: channel({
          input: roomSchema,
          message: textSchema,
          handler: async function* ({ context, input, messages, response }) {
            yield { room: input.room, user: context.user };

            try {
              response.setCookie("late", "1");
            } catch (error) {
              yield { cookie: error.message };
            }

            for await (const message of messages) {
              if (message.text === "bye") {
                return;
              }

              yield { echo: message.text };
            }
          },
        }),
      }),
    },
  };
  const { upgrade, socket } = await accepted(
    namespaces,
    upgradeRequest("/_rpc/chat/talk", { room: "a" }),
  );

  assert.equal(upgrade.headers.get("set-cookie"), "seen=1; Path=/; HttpOnly; Secure; SameSite=Lax");
  assert.equal(upgrade.headers.get("x-call"), "yes");
  socket.receive({ message: { text: "one" } });
  socket.receive({ message: { text: "two" } });
  socket.receive({ message: { text: "bye" } });
  await until(() => socket.closedWith !== undefined, "the end");
  assert.deepEqual(socket.frames(), [
    { value: { room: "a", user: "alice" } },
    { value: { cookie: socket.frames()[1].value.cookie } },
    { value: { echo: "one" } },
    { value: { echo: "two" } },
    { end: null },
  ]);
  assert.match(socket.frames()[1].value.cookie, /already sent this call's response/);
  assert.equal(socket.closedWith, 1000);
});

test("pre-context refusals are HTTP responses, in order: host, then shape, then origin", async () => {
  let ran = false;
  const namespaces = {
    chat: {
      build: ({ channel }) => ({
        talk: channel({
          message: anySchema,
          handler: async function* () {
            ran = true;
            yield 1;
          },
        }),
      }),
    },
  };
  const before = contexts;

  assert.equal(await handle(namespaces, upgradeRequest("/page")), null);

  // A foreign host wins over everything else.
  const host = await logged(async () => {
    const response = await handle(
      namespaces,
      upgradeRequest("/_rpc/chat/talk", null, { host: "evil", method: "POST", origin: null }),
    );

    assert.equal(response.status, 400);
    assert.equal(response.headers.get("content-type"), "text/plain");
    assert.equal(await response.text(), "Host not allowed");
  });

  assert.match(String(host[0][0]), /host evil/);

  const shapes = [
    { method: "POST" },
    { upgrade: null },
    { upgrade: "h2c" },
    { query: "" },
    { query: "?input=%7Bbroken" },
    // JSON.parse reads an overflowing number as Infinity, which isn't strict JSON.
    { query: "?input=1e400" },
    { query: `?input=${encodeURIComponent('{"room":[1e400]}')}` },
    { query: "?input=null&extra=1" },
    { query: "?value=null" },
    // A malformed request is refused before its origin is checked.
    { upgrade: null, origin: "http://evil" },
  ];

  for (const shape of shapes) {
    const response = await handle(namespaces, upgradeRequest("/_rpc/chat/talk", null, shape));

    assert.equal(response.status, 400, JSON.stringify(shape));
    assert.deepEqual(await response.json(), {
      error: { code: "INVALID_INPUT", message: "Invalid RPC input", data: { issues: [] } },
    });
  }

  for (const origin of ["http://evil", null]) {
    const log = await logged(async () => {
      const response = await handle(
        namespaces,
        upgradeRequest("/_rpc/chat/talk", null, { origin }),
      );

      assert.equal(response.status, 403);
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      assert.deepEqual(await response.json(), {
        error: { code: "FORBIDDEN", message: "RPC forbidden", data: null },
      });
    });

    assert.match(String(log[0][0]), /cross-origin RPC/);
  }

  assert.equal(contexts, before);
  assert.equal(ran, false);
});

test("a cross-origin upgrade is accepted only when allowedOrigins lists its Origin", async () => {
  const namespaces = {
    chat: {
      build: ({ channel }) => ({
        talk: channel({
          message: anySchema,
          handler: async function* () {
            yield "hello";
          },
        }),
      }),
    },
  };
  const crossOrigin = () =>
    upgradeRequest("/_rpc/chat/talk", null, { origin: "http://public.test" });
  const log = await logged(async () => {
    const unlisted = await handle(namespaces, crossOrigin());
    const otherListed = await handle(namespaces, crossOrigin(), {
      allowedOrigins: ["http://other.test"],
    });

    assert.equal(unlisted.status, 403);
    assert.equal(otherListed.status, 403, "a list without this Origin still refuses it");
  });

  assert.equal(log.length, 2);

  for (const entry of log) {
    assert.match(String(entry[0]), /cross-origin RPC/);
  }

  const { socket } = await accepted(namespaces, crossOrigin(), {
    allowedOrigins: ["http://public.test"],
  });

  await until(() => socket.closedWith !== undefined, "the end");
  assert.deepEqual(socket.frames(), [{ value: "hello" }, { end: null }]);
});

test("RPC_NOT_FOUND for a non-channel over handleUpgrade and a channel over handleRequest; FORBIDDEN while rendering", async () => {
  let ran = false;
  const namespaces = {
    chat: {
      use: [
        middleware(async ({ next }) => {
          ran = true;

          return next();
        }),
      ],
      build: ({ query, channel }) => ({
        read: query({ handler: () => 1 }),
        talk: channel({
          message: anySchema,
          handler: async function* () {
            yield 1;
          },
        }),
      }),
    },
  };
  const notFoundFrame = {
    status: 404,
    error: { code: "RPC_NOT_FOUND", message: "RPC not found", data: null },
  };

  for (const path of ["/_rpc/chat/read", "/_rpc/chat/missing", "/_rpc/other/talk"]) {
    const { socket } = await accepted(namespaces, upgradeRequest(path));

    assert.deepEqual(socket.frames(), [notFoundFrame], path);
    assert.equal(socket.closedWith, 1000);
  }

  const overHttp = await handleRpc(
    bound(application, namespaces),
    new Request("http://test/_rpc/chat/talk", {
      method: "POST",
      headers: { origin: "http://test", "content-type": "application/json" },
      body: JSON.stringify({ input: null }),
    }),
    { allowedHosts: ["test"] },
  );

  assert.equal(overHttp.status, 404);
  assert.deepEqual((await overHttp.json()).error.code, "RPC_NOT_FOUND");

  const page = new Request("http://test/chat", { headers: { cookie: "alice" } });
  const scope = createRequestScope(application, page);
  const rendering = await runProcedure(
    "/_rpc/chat/talk",
    { input: null },
    scope,
    bound(application, namespaces),
    scope.request,
    "rendering",
  );

  assert.deepEqual(rendering, {
    status: 403,
    body: { error: { code: "FORBIDDEN", message: "RPC forbidden", data: null } },
  });
  assert.equal(ran, false);
});

test("failures before the handler returns are frames on the accepted socket, with the call's cookies", async () => {
  const namespaces = {
    chat: {
      use: [
        middleware(async ({ response, next }) => {
          response.setCookie("tried", "1");

          return next();
        }),
        signedIn,
      ],
      build: ({ channel }) => ({
        talk: channel({
          input: roomSchema,
          message: anySchema,
          errors: { GONE: { status: 410, message: "Gone", data: nullSchema } },
          handler: async function* ({ input, errors }) {
            yield "first";

            if (input.room === "gone") {
              throw errors.GONE(null);
            }

            if (input.room === "moved") {
              throw redirect(elsewhere, {});
            }

            if (input.room === "missing") {
              throw notFound();
            }
          },
        }),
      }),
    },
  };

  const refused = await accepted(
    namespaces,
    upgradeRequest("/_rpc/chat/talk", { room: "a" }, { cookie: null }),
  );

  assert.equal(
    refused.upgrade.headers.get("set-cookie"),
    "tried=1; Path=/; HttpOnly; Secure; SameSite=Lax",
  );
  assert.deepEqual(refused.socket.frames(), [
    { status: 403, error: { code: "FORBIDDEN", message: "RPC forbidden", data: null } },
  ]);
  assert.equal(refused.socket.closedWith, 1000);

  const invalid = await accepted(namespaces, upgradeRequest("/_rpc/chat/talk", { room: 1 }));

  assert.deepEqual(invalid.socket.frames(), [
    {
      status: 400,
      error: {
        code: "INVALID_INPUT",
        message: "Invalid RPC input",
        data: { issues: [{ path: [], message: "Expected a room" }] },
      },
    },
  ]);

  const cases = [
    ["gone", { status: 410, error: { code: "GONE", message: "Gone", data: null } }],
    ["moved", { status: 303, redirect: { to: "/elsewhere" } }],
    ["missing", { status: 404, notFound: null }],
  ];

  for (const [room, frame] of cases) {
    const { socket } = await accepted(namespaces, upgradeRequest("/_rpc/chat/talk", { room }));

    await until(() => socket.closedWith !== undefined, room);
    assert.deepEqual(socket.frames(), [{ value: "first" }, frame]);
  }

  failingContext = true;

  try {
    let socket;
    const log = await logged(async () => {
      ({ socket } = await accepted(namespaces, upgradeRequest("/_rpc/chat/talk", { room: "a" })));
    });

    assert.deepEqual(socket.frames(), [internal]);
    assert.match(String(log[0][1]), /Private context failure/);
  } finally {
    failingContext = false;
  }
});

test("a message that fails validation, and every protocol violation, end the call with INVALID_INPUT", async () => {
  const seen = [];
  const namespaces = {
    chat: {
      build: ({ channel }) => ({
        talk: channel({
          message: textSchema,
          handler: async function* ({ messages, signal }) {
            signal.addEventListener("abort", () => seen.push("aborted"));
            yield "ready";

            try {
              for await (const message of messages) {
                yield message.text;
              }
            } catch (error) {
              seen.push(error.name);

              throw error;
            }
          },
        }),
        // A handler that swallows the refusal still ends with INVALID_INPUT.
        swallow: channel({
          message: textSchema,
          handler: async function* ({ messages }) {
            try {
              for await (const message of messages) {
                yield message.text;
              }
            } catch {
              yield "swallowed";
              await new Promise((resolve) => setTimeout(resolve, 10));
            }
          },
        }),
      }),
    },
  };

  const invalid = await accepted(namespaces, upgradeRequest("/_rpc/chat/talk"));

  invalid.socket.receive({ message: { text: "ok" } });
  invalid.socket.receive({ message: { text: 1 } });
  await until(() => invalid.socket.closedWith !== undefined, "the refusal");
  assert.deepEqual(invalid.socket.frames(), [
    { value: "ready" },
    { value: "ok" },
    {
      status: 400,
      error: {
        code: "INVALID_INPUT",
        message: "Invalid RPC input",
        data: { issues: [{ path: [], message: "Expected a text" }] },
      },
    },
  ]);
  assert.deepEqual(seen, ["aborted", "MessageRefused"]);

  const swallowed = await accepted(namespaces, upgradeRequest("/_rpc/chat/swallow"));

  swallowed.socket.receive({ message: {} });
  await until(() => swallowed.socket.closedWith !== undefined, "the swallowed refusal");
  assert.deepEqual(swallowed.socket.frames().at(-1).error.data.issues, [
    { path: [], message: "Expected a text" },
  ]);

  const violations = [
    Buffer.from("binary"),
    "not json",
    '{"message":1e400}',
    '{"message":{"text":[-1e400]}}',
    "[1]",
    "null",
    { other: 1 },
    { message: 1, ready: 1 },
    // One value is outstanding, so granting two is too many.
    { ready: 2 },
    { ready: 0 },
    { ready: 1.5 },
  ];

  for (const violation of violations) {
    seen.length = 0;

    const { socket } = await accepted(namespaces, upgradeRequest("/_rpc/chat/talk"));

    await until(() => socket.sent.length === 1, "the first value");

    if (Buffer.isBuffer(violation)) {
      socket.dispatchEvent(new MessageEvent("message", { data: violation }));
    } else {
      socket.receive(violation);
    }

    await until(() => socket.closedWith !== undefined, JSON.stringify(violation));
    assert.deepEqual(socket.frames(), [{ value: "ready" }, malformed], String(violation));
    assert.ok(seen.includes("aborted"), String(violation));
  }
});

test("credit windows: the server holds at most 32 unread messages and grants 16 at a time", async () => {
  const gate = Promise.withResolvers();
  const read = [];
  const namespaces = {
    chat: {
      build: ({ channel }) => ({
        talk: channel({
          message: anySchema,
          handler: async function* ({ messages }) {
            yield "ready";
            await gate.promise;

            for await (const message of messages) {
              read.push(message);
            }
          },
        }),
      }),
    },
  };

  const { socket } = await accepted(namespaces, upgradeRequest("/_rpc/chat/talk"));

  for (let index = 0; index < 32; index += 1) {
    socket.receive({ message: index });
  }

  await settle();
  assert.equal(socket.closedWith, undefined);
  assert.deepEqual(socket.frames(), [{ value: "ready" }]);

  gate.resolve();
  await until(() => read.length === 32, "the reads");
  // Two grants of 16 as the handler read the window.
  assert.deepEqual(socket.frames(), [{ value: "ready" }, { ready: 16 }, { ready: 16 }]);

  for (let index = 32; index < 64; index += 1) {
    socket.receive({ message: index });
  }

  await until(() => read.length === 64, "the second window");
  assert.equal(socket.closedWith, undefined);

  // One message beyond the credit breaks the protocol.
  const over = await accepted(namespaces, upgradeRequest("/_rpc/chat/talk"));

  for (let index = 0; index < 33; index += 1) {
    over.socket.receive({ message: index });
  }

  await until(() => over.socket.closedWith !== undefined, "the over-credit refusal");
  assert.deepEqual(over.socket.frames().at(-1), malformed);
});

test("credit windows: a message grant waits while the socket buffers 1 MiB, then grants every read at once", async () => {
  const read = [];
  const namespaces = {
    chat: {
      build: ({ channel }) => ({
        // Reads messages and never yields, so only grants go out.
        listen: channel({
          message: anySchema,
          handler: async function* ({ messages }) {
            for await (const message of messages) {
              read.push(message);
            }
          },
        }),
      }),
    },
  };
  const { socket } = await accepted(namespaces, upgradeRequest("/_rpc/chat/listen"));

  try {
    // Once the handler waits for messages, the caller stops reading: its unsent frames reach
    // the mark.
    await settle();
    socket.bufferedAmount = 1024 * 1024;

    for (let index = 0; index < 32; index += 1) {
      socket.receive({ message: index });
    }

    await until(() => read.length === 32, "the reads");
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.deepEqual(socket.sent, []);

    socket.bufferedAmount = 0;
    await until(() => socket.sent.length === 1, "the held grant");
    assert.deepEqual(socket.frames(), [{ ready: 32 }]);

    // Under the mark, grants go out as the handler reads again.
    for (let index = 32; index < 64; index += 1) {
      socket.receive({ message: index });
    }

    await until(() => read.length === 64, "the second window");
    assert.deepEqual(socket.frames(), [{ ready: 32 }, { ready: 16 }, { ready: 16 }]);
    assert.equal(socket.closedWith, undefined);
  } finally {
    // A failed assertion leaves the channel open; its held grant would keep polling.
    if (socket.readyState !== 3) {
      socket.leave();
    }
  }

  // A caller that keeps sending without reading its grants runs out of credit and is refused,
  // even once the handler read its whole window: a held grant restores no credit.
  const { socket: blindSocket } = await accepted(namespaces, upgradeRequest("/_rpc/chat/listen"));

  try {
    await settle();
    blindSocket.bufferedAmount = 1024 * 1024;

    for (let index = 0; index < 32; index += 1) {
      blindSocket.receive({ message: index });
    }

    await until(() => read.length === 96, "the blind sender's reads");
    // Past several checks of the buffer, which stays at the mark.
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.deepEqual(blindSocket.sent, []);
    blindSocket.receive({ message: 32 });
    await until(() => blindSocket.closedWith !== undefined, "the over-credit refusal");
    assert.deepEqual(blindSocket.frames(), [malformed]);
  } finally {
    // A failed assertion leaves the channel open; its held grant would keep polling.
    if (blindSocket.readyState !== 3) {
      blindSocket.leave();
    }
  }
});

test("credit windows: the server sends at most 256 unread values and pauses at the buffered mark", async () => {
  let pulled = 0;
  const namespaces = {
    chat: {
      build: ({ channel }) => ({
        flood: channel({
          message: anySchema,
          handler: async function* () {
            while (true) {
              pulled += 1;
              yield pulled;
            }
          },
        }),
        three: channel({
          message: anySchema,
          handler: async function* () {
            yield 1;
            yield 2;
            yield 3;
          },
        }),
      }),
    },
  };

  const flood = await accepted(namespaces, upgradeRequest("/_rpc/chat/flood"));

  await until(() => flood.socket.sent.length === 256, "the window");
  await settle();
  // The generator stays suspended at its 256th yield: the next value isn't even computed.
  assert.equal(flood.socket.sent.length, 256);
  assert.equal(pulled, 256);

  flood.socket.receive({ ready: 128 });
  await until(() => flood.socket.sent.length === 384, "the grant");
  await settle();
  assert.equal(pulled, 384);

  // Granting more than is outstanding breaks the protocol.
  flood.socket.receive({ ready: 257 });
  await until(() => flood.socket.closedWith !== undefined, "the over-grant refusal");
  assert.deepEqual(flood.socket.frames().at(-1), malformed);

  // A full socket buffer pauses pulling until it drains.
  const upgrade = await handle(namespaces, upgradeRequest("/_rpc/chat/three"));
  const socket = new FakeSocket();

  socket.bufferedAmount = 2 * 1024 * 1024;
  upgrade.accept(socket);
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.deepEqual(socket.sent, []);
  socket.bufferedAmount = 0;
  await until(() => socket.closedWith !== undefined, "the drained buffer");
  assert.deepEqual(socket.frames(), [{ value: 1 }, { value: 2 }, { value: 3 }, { end: null }]);
});

test("closing ends messages and aborts the signal; a handler waiting for credit returns at once", async () => {
  const seen = [];
  const namespaces = {
    chat: {
      use: [
        middleware(async ({ next }) => {
          const result = await next();

          seen.push("next resolved");

          return result;
        }),
      ],
      build: ({ channel }) => ({
        listen: channel({
          message: anySchema,
          handler: async function* ({ messages, signal }) {
            signal.addEventListener("abort", () => seen.push("aborted"));
            yield "ready";

            for await (const message of messages) {
              seen.push(`read ${message}`);
            }

            seen.push("messages ended");
          },
        }),
        flood: channel({
          message: anySchema,
          handler: async function* () {
            try {
              for (let index = 0; ; index += 1) {
                yield index;
              }
            } finally {
              seen.push("returned");
            }
          },
        }),
      }),
    },
  };

  const listening = await accepted(namespaces, upgradeRequest("/_rpc/chat/listen"));

  await until(() => listening.socket.sent.length === 1, "the first value");
  listening.socket.receive({ message: 1 });
  listening.socket.leave();
  await until(() => seen.includes("next resolved"), "the handler to return");
  assert.deepEqual(seen, ["aborted", "read 1", "messages ended", "next resolved"]);
  assert.deepEqual(listening.socket.frames(), [{ value: "ready" }]);

  seen.length = 0;

  const flooding = await accepted(namespaces, upgradeRequest("/_rpc/chat/flood"));

  await until(() => flooding.socket.sent.length === 256, "the window");
  flooding.socket.leave();
  await until(() => seen.includes("next resolved"), "the return");
  assert.deepEqual(seen, ["returned", "next resolved"]);
  assert.equal(flooding.socket.sent.length, 256);
});

test("closing after the handler ended, while middleware still settles, aborts the call's signal", async () => {
  const seen = [];
  const namespaces = {
    chat: {
      use: [
        middleware(async ({ next, signal }) => {
          const result = await next();

          seen.push("handler done");
          // Abort-aware cleanup: only cancellation settles it.
          await new Promise((resolve) => signal.addEventListener("abort", resolve));
          seen.push("cleanup cancelled");

          return result;
        }),
      ],
      build: ({ channel }) => ({
        once: channel({
          message: anySchema,
          handler: async function* () {
            yield "only";
          },
        }),
      }),
    },
  };

  const call = await accepted(namespaces, upgradeRequest("/_rpc/chat/once"));

  await until(() => seen.includes("handler done"), "the handler to end");
  call.socket.leave();
  await until(() => seen.includes("cleanup cancelled"), "the middleware's signal to abort");
  await settle();
  assert.deepEqual(call.socket.frames(), [{ value: "only" }]);
});

test("after accept, the request aborting leaves the call's signals live; the socket closing aborts them", async () => {
  const calls = [];
  const description = {
    id: "launch-channel-accepted-signal-test-app",
    context: ({ request, signal }) => {
      const call = { stage: signal, stageRequest: request.signal };

      calls.push(call);

      return { call };
    },
  };
  const namespaces = {
    chat: {
      build: ({ channel }) => ({
        echo: channel({
          message: anySchema,
          handler: async function* ({ context, messages, request, signal }) {
            context.call.handler = signal;
            context.call.request = request.signal;
            yield "ready";

            for await (const message of messages) {
              yield message;
            }
          },
        }),
      }),
    },
  };
  const signals = (call) => ({
    stage: call.stage.aborted,
    stageRequest: call.stageRequest.aborted,
    handler: call.handler.aborted,
    request: call.request.aborted,
  });
  const live = { stage: false, stageRequest: false, handler: false, request: false };
  const aborted = { stage: true, stageRequest: true, handler: true, request: true };

  // Some hosts abort the request once the 101 goes out; others hand the socket over before.
  for (const state of ["open", "connecting"]) {
    const departure = new AbortController();
    const upgrade = await handleChannelUpgrade(
      bound(description, namespaces),
      upgradeRequest("/_rpc/chat/echo", null, { signal: departure.signal }),
      { allowedHosts: ["test"] },
    );

    assert.ok(upgrade !== null && !(upgrade instanceof Response), state);

    const socket = new FakeSocket();

    if (state === "connecting") {
      socket.readyState = 0;
      upgrade.accept(socket);
      departure.abort();
      socket.readyState = 1;
      socket.dispatchEvent(new Event("open"));
    } else {
      upgrade.accept(socket);
      departure.abort();
    }

    await until(() => socket.sent.length === 1, `the first value (${state})`);

    const call = calls.at(-1);

    assert.deepEqual(signals(call), live, state);
    socket.receive({ message: "hi" });
    await until(() => socket.sent.length === 2, `the echo (${state})`);
    assert.deepEqual(socket.frames(), [{ value: "ready" }, { value: "hi" }], state);
    assert.deepEqual(signals(call), live, state);
    assert.equal(socket.closedWith, undefined, state);

    socket.leave();
    await until(() => call.handler.aborted, `the handler's signal (${state})`);
    assert.deepEqual(signals(call), aborted, state);
  }
});

test("a socket that closes before it opens never asks the handler for a value", async () => {
  let asked = 0;
  let returned = 0;
  const namespaces = {
    chat: {
      build: ({ channel }) => ({
        values: channel({
          message: anySchema,
          handler: () => ({
            [Symbol.asyncIterator]: () => ({
              next: async () => {
                asked += 1;

                return { value: asked, done: false };
              },
              return: async () => {
                returned += 1;

                return { value: undefined, done: true };
              },
            }),
          }),
        }),
      }),
    },
  };
  const upgrade = await handle(namespaces, upgradeRequest("/_rpc/chat/values"));
  const socket = new BrowserSocket();

  upgrade.accept(socket);
  socket.leave();
  // A host may still deliver the open event it had queued.
  socket.dispatchEvent(new Event("open"));
  await until(() => returned === 1, "the iterator's return");
  assert.equal(asked, 0);
  assert.deepEqual(socket.sent, []);
});

test("a client that leaves before accept: the handler doesn't run and next() resolves", async () => {
  const seen = [];
  let gate;
  const delay = middleware(async ({ next }) => {
    await gate.promise;

    const result = await next();

    seen.push("next resolved");

    return result;
  });
  const slowRoom = {
    "~standard": {
      version: 1,
      vendor: "test",
      validate: async (value) => {
        await gate.promise;

        return { value };
      },
    },
  };
  const namespaces = {
    chat: {
      use: [delay],
      build: ({ channel }) => ({
        talk: channel({
          message: anySchema,
          handler: async function* () {
            seen.push("handler ran");
            yield 1;
          },
        }),
        // An ordinary function returning an iterable runs its setup when called.
        plain: channel({
          message: anySchema,
          handler: () => {
            seen.push("handler ran");

            return (async function* () {
              yield 1;
            })();
          },
        }),
      }),
    },
    slow: {
      build: ({ channel }) => ({
        plain: channel({
          input: slowRoom,
          message: anySchema,
          handler: () => {
            seen.push("handler ran");

            return (async function* () {
              yield 1;
            })();
          },
        }),
      }),
    },
  };

  for (const [path, expected] of [
    ["/_rpc/chat/talk", ["next resolved"]],
    ["/_rpc/chat/plain", ["next resolved"]],
    // Left while its input was being validated.
    ["/_rpc/slow/plain", []],
  ]) {
    seen.length = 0;
    gate = Promise.withResolvers();

    const client = new AbortController();
    const pending = handle(namespaces, upgradeRequest(path, null, { signal: client.signal }));

    await settle();
    client.abort();
    gate.resolve();

    const upgrade = await pending;

    await settle();
    assert.deepEqual(seen, expected, path);

    // A host that accepts anyway gets a closed socket and no frames.
    const socket = new FakeSocket();

    upgrade.accept(socket);
    assert.equal(socket.closedWith, 1000, path);
    assert.deepEqual(socket.sent, [], path);
  }

  // A request that already left when the call began: the same, with nothing left pending.
  const rejections = [];
  const rejected = (reason) => rejections.push(reason);

  process.on("unhandledRejection", rejected);

  try {
    for (const [path, expected] of [
      ["/_rpc/chat/talk", ["next resolved"]],
      ["/_rpc/chat/plain", ["next resolved"]],
      ["/_rpc/slow/plain", []],
    ]) {
      seen.length = 0;
      gate = Promise.withResolvers();
      gate.resolve();

      const upgrade = await handle(
        namespaces,
        upgradeRequest(path, null, { signal: AbortSignal.abort() }),
      );

      await settle();
      assert.deepEqual(seen, expected, path);

      const socket = new FakeSocket();

      upgrade.accept(socket);
      await settle();
      assert.equal(socket.closedWith, 1000, path);
      assert.deepEqual(socket.sent, [], path);
      assert.deepEqual(rejections, [], path);
    }
  } finally {
    process.off("unhandledRejection", rejected);
  }
});

test("a yielded value that isn't strict JSON fails the call with INTERNAL, whatever returning its iterator does", async () => {
  const seen = [];

  // Yields NaN, a number that isn't strict JSON; `cleanup` is its iterator's return().
  function nanValues(cleanup) {
    return {
      [Symbol.asyncIterator]() {
        return {
          next: async () => ({ done: false, value: Number.NaN }),
          return: cleanup,
        };
      },
    };
  }

  const namespaces = {
    chat: {
      use: [
        middleware(async ({ next }) => {
          try {
            return await next();
          } finally {
            seen.push("next settled");
          }
        }),
      ],
      build: ({ channel }) => ({
        generator: channel({
          message: anySchema,
          handler: async function* () {
            try {
              yield Number.NaN;
            } finally {
              seen.push("returned");
            }
          },
        }),
        throws: channel({
          message: anySchema,
          handler: () =>
            nanValues(() => {
              seen.push("returned");

              throw new Error("cleanup failed");
            }),
        }),
        rejects: channel({
          message: anySchema,
          handler: () =>
            nanValues(async () => {
              seen.push("returned");

              throw new Error("cleanup failed");
            }),
        }),
      }),
    },
  };
  const rejections = [];
  const rejected = (reason) => rejections.push(reason);

  process.on("unhandledRejection", rejected);

  try {
    for (const name of ["generator", "throws", "rejects"]) {
      seen.length = 0;

      await logged(async () => {
        const { socket } = await accepted(namespaces, upgradeRequest(`/_rpc/chat/${name}`));

        await until(() => socket.closedWith !== undefined, `the ${name} failure`);
        assert.equal(socket.closedWith, 1000, name);
        assert.deepEqual(socket.frames(), [internal], name);
      });

      await settle();
      assert.deepEqual(seen, ["returned", "next settled"], name);
      assert.deepEqual(rejections, [], name);
    }
  } finally {
    process.off("unhandledRejection", rejected);
  }
});

// A real Node server with the upgrade handler, and Node's WebSocket standing in for the
// browser's: it resolves the client's relative URL against the server and sends what a
// browser sends by itself. With `stall`, the server never reads what its clients send.
async function serve(
  namespaces,
  { maxPayload, origin, description = application, stall = false } = {},
) {
  const server = createServer(async (incoming, outgoing) => {
    const chunks = [];

    for await (const chunk of incoming) {
      chunks.push(chunk);
    }

    const response = await handleRpc(
      bound(description, namespaces),
      new Request(`http://${incoming.headers.host}${incoming.url}`, {
        method: incoming.method,
        headers: incoming.headers,
        body: Buffer.concat(chunks),
      }),
      { allowedHosts: ["127.0.0.1"] },
    );

    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  });
  const upgrades = [];
  const stalled = [];
  const listener = createUpgradeHandler(
    (request) =>
      handleChannelUpgrade(bound(description, namespaces), request, {
        allowedHosts: ["127.0.0.1"],
      }),
    { maxPayload },
  );

  server.on("upgrade", (incoming, socket, head) => {
    upgrades.push(incoming.url);

    // Paused before ws takes it: ws resumes a socket only once its receiver drains data.
    if (stall) {
      socket.pause();
      stalled.push(socket);
    }

    listener(incoming, socket, head);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  const base = `http://127.0.0.1:${server.address().port}`;
  const RealWebSocket = globalThis.WebSocket;
  const clients = [];
  let sockets = 0;

  globalThis.WebSocket = class extends RealWebSocket {
    constructor(url) {
      sockets += 1;
      super(new URL(url, base.replace("http", "ws")), {
        headers: { origin: origin ?? base, cookie: "alice" },
      });
      clients.push(this);
    }
  };

  return {
    base,
    upgrades,
    clients,
    get sockets() {
      return sockets;
    },
    close() {
      globalThis.WebSocket = RealWebSocket;

      // A paused socket never reads the client's close: drop it so the client's close completes.
      for (const socket of stalled) {
        socket.destroy();
      }

      server.closeAllConnections();
      server.close();
    },
  };
}

function rawUpgrade(base, path, headers = {}) {
  return new Promise((resolve, reject) => {
    const sent = httpRequest(`${base}${path}`, {
      headers: {
        connection: "Upgrade",
        upgrade: "websocket",
        "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
        "sec-websocket-version": "13",
        origin: base,
        ...headers,
      },
    });

    sent.on("upgrade", (response, socket) => {
      socket.destroy();
      resolve({ status: response.statusCode, headers: response.headers });
    });
    sent.on("response", async (response) => {
      let body = "";

      for await (const chunk of response) {
        body += chunk;
      }

      resolve({ status: response.statusCode, headers: response.headers, body });
    });
    sent.on("error", reject);
    sent.end();
  });
}

test("the Node upgrade handler writes refusals as HTTP, puts cookies on the 101 and leaves other paths alone", async () => {
  const namespaces = {
    chat: {
      use: [
        middleware(async ({ response, next }) => {
          response.setCookie("seen", "1");

          return next();
        }),
      ],
      build: ({ channel }) => ({
        talk: channel({
          message: anySchema,
          handler: async function* () {
            yield 1;
          },
        }),
      }),
    },
  };
  const server = await serve(namespaces);

  try {
    const query = `?input=${encodeURIComponent("null")}`;
    const accepted = await rawUpgrade(server.base, `/_rpc/chat/talk${query}`);

    assert.equal(accepted.status, 101);
    assert.deepEqual(accepted.headers["set-cookie"], [
      "seen=1; Path=/; HttpOnly; Secure; SameSite=Lax",
    ]);

    let refused;

    await logged(async () => {
      refused = await rawUpgrade(server.base, `/_rpc/chat/talk${query}`, {
        origin: "http://evil",
      });
    });

    assert.equal(refused.status, 403);
    assert.equal(refused.headers["content-type"], "application/json");
    assert.equal(refused.headers.connection, "close");
    assert.deepEqual(JSON.parse(refused.body), {
      error: { code: "FORBIDDEN", message: "RPC forbidden", data: null },
    });

    const malformed = await rawUpgrade(server.base, "/_rpc/chat/talk");

    assert.equal(malformed.status, 400);
    assert.equal(JSON.parse(malformed.body).error.code, "INVALID_INPUT");
  } finally {
    server.close();
  }
});

test("a refused socket that resets while it closes doesn't take the process down", async () => {
  const listener = createUpgradeHandler(
    async () => new Response("no", { status: 403, headers: { "content-type": "text/plain" } }),
  );
  const written = [];
  // The raw socket of an upgrade request: the refusal is written, the client hasn't closed.
  const socket = new Duplex({
    read() {},
    write(chunk, encoding, callback) {
      written.push(chunk);
      callback();
    },
  });
  const finished = once(socket, "finish");

  listener(
    {
      headers: { host: "test", connection: "Upgrade", upgrade: "websocket" },
      url: "/_rpc/chat/talk?input=null",
      method: "GET",
      socket: {},
    },
    socket,
    Buffer.alloc(0),
  );
  await finished;
  assert.match(Buffer.concat(written).toString("latin1"), /^HTTP\/1\.1 403 Forbidden\r\n/);

  // An unhandled error event would throw here.
  socket.emit("error", Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" }));

  const closed = once(socket, "close");

  socket.resume();
  socket.push(null);
  await closed;
  assert.equal(socket.listenerCount("error"), 0);
});

test("a socket left before accept that fails while it's destroyed doesn't take the process down", async () => {
  const gate = Promise.withResolvers();
  let accepts = 0;
  let requestSignal;
  const listener = createUpgradeHandler(async (request) => {
    requestSignal = request.signal;
    await gate.promise;

    return {
      headers: new Headers(),
      accept() {
        accepts += 1;
      },
    };
  });
  // The raw socket of an upgrade request whose shutdown fails, as after a reset.
  const socket = new Duplex({
    read() {},
    write(chunk, encoding, callback) {
      callback();
    },
    destroy(error, callback) {
      callback(Object.assign(new Error("write EPIPE"), { code: "EPIPE" }));
    },
  });

  listener(
    {
      headers: { host: "test", connection: "Upgrade", upgrade: "websocket" },
      url: "/_rpc/chat/talk?input=null",
      method: "GET",
      socket: {},
    },
    socket,
    Buffer.alloc(0),
  );

  // The client leaves (FIN) while the pipeline is still waiting.
  const ended = once(socket, "end");

  socket.resume();
  socket.push(null);
  await ended;
  assert.equal(requestSignal.aborted, true);

  // The pipeline still answers with an upgrade; the socket is destroyed instead, and its
  // failed shutdown emits an error that would throw if nothing listened. (events.once would
  // listen for that error itself.)
  const closed = new Promise((resolve) => socket.once("close", resolve));

  gate.resolve();
  await closed;
  assert.equal(accepts, 0);
  assert.equal(socket.listenerCount("error"), 0);
});

test("a channel's stages and requests see the call's signal: the request's until accept, then the socket's", async () => {
  const calls = [];
  let gate;
  const description = {
    id: "launch-channel-signal-test-app",
    context: async ({ request, signal }) => {
      const call = { stage: signal, stageRequest: request.signal };

      calls.push(call);
      await gate?.promise;

      return { call };
    },
  };
  const namespaces = {
    chat: {
      build: ({ channel }) => ({
        talk: channel({
          message: anySchema,
          handler: async function* ({ context, messages, request, signal }) {
            context.call.handler = signal;
            context.call.request = request.signal;
            yield "ready";

            for await (const message of messages) {
              yield message;
            }
          },
        }),
      }),
    },
  };
  const server = await serve(namespaces, { description });
  const url = `${server.base.replace("http", "ws")}/_rpc/chat/talk?input=null`;

  try {
    for (const [how, leave] of [
      ["closes", (client) => client.close(1000)],
      ["disconnects", (client) => client.terminate()],
    ]) {
      const client = new NodeWebSocket(url, { origin: server.base });

      await once(client, "message");

      const call = calls.at(-1);

      assert.equal(call.stage.aborted, false, how);
      leave(client);
      await until(() => call.handler.aborted, `the handler's signal when the client ${how}`);
      assert.equal(call.stage.aborted, true, how);
      assert.equal(call.stageRequest.aborted, true, how);
      assert.equal(call.request.aborted, true, how);
    }

    // The client leaves while the stage still runs: the socket is never accepted.
    gate = Promise.withResolvers();

    const early = new NodeWebSocket(url, { origin: server.base });

    early.on("error", () => undefined);
    await until(() => calls.length === 3, "the third call's stage");
    early.terminate();
    await until(() => calls[2].stage.aborted, "the stage's signal before accept");
    assert.equal(calls[2].stageRequest.aborted, true);
    gate.resolve();
  } finally {
    server.close();
  }
});

// A real Node server and a raw `ws` caller on one echo channel. `ping(count, payload)` sends
// pings and waits until the server saw them; `fill()` stops reading and pings until the server
// socket buffers 1 MiB.
async function pingingCaller() {
  const namespaces = {
    chat: {
      build: ({ channel }) => ({
        listen: channel({
          message: anySchema,
          handler: async function* ({ messages }) {
            for await (const message of messages) {
              yield message;
            }
          },
        }),
      }),
    },
  };
  const accepted = Promise.withResolvers();
  const listener = createUpgradeHandler(async (request) => {
    const upgrade = await handleChannelUpgrade(bound(application, namespaces), request, {
      allowedHosts: ["127.0.0.1"],
    });

    return {
      headers: upgrade.headers,
      accept(socket) {
        accepted.resolve(socket);
        upgrade.accept(socket);
      },
    };
  });
  const server = createServer();

  server.on("upgrade", listener);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  const base = `http://127.0.0.1:${server.address().port}`;
  const client = new NodeWebSocket(`${base.replace("http", "ws")}/_rpc/chat/listen?input=null`, {
    origin: base,
  });
  let socket;
  let pings = 0;

  // Waits for the server's socket and the server to close, so no handle outlives the test.
  async function close() {
    const closed = [new Promise((resolve) => server.close(resolve))];

    if (socket !== undefined && socket.readyState !== socket.CLOSED) {
      closed.push(once(socket, "close"));
    }

    client.terminate();
    socket?.terminate();
    await Promise.all(closed);
  }

  try {
    await once(client, "open");
    socket = await accepted.promise;
  } catch (error) {
    await close();
    throw error;
  }

  socket.on("ping", () => {
    pings += 1;
  });

  async function ping(count, payload = Buffer.alloc(125)) {
    const target = pings + count;

    for (let index = 0; index < count; index += 1) {
      client.ping(payload);
    }

    await until(() => pings === target, `${count} pings`);
  }

  // The caller stops reading: the server's answers fill the kernel's buffers, then the socket's.
  async function fill() {
    client.pause();

    for (let sent = 0; socket.bufferedAmount < pingMark; sent += 1) {
      assert.ok(sent < 1000, "the socket's buffer never reached the mark");
      await ping(1000);
    }
  }

  return { client, socket, ping, fill, close };
}

const pingMark = 1024 * 1024;

test("the Node listener answers a caller's pings only while the socket buffers less than 1 MiB", async () => {
  const { client, socket, ping, fill, close } = await pingingCaller();

  try {
    // A caller that reads gets its pong.
    const pong = once(client, "pong");

    client.ping("hello");
    assert.equal(String((await pong)[0]), "hello");

    await fill();

    // About 2 MiB more pings add no more than one answer.
    await ping(16_000);
    assert.ok(socket.bufferedAmount < pingMark + 256, `buffered ${socket.bufferedAmount}`);
    assert.equal(socket.readyState, socket.OPEN);
  } finally {
    await close();
  }
});

test("the Node listener answers the latest ping sent over 1 MiB once the caller reads", async () => {
  const { client, socket, ping, fill, close } = await pingingCaller();
  const late = [];

  client.on("pong", (data) => {
    if (String(data).startsWith("late")) {
      late.push(String(data));
    }
  });

  try {
    await fill();

    for (let index = 0; index < 10; index += 1) {
      await ping(1, `late ${index}`);
    }

    assert.ok(socket.bufferedAmount >= pingMark, `buffered ${socket.bufferedAmount}`);
    client.resume();
    await until(() => late.length > 0, "the latest ping's pong");
    // Several more 50 ms checks: no other answer follows.
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.deepEqual(late, ["late 9"]);
    assert.ok(socket.bufferedAmount < pingMark, `buffered ${socket.bufferedAmount}`);

    // Under the mark again, a ping is answered at once.
    const pong = once(client, "pong");

    client.ping("hello");
    assert.equal(String((await pong)[0]), "hello");
  } finally {
    await close();
  }
});

test("the Node listener stops waiting to answer a ping when the socket closes", async () => {
  function timers() {
    let count = 0;

    for (const resource of process.getActiveResourcesInfo()) {
      if (resource === "Timeout") {
        count += 1;
      }
    }

    return count;
  }

  const before = timers();
  const { client, socket, ping, fill, close } = await pingingCaller();

  try {
    await fill();
    await ping(1, "late");
    assert.ok(socket.bufferedAmount >= pingMark, `buffered ${socket.bufferedAmount}`);

    const closed = once(socket, "close");

    client.terminate();
    await closed;
    assert.equal(timers(), before);
  } finally {
    await close();
  }
});

function client(platform = "browser", translate) {
  const parent = createEnvironmentInjector([]);
  const injector = createEnvironmentInjector(
    [
      { provide: HttpClient, useValue: {} },
      { provide: PLATFORM_ID, useValue: platform },
      ...(translate ? [{ provide: REDIRECT_TRANSLATOR, useValue: translate }] : []),
    ],
    parent,
  );
  const rpc = runInInjectionContext(injector, () =>
    injectClient({
      chat: {
        methods: [
          { name: "talk", input: true, kind: "channel", errors: [] },
          {
            name: "fail",
            input: true,
            kind: "channel",
            errors: [{ code: "GONE", status: 410, message: "Gone" }],
          },
          { name: "deaf", input: false, kind: "channel", errors: [] },
          { name: "forever", input: false, kind: "channel", errors: [] },
          { name: "bulk", input: false, kind: "channel", errors: [] },
          {
            name: "finite",
            input: true,
            kind: "channel",
            errors: [{ code: "GONE", status: 410, message: "Gone" }],
          },
          { name: "quiet", input: false, kind: "channel", errors: [] },
          { name: "held", input: false, kind: "channel", errors: [] },
        ],
      },
    }),
  );

  return {
    rpc,
    destroy: () => {
      injector.destroy();
      parent.destroy();
    },
  };
}

const clientRegistry = (seen) => ({
  chat: {
    build: ({ channel }) => ({
      talk: channel({
        input: roomSchema,
        message: textSchema,
        handler: async function* ({ input, messages }) {
          yield { room: input.room };

          for await (const message of messages) {
            if (message.text === "bye") {
              return;
            }

            yield { echo: message.text };
          }
        },
      }),
      fail: channel({
        input: roomSchema,
        message: anySchema,
        errors: { GONE: { status: 410, message: "Gone", data: nullSchema } },
        handler: async function* ({ input, errors }) {
          yield "first";

          if (input.room === "gone") {
            throw errors.GONE(null);
          }

          if (input.room === "moved") {
            throw redirect(elsewhere, {});
          }

          throw notFound();
        },
      }),
      // Never reads its messages, and ends once told to.
      deaf: channel({
        message: anySchema,
        handler: async function* () {
          yield "ready";
          await seen.deaf.promise;
        },
      }),
      forever: channel({
        message: anySchema,
        handler: async function* ({ signal, messages }) {
          signal.addEventListener("abort", () => seen.log.push("aborted"));

          try {
            yield "ready";

            for await (const message of messages) {
              void message;
            }

            seen.log.push("messages ended");
          } finally {
            seen.log.push("returned");
          }
        },
      }),
    }),
  },
});

test("the browser channel sends typed messages, queues them before open, reads values and ends", async () => {
  const seen = { log: [], deaf: Promise.withResolvers() };
  const server = await serve(clientRegistry(seen));
  const { rpc, destroy } = client();

  try {
    assert.equal(rpc.chat.talk.kind, "channel");

    const chat = rpc.chat.talk({ room: "a" });
    // Sent before the socket opened: they wait, in order.
    const first = chat.send({ text: "one" });
    const second = chat.send({ text: "two" });

    await Promise.all([first, second]);

    const received = [];

    for await (const value of chat) {
      received.push(value);

      if (received.length === 3) {
        await chat.send({ text: "bye" });
      }
    }

    assert.deepEqual(received, [{ room: "a" }, { echo: "one" }, { echo: "two" }]);
    assert.throws(() => chat[Symbol.asyncIterator](), TypeError);
    await assert.rejects(chat.send({ text: "late" }), {
      name: "TypeError",
      message: "Launch channel is closed",
    });
    await assert.rejects(rpc.chat.talk({ room: "b" }).send({ bad: undefined }), TypeError);
  } finally {
    destroy();
    server.close();
  }
});

test("the browser channel owns its errors, aborts, closes on break, and refuses on the server", async () => {
  const seen = { log: [], deaf: Promise.withResolvers() };
  const server = await serve(clientRegistry(seen));
  const browser = client();
  const rendering = client("server");
  const { rpc } = browser;

  async function failure(channel) {
    try {
      for await (const value of channel) {
        void value;
      }
    } catch (error) {
      return error;
    }

    return undefined;
  }

  try {
    const gone = await failure(rpc.chat.fail({ room: "gone" }));

    assert.ok(gone instanceof RpcError);
    assert.deepEqual([gone.code, gone.status, gone.data], ["GONE", 410, null]);
    assert.equal(rpc.chat.fail.isError(gone), true);
    assert.equal(rpc.chat.talk.isError(gone), false);

    const moved = await failure(rpc.chat.fail({ room: "moved" }));

    assert.ok(moved instanceof RpcRedirect);
    assert.equal(moved.to, "/elsewhere");
    assert.ok((await failure(rpc.chat.fail({ room: "missing" }))) instanceof RpcNotFound);

    const invalid = await failure(rpc.chat.talk({ room: 1 }));

    assert.ok(rpc.chat.talk.isError(invalid));
    assert.deepEqual(invalid.data, { issues: [{ path: [], message: "Expected a room" }] });

    // break closes the socket: the handler's messages end and its signal aborts.
    for await (const value of rpc.chat.forever()) {
      assert.equal(value, "ready");

      break;
    }

    await until(() => seen.log.includes("returned"), "the handler to return");
    assert.deepEqual(seen.log.toSorted(), ["aborted", "messages ended", "returned"]);

    // An abort rejects iteration and the sends still waiting.
    const controller = new AbortController();
    const deaf = rpc.chat.deaf({ signal: controller.signal });
    const sends = [];

    for (let index = 0; index < 33; index += 1) {
      sends.push(deaf.send(index));
    }

    const iterator = deaf[Symbol.asyncIterator]();

    assert.deepEqual(await iterator.next(), { done: false, value: "ready" });
    await Promise.all(sends.slice(0, 32));
    controller.abort();
    await assert.rejects(sends[32], { name: "AbortError" });
    await assert.rejects(iterator.next(), { name: "AbortError" });
    assert.deepEqual(await iterator.next(), { done: true, value: undefined });

    const aborted = new AbortController();

    aborted.abort();

    const before = server.sockets;

    assert.equal((await failure(rpc.chat.forever({ signal: aborted.signal }))).name, "AbortError");
    assert.equal(server.sockets, before);

    // A send waiting for credit when the channel ends rejects with the channel's ending.
    const ending = rpc.chat.deaf();
    const waiting = [];

    for (let index = 0; index < 33; index += 1) {
      waiting.push(ending.send(index));
    }

    await Promise.all(waiting.slice(0, 32));
    seen.deaf.resolve();
    await assert.rejects(waiting[32], { name: "TypeError", message: "Launch channel closed" });
    assert.equal(await failure(ending), undefined);

    // Server rendering: FORBIDDEN at once, no connection.
    const refused = await failure(rendering.rpc.chat.talk({ room: "a" }));

    assert.ok(rendering.rpc.chat.talk.isError(refused));
    assert.equal(refused.code, "FORBIDDEN");
    assert.equal(server.sockets, before + 1);
  } finally {
    browser.destroy();
    rendering.destroy();
    server.close();
  }
});

test("a refused handshake, a dropped connection and an oversized message are TypeErrors", async () => {
  const seen = { log: [], deaf: Promise.withResolvers() };
  const foreign = await serve(clientRegistry(seen), { origin: "http://evil" });
  const { rpc, destroy } = client();

  try {
    await logged(async () => {
      await assert.rejects(
        (async () => {
          for await (const value of rpc.chat.forever()) {
            void value;
          }
        })(),
        { name: "TypeError", message: "Launch channel closed before it ended" },
      );
    });
  } finally {
    foreign.close();
  }

  const small = await serve(clientRegistry(seen), { maxPayload: 64 });

  try {
    const chat = rpc.chat.talk({ room: "a" });
    const iterator = chat[Symbol.asyncIterator]();

    assert.deepEqual(await iterator.next(), { done: false, value: { room: "a" } });
    await chat.send({ text: "x".repeat(1000) });
    await assert.rejects(iterator.next(), { name: "TypeError" });
  } finally {
    destroy();
    small.close();
  }
});

// Channels for the client's own flow control and iteration.
const iterationRegistry = (seen) => ({
  chat: {
    build: ({ channel }) => ({
      // 600 values, then one echo per message once the test opens its gate, until 149.
      bulk: channel({
        message: anySchema,
        handler: async function* ({ messages }) {
          for (let index = 0; index < 600; index += 1) {
            yield index;
          }

          await seen.gate.promise;

          for await (const message of messages) {
            yield { echo: message };

            if (message === 149) {
              return;
            }
          }
        },
      }),
      // Three values, then the end or, for room "gone", an error.
      finite: channel({
        input: roomSchema,
        message: anySchema,
        errors: { GONE: { status: 410, message: "Gone", data: nullSchema } },
        handler: async function* ({ input, errors }) {
          try {
            yield "a";
            yield "b";
            yield "c";

            if (input.room === "gone") {
              throw errors.GONE(null);
            }
          } finally {
            seen.log.push(`done ${input.room}`);
          }
        },
      }),
      quiet: channel({
        message: anySchema,
        handler: async function* ({ signal }) {
          yield "ready";
          await new Promise((resolve) => signal.addEventListener("abort", resolve));
        },
      }),
      // Reads nothing until the test opens its gate, then records every message.
      held: channel({
        message: anySchema,
        handler: async function* ({ messages }) {
          yield "ready";
          await seen.gate.promise;

          for await (const message of messages) {
            seen.read.push(message);
          }
        },
      }),
    }),
  },
});

// A flow-control or read regression stalls instead of failing: fail it after a while.
function within(promise, what) {
  const timeout = new Promise((resolve, reject) => {
    setTimeout(() => reject(new Error(`Timed out waiting for ${what}`)), 5000).unref();
  });

  return Promise.race([promise, timeout]);
}

function range(length) {
  return Array.from({ length }, (_, index) => index);
}

// The string length a message's frame counts toward the send queue's limit.
const frameLength = (message) => JSON.stringify({ message }).length;

test("a real client crosses both credit windows: its reads grant values, the handler's reads grant sends", async () => {
  const seen = { log: [], gate: Promise.withResolvers() };
  const server = await serve(iterationRegistry(seen));
  const { rpc, destroy } = client();
  // Upgraded sockets outlive the HTTP server's connections: close the channel on failure.
  const controller = new AbortController();

  try {
    const chat = rpc.chat.bulk({ signal: controller.signal });
    const iterator = chat[Symbol.asyncIterator]();
    const values = [];

    // More than two value windows: the server sends past 256 only as this side reads.
    for (let index = 0; index < 600; index += 1) {
      values.push((await within(iterator.next(), `value ${index}`)).value);
    }

    assert.deepEqual(values, range(600));

    // The handler isn't reading yet: 32 sends fit the window, the 33rd waits.
    const sends = [];
    let resumed = false;

    for (let index = 0; index < 33; index += 1) {
      sends.push(chat.send(index));
    }

    void sends[32].then(() => {
      resumed = true;
    });
    await Promise.all(sends.slice(0, 32));
    await settle();
    assert.equal(resumed, false);

    // The handler reads, the server grants more, and the 33rd goes out.
    seen.gate.resolve();
    await within(sends[32], "the 33rd send");

    const echoes = (async () => {
      const received = [];

      while (true) {
        const step = await iterator.next();

        if (step.done) {
          return received;
        }

        received.push(step.value.echo);
      }
    })();

    // Several more message windows, read alongside.
    for (let index = 33; index < 150; index += 1) {
      await within(chat.send(index), `send ${index}`);
    }

    assert.deepEqual(await within(echoes, "the echoes"), range(150));
  } finally {
    controller.abort();
    destroy();
    server.close();
  }
});

const queueFull = { name: "RangeError", message: "Launch channel send queue is full" };
const queueLimit = 1024 * 1024;

// Marks each send that resolves, by index. A rejection stays the test's to assert, and isn't
// an unhandled rejection meanwhile, which would end the test before its cleanup runs.
function tracked(sends) {
  const resolved = sends.map(() => false);

  for (const [index, send] of sends.entries()) {
    void send.then(
      () => {
        resolved[index] = true;
      },
      () => undefined,
    );
  }

  return resolved;
}

test("the browser channel lets 1,024 sends and 1 MiB wait: one more rejects with a RangeError and the channel carries on", async () => {
  const RealWebSocket = globalThis.WebSocket;
  const controller = new AbortController();
  const { rpc, destroy } = client();

  BrowserSocket.created = [];
  globalThis.WebSocket = BrowserSocket;

  try {
    // Count: 1,024 tiny sends wait before open, the 1,025th is refused.
    const chat = rpc.chat.deaf({ signal: controller.signal });
    const socket = BrowserSocket.created[0];
    const iterator = chat[Symbol.asyncIterator]();
    const sends = range(1024).map((index) => chat.send(index));
    const resolved = tracked(sends);

    await within(assert.rejects(chat.send(1024), queueFull), "the 1,025th send's refusal");

    // Open: the first 32 go out on the message credit, the rest still wait.
    socket.open();
    await within(Promise.all(sends.slice(0, 32)), "the first window");
    assert.deepEqual(
      socket.frames(),
      range(32).map((message) => ({ message })),
    );
    await settle();
    assert.equal(resolved.indexOf(true, 32), -1);

    // 992 wait now, so one more fits; a grant hands them all, in order, without the refused one.
    const later = chat.send("later");

    socket.receive({ ready: 993 });
    await within(Promise.all([...sends, later]), "the granted sends");
    assert.deepEqual(
      socket.frames(),
      [...range(1024), "later"].map((message) => ({ message })),
    );

    // The channel is still open.
    socket.receive({ value: "v" });
    assert.deepEqual(await within(iterator.next(), "a value"), { done: false, value: "v" });
    await iterator.return();

    // Bytes: the bound is inclusive, and a later send that fits is accepted after a refusal.
    const bytes = rpc.chat.deaf({ signal: controller.signal });
    const bytesSocket = BrowserSocket.created[1];
    const a = "a".repeat(queueLimit / 2 - frameLength(""));
    const b = "b".repeat(queueLimit / 2 - 13 - frameLength(""));

    assert.equal(frameLength(a) + frameLength(b), queueLimit - 13);
    assert.equal(frameLength(""), 14);
    assert.equal(frameLength(0), 13);

    const accepted = [bytes.send(a), bytes.send(b)];

    tracked(accepted);
    // One code unit over the limit.
    await within(assert.rejects(bytes.send(""), queueFull), "the refusal at limit + 1");
    // Exactly the limit.
    accepted.push(bytes.send(0));
    tracked(accepted.slice(2));
    await within(assert.rejects(bytes.send(1), queueFull), "the refusal past a full queue");

    bytesSocket.open();
    await within(Promise.all(accepted), "the accepted sends");
    assert.deepEqual(bytesSocket.frames(), [{ message: a }, { message: b }, { message: 0 }]);

    // An empty queue takes one frame of any size; the queue frees as sends are handed.
    const large = rpc.chat.deaf({ signal: controller.signal });
    const largeSocket = BrowserSocket.created[2];
    const big = large.send("x".repeat(3 * queueLimit));

    tracked([big]);
    await within(assert.rejects(large.send(0), queueFull), "the refusal behind a large send");
    largeSocket.open();
    await within(big, "the large send");
    await within(large.send(0), "a send after the large one");
  } finally {
    controller.abort();
    globalThis.WebSocket = RealWebSocket;
    destroy();
  }
});

test("a handler that doesn't read: 32 sends go out, 1,024 more wait, the next is refused, and reading delivers them in order", async () => {
  const seen = { log: [], gate: Promise.withResolvers(), read: [] };
  const server = await serve(iterationRegistry(seen));
  const { rpc, destroy } = client();
  // Upgraded sockets outlive the HTTP server's connections: close the channel on failure.
  const controller = new AbortController();

  try {
    const chat = rpc.chat.held({ signal: controller.signal });
    const iterator = chat[Symbol.asyncIterator]();

    assert.deepEqual(await within(iterator.next(), "the first value"), {
      done: false,
      value: "ready",
    });

    const first = range(32).map((index) => chat.send(index));

    await within(Promise.all(first), "the first window");

    const queued = range(1024).map((index) => chat.send(index + 32));
    const resolved = tracked(queued);

    await within(assert.rejects(chat.send(1056), queueFull), "the refusal");
    await settle();
    assert.equal(resolved.indexOf(true), -1);

    seen.gate.resolve();
    await within(Promise.all(queued), "the queued sends");
    await within(chat.send("after"), "a send after the refusal");
    await until(() => seen.read.length === 1057, "the reads");
    assert.deepEqual(seen.read, [...range(1056), "after"]);
  } finally {
    controller.abort();
    destroy();
    server.close();
  }
});

test("over a stalled network the socket holds at most 32 sends and the queue stays bounded", async () => {
  const seen = { log: [], gate: Promise.withResolvers() };
  const server = await serve(iterationRegistry(seen), { stall: true });
  const { rpc, destroy } = client();
  const controller = new AbortController();

  try {
    const chat = rpc.chat.quiet({ signal: controller.signal });
    const iterator = chat[Symbol.asyncIterator]();

    // The server still sends; it only stops reading.
    assert.deepEqual(await within(iterator.next(), "the first value"), {
      done: false,
      value: "ready",
    });

    const payload = "x".repeat(500_000);
    const handed = range(32).map(() => chat.send(payload));

    await within(Promise.all(handed), "the credit window");

    // Two frames fit the 1 MiB queue, a third doesn't.
    assert.ok(2 * frameLength(payload) <= queueLimit);
    assert.ok(3 * frameLength(payload) > queueLimit);

    const waiting = [chat.send(payload), chat.send(payload)];
    const resolved = tracked(waiting);

    await within(assert.rejects(chat.send(payload), queueFull), "the third queued send's refusal");
    await settle();
    await settle();

    // How much of it sits in kernel buffers instead depends on the OS: only the bound holds.
    assert.ok(server.clients[0].bufferedAmount <= 32 * frameLength(payload));
    assert.deepEqual(resolved, [false, false]);

    controller.abort();

    for (const send of waiting) {
      await within(assert.rejects(send, { name: "AbortError" }), "the waiting sends' abort");
    }
  } finally {
    controller.abort();
    destroy();
    server.close();
  }
});

test("overlapping reads settle in order, through the end, a failure and an abort", async () => {
  const seen = { log: [], gate: Promise.withResolvers() };
  const server = await serve(iterationRegistry(seen));
  const { rpc, destroy } = client();

  function reads(channel, count) {
    const iterator = channel[Symbol.asyncIterator]();
    const pending = [];

    for (let index = 0; index < count; index += 1) {
      pending.push(iterator.next());
    }

    return within(Promise.allSettled(pending), "the reads");
  }

  function value(item) {
    return { status: "fulfilled", value: { done: false, value: item } };
  }

  const done = { status: "fulfilled", value: { done: true, value: undefined } };

  try {
    assert.deepEqual(await reads(rpc.chat.finite({ room: "a" }), 5), [
      value("a"),
      value("b"),
      value("c"),
      done,
      done,
    ]);

    const failed = await reads(rpc.chat.finite({ room: "gone" }), 5);

    assert.deepEqual(failed.slice(0, 3), [value("a"), value("b"), value("c")]);
    assert.equal(failed[3].status, "rejected");
    assert.equal(failed[3].reason.code, "GONE");
    assert.deepEqual(failed[4], done);

    const controller = new AbortController();
    const quiet = rpc.chat.quiet({ signal: controller.signal });
    const iterator = quiet[Symbol.asyncIterator]();
    const first = iterator.next();
    const second = iterator.next();
    const third = iterator.next();

    assert.deepEqual(await first, { done: false, value: "ready" });
    controller.abort();
    await assert.rejects(second, { name: "AbortError" });
    assert.deepEqual(await third, { done: true, value: undefined });
  } finally {
    destroy();
    server.close();
  }
});

test("an abort after the last frame drops the values not read yet and throws AbortError", async () => {
  const seen = { log: [], gate: Promise.withResolvers() };
  const server = await serve(iterationRegistry(seen));
  const { rpc, destroy } = client();

  try {
    for (const room of ["a", "gone"]) {
      const controller = new AbortController();
      const iterator = rpc.chat
        .finite({ room }, { signal: controller.signal })
        [Symbol.asyncIterator]();

      // Every value and the terminal frame arrive before the first read.
      await until(() => seen.log.includes(`done ${room}`), `room ${room} to finish`);
      await settle();
      assert.deepEqual(await iterator.next(), { done: false, value: "a" }, room);
      controller.abort();
      await assert.rejects(iterator.next(), { name: "AbortError" }, room);
      assert.deepEqual(await iterator.next(), { done: true, value: undefined }, room);
    }
  } finally {
    destroy();
    server.close();
  }
});

test("a value frame that isn't strict JSON is a malformed frame", async () => {
  const sockets = new WebSocketServer({ port: 0, host: "127.0.0.1" });

  await once(sockets, "listening");
  sockets.on("connection", (socket) => {
    socket.send('{"value":"ok"}');
    // JSON.parse reads this as Infinity.
    socket.send('{"value":{"nested":[1e400]}}');
  });

  const base = `ws://127.0.0.1:${sockets.address().port}`;
  const RealWebSocket = globalThis.WebSocket;

  globalThis.WebSocket = class extends RealWebSocket {
    constructor(url) {
      super(new URL(url, base));
    }
  };

  const { rpc, destroy } = client();

  try {
    const iterator = rpc.chat.quiet()[Symbol.asyncIterator]();

    assert.deepEqual(await iterator.next(), { done: false, value: "ok" });
    await assert.rejects(iterator.next(), {
      name: "TypeError",
      message: "Launch channel sent a malformed frame",
    });
  } finally {
    globalThis.WebSocket = RealWebSocket;
    destroy();
    sockets.close();
  }
});

test("in a translated app, a channel's redirect failure frame reaches the caller in the build's words", async () => {
  const seen = { log: [], deaf: Promise.withResolvers() };
  const server = await serve(clientRegistry(seen), {
    description: { ...application, id: "launch-channel-translated", translateSegments: true },
  });
  const { rpc, destroy } = client("browser", (to, words) => `${to}~${words.join(",")}`);

  try {
    let caught;

    try {
      for await (const value of rpc.chat.fail({ room: "moved" })) {
        void value;
      }
    } catch (error) {
      caught = error;
    }

    assert.ok(caught instanceof RpcRedirect);
    assert.equal(caught.to, "/elsewhere~0");
  } finally {
    destroy();
    server.close();
  }
});

test("only the current channel's refusal is a typed INVALID_INPUT through both middleware styles", async (t) => {
  const runtime = ManagedRuntime.make(Layer.empty);
  t.after(() => runtime.dispose());
  const failures = [];
  const caught = [];
  const trace = effectMiddleware(({ next }) =>
    next().pipe(
      Effect.tapError((failure) => Effect.sync(() => failures.push(failure))),
      Effect.withSpan("channel"),
    ),
  );
  const root = effectRoot("", {})
    .effect(runtime)
    .use(
      trace,
      async ({ next }) => {
        try {
          return await next();
        } catch (error) {
          caught.push(error);
          throw error;
        }
      },
      trace,
    )
    .remote(({ channel }) => ({
      chat: {
        talk: channel({
          message: textSchema,
          handler: async function* ({ messages }) {
            for await (const message of messages) {
              yield message.text;
            }
          },
        }),
        replay: channel({
          message: textSchema,
          handler: async function* () {
            yield "ready";
            throw caught[0];
          },
        }),
      },
    }));
  const app = bindApplication("channels", [[root, "root"]], { createEffectExecution });
  async function connect(name) {
    const upgrade = await handleChannelUpgrade(app, upgradeRequest("/_rpc/chat/" + name), {
      allowedHosts: ["test"],
    });
    const socket = new FakeSocket();
    upgrade.accept(socket);
    return socket;
  }
  const socket = await connect("talk");
  socket.receive({ message: { text: 42 } });
  await until(() => socket.closedWith !== undefined);
  const frames = socket.frames();
  assert.equal(frames.length, 1);
  assert.equal(frames[0].status, 400);
  assert.equal(frames[0].error.code, "INVALID_INPUT");
  assert.equal(caught.length, 1);
  assert.equal(caught[0].code, "INVALID_INPUT");
  assert.equal("issues" in caught[0], false);
  assert.equal(failures.length, 2);
  assert.equal(failures[0], caught[0]);
  assert.equal(failures[1], caught[0]);

  t.mock.method(console, "error", () => {});
  const second = await connect("replay");
  await until(() => second.closedWith !== undefined);
  assert.equal(second.frames().at(-1).status, 500);
  assert.equal(failures.length, 2);
});
