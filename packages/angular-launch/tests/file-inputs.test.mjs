// File inputs in mutations, on the server: the multipart body handleRequest decodes, the
// envelope rule runProcedure applies on every transport, and the rendering backend's gate
// (SPEC §Validation, §HTTP request checks, §SSR).
import "@angular/compiler";
import assert from "node:assert/strict";
import { test } from "node:test";
import { DOCUMENT, REQUEST, REQUEST_CONTEXT, createEnvironmentInjector } from "@angular/core";
import { FetchBackend, HttpBackend, HttpClient } from "@angular/common/http";
import { runInInjectionContext } from "@angular/core";
import { defineRoute } from "../dist/index.js";
import { middleware } from "../dist/server/index.js";
import { createRequestScope, handleRpc } from "../dist/server/generated.js";
import { finishLaunchRendering, provideRenderingBackend } from "../dist/server/backend.js";
import { injectClient } from "../dist/remote-client.js";
import { callProcedure } from "../dist/testing/index.js";
import { application } from "./fixtures/application.mjs";

const origin = "http://test";
const invalidInput = {
  error: { code: "INVALID_INPUT", message: "Invalid RPC input", data: { issues: [] } },
};

function file(bytes, name = "a.bin", type = "application/octet-stream", lastModified = 12345) {
  return new File([Uint8Array.from(bytes)], name, { type, lastModified });
}

// Files whose own or subclass getters shadow the platform's metadata, each counting its runs.
// Launch reads the native accessors and copies the native bytes, so none runs and the schema
// sees `nativeView`.
const nativeView = {
  name: "native.txt",
  type: "text/plain",
  lastModified: 42,
  bytes: [5, 6],
  size: 2,
};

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

// What a schema, middleware or handler can observe of a value, asserting every File in it is
// the runtime's own base File and every object a plain one.
async function describe(value) {
  if (value instanceof File) {
    assert.equal(Object.getPrototypeOf(value), File.prototype);
    // Node's own File keeps its slots under symbols; a caller's own property has a name.
    assert.deepEqual(Object.getOwnPropertyNames(value), []);

    return {
      file: value.name,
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

// A mutation and a query that record what their schema, procedure middleware and handler
// receive; the root stage counts.
function recording() {
  const seen = { stages: 0, holds: 0, calls: [] };
  const schema = (step) => ({
    "~standard": {
      version: 1,
      vendor: "test",
      async validate(input) {
        seen.calls.push([step, await describe(input)]);

        return { value: input };
      },
    },
  });
  const app = application("file-inputs", {
    context: () => {
      seen.stages += 1;

      return {};
    },
    namespaces: {
      files: {
        build: ({ query, mutation }) => ({
          write: mutation({
            input: schema("schema"),
            use: [
              middleware(async ({ input, next }) => {
                seen.calls.push(["middleware", await describe(input)]);

                return next();
              }),
            ],
            handler: async ({ input }) => {
              seen.calls.push(["handler", await describe(input)]);

              return "written";
            },
          }),
          read: query({ input: schema("query schema"), handler: () => "read" }),
        }),
      },
    },
  });

  return { app, seen };
}

// An entry's envelope metadata: every key but its part, extra ones included.
function metadataOf(entry) {
  const metadata = {};

  for (const [key, value] of Object.entries(entry)) {
    if (key !== "part") {
      metadata[key] = value;
    }
  }

  return metadata;
}

function fileForm(input, files, parts = files.map(({ part }) => part)) {
  const form = new FormData();

  form.append("envelope", JSON.stringify({ input, files: files.map(metadataOf) }));

  for (const part of parts) {
    form.append("file", part, "blob");
  }

  return form;
}

function entry(path, part, { name = "a.bin", type = "text/plain", lastModified = 7 } = {}) {
  return { path, name, type, lastModified, part };
}

function postForm(body, headers = {}, procedure = "write") {
  return new Request(`${origin}/_rpc/files/${procedure}`, {
    method: "POST",
    headers: { origin, ...headers },
    body,
    duplex: "half",
  });
}

async function send(app, request, options = {}) {
  const response = await handleRpc(app, request, { allowedHosts: ["test"], ...options });

  return { status: response.status, body: await response.json() };
}

const roundTrips = [
  {
    label: "a top-level File",
    input: null,
    files: [entry([], file([0, 1, 255]), { name: "top.bin", type: "application/pdf" })],
    expected: { file: "top.bin", type: "application/pdf", lastModified: 7, bytes: [0, 1, 255] },
  },
  {
    label: "a nested File",
    input: { label: "Q3", notes: { upload: { file: null } } },
    files: [entry(["notes", "upload", "file"], file([9]), { name: "résumé ✓.pdf" })],
    expected: {
      label: "Q3",
      notes: {
        upload: {
          file: { file: "résumé ✓.pdf", type: "text/plain", lastModified: 7, bytes: [9] },
        },
      },
    },
  },
  {
    label: "Files in an array beside other values",
    input: [null, "hello", null],
    files: [
      entry([0], file([1]), { name: "", type: "", lastModified: 0 }),
      entry([2], file([2, 3]), { name: "trailing\\", lastModified: -5 }),
    ],
    expected: [
      { file: "", type: "", lastModified: 0, bytes: [1] },
      "hello",
      { file: "trailing\\", type: "text/plain", lastModified: -5, bytes: [2, 3] },
    ],
  },
  {
    label: "several Files beside an own __proto__ key",
    input: JSON.parse('{"__proto__":{"data":true},"file":null,"more":null}'),
    files: [entry(["file"], file([])), entry(["more"], file([4]))],
    expected: JSON.parse(
      '{"__proto__":{"data":true},"file":{"file":"a.bin","type":"text/plain","lastModified":7,"bytes":[]},"more":{"file":"a.bin","type":"text/plain","lastModified":7,"bytes":[4]}}',
    ),
  },
  {
    label: "a File under an own __proto__ key",
    input: JSON.parse('{"__proto__":{"upload":null},"other":1}'),
    files: [entry(["__proto__", "upload"], file([5]), { name: ";leading" })],
    expected: JSON.parse(
      '{"__proto__":{"upload":{"file":";leading","type":"text/plain","lastModified":7,"bytes":[5]}},"other":1}',
    ),
  },
];

for (const { label, input, files, expected } of roundTrips) {
  test(`over HTTP, a multipart mutation hands ${label} to the schema, middleware and handler`, async () => {
    const { app, seen } = recording();
    const reply = await send(app, postForm(fileForm(input, files)));

    assert.deepEqual(reply, { status: 200, body: "written" });
    assert.equal(seen.stages, 1);
    assert.deepEqual(
      seen.calls,
      ["schema", "middleware", "handler"].map((step) => [step, expected]),
    );

    if (expected !== null && typeof expected === "object" && Object.hasOwn(expected, "__proto__")) {
      const [, received] = seen.calls[0];

      assert.ok(Object.hasOwn(received, "__proto__"));
    }
  });
}

const refusals = [
  [
    "no envelope",
    () => {
      const form = new FormData();

      form.append("file", file([1]), "blob");

      return form;
    },
  ],
  [
    "the envelope after a file",
    () => {
      const form = new FormData();

      form.append("file", file([1]), "blob");
      form.append(
        "envelope",
        JSON.stringify({ input: null, files: [{ path: [], name: "", type: "", lastModified: 0 }] }),
      );

      return form;
    },
  ],
  [
    "a file entry more than files lists",
    () => fileForm(null, [entry([], file([1]))], [file([1]), file([2])]),
  ],
  [
    "a file entry fewer than files lists",
    () =>
      fileForm(
        { a: null, b: null },
        [entry(["a"], file([1])), entry(["b"], file([2]))],
        [file([1])],
      ),
  ],
  [
    "an entry named other than file",
    () => {
      const form = fileForm(null, [entry([], file([1]))], []);

      form.append("upload", file([1]), "blob");

      return form;
    },
  ],
  [
    "a string where a file goes",
    () => {
      const form = fileForm(null, [entry([], file([1]))], []);

      form.append("file", "not a file");

      return form;
    },
  ],
  [
    "an envelope that isn't JSON",
    () => {
      const form = new FormData();

      form.append("envelope", "{input:null");
      form.append("file", file([1]), "blob");

      return form;
    },
  ],
  [
    "an envelope with an extra key",
    () => {
      const form = new FormData();

      form.append(
        "envelope",
        JSON.stringify({
          input: null,
          files: [{ path: [], name: "", type: "", lastModified: 0 }],
          extra: 1,
        }),
      );
      form.append("file", file([1]), "blob");

      return form;
    },
  ],
  ["an empty files list", () => fileForm(null, [])],
  ["metadata with an extra key", () => fileForm(null, [{ ...entry([], file([1])), size: 1 }])],
  [
    "metadata without lastModified",
    () => {
      const { lastModified: _, ...rest } = entry([], file([1]));

      return fileForm(null, [rest]);
    },
  ],
  [
    "a non-integer lastModified",
    () => fileForm(null, [entry([], file([1]), { lastModified: 1.5 })]),
  ],
  ["a name that isn't a string", () => fileForm(null, [entry([], file([1]), { name: 5 })])],
  [
    "a path to a value that isn't null",
    () => fileForm({ file: "here" }, [entry(["file"], file([1]))]),
  ],
  ["a path to a missing key", () => fileForm({}, [entry(["file"], file([1]))])],
  ["an index out of range", () => fileForm([null], [entry([1], file([1]))])],
  ["a string segment into an array", () => fileForm([null], [entry(["0"], file([1]))])],
  ["a number segment into an object", () => fileForm({ 0: null }, [entry([0], file([1]))])],
  ["a negative index", () => fileForm([null], [entry([-1], file([1]))])],
  [
    "a duplicate path",
    () => fileForm({ file: null }, [entry(["file"], file([1])), entry(["file"], file([2]))]),
  ],
  [
    "a path below another",
    () =>
      fileForm({ file: null }, [entry(["file"], file([1])), entry(["file", "name"], file([2]))]),
  ],
  [
    "a path above another",
    () =>
      fileForm({ files: [null] }, [entry(["files", 0], file([1])), entry(["files"], file([2]))]),
  ],
  ["a path that isn't an array", () => fileForm(null, [entry("file", file([1]))])],
  // A string path would walk its characters: here they lead to a null.
  [
    "a path that's a string its characters could walk",
    () => fileForm({ f: { i: { l: { e: null } } } }, [entry("file", file([1]))]),
  ],
  ["a type that isn't a string", () => fileForm(null, [entry([], file([1]), { type: 5 })])],
  [
    "the envelope under another name",
    () => {
      const form = new FormData();

      form.append(
        "meta",
        JSON.stringify({
          input: null,
          files: [{ path: [], name: "", type: "", lastModified: 0 }],
        }),
      );
      form.append("file", file([1]), "blob");

      return form;
    },
  ],
];

for (const [label, build] of /** @type {[string, () => FormData][]} */ (refusals)) {
  test(`over HTTP, a multipart body with ${label} is INVALID_INPUT before any stage`, async () => {
    const { app, seen } = recording();
    const reply = await send(app, postForm(build()));

    assert.deepEqual(reply, { status: 400, body: invalidInput });
    assert.equal(seen.stages, 0);
    assert.deepEqual(seen.calls, []);
  });
}

test("over HTTP, a query sent a well-formed file form is INVALID_INPUT before any stage", async () => {
  const { app, seen } = recording();
  const reply = await send(app, postForm(fileForm(null, [entry([], file([1]))]), {}, "read"));

  assert.deepEqual(reply, { status: 400, body: invalidInput });
  assert.equal(seen.stages, 0);
  assert.deepEqual(seen.calls, []);
});

// A multipart body that counts the reads asked of it.
async function countedMultipart(headers) {
  const form = fileForm(null, [entry([], file([1, 2, 3]))]);
  const encoded = new Request(origin, { method: "POST", body: form });
  const bytes = new Uint8Array(await encoded.arrayBuffer());
  const counts = { pulls: 0 };
  const body = new ReadableStream(
    {
      pull(controller) {
        counts.pulls += 1;
        controller.enqueue(bytes);
        controller.close();
      },
    },
    { highWaterMark: 0 },
  );

  return {
    counts,
    request: postForm(body, { "content-type": encoded.headers.get("content-type"), ...headers }),
  };
}

test("a multipart mutation meets the same-origin check: an unlisted cross-site page is FORBIDDEN without reading the body", async () => {
  const { app, seen } = recording();
  const { request, counts } = await countedMultipart({
    origin: "https://evil.test",
    "sec-fetch-site": "cross-site",
  });
  const previous = console.error;

  console.error = () => {};

  try {
    const reply = await send(app, request, { waitUntil: () => (seen.holds += 1) });

    assert.equal(reply.status, 403);
    assert.equal(reply.body.error.code, "FORBIDDEN");
  } finally {
    console.error = previous;
  }

  assert.equal(counts.pulls, 0);
  assert.equal(seen.stages, 0);
  assert.equal(seen.holds, 0);
});

for (const [label, headers, options] of /** @type {[string, Record<string, string>, object][]} */ ([
  ["a matching Origin and no Fetch Metadata", { origin }, {}],
  [
    "an allowedOrigins entry, even cross-site",
    { origin: "https://app.example", "sec-fetch-site": "cross-site" },
    { allowedOrigins: ["https://app.example"] },
  ],
])) {
  test(`a multipart mutation passes the same-origin check with ${label}`, async () => {
    const { app, seen } = recording();
    const { request } = await countedMultipart(headers);
    const reply = await send(app, request, options);

    assert.deepEqual(reply, { status: 200, body: "written" });
    assert.equal(seen.stages, 1);
  });
}

// callProcedure: the same envelope rule without HTTP.

function procedureRoute(seen) {
  const echo = {
    "~standard": {
      version: 1,
      vendor: "test",
      async validate(input) {
        seen.push(["schema", await describe(input)]);

        return { value: input };
      },
    },
  };

  return defineRoute("files", {}).remote(({ query, mutation }) => ({
    files: {
      write: mutation({
        input: echo,
        use: [
          middleware(async ({ input, next }) => {
            seen.push(["middleware", await describe(input)]);

            return next();
          }),
        ],
        handler: async ({ input }) => {
          seen.push(["handler", await describe(input)]);

          return "written";
        },
      }),
      read: query({ input: echo, handler: () => "read" }),
    },
  }));
}

test("callProcedure hands a mutation's Files, top-level, nested and in arrays, to its schema, middleware and handler", async () => {
  for (const [input, expected] of [
    [
      file([1, 2], "a.txt", "text/plain", 5),
      { file: "a.txt", type: "text/plain", lastModified: 5, bytes: [1, 2] },
    ],
    [
      { nested: { file: file([3]) } },
      {
        nested: {
          file: {
            file: "a.bin",
            type: "application/octet-stream",
            lastModified: 12345,
            bytes: [3],
          },
        },
      },
    ],
    [
      [file([4]), "x"],
      [{ file: "a.bin", type: "application/octet-stream", lastModified: 12345, bytes: [4] }, "x"],
    ],
  ]) {
    const seen = [];
    const call = await callProcedure(procedureRoute(seen), "files", "write", {
      context: {},
      input,
    });

    assert.deepEqual(
      { status: call.status, result: call.result },
      { status: 200, result: "written" },
    );
    assert.deepEqual(
      seen,
      ["schema", "middleware", "handler"].map((step) => [step, expected]),
    );
  }
});

// describe() asserts each File the schema sees is a base File with no own named keys.
test("callProcedure rebuilds a File with an own property as a base File without it", async () => {
  const tagged = file([1], "tagged.txt");

  tagged.owner = "me";

  const seen = [];
  const call = await callProcedure(procedureRoute(seen), "files", "write", {
    context: {},
    input: { tagged },
  });

  assert.equal(call.status, 200);
  assert.deepEqual(seen[0], [
    "schema",
    {
      tagged: {
        file: "tagged.txt",
        type: "application/octet-stream",
        lastModified: 12345,
        bytes: [1],
      },
    },
  ]);
});

test("callProcedure rebuilds a File subclass instance as a base File without its members", async () => {
  class Upload extends File {
    checksum = "abc";
  }

  const seen = [];
  const call = await callProcedure(procedureRoute(seen), "files", "write", {
    context: {},
    input: { upload: new Upload([Uint8Array.from([2])], "upload.txt", { lastModified: 9 }) },
  });

  assert.equal(call.status, 200);
  assert.deepEqual(seen[0], [
    "schema",
    { upload: { file: "upload.txt", type: "", lastModified: 9, bytes: [2] } },
  ]);
});

test("callProcedure truncates a fractional lastModified, as a browser's File holds it", async () => {
  const seen = [];
  const call = await callProcedure(procedureRoute(seen), "files", "write", {
    context: {},
    input: {
      fraction: new File([], "fraction.txt", { lastModified: 1.5 }),
      negative: new File([], "negative.txt", { lastModified: -1.5 }),
    },
  });

  assert.equal(call.status, 200);
  assert.deepEqual(seen[0], [
    "schema",
    {
      fraction: { file: "fraction.txt", type: "", lastModified: 1, bytes: [] },
      negative: { file: "negative.txt", type: "", lastModified: -1, bytes: [] },
    },
  ]);
});

// A mutation whose schema records what it can read of `input.upload`, size included.
function sizingRoute(seen) {
  return defineRoute("files", {}).remote(({ mutation }) => ({
    files: {
      write: mutation({
        input: {
          "~standard": {
            version: 1,
            vendor: "test",
            async validate(input) {
              const { file: name, ...rest } = await describe(input.upload);

              seen.push({ name, ...rest, size: input.upload.size });

              return { value: input };
            },
          },
        },
        handler: () => "written",
      }),
    },
  }));
}

for (const [label, shadow] of shadowCases) {
  test(`callProcedure never runs a File's ${label}, and the schema sees the native metadata, size and bytes`, async () => {
    const { upload, calls } = shadow();
    const seen = [];
    const call = await callProcedure(sizingRoute(seen), "files", "write", {
      context: {},
      input: { upload },
    });

    assert.equal(calls.count, 0);
    assert.equal(call.status, 200);
    assert.deepEqual(seen, [nativeView]);
  });
}

test("callProcedure refuses a File in a query's input with INVALID_INPUT before its schema", async () => {
  const seen = [];
  const call = await callProcedure(procedureRoute(seen), "files", "read", {
    context: {},
    input: { file: file([1]) },
  });

  assert.deepEqual({ status: call.status, error: call.error }, { status: 400, ...invalidInput });
  assert.deepEqual(seen, []);
});

// A browser File can hold a timestamp the wire can't carry: every transport refuses it.
/** @type {[string, number][]} */
const unsafeTimestamps = [
  ["2 ** 60", 2 ** 60],
  ["Number.MAX_VALUE", Number.MAX_VALUE],
];
/** @type {[string, string, (upload: File | null) => unknown, (string | number)[]][]} */
const unsafeCases = [
  ["a mutation's top-level File", "write", (upload) => upload, []],
  ["a mutation's nested File", "write", (upload) => ({ notes: { upload } }), ["notes", "upload"]],
  ["a query's File", "read", (upload) => ({ upload }), ["upload"]],
];

for (const [timestamp, lastModified] of unsafeTimestamps) {
  for (const [label, procedure, inputOf, path] of unsafeCases) {
    test(`callProcedure refuses ${label} whose lastModified is ${timestamp} with INVALID_INPUT before its schema`, async () => {
      const seen = [];
      const upload = new File([Uint8Array.from([1])], "late.txt", { lastModified });
      const call = await callProcedure(procedureRoute(seen), "files", procedure, {
        context: {},
        input: inputOf(upload),
      });

      assert.deepEqual(
        { status: call.status, error: call.error },
        { status: 400, ...invalidInput },
      );
      assert.deepEqual(seen, []);
    });

    test(`over HTTP, ${label} whose lastModified is ${timestamp} is INVALID_INPUT before any stage`, async () => {
      const { app, seen } = recording();
      const input = JSON.parse(JSON.stringify(inputOf(null)));
      // As the client sends it: truncated, out of range, in the envelope.
      const form = fileForm(input, [
        entry(path, file([1]), {
          name: "late.txt",
          type: "",
          lastModified: Math.trunc(lastModified),
        }),
      ]);
      const reply = await send(app, postForm(form, {}, procedure));

      assert.deepEqual(reply, { status: 400, body: invalidInput });
      assert.equal(seen.stages, 0);
      assert.deepEqual(seen.calls, []);
    });
  }
}

// The rendering backend: a generated mutation with Files reaches the mutation refusal.

function renderingBackend(app, { prerendering = false } = {}) {
  let scope = null;
  let nativeRequest = null;

  if (!prerendering) {
    scope = createRequestScope(app, new Request(`${origin}/page`));
    nativeRequest = scope.request;
  }

  const parent = createEnvironmentInjector([]);
  const backend = createEnvironmentInjector(
    [
      { provide: REQUEST_CONTEXT, useValue: scope },
      { provide: REQUEST, useValue: nativeRequest },
      { provide: DOCUMENT, useValue: { location: { href: `${origin}/page` } } },
      {
        provide: FetchBackend,
        useValue: {
          handle: () => {
            throw new Error("Unexpected fallback");
          },
        },
      },
      provideRenderingBackend(app),
    ],
    parent,
  );
  const http = new HttpClient(backend.get(HttpBackend));
  const injector = createEnvironmentInjector([{ provide: HttpClient, useValue: http }], backend);
  const client = runInInjectionContext(injector, () =>
    injectClient({
      files: {
        methods: [
          { name: "write", input: true, kind: "mutation", errors: [] },
          { name: "read", input: true, kind: "query", errors: [] },
        ],
      },
    }),
  );
  // A stand-in for the bootstrapped application finishLaunchRendering receives.
  const app_ = {
    injector: backend,
    components: [{}],
    whenStable: async () => {},
    destroy: () => {},
  };

  return {
    client,
    http,
    app: app_,
    destroy() {
      injector.destroy();
      backend.destroy();
      parent.destroy();
    },
  };
}

async function rejection(promise) {
  try {
    await promise;
  } catch (error) {
    return error;
  }

  assert.fail("Expected a rejection");
}

for (const prerendering of [false, true]) {
  const mode = prerendering ? "prerendering" : "live SSR";

  test(`during ${mode}, a generated mutation with Files is FORBIDDEN before any stage`, async () => {
    const { app, seen } = recording();
    const rendering = renderingBackend(app, { prerendering });

    try {
      const error = await rejection(rendering.client.files.write({ upload: file([1]) }));

      assert.ok(rendering.client.files.write.isError(error));
      assert.equal(error.code, "FORBIDDEN");
      assert.equal(seen.stages, 0);
      assert.deepEqual(seen.calls, []);

      if (prerendering) {
        await assert.rejects(finishLaunchRendering(rendering.app), (fault) => {
          assert.match(fault.message, /\/_rpc\/files\/write answered 403/);

          return true;
        });
      } else {
        assert.equal(await finishLaunchRendering(rendering.app), rendering.app);
      }
    } finally {
      rendering.destroy();
    }
  });
}

for (const [
  label,
  send,
] of /** @type {[string, (http: HttpClient, form: FormData) => import("rxjs").Observable<unknown>][]} */ ([
  ["sent to a query", (http, form) => http.post("/_rpc/files/read", form)],
  [
    "with an explicit multipart/form-data Content-Type",
    (http, form) =>
      http.post("/_rpc/files/write", form, { headers: { "content-type": "multipart/form-data" } }),
  ],
  [
    "with an explicit application/json Content-Type",
    (http, form) =>
      http.post("/_rpc/files/write", form, { headers: { "content-type": "application/json" } }),
  ],
])) {
  test(`during SSR, FormData ${label} is INVALID_INPUT before any stage`, async () => {
    const { app, seen } = recording();
    const rendering = renderingBackend(app);

    try {
      const error = await new Promise((resolve) => {
        send(rendering.http, fileForm(null, [entry([], file([1]))])).subscribe({
          next: () => resolve(undefined),
          error: resolve,
        });
      });

      assert.equal(error?.status, 400);
      assert.deepEqual(error.error, invalidInput);
      assert.equal(seen.stages, 0);
      assert.deepEqual(seen.calls, []);
    } finally {
      rendering.destroy();
    }
  });
}

test("during SSR, a generated mutation with a File whose own getters throw reaches the FORBIDDEN refusal, running none of them", async () => {
  const { app, seen } = recording();
  const rendering = renderingBackend(app);
  const upload = file([5, 6], "native.txt", "text/plain", 42);
  let calls = 0;

  for (const key of ["name", "size", "type", "lastModified"]) {
    Object.defineProperty(upload, key, {
      get() {
        calls += 1;

        throw new Error(`own ${key} getter ran`);
      },
    });
  }

  try {
    const error = await rejection(rendering.client.files.write({ upload }));

    assert.equal(calls, 0);
    assert.ok(rendering.client.files.write.isError(error));
    assert.equal(error.code, "FORBIDDEN");
    assert.equal(seen.stages, 0);
  } finally {
    rendering.destroy();
  }
});
