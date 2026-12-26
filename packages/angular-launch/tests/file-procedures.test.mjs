// File procedures on the server: the GET branch handleRequest answers, its refusals before any
// stage, the file response's headers, and the header policy every ordinary HTTP response and a
// channel's 101 follow (SPEC §Files, §HTTP request checks, §Response control).
import "@angular/compiler";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  HttpErrorResponse,
  HttpHeaders,
  HttpResponse,
  provideHttpClient,
  withInterceptors,
  withNoXsrfProtection,
} from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { PLATFORM_ID, PendingTasks, createEnvironmentInjector } from "@angular/core";
import { authoredRouteOf, defineDestination, routeMetadata } from "@loozo/angular-router/_core";
import {
  EMPTY,
  EmptyError,
  Observable,
  Subject,
  concat,
  defaultIfEmpty,
  filter,
  identity,
  of,
  takeUntil,
  throwIfEmpty,
} from "rxjs";
import { RpcError, RpcNotFound, RpcRedirect } from "../dist/index.js";
import { clientRoute } from "../dist/client-route.js";
import { RPC_CALL } from "../dist/remote-client.js";
import { forbidden, middleware, redirect } from "../dist/server/index.js";
import {
  createRequestScope,
  handleChannelUpgrade,
  handleRpc,
  runProcedure,
} from "../dist/server/generated.js";
import { application } from "./fixtures/application.mjs";
import { signIn } from "./fixtures/destinations.mjs";

const origin = "http://test";
const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const fileVary = "Cookie, Sec-Fetch-Site, Sec-Fetch-Dest";
const invalidInput = {
  error: { code: "INVALID_INPUT", message: "Invalid RPC input", data: { issues: [] } },
};
const forbiddenFrame = { error: { code: "FORBIDDEN", message: "RPC forbidden", data: null } };
const notFoundFrame = { error: { code: "RPC_NOT_FOUND", message: "RPC not found", data: null } };
const internalFrame = {
  error: { code: "INTERNAL", message: "Internal server error", data: null },
};
const scriptLike = [
  "script",
  "style",
  "worker",
  "sharedworker",
  "serviceworker",
  "audioworklet",
  "paintworklet",
  "xslt",
];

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

const idSchema = schema(
  (value) => typeof value === "object" && value !== null && typeof value.id === "string",
  "Expected an id",
);
const missing = { MISSING: { status: 404, message: "No such file", data: idSchema } };

let applications = 0;

// A `files` namespace whose `content` file procedure runs `handler`, with a counted root stage
// that sets a cookie, counted route middleware and a `waitUntil` spy.
function setup({ handler = () => new File([png], "a.png", { type: "image/png" }), use = [] } = {}) {
  const seen = { stages: 0, middleware: 0, handler: 0, holds: [] };

  applications += 1;

  const app = application(`file-procedures-${applications}`, {
    context: ({ response }) => {
      seen.stages += 1;
      response.setCookie("stage", "1");

      return {};
    },
    namespaces: {
      files: {
        use: [
          middleware(async ({ next }) => {
            seen.middleware += 1;

            return next();
          }),
        ],
        build: ({ query, mutation, stream, file }) => ({
          content: file({
            input: idSchema,
            errors: missing,
            use,
            handler: (args) => {
              seen.handler += 1;

              return handler(args);
            },
          }),
          bare: file({ handler: () => new Blob(["bare"]) }),
          list: query({ handler: () => [] }),
          write: mutation({ handler: () => null }),
          count: stream({
            handler: async function* () {
              yield 1;
            },
          }),
        }),
      },
    },
  });

  function get(
    query = `?input=${encodeURIComponent(JSON.stringify({ id: "a" }))}`,
    {
      headers = { "sec-fetch-site": "same-origin" },
      path = "/_rpc/files/content",
      method = "GET",
      host = "test",
      options = {},
    } = {},
  ) {
    const request = new Request(`http://${host}${path}${query}`, { method, headers });

    return handleRpc(app, request, {
      allowedHosts: ["test"],
      waitUntil: (settled) => {
        seen.holds.push(settled);
      },
      ...options,
    });
  }

  return { app, seen, get };
}

async function quietly(run) {
  const logs = [];
  const previous = console.error;

  console.error = (...args) => {
    logs.push(args.map(String).join(" "));
  };

  try {
    const result = await run();

    return { result, logs };
  } finally {
    console.error = previous;
  }
}

function assertSandboxed(response, label) {
  assert.equal(response.headers.get("content-security-policy"), "sandbox", label);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff", label);
}

test("every transport refusal answers before any stage, waitUntil or cookie", async () => {
  const { seen, get } = setup();
  const input = `?input=${encodeURIComponent(JSON.stringify({ id: "a" }))}`;
  const rows = [
    ["host", () => get(input, { host: "evil.test" }), 400, "Host not allowed"],
    ["HEAD", () => get(input, { method: "HEAD" }), 400, invalidInput],
    ["PUT", () => get(input, { method: "PUT" }), 400, invalidInput],
    ["DELETE", () => get(input, { method: "DELETE" }), 400, invalidInput],
    ["no query", () => get(""), 400, invalidInput],
    ["no input", () => get("?id=a"), 400, invalidInput],
    ["duplicate input", () => get(`${input}&input=null`), 400, invalidInput],
    ["extra parameter", () => get(`${input}&x=1`), 400, invalidInput],
    ["not JSON", () => get("?input=%7Bid"), 400, invalidInput],
    ["nonfinite number", () => get("?input=1e999"), 400, invalidInput],
  ];

  for (const site of ["same-site", "cross-site", "garbage"]) {
    rows.push([
      `Sec-Fetch-Site ${site}`,
      () => get(input, { headers: { "sec-fetch-site": site } }),
      403,
      forbiddenFrame,
    ]);
  }

  for (const destination of scriptLike) {
    rows.push([
      `Sec-Fetch-Dest ${destination}`,
      () =>
        get(input, { headers: { "sec-fetch-site": "same-origin", "sec-fetch-dest": destination } }),
      403,
      forbiddenFrame,
    ]);
  }

  for (const [label, run, status, body] of rows) {
    const { result: response } = await quietly(run);

    assert.equal(response.status, status, label);
    assertSandboxed(response, label);
    assert.deepEqual(response.headers.getSetCookie(), [], label);

    if (typeof body === "string") {
      assert.equal(await response.text(), body, label);
    } else {
      assert.deepEqual(await response.json(), body, label);
    }

    assert.equal(seen.stages, 0, label);
    assert.equal(seen.holds.length, 0, label);
  }
});

test("site and destination refusals are logged with the header's value", async () => {
  const { get } = setup();
  const { logs: site } = await quietly(() =>
    get(undefined, { headers: { "sec-fetch-site": "same-site" } }),
  );
  const { logs: destination } = await quietly(() =>
    get(undefined, { headers: { "sec-fetch-site": "same-origin", "sec-fetch-dest": "script" } }),
  );

  assert.deepEqual(site, ["Launch refused a cross-site file request: Sec-Fetch-Site is same-site"]);
  assert.deepEqual(destination, [
    "Launch refused a file request for a script-like destination: Sec-Fetch-Dest is script",
  ]);
});

test("an invalid maxBodyBytes rejects a GET too; a path outside /_rpc/ is left to the caller", async () => {
  const { seen, get } = setup();

  await assert.rejects(get(undefined, { options: { maxBodyBytes: 0 } }), RangeError);
  assert.equal(await get(undefined, { path: "/files/content" }), null);
  assert.equal(seen.stages, 0);
});

test("Sec-Fetch-Site same-origin, none or absent passes; so do non-script destinations", async () => {
  const passing = [
    { "sec-fetch-site": "same-origin" },
    { "sec-fetch-site": "none" },
    {},
    { "sec-fetch-site": "same-origin", "sec-fetch-dest": "image" },
    { "sec-fetch-site": "none", "sec-fetch-dest": "document" },
    { "sec-fetch-site": "same-origin", "sec-fetch-dest": "empty" },
    { "sec-fetch-site": "same-origin", "sec-fetch-dest": "video" },
  ];

  for (const headers of passing) {
    const { seen, get } = setup();
    const response = await get(undefined, { headers });
    const label = JSON.stringify(headers);

    assert.equal(response.status, 200, label);
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), png, label);
    assert.equal(seen.stages, 1, label);
    assert.equal(seen.handler, 1, label);
    assert.equal(seen.holds.length, 1, label);
  }
});

test("allowedOrigins and a listed Origin don't open a cross-site GET", async () => {
  const { seen, get } = setup();
  const { result: response } = await quietly(() =>
    get(undefined, {
      headers: { "sec-fetch-site": "cross-site", origin: "https://sibling.test" },
      options: { allowedOrigins: ["https://sibling.test"] },
    }),
  );

  assert.equal(response.status, 403);
  assert.equal(seen.stages, 0);
});

test("a GET carries only file procedures and a file procedure only a GET: RPC_NOT_FOUND before any stage", async () => {
  const { app, seen, get } = setup();

  for (const name of ["list", "write", "count", "absent"]) {
    const response = await get("?input=null", { path: `/_rpc/files/${name}` });

    assert.equal(response.status, 404, name);
    assert.deepEqual(await response.json(), notFoundFrame, name);
    assertSandboxed(response, name);
  }

  const post = await handleRpc(
    app,
    new Request(`${origin}/_rpc/files/content`, {
      method: "POST",
      headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
      body: JSON.stringify({ input: { id: "a" } }),
    }),
    {
      allowedHosts: ["test"],
      waitUntil: (settled) => {
        seen.holds.push(settled);
      },
    },
  );

  assert.equal(post.status, 404);
  assert.deepEqual(await post.json(), notFoundFrame);
  assert.equal(seen.stages, 0);
  assert.equal(seen.middleware, 0);
  // These reached runProcedure, so waitUntil holds each of them.
  assert.equal(seen.holds.length, 5);
});

test("a file's headers: type, length, disposition with an encoded name, cache, vary, nosniff and sandbox", async () => {
  const cases = [
    [
      "named File",
      () => new File([png], "a.png", { type: "image/png" }),
      "image/png",
      "inline; filename=\"a.png\"; filename*=UTF-8''a.png",
    ],
    ["unnamed Blob", () => new Blob([png], { type: "image/png" }), "image/png", "inline"],
    [
      "File with an empty name",
      () => new File([png], "", { type: "image/png" }),
      "image/png",
      "inline",
    ],
    ["empty type", () => new Blob([png]), "application/octet-stream", "inline"],
    ["bogus type", () => new Blob([png], { type: "bogus" }), "application/octet-stream", "inline"],
    ["trailing semicolon", () => new Blob([png], { type: "image/png;" }), "image/png;", "inline"],
    [
      "spaced parameter",
      () => new Blob([png], { type: "text/plain ; charset=utf-8" }),
      "text/plain ; charset=utf-8",
      "inline",
    ],
    [
      "quoted parameter",
      () => new Blob([png], { type: 'text/plain; charset="a,b"' }),
      'text/plain; charset="a,b"',
      "inline",
    ],
    [
      "type list",
      () => new Blob([png], { type: "text/plain;charset=gbk, text/html" }),
      "application/octet-stream",
      "inline",
    ],
    // Headers strips a value's trailing whitespace; the served type is the stripped one.
    [
      "empty slot with a trailing space",
      () => new Blob([png], { type: "image/png; " }),
      "image/png;",
      "inline",
    ],
    [
      "parameter, then empty slots",
      () => new Blob([png], { type: "text/plain; charset=utf-8;  ;  " }),
      "text/plain; charset=utf-8;  ;",
      "inline",
    ],
    [
      "quoted-pair",
      () => new Blob([png], { type: 'text/plain; name="a\\"b"' }),
      'text/plain; name="a\\"b"',
      "inline",
    ],
    [
      "unterminated quoted-string",
      () => new Blob([png], { type: 'text/plain; name="ab' }),
      "application/octet-stream",
      "inline",
    ],
    [
      "parameter without a name",
      () => new Blob([png], { type: "text/plain;=x" }),
      "application/octet-stream",
      "inline",
    ],
    [
      "parameter without a value",
      () => new Blob([png], { type: "text/plain; a=" }),
      "application/octet-stream",
      "inline",
    ],
    ["no subtype", () => new Blob([png], { type: "image/" }), "application/octet-stream", "inline"],
    [
      "space before the first slot only",
      () => new Blob([png], { type: "image/png " }),
      "application/octet-stream",
      "inline",
    ],
    [
      "name needing the fallback",
      () => new File([png], 'résumé ✓ "x"\\.png', { type: "image/png" }),
      "image/png",
      "inline; filename=\"r_sum_ _ _x__.png\"; filename*=UTF-8''r%C3%A9sum%C3%A9%20%E2%9C%93%20%22x%22%5C.png",
    ],
    [
      "name with characters outside attr-char",
      () => new File([png], "it's (1)*.txt", { type: "text/plain" }),
      "text/plain",
      "inline; filename=\"it's (1)*.txt\"; filename*=UTF-8''it%27s%20%281%29%2A.txt",
    ],
  ];

  for (const [label, handler, type, disposition] of cases) {
    const { get } = setup({ handler });
    const response = await get();

    assert.equal(response.status, 200, label);
    assert.equal(response.headers.get("content-type"), type, label);
    assert.equal(response.headers.get("content-length"), String(png.byteLength), label);
    assert.equal(response.headers.get("content-disposition"), disposition, label);
    assert.equal(response.headers.get("cache-control"), "private, no-store", label);
    assert.equal(response.headers.get("vary"), fileVary, label);
    assertSandboxed(response, label);
    assert.deepEqual(
      response.headers.getSetCookie(),
      ["stage=1; Path=/; HttpOnly; Secure; SameSite=Lax"],
      label,
    );
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), png, label);
  }
});

// A string stand-in that counts every read the scanner makes of it (length, indexed characters,
// charCodeAt) and refuses to be turned into a whole string, so a regular expression (which
// coerces its input) fails at once instead of backtracking.
function countedText(text) {
  const counter = { reads: 0 };
  const refuse = () => {
    throw new TypeError("the counted text must be read character by character");
  };
  const target = {
    charCodeAt(index) {
      counter.reads += 1;

      return text.charCodeAt(index);
    },
    [Symbol.toPrimitive]: refuse,
    toString: refuse,
    valueOf: refuse,
  };
  const value = new Proxy(target, {
    get(object, key) {
      if (key === "length") {
        counter.reads += 1;

        return text.length;
      }

      if (typeof key === "string" && /^\d+$/.test(key)) {
        counter.reads += 1;

        return text[Number(key)];
      }

      return object[key];
    },
  });

  return { value, counter };
}

test("media-type validation reads each character a bounded number of times, however many slots precede an invalid one", async () => {
  const { isMediaType } = await import("../dist/server/media-type.js");
  // A backtracking matcher retries every split of each slot's whitespace before failing on the
  // invalid tail; the scanner's reads stay within a constant per character.
  const cases = [
    [`a/b${";   ".repeat(5000)}`, true],
    [`a/b${";   ".repeat(5000)};x`, false],
    [`a/b${"; ".repeat(2000)}; n="${'\\"'.repeat(2000)}"`, true],
    [`a/b; n="${"x".repeat(10000)}`, false],
    [`a/b${"; n=v".repeat(3000)}`, true],
    [`a/b${"; n=v".repeat(3000)}; n=`, false],
  ];

  for (const [text, valid] of cases) {
    const { value, counter } = countedText(text);

    assert.equal(isMediaType(value), valid, text.slice(0, 40));
    assert.equal(isMediaType(text), valid, text.slice(0, 40));
    assert.ok(
      counter.reads <= 8 * text.length + 16,
      `${counter.reads} reads for ${text.length} characters`,
    );
  }
});

test("a Blob whose getters fail while its headers are built is INTERNAL, logged, with the call's cookies", async () => {
  class Unpaired extends File {
    get name() {
      return "a\uD800.png";
    }
  }

  class Throwing extends File {
    get name() {
      throw new Error("no name");
    }
  }

  for (const [label, make] of [
    ["unpaired surrogate in name", () => new Unpaired([png], "a.png", { type: "image/png" })],
    ["name getter throws", () => new Throwing([png], "a.png", { type: "image/png" })],
  ]) {
    const { get } = setup({ handler: make });
    const { result: response, logs } = await quietly(() => get());

    assert.equal(response.status, 500, label);
    assert.deepEqual(await response.json(), internalFrame, label);
    assertSandboxed(response, label);
    assert.deepEqual(
      response.headers.getSetCookie(),
      ["stage=1; Path=/; HttpOnly; Secure; SameSite=Lax"],
      label,
    );
    assert.ok(
      logs.some((line) => line.includes("couldn't build a file response")),
      label,
    );
  }
});

test("waitUntil holds a GET until the handler a middleware left running has ended", async () => {
  const release = Promise.withResolvers();
  let handlerEnded = false;
  const { get, seen } = setup({
    use: [
      middleware(async ({ next }) => {
        // Answers at once and leaves the rest of the call running, as a timeout does.
        void next();

        throw forbidden();
      }),
    ],
    handler: async () => {
      await release.promise;
      handlerEnded = true;

      return new Blob([png]);
    },
  });
  const response = await get();
  let held = false;

  assert.equal(response.status, 403);
  assert.equal(seen.holds.length, 1);
  void seen.holds[0].then(() => {
    held = true;
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(held, false, "settled before the handler ended");
  release.resolve();
  await seen.holds[0];
  assert.equal(handlerEnded, true);
});

test("a Range request gets the whole file with 200 and no Content-Range", async () => {
  const { get } = setup();
  const response = await get(undefined, {
    headers: { "sec-fetch-site": "same-origin", range: "bytes=0-1" },
  });

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-range"), null);
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), png);
});

test("a call's Cache-Control and Vary apply to a file 200, never to its failure frames", async () => {
  const { get } = setup({
    handler: ({ input, errors, response }) => {
      response.headers.set("cache-control", "private, max-age=60");
      response.headers.set("vary", "X-Account");

      if (input.id === "gone") {
        throw errors.MISSING(input);
      }

      return new Blob([png], { type: "image/png" });
    },
  });
  const served = await get();
  const failed = await get(`?input=${encodeURIComponent(JSON.stringify({ id: "gone" }))}`);

  assert.equal(served.headers.get("cache-control"), "private, max-age=60");
  assert.equal(served.headers.get("vary"), `X-Account, ${fileVary}`);
  assert.equal(failed.status, 404);
  assert.deepEqual(await failed.json(), {
    error: { code: "MISSING", message: "No such file", data: { id: "gone" } },
  });
  assert.equal(failed.headers.get("cache-control"), "private, no-store");
  assert.equal(failed.headers.get("vary"), "Cookie");
  assertSandboxed(failed, "declared error");
});

// Middleware that sets what Launch owns on every response it builds.
const representation = middleware(async ({ next, response }) => {
  response.headers.set("content-length", "999");
  response.headers.set("content-disposition", "attachment");
  response.headers.set("content-range", "bytes 0-1/2");
  response.headers.set("content-encoding", "gzip");
  response.headers.set("transfer-encoding", "chunked");
  response.headers.set("accept-ranges", "bytes");
  response.headers.set("location", "https://elsewhere.test/");
  response.headers.set("content-security-policy", "frame-ancestors 'none'");
  response.headers.set("x-call", "kept");

  return next();
});
const owned = [
  "content-range",
  "content-encoding",
  "transfer-encoding",
  "accept-ranges",
  "location",
];

test("Launch owns representation headers and Location, and appends its sandbox to the call's CSP", async () => {
  const { get } = setup({
    use: [representation],
    handler: ({ input, errors }) => {
      if (input.id === "gone") {
        throw errors.MISSING(input);
      }

      if (input.id === "away") {
        throw redirect(signIn, {});
      }

      if (input.id === "refused") {
        throw forbidden();
      }

      return new File([png], "a.png", { type: "image/png" });
    },
  });
  const served = await get();

  assert.equal(served.status, 200);
  assert.equal(served.headers.get("content-length"), String(png.byteLength));
  assert.equal(
    served.headers.get("content-disposition"),
    "inline; filename=\"a.png\"; filename*=UTF-8''a.png",
  );
  assert.equal(served.headers.get("content-security-policy"), "frame-ancestors 'none', sandbox");
  assert.equal(served.headers.get("x-call"), "kept");

  for (const name of owned) {
    assert.equal(served.headers.get(name), null, `file 200 ${name}`);
  }

  assert.deepEqual(new Uint8Array(await served.arrayBuffer()), png);

  for (const [id, status] of [
    ["gone", 404],
    ["away", 303],
    ["refused", 403],
  ]) {
    const response = await get(`?input=${encodeURIComponent(JSON.stringify({ id }))}`);
    const text = await response.text();

    assert.equal(response.status, status, id);
    assert.equal(response.headers.get("content-type"), "application/json", id);
    assert.equal(response.headers.get("content-disposition"), null, id);
    assert.equal(
      response.headers.get("content-security-policy"),
      "frame-ancestors 'none', sandbox",
      id,
    );
    assert.equal(response.headers.get("x-call"), "kept", id);

    for (const name of owned) {
      assert.equal(response.headers.get(name), null, `${id} ${name}`);
    }

    // What the host sends as the length is the frame's own, never the call's.
    assert.notEqual(response.headers.get("content-length"), "999", id);
    assert.ok(text.startsWith("{"), id);
  }
});

test("a POST frame and a stream drop the call's representation headers and Location and keep its CSP beside the sandbox", async () => {
  applications += 1;

  const app = application(`file-procedures-${applications}`, {
    namespaces: {
      calls: {
        use: [representation],
        build: ({ query, stream }) => ({
          read: query({ handler: () => "read" }),
          away: query({
            handler: () => {
              throw redirect(signIn, {});
            },
          }),
          count: stream({
            handler: async function* () {
              yield 1;
            },
          }),
        }),
      },
    },
  });
  const post = (name) =>
    handleRpc(
      app,
      new Request(`${origin}/_rpc/calls/${name}`, {
        method: "POST",
        headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
        body: '{"input":null}',
      }),
      { allowedHosts: ["test"] },
    );

  for (const name of ["read", "away", "count"]) {
    const response = await post(name);

    await response.text();
    assert.equal(
      response.headers.get("content-security-policy"),
      "frame-ancestors 'none', sandbox",
      name,
    );
    assert.equal(response.headers.get("content-disposition"), null, name);
    assert.notEqual(response.headers.get("content-length"), "999", name);

    for (const header of owned) {
      assert.equal(response.headers.get(header), null, `${name} ${header}`);
    }
  }
});

function upgradeRequest(
  path,
  { host = "test", method = "GET", query = "?input=null", headers = {} } = {},
) {
  return new Request(`http://${host}${path}${query}`, {
    method,
    headers: { connection: "Upgrade", upgrade: "websocket", origin: "http://test", ...headers },
  });
}

test("handleUpgrade's HTTP refusals carry the sandbox; a 101 carries exactly the call's headers and cookies", async () => {
  applications += 1;

  const app = application(`file-procedures-${applications}`, {
    context: ({ request, response }) => {
      response.setCookie("stage", "1");
      response.headers.set("content-security-policy", "frame-ancestors 'none'");
      response.headers.set("x-call", "kept");

      if (request.url.includes("fail")) {
        throw new Error("stage failed");
      }

      return {};
    },
    namespaces: {
      live: {
        build: ({ channel }) => ({
          talk: channel({
            message: schema(() => true, ""),
            handler: async function* () {
              yield 1;
            },
          }),
        }),
      },
    },
  });
  const upgrade = (request, options = {}) =>
    quietly(() => handleChannelUpgrade(app, request, { allowedHosts: ["test"], ...options }));

  for (const [label, request] of [
    ["host", upgradeRequest("/_rpc/live/talk", { host: "evil.test" })],
    ["method", upgradeRequest("/_rpc/live/talk", { method: "POST" })],
    ["query", upgradeRequest("/_rpc/live/talk", { query: "" })],
    ["origin", upgradeRequest("/_rpc/live/talk", { headers: { "sec-fetch-site": "cross-site" } })],
  ]) {
    const { result: response } = await upgrade(request);

    assert.ok(response instanceof Response, label);
    assertSandboxed(response, label);
  }

  const { result: accepted } = await upgrade(upgradeRequest("/_rpc/live/talk"));
  // The stage throws for this URL, so the 101's socket would deliver an INTERNAL frame.
  const { result: stageFailed } = await upgrade(
    upgradeRequest("/_rpc/live/talk", { query: "?input=%22fail%22" }),
  );

  for (const [label, result] of [
    ["accepted", accepted],
    ["stage failure frame", stageFailed],
  ]) {
    assert.ok(!(result instanceof Response) && result !== null, label);
    assert.equal(result.headers.get("content-security-policy"), "frame-ancestors 'none'", label);
    assert.equal(result.headers.get("x-call"), "kept", label);
    assert.deepEqual(
      result.headers.getSetCookie(),
      ["stage=1; Path=/; HttpOnly; Secure; SameSite=Lax"],
      label,
    );
  }
});

test("a cookie set after the GET's reply throws, as on POST", async () => {
  let late;
  const { get } = setup({
    use: [
      middleware(async ({ next, response }) => {
        const rest = next();

        void rest
          .then(() => new Promise((resolve) => setTimeout(resolve, 10)))
          .then(() => {
            try {
              response.setCookie("late", "1");
            } catch (error) {
              late = error;
            }
          });

        return rest;
      }),
    ],
  });
  const response = await get();

  assert.equal(response.status, 200);
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.match(late?.message ?? "", /already sent this call's response/);
  assert.deepEqual(response.headers.getSetCookie(), [
    "stage=1; Path=/; HttpOnly; Secure; SameSite=Lax",
  ]);
});

test("a handler result that isn't a Blob is INTERNAL, logged, with the call's cookies", async () => {
  for (const value of ["text", {}, null, new Uint8Array(png)]) {
    const { seen, get } = setup({ handler: () => value });
    const { result: response, logs } = await quietly(() => get());

    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), internalFrame);
    assert.deepEqual(response.headers.getSetCookie(), [
      "stage=1; Path=/; HttpOnly; Secure; SameSite=Lax",
    ]);
    assert.equal(seen.handler, 1);
    assert.ok(
      logs.some((line) => line.includes("Launch file procedures must return a Blob")),
      logs.join("\n"),
    );
  }
});

test("a file call while rendering is FORBIDDEN before any stage", async () => {
  const { app, seen } = setup();
  const scope = createRequestScope(app, new Request(`${origin}/page`));
  const reply = await runProcedure(
    "/_rpc/files/content",
    { input: { id: "a" } },
    scope,
    app,
    scope.request,
    "rendering",
  );

  assert.equal(reply.status, 403);
  assert.deepEqual(reply.body, forbiddenFrame);
  assert.equal(seen.stages, 0);
});

// The generated client: a route copy's handle over Angular's HTTP testing backend.
function client({ platform = "browser", interceptors = [] } = {}) {
  const injector = createEnvironmentInjector([
    provideHttpClient(withNoXsrfProtection(), withInterceptors(interceptors)),
    provideHttpClientTesting(),
    { provide: PLATFORM_ID, useValue: platform },
    // HttpTestingController's requests never settle on their own; this injector has no app.
    { provide: PendingTasks, useValue: { add: () => assert.fail("Unexpected stability task") } },
  ]);
  const destination = defineDestination("files", {}, "files");
  const copy = authoredRouteOf()(clientRoute, destination, undefined, {
    remote: {
      files: {
        methods: [
          {
            name: "content",
            input: true,
            kind: "file",
            errors: [{ code: "MISSING", status: 404, message: "No such file" }],
          },
          { name: "bare", input: false, kind: "file", errors: [] },
          { name: "other", input: true, kind: "file", errors: [] },
        ],
      },
    },
  });
  const { runtime, chain } = routeMetadata(copy).extension;
  const route = runtime.handle(chain, injector);

  return {
    files: route.remote.files,
    http: injector.get(HttpTestingController),
    destroy: () => injector.destroy(),
  };
}

const contentUrl = `/_rpc/files/content?input=${encodeURIComponent('{"id":"a"}')}`;

function frameBlob(frame) {
  return new Blob([JSON.stringify(frame)], { type: "application/json" });
}

test("url() encodes the input as strict JSON, null without one, and throws for non-JSON", () => {
  const { files, http, destroy } = client();

  assert.equal(files.content.kind, "file");
  assert.equal(
    files.content.url({ id: "résumé & + / ✓" }),
    `/_rpc/files/content?input=${encodeURIComponent('{"id":"résumé & + / ✓"}')}`,
  );
  assert.equal(files.bare.url(), "/_rpc/files/bare?input=null");
  assert.throws(() => files.content.url({ at: new Date() }), TypeError);
  http.verify();
  destroy();
});

test("a file call is a marked GET for a Blob, outside the transfer cache, resolving a File named by Launch", async () => {
  const { files, http, destroy } = client();
  const called = files.content({ id: "a" });
  const request = http.expectOne(contentUrl);

  assert.equal(request.request.method, "GET");
  assert.equal(request.request.responseType, "blob");
  assert.equal(request.request.transferCache, false);
  assert.equal(request.request.context.get(RPC_CALL), true);
  assert.equal(request.request.body, null);
  request.flush(new Blob([png]), {
    headers: {
      "content-type": "image/png",
      "content-disposition":
        "inline; filename=\"100% r_sum_ _.png\"; filename*=UTF-8''100%25%20r%C3%A9sum%C3%A9%20%E2%9C%93.png",
    },
  });

  const file = await called;

  assert.ok(file instanceof File);
  assert.equal(file.name, "100% résumé ✓.png");
  assert.equal(file.type, "image/png");
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), png);

  const bare = files.bare();

  http.expectOne("/_rpc/files/bare?input=null").flush(new Blob(["bare"], { type: "text/html" }), {
    headers: { "content-type": "application/octet-stream", "content-disposition": "inline" },
  });

  const blob = await bare;

  assert.ok(!(blob instanceof File));
  assert.equal(blob.type, "application/octet-stream");
  assert.equal(await blob.text(), "bare");
  http.verify();
  destroy();
});

test("an error body is recognized as the procedure's error, a framework failure or an outcome; anything else passes through", async () => {
  const { files, http, destroy } = client();
  const cases = [
    [
      404,
      { error: { code: "MISSING", message: "No such file", data: { id: "a" } } },
      (error) => {
        assert.ok(error instanceof RpcError);
        assert.equal(error.code, "MISSING");
        assert.deepEqual(error.data, { id: "a" });
        assert.ok(files.content.isError(error));
        assert.ok(!files.other.isError(error));
      },
    ],
    [
      403,
      forbiddenFrame,
      (error) => {
        assert.ok(error instanceof RpcError && error.code === "FORBIDDEN");
        assert.ok(files.content.isError(error));
      },
    ],
    [404, { notFound: null }, (error) => assert.ok(error instanceof RpcNotFound)],
    [
      303,
      { redirect: { to: "/sign-in" } },
      (error) => {
        assert.ok(error instanceof RpcRedirect);
        assert.equal(error.to, "/sign-in");
      },
    ],
  ];

  for (const [status, frame, check] of cases) {
    const called = files.content({ id: "a" });

    http.expectOne(contentUrl).flush(frameBlob(frame), { status, statusText: "Failed" });
    await assert.rejects(called, (error) => {
      check(error);

      return true;
    });
  }

  const other = files.content({ id: "a" });

  http.expectOne(contentUrl).flush(new Blob(["oops"]), { status: 500, statusText: "Failed" });
  await assert.rejects(
    other,
    (error) => error instanceof HttpErrorResponse && error.status === 500,
  );
  http.verify();
  destroy();
});

test("an abort wins until the call settles: before sending, in flight and while an error body is read", async () => {
  const { files, http, destroy } = client();
  const isAbort = (error) => error instanceof DOMException && error.name === "AbortError";

  await assert.rejects(files.content({ id: "a" }, { signal: AbortSignal.abort() }), isAbort);
  http.expectNone(contentUrl);

  const inFlight = new AbortController();
  const flying = files.content({ id: "a" }, { signal: inFlight.signal });
  const request = http.expectOne(contentUrl);

  inFlight.abort();
  await assert.rejects(flying, isAbort);
  assert.ok(request.cancelled);

  // An error body whose text is still being read when the caller aborts.
  const text = Promise.withResolvers();

  class SlowBlob extends Blob {
    text() {
      return text.promise;
    }
  }

  const reading = new AbortController();
  const decoding = files.content({ id: "a" }, { signal: reading.signal });
  let settled;

  decoding.then(
    (value) => {
      settled = { value };
    },
    (error) => {
      settled = { error };
    },
  );
  http.expectOne(contentUrl).flush(new SlowBlob(["x"]), { status: 404, statusText: "Missing" });
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(settled, undefined);
  reading.abort();
  await new Promise((resolve) => setTimeout(resolve, 5));
  text.resolve(
    JSON.stringify({ error: { code: "MISSING", message: "No such file", data: { id: "a" } } }),
  );
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.ok(isAbort(settled.error), String(settled.error));
  http.verify();
  destroy();
});

for (const [outcome, ending] of [
  ["a completion", identity],
  ["an error", throwIfEmpty()],
  ["a file", defaultIfEmpty(new HttpResponse({ body: new Blob(["fallback"]), status: 200 }))],
]) {
  test(`an abort wins over ${outcome} that the caller's earlier abort listener causes in an interceptor`, async () => {
    const signOut = new Subject();
    const { files, http, destroy } = client({
      interceptors: [
        (request, next) =>
          next(request).pipe(
            filter((event) => event instanceof HttpResponse),
            takeUntil(signOut),
            ending,
          ),
      ],
    });
    const controller = new AbortController();

    // The caller's listener, added before the call's own.
    controller.signal.addEventListener("abort", () => signOut.next());

    const called = files.content({ id: "a" }, { signal: controller.signal });
    const request = http.expectOne(contentUrl);

    controller.abort();
    await assert.rejects(
      called,
      (error) => error instanceof DOMException && error.name === "AbortError",
    );
    assert.ok(request.cancelled);
    http.verify();
    destroy();
  });
}

test("an interceptor that completes without a response rejects with EmptyError and releases the abort listener", async () => {
  const { files, http, destroy } = client({ interceptors: [() => EMPTY] });
  const controller = new AbortController();
  const listeners = { added: 0, removed: 0 };
  const add = controller.signal.addEventListener.bind(controller.signal);
  const remove = controller.signal.removeEventListener.bind(controller.signal);

  controller.signal.addEventListener = (...args) => {
    listeners.added += 1;
    add(...args);
  };
  controller.signal.removeEventListener = (...args) => {
    listeners.removed += 1;
    remove(...args);
  };

  await assert.rejects(files.content({ id: "a" }, { signal: controller.signal }), EmptyError);
  assert.deepEqual(listeners, { added: 1, removed: 1 });
  http.verify();
  destroy();
});

test("a malformed filename* rejects the call", async () => {
  const { files, http, destroy } = client();
  const called = files.content({ id: "a" });

  http.expectOne(contentUrl).flush(new Blob([png]), {
    headers: {
      "content-type": "image/png",
      "content-disposition": "inline; filename*=UTF-8''%E0%A4%A",
    },
  });
  await assert.rejects(called, URIError);
  http.verify();
  destroy();
});

test("on the server a file call is FORBIDDEN and sends nothing; url() still builds", async () => {
  const { files, http, destroy } = client({ platform: "server" });

  const called = files.content({ id: "a" });

  // Nothing was sent, not even later.
  http.expectNone(() => true);
  await assert.rejects(called, (error) => {
    assert.ok(error instanceof RpcError && error.code === "FORBIDDEN" && error.status === 403);
    assert.ok(files.content.isError(error));

    return true;
  });
  http.expectNone(() => true);
  assert.equal(files.content.url({ id: "a" }), contentUrl);
  destroy();
});

// An interceptor whose teardown throws when the call releases it.
function throwingTeardown(request, next) {
  return new Observable((subscriber) => {
    const inner = next(request).subscribe(subscriber);

    return () => {
      inner.unsubscribe();
      throw new Error("teardown failed");
    };
  });
}

test("the call settles as it would even when an interceptor's teardown throws: aborted or resolved", async () => {
  const { files, http, destroy } = client({ interceptors: [throwingTeardown] });
  const controller = new AbortController();
  const logs = [];
  const previous = console.error;

  console.error = (...args) => logs.push(args.map(String).join(" "));

  try {
    const aborted = files.content({ id: "a" }, { signal: controller.signal });

    http.expectOne(contentUrl);
    controller.abort();
    await assert.rejects(
      aborted,
      (error) => error instanceof DOMException && error.name === "AbortError",
    );

    const resolved = files.content({ id: "a" });

    http.expectOne(contentUrl).flush(new Blob([png]), { headers: { "content-type": "image/png" } });

    const blob = await resolved;

    assert.equal(blob.type, "image/png");
    assert.equal(
      logs.filter((line) => line.includes("teardown failed")).length,
      2,
      logs.join("\n"),
    );
  } finally {
    console.error = previous;
  }

  http.verify();
  destroy();
});

// Completion isn't here: Angular's HttpClient finalizes the interceptors (its concatMap's inner
// subscription) before a completion reaches Launch, so a throwing teardown there is raised in
// the interceptor's own complete() call and the completion never arrives, for any consumer.
test("every terminal path Launch releases survives an interceptor's throwing teardown: a decoded error body, a bodiless error", async () => {
  const logs = [];
  const previous = console.error;

  console.error = (...args) => logs.push(args.map(String).join(" "));

  try {
    // A declared error's Blob body: decoded after RxJS ends the response.
    const declared = client({ interceptors: [throwingTeardown] });
    const missing = declared.files.content({ id: "a" });

    declared.http
      .expectOne(contentUrl)
      .flush(
        frameBlob({ error: { code: "MISSING", message: "No such file", data: { id: "a" } } }),
        {
          status: 404,
          statusText: "Missing",
        },
      );
    await assert.rejects(missing, (error) => {
      assert.ok(error instanceof RpcError && error.code === "MISSING");
      assert.ok(declared.files.content.isError(error));

      return true;
    });
    declared.destroy();

    // An error without a body, such as a network failure.
    const failed = client({ interceptors: [throwingTeardown] });
    const network = failed.files.content({ id: "a" });

    failed.http.expectOne(contentUrl).error(new Event("error"));
    await assert.rejects(
      network,
      (error) => error instanceof HttpErrorResponse && error.status === 0,
    );
    failed.destroy();
  } finally {
    console.error = previous;
  }

  // The decoded error and the bodiless error, released by Launch.
  assert.equal(logs.filter((line) => line.includes("teardown failed")).length, 2, logs.join("\n"));
});

test("an encoding failure after an abort raised during encoding rejects with AbortError; without the abort, with the failure", async () => {
  const { files, http, destroy } = client();
  const controller = new AbortController();
  const aborting = new Proxy(
    { id: "a" },
    {
      getOwnPropertyDescriptor() {
        controller.abort();

        throw new TypeError("revoked");
      },
    },
  );
  const failing = new Proxy(
    { id: "a" },
    {
      getOwnPropertyDescriptor() {
        throw new TypeError("revoked");
      },
    },
  );

  await assert.rejects(
    files.content(aborting, { signal: controller.signal }),
    (error) => error instanceof DOMException && error.name === "AbortError",
  );
  await assert.rejects(files.content(failing, { signal: new AbortController().signal }), {
    name: "TypeError",
    message: "revoked",
  });
  await assert.rejects(files.content({ at: new Date() }), TypeError);
  http.expectNone(() => true);
  destroy();
});

test("a response an interceptor emits while the call subscribes ends the chain: the backend sees no request", async () => {
  const cached = new HttpResponse({
    body: new Blob([png]),
    headers: new HttpHeaders({ "content-type": "image/png" }),
    status: 200,
  });
  // A cache-first interceptor: the cached response, then the network.
  const cacheFirst = (request, next) => concat(of(cached), next(request));
  const { files, http, destroy } = client({ interceptors: [cacheFirst] });
  const called = files.content({ id: "a" });

  http.expectNone(() => true);

  const blob = await called;

  assert.equal(blob.type, "image/png");
  assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), png);
  http.expectNone(() => true);
  destroy();
});

test("an abort while the input is encoded rejects with AbortError and sends nothing", async () => {
  const { files, http, destroy } = client();
  const controller = new AbortController();
  // A plain-object Proxy passes the strict JSON walk; its descriptor trap aborts mid-encoding.
  const input = new Proxy(
    { id: "a" },
    {
      getOwnPropertyDescriptor(target, key) {
        controller.abort();

        return Reflect.getOwnPropertyDescriptor(target, key);
      },
    },
  );

  const called = files.content(input, { signal: controller.signal });

  http.expectNone(() => true);
  await assert.rejects(
    called,
    (error) => error instanceof DOMException && error.name === "AbortError",
  );
  destroy();
});

test("a file GET's request reaches the handler unconsumed: no body, bodyUsed false, clone works", async () => {
  let seen;
  const { get } = setup({
    handler: async ({ request }) => {
      const copy = request.clone();
      const text = await copy.text();

      seen = { method: request.method, bodyUsed: request.bodyUsed, body: request.body, text };

      return new Blob([png]);
    },
  });
  const response = await get();

  assert.equal(response.status, 200);
  assert.deepEqual(seen, { method: "GET", bodyUsed: false, body: null, text: "" });
});
