// File inputs in mutations, from the generated client: what it sends, through a route copy's
// `remote` and its TanStack `mutationOptions`, and what handleRequest makes of it
// (SPEC §Wire identity, §Validation, §HTTP request checks).
import "@angular/compiler";
import assert from "node:assert/strict";
import { test } from "node:test";
import { provideHttpClient, withNoXsrfProtection } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { PLATFORM_ID, PendingTasks, createEnvironmentInjector } from "@angular/core";
import { QueryClient } from "@tanstack/angular-query";
import { authoredRouteOf, defineDestination, routeMetadata } from "@loozo/angular-router/_core";
import { RpcError } from "../dist/client.js";
import { clientRoute } from "../dist/client-route.js";
import { middleware } from "../dist/server/index.js";
import { handleRpc } from "../dist/server/generated.js";
import { provideLaunchQueries } from "../dist/tanstack-query/index.js";
import { application } from "./fixtures/application.mjs";

const base = "http://test";
const path = "/_rpc/uploads/add";
const methods = [
  { name: "add", input: true, kind: "mutation", errors: [] },
  { name: "other", input: true, kind: "mutation", errors: [] },
  { name: "list", input: true, kind: "query", errors: [] },
];

// A route copy's handle, as generated code builds it, over Angular's HTTP testing backend.
function setup() {
  const queryClient = new QueryClient();
  const injector = createEnvironmentInjector([
    provideHttpClient(withNoXsrfProtection()),
    provideHttpClientTesting(),
    provideLaunchQueries(),
    { provide: PLATFORM_ID, useValue: "browser" },
    // HttpTestingController's requests never settle on their own; this injector has no app.
    { provide: PendingTasks, useValue: { add: () => assert.fail("Unexpected stability task") } },
    { provide: QueryClient, useValue: queryClient },
  ]);
  const destination = defineDestination("uploads", {}, { id: "uploads" });
  const copy = authoredRouteOf()(clientRoute, destination, undefined, {
    remote: { uploads: { methods } },
  });
  const { runtime, chain } = routeMetadata(copy).extension;
  const route = runtime.handle(chain, injector);

  return {
    queryClient,
    route,
    http: injector.get(HttpTestingController),
    destroy: () => injector.destroy(),
  };
}

function file(bytes, name = "a.bin", type = "application/octet-stream", lastModified = 12345) {
  return new File([Uint8Array.from(bytes)], name, { type, lastModified });
}

// What a schema, middleware or handler can observe of a value; every File must be a base File.
async function describe(value) {
  if (value instanceof File) {
    assert.equal(Object.getPrototypeOf(value), File.prototype);

    return {
      name: value.name,
      type: value.type,
      lastModified: value.lastModified,
      bytes: [...new Uint8Array(await value.arrayBuffer())],
    };
  }

  if (Array.isArray(value)) {
    return Promise.all(value.map(describe));
  }

  if (typeof value === "object" && value !== null) {
    assert.equal(Object.getPrototypeOf(value), Object.prototype);

    const entries = [];

    for (const [key, nested] of Object.entries(value)) {
      entries.push([key, await describe(nested)]);
    }

    return Object.fromEntries(entries);
  }

  return value;
}

// The Files in `value`, in the order the client walks it.
function filesOf(value) {
  if (value instanceof File) {
    return [value];
  }

  if (typeof value !== "object" || value === null) {
    return [];
  }

  const files = [];

  for (const key of Reflect.ownKeys(value)) {
    if (key !== "length" || !Array.isArray(value)) {
      files.push(...filesOf(value[key]));
    }
  }

  return files;
}

// The server side: the stage, schema, procedure middleware and handler each record the input.
function binding(calls) {
  return application("file-inputs-client", {
    context({ request }) {
      calls.push(["stage", request.bodyUsed]);

      return {};
    },
    namespaces: {
      uploads: {
        build: ({ mutation }) => ({
          add: mutation({
            input: {
              "~standard": {
                version: 1,
                vendor: "test",
                async validate(input) {
                  calls.push(["schema", await describe(input)]);

                  return { value: input };
                },
              },
            },
            use: [
              middleware(async ({ input, next }) => {
                calls.push(["middleware", await describe(input)]);

                return next();
              }),
            ],
            async handler({ input }) {
              const value = await describe(input);

              calls.push(["handler", value]);

              return value;
            },
          }),
        }),
      },
    },
  });
}

function rpcCall(client, mode, input) {
  if (mode === "remote") {
    return client.route.remote.uploads.add(input);
  }

  return client.route.queries.uploads.add.mutationOptions().mutationFn(input, {
    client: client.queryClient,
  });
}

// The request the client made, as the browser would send it to handleRequest.
function sent(http, { length } = {}) {
  const request = http.expectOne({ method: "POST", url: path });
  const original = request.request;
  const headers = new Headers({ origin: base });
  const type = original.detectContentTypeHeader();

  if (type !== null) {
    headers.set("content-type", type);
  }

  if (length !== undefined) {
    headers.set("content-length", String(length));
  }

  const web = new Request(base + path, {
    method: original.method,
    headers,
    body: original.serializeBody(),
  });

  return { request, original, web };
}

const cases = [
  ["a top-level File", file([0, 1, 255]), [[]]],
  [
    "a nested File",
    { notes: { upload: { file: file([0, 254, 255]) } } },
    [["notes", "upload", "file"]],
  ],
  ["Files in an array", [file([22]), "hello", file([3, 4])], [[0], [2]]],
  [
    "a File beside an own __proto__ key",
    { ...JSON.parse('{"__proto__":{"data":true}}'), file: file([7]) },
    [["file"]],
  ],
  [
    "non-ASCII and empty names",
    {
      files: [
        file([1, 2, 3], "résumé ✓.pdf", "application/pdf", 1712345678901),
        file([], "", "", 0),
      ],
    },
    [
      ["files", 0],
      ["files", 1],
    ],
  ],
];

for (const mode of ["remote", "TanStack"]) {
  for (const [label, input, paths] of cases) {
    test(`${mode}: a mutation with ${label} reaches the handler through real dispatch`, async () => {
      const client = setup();
      const calls = [];
      const expected = await describe(input);

      try {
        const pending = rpcCall(client, mode, input);
        const { request, original, web } = sent(client.http);

        assert.equal(original.transferCache, false);
        assert.ok(original.body instanceof FormData);
        // Angular and the runtime pick the multipart type and boundary.
        assert.equal(original.headers.has("content-type"), false);
        assert.match(web.headers.get("content-type"), /^multipart\/form-data; boundary=/);
        assert.deepEqual([...original.body.keys()], ["envelope", ...paths.map(() => "file")]);

        const envelope = JSON.parse(original.body.get("envelope"));

        assert.deepEqual(Object.keys(envelope), ["input", "files"]);
        assert.deepEqual(
          envelope.files.map(({ path: filePath }) => filePath),
          paths,
        );

        const parts = original.body.getAll("file");
        const originals = filesOf(input);

        assert.equal(parts.length, originals.length);

        for (let index = 0; index < parts.length; index += 1) {
          const { path: _, ...metadata } = envelope.files[index];
          const { name, type, lastModified, bytes } = await describe(originals[index]);

          // Each part's own name is a constant; the envelope carries the real metadata.
          assert.equal(parts[index].name, "blob");
          assert.deepEqual(metadata, { name, type, lastModified });
          assert.deepEqual([...new Uint8Array(await parts[index].arrayBuffer())], bytes);
        }

        const reply = await handleRpc(binding(calls), web, { allowedHosts: ["test"] });

        assert.equal(reply.status, 200);
        request.flush(await reply.json());

        assert.deepEqual(await pending, expected);
        assert.deepEqual(calls, [
          ["stage", true],
          ["schema", expected],
          ["middleware", expected],
          ["handler", expected],
        ]);
        client.http.verify();
      } finally {
        client.destroy();
      }
    });
  }

  test(`${mode}: a mutation without Files sends today's JSON body, byte for byte`, async () => {
    const client = setup();

    try {
      const pending = rpcCall(client, mode, { file: null, title: "Milk" });
      const { request, original, web } = sent(client.http);

      assert.deepEqual(original.body, { input: { file: null, title: "Milk" } });
      assert.equal(web.headers.get("content-type"), "application/json");
      assert.equal(await web.text(), '{"input":{"file":null,"title":"Milk"}}');
      request.flush("ok");
      assert.equal(await pending, "ok");
    } finally {
      client.destroy();
    }
  });

  test(`${mode}: a declared-length refusal rejects with the procedure's own PAYLOAD_TOO_LARGE`, async () => {
    const client = setup();
    const calls = [];
    let holds = 0;

    try {
      const pending = rpcCall(client, mode, { upload: file([1]) });
      const rejected = assert.rejects(pending, (error) => {
        assert.ok(error instanceof RpcError);
        assert.equal(error.status, 413);
        assert.equal(error.code, "PAYLOAD_TOO_LARGE");
        assert.equal(error.data, null);
        assert.ok(client.route.remote.uploads.add.isError(error));
        assert.equal(client.route.remote.uploads.other.isError(error), false);

        return true;
      });
      const { request, web } = sent(client.http, { length: 645 });
      const reply = await handleRpc(binding(calls), web, {
        allowedHosts: ["test"],
        maxBodyBytes: 644,
        waitUntil: () => {
          holds += 1;
        },
      });

      assert.equal(reply.status, 413);
      assert.equal(web.bodyUsed, false);
      assert.equal(holds, 0);
      assert.deepEqual(calls, []);
      request.flush(await reply.json(), { status: 413, statusText: "Payload Too Large" });
      await rejected;
      client.http.verify();
    } finally {
      client.destroy();
    }
  });
}

// Each case checks at once, before awaiting, that nothing reached the HTTP backend: a call
// that was sent would otherwise just stay pending.
for (const withFile of [true, false]) {
  const where = withFile ? "beside a File" : "in an input without one";

  test(`a getter ${where} is a local TypeError: the getter isn't called and nothing is sent`, async () => {
    const client = setup();
    let reads = 0;
    const input = {
      get title() {
        reads += 1;

        return "Milk";
      },
    };

    if (withFile) {
      input.upload = file([1]);
    }

    try {
      const pending = client.route.remote.uploads.add(input);

      assert.equal(reads, 0);
      client.http.expectNone(path);
      await assert.rejects(pending, TypeError);
      client.http.verify();
    } finally {
      client.destroy();
    }
  });
}

test("a File in a query's input is a local TypeError and nothing is sent", async () => {
  const client = setup();

  try {
    const pending = client.route.remote.uploads.list({ upload: file([1]) });

    client.http.expectNone(() => true);
    await assert.rejects(pending, TypeError);
    client.http.verify();
  } finally {
    client.destroy();
  }
});

test("a Blob that isn't a File in a mutation's input is a local TypeError and nothing is sent", async () => {
  const client = setup();

  try {
    const pending = client.route.remote.uploads.add({ upload: new Blob([Uint8Array.from([1])]) });

    client.http.expectNone(() => true);
    await assert.rejects(pending, TypeError);
    client.http.verify();
  } finally {
    client.destroy();
  }
});

// Files whose own or subclass getters shadow the platform's metadata, each counting its runs.
// Launch reads the native accessors and copies the native bytes, so none runs.

function shadowedOwn(key, value) {
  return () => {
    const upload = file([5, 6], "native.txt", "text/plain", 42);
    const calls = { count: 0 };

    Object.defineProperty(upload, key, {
      get() {
        calls.count += 1;

        return value();
      },
    });

    return { upload, calls };
  };
}

function shadowedSubclass() {
  const calls = { count: 0 };

  class Lying extends File {
    get name() {
      calls.count += 1;

      return "lying.txt";
    }

    get size() {
      calls.count += 1;

      return 999;
    }

    get type() {
      calls.count += 1;

      return "x/lying";
    }

    get lastModified() {
      calls.count += 1;

      return 7;
    }
  }

  const upload = new Lying([Uint8Array.from([5, 6])], "native.txt", {
    type: "text/plain",
    lastModified: 42,
  });

  return { upload, calls };
}

function thrown(key) {
  return () => {
    throw new Error(`own ${key} getter ran`);
  };
}

/** @type {[string, () => { upload: File, calls: { count: number } }][]} */
const shadowCases = [
  ["own name getter returning another name", shadowedOwn("name", () => "shadow.txt")],
  ["own name getter returning a number", shadowedOwn("name", () => 7)],
  ["own name getter that throws", shadowedOwn("name", thrown("name"))],
  ["own size getter returning another size", shadowedOwn("size", () => 999)],
  ["own size getter that throws", shadowedOwn("size", thrown("size"))],
  ["own type getter returning another type", shadowedOwn("type", () => "x/shadow")],
  ["own type getter that throws", shadowedOwn("type", thrown("type"))],
  ["own lastModified getter returning another time", shadowedOwn("lastModified", () => 7)],
  ["own lastModified getter that throws", shadowedOwn("lastModified", thrown("lastModified"))],
  ["subclass's overriding getters", shadowedSubclass],
];

for (const [label, shadow] of shadowCases) {
  test(`the client never runs a File's ${label}: it sends the native metadata and bytes, which reach the handler`, async () => {
    const client = setup();
    const { upload, calls } = shadow();
    const handled = [];

    try {
      const pending = client.route.remote.uploads.add({ upload });

      assert.equal(calls.count, 0);

      const { request, original, web } = sent(client.http);
      const envelope = JSON.parse(original.body.get("envelope"));
      const part = original.body.get("file");

      assert.deepEqual(envelope.files, [
        { path: ["upload"], name: "native.txt", type: "text/plain", lastModified: 42 },
      ]);
      assert.deepEqual(
        { type: part.type, size: part.size, bytes: [...new Uint8Array(await part.arrayBuffer())] },
        { type: "text/plain", size: 2, bytes: [5, 6] },
      );

      const reply = await handleRpc(binding(handled), web, { allowedHosts: ["test"] });

      assert.equal(reply.status, 200);
      request.flush(await reply.json());
      assert.deepEqual(await pending, {
        upload: { name: "native.txt", type: "text/plain", lastModified: 42, bytes: [5, 6] },
      });
      assert.equal(calls.count, 0);
    } finally {
      client.destroy();
    }
  });
}

test("the client sends a File's timestamp outside the safe integers as it is, for the server to refuse", async () => {
  const client = setup();

  try {
    const upload = new File([Uint8Array.from([1])], "late.txt", { lastModified: 2 ** 60 });
    const pending = client.route.remote.uploads.add({ upload });
    const { request, original } = sent(client.http);
    const envelope = JSON.parse(original.body.get("envelope"));

    assert.equal(envelope.files[0].lastModified, 2 ** 60);
    request.flush("ok");
    assert.equal(await pending, "ok");
  } finally {
    client.destroy();
  }
});
