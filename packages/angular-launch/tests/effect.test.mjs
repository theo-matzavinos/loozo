import { callProcedure } from "@loozo/angular-launch/testing";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { createRequestScope, handleRpc, runProcedure } from "../dist/server/dispatch.js";
import { test } from "node:test";
import { Cause, Context, Effect, Layer, ManagedRuntime, References } from "effect";
import { defineRoute as rootRoute } from "@loozo/angular-launch/effect";
import { defineRoute } from "@loozo/angular-launch";
import { effectMiddleware, forbidden } from "@loozo/angular-launch/server";
import { bindApplication } from "@loozo/angular-launch/_server";
import { createEffectExecution } from "@loozo/angular-launch/_effect";
import { launchChain } from "../dist/server/application.js";
import { createStageRunner } from "../dist/server/stages.js";

const Session = Context.Service("test/Session");

function bind(runtime, stage) {
  const parent = rootRoute("", {}).effect(runtime).context(stage);
  const child = defineRoute("todos", { parent })
    .context(({ context }) => Effect.succeed({ ...context, child: true }))
    .remote(({ query }) => ({ todos: { current: query({ handler: ({ context }) => context }) } }));
  const [record] = launchChain(child);
  assert.equal(record.effect, runtime);
  assert.equal(record.context, stage);
  const app = bindApplication(
    "todos",
    [
      [parent, "root"],
      [child, "todos"],
    ],
    { createEffectExecution },
  );
  return app.namespaces.todos.stages;
}

function request() {
  const request = new Request("https://example.test/todos");
  return createStageRunner({ request, signal: request.signal });
}

test("Effect stages share one request result and retain each application's services", async (t) => {
  assert.equal(rootRoute, defineRoute);
  let count = 0;
  const stage = () =>
    Effect.map(Session, (user) => {
      count++;
      return { user };
    });
  async function read(user) {
    const runtime = ManagedRuntime.make(Layer.succeed(Session, user));
    t.after(() => runtime.dispose());
    const stages = bind(runtime, stage);
    const run = request();
    const [first, second] = await Promise.all([run(stages, {}), run(stages, {})]);
    assert.deepEqual(first, { context: { user, child: true } });
    assert.equal(first, second);
    const again = await request()(stages, {});
    assert.deepEqual(again, first);
  }
  await Promise.all([read("alice"), read("bob")]);
  assert.equal(count, 4);
});

test("a stage's outcome survives, but a layer failing with the same error stays internal", async (t) => {
  const refusal = forbidden();
  const ready = ManagedRuntime.make(Layer.empty);
  const broken = ManagedRuntime.make(Layer.effect(Session, Effect.fail(refusal)));
  t.after(() => Promise.all([ready.dispose(), broken.dispose()]));
  const stage = () => Effect.fail(refusal);
  const denied = await request()(bind(ready, stage), {});
  assert.equal(denied.error, refusal);
  const failed = await request()(bind(broken, stage), {});
  assert.equal(failed.error.cause, refusal);
});

test("aborting a request interrupts its running context stage", { timeout: 5000 }, async (t) => {
  const runtime = ManagedRuntime.make(Layer.empty);
  t.after(() => runtime.dispose());
  const started = Promise.withResolvers();
  let stopped = false;
  const stages = bind(runtime, () =>
    Effect.sync(() => started.resolve()).pipe(
      Effect.andThen(Effect.never),
      Effect.onInterrupt(() =>
        Effect.sync(() => {
          stopped = true;
        }),
      ),
    ),
  );
  const controller = new AbortController();
  const run = createStageRunner({
    request: new Request("https://example.test"),
    signal: controller.signal,
  });
  const result = run(stages, {});
  await started.promise;
  controller.abort();
  const failure = await result;
  assert.equal(failure.failed, stages[0]);
  assert.equal(stopped, true);
});

test("the emitted route types check Effect services, failures and client results", () => {
  const file = fileURLToPath(new URL("./effect-consumer.ts", import.meta.url));
  const program = ts.createProgram([file], {
    module: ts.ModuleKind.NodeNext,
    target: ts.ScriptTarget.ES2022,
    strict: true,
    skipLibCheck: true,
    types: ["node"],
    noEmit: true,
  });
  const errors = ts.getPreEmitDiagnostics(program);
  assert.equal(
    errors.length,
    0,
    ts.formatDiagnostics(errors, ts.createCompilerHost(program.getCompilerOptions())),
  );
});

function application(runtime, build, ...use) {
  const parent = rootRoute("", {}).effect(runtime);
  let child = defineRoute("todos", { parent });
  if (use.length) {
    child = child.use(...use);
  }
  const route = child.remote((builders) => ({ todos: build(builders) }));
  const app = bindApplication(
    "todos",
    [
      [parent, "root"],
      [route, "todos"],
    ],
    { createEffectExecution },
  );
  return app;
}

function procedures(runtime, build, ...use) {
  const app = application(runtime, build, ...use);
  return (name, signal) => {
    const scope = createRequestScope(app, new Request("https://example.test/todos", { signal }));
    return runProcedure("/_rpc/todos/" + name, { input: null }, scope, app, scope.request);
  };
}

function postRead(app, signal, waitUntil) {
  return handleRpc(
    app,
    new Request("https://test/_rpc/todos/read", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://test" },
      body: '{"input":null}',
      signal,
    }),
    { allowedHosts: ["test"], waitUntil },
  );
}

for (const phase of ["stage", "query"]) {
  test(
    "HTTP " + phase + " logs defects and live interruptions but skips clean disconnects",
    { timeout: 5000 },
    async (t) => {
      const runtime = ManagedRuntime.make(Layer.empty);
      t.after(() => runtime.dispose());
      const log = t.mock.method(console, "error", () => {});
      for (const mode of ["live", "defect", "disconnect"]) {
        log.mock.resetCalls();
        const started = Promise.withResolvers();
        const controller = new AbortController();
        const cleanup = new Error("cleanup");
        const program =
          mode === "live"
            ? Effect.interrupt
            : Effect.sync(() => started.resolve()).pipe(
                Effect.andThen(Effect.never),
                Effect.onInterrupt(() => (mode === "defect" ? Effect.die(cleanup) : Effect.void)),
              );
        const parent = rootRoute("", {})
          .effect(runtime)
          .context(() => (phase === "stage" ? program : {}));
        const child = defineRoute("todos", { parent }).remote(({ query }) => ({
          todos: { read: query({ handler: () => program }) },
        }));
        const app = bindApplication(
          "todos",
          [
            [parent, "root"],
            [child, "todos"],
          ],
          { createEffectExecution },
        );
        const pending = postRead(app, controller.signal);
        if (mode !== "live") {
          await started.promise;
          controller.abort();
        }
        assert.equal((await pending).status, 500);
        assert.equal(log.mock.callCount(), mode === "disconnect" ? 0 : 1, mode);
        if (mode === "defect") {
          assert.ok(
            log.mock.calls[0].arguments[1].failure.reasons.some(
              (reason) => reason.defect === cleanup,
            ),
          );
        }
      }
    },
  );
}

test("HTTP Effect middleware preserves a thrown guard but not a defect", async (t) => {
  const runtime = ManagedRuntime.make(Layer.empty);
  t.after(() => runtime.dispose());
  t.mock.method(console, "error", () => {});
  for (const [guard, status] of [
    [
      () => {
        throw forbidden();
      },
      403,
    ],
    [() => Effect.fail(forbidden()), 403],
    [() => Effect.die(forbidden()), 500],
    [
      () =>
        Effect.sync(() => {
          throw forbidden();
        }),
      500,
    ],
  ]) {
    const app = application(
      runtime,
      ({ query }) => ({ read: query({ handler: () => "ok" }) }),
      effectMiddleware(guard),
    );
    assert.equal((await postRead(app)).status, status);
  }
});

for (const placement of ["route", "procedure"]) {
  test(
    "HTTP disconnect interrupts query setup in " + placement + " Effect middleware",
    { timeout: 5000 },
    async (t) => {
      const runtime = ManagedRuntime.make(Layer.empty);
      t.after(() => runtime.dispose());
      const log = t.mock.method(console, "error", () => {});
      const started = Promise.withResolvers();
      const release = Promise.withResolvers();
      let interrupted = false;
      let handled = false;
      const setup = effectMiddleware(({ next }) =>
        Effect.promise((signal) => {
          started.resolve(signal);
          return release.promise;
        }).pipe(
          Effect.onInterrupt(() =>
            Effect.sync(() => {
              interrupted = true;
            }),
          ),
          Effect.andThen(next()),
        ),
      );
      const app = application(
        runtime,
        ({ query }) => ({
          read: query({
            use: placement === "procedure" ? [setup] : [],
            handler: () => {
              handled = true;
              return "ok";
            },
          }),
        }),
        ...(placement === "route" ? [setup] : []),
      );
      const controller = new AbortController();
      const pending = postRead(app, controller.signal);
      const signal = await started.promise;
      controller.abort();
      try {
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(signal.aborted, true);
      } finally {
        release.resolve();
        await pending;
      }
      assert.equal(interrupted, true);
      assert.equal(handled, false);
      assert.equal(log.mock.callCount(), 0);
    },
  );
}

const errors = {
  NOT_FOUND: {
    status: 404,
    message: "Todo missing",
    data: { "~standard": { version: 1, vendor: "test", validate: (value) => ({ value }) } },
  },
};

test("a declared Effect failure exposes only its code and returns the validated error", async (t) => {
  const runtime = ManagedRuntime.make(Layer.empty);
  t.after(() => runtime.dispose());
  let original;
  const call = procedures(runtime, ({ query }) => ({
    read: query({
      errors,
      handler: ({ errors }) => {
        original = errors.NOT_FOUND({ id: "gone" });
        return Effect.fail(original);
      },
    }),
  }));
  const reply = await call("read");
  assert.equal(original.code, "NOT_FOUND");
  assert.equal("data" in original, false);
  assert.equal(Reflect.set(original, "code", "OTHER"), false);
  assert.deepEqual(reply, {
    status: 404,
    body: { error: { code: "NOT_FOUND", message: "Todo missing", data: { id: "gone" } } },
  });
});

test("disconnect interrupts a read but a started write completes", { timeout: 5000 }, async (t) => {
  const runtime = ManagedRuntime.make(Layer.empty);
  t.after(() => runtime.dispose());
  const reading = Promise.withResolvers();
  const writing = Promise.withResolvers();
  const release = Promise.withResolvers();
  let writes = 0;
  let interrupted = false;
  const call = procedures(runtime, ({ query, mutation }) => ({
    read: query({
      handler: () =>
        Effect.gen(function* () {
          reading.resolve();
          yield* Effect.never;
        }).pipe(
          Effect.onInterrupt(() =>
            Effect.sync(() => {
              interrupted = true;
            }),
          ),
        ),
    }),
    complete: mutation({
      use: [effectMiddleware(({ next }) => next().pipe(Effect.withSpan("complete")))],
      handler: () =>
        Effect.gen(function* () {
          writing.resolve();
          yield* Effect.promise(() => release.promise);
          return ++writes;
        }),
    }),
  }));
  t.mock.method(console, "error", () => {});
  const controller = new AbortController();
  const read = call("read", controller.signal);
  const write = call("complete", controller.signal);
  await Promise.all([reading.promise, writing.promise]);
  controller.abort();
  await read;
  assert.equal(interrupted, true);
  assert.equal(writes, 0);
  release.resolve();
  const reply = await write;
  assert.deepEqual(reply, { status: 200, body: 1 });
  await call("complete", controller.signal);
  assert.equal(writes, 1);
});

test("a failed service layer cannot send an outcome as its handler's refusal", async (t) => {
  const runtime = ManagedRuntime.make(Layer.effect(Session, Effect.fail(forbidden())));
  t.after(() => runtime.dispose());
  t.mock.method(console, "error", () => {});
  const call = procedures(runtime, ({ query }) => ({
    read: query({ handler: () => Effect.succeed("ok") }),
  }));
  const reply = await call("read");
  assert.equal(reply.status, 500);
  assert.equal(reply.body.error.code, "INTERNAL");
});

test(
  "disconnect during cold service initialization skips the first write instruction",
  { timeout: 5000 },
  async (t) => {
    const started = Promise.withResolvers();
    const ready = Promise.withResolvers();
    const runtime = ManagedRuntime.make(
      Layer.effect(
        Session,
        Effect.promise(() => {
          started.resolve();
          return ready.promise;
        }),
      ),
    );
    t.after(() => runtime.dispose());
    t.mock.method(console, "error", () => {});
    let writes = 0;
    const call = procedures(runtime, ({ mutation }) => ({
      complete: mutation({ handler: () => Effect.sync(() => ++writes) }),
    }));
    const controller = new AbortController();
    const pending = call("complete", controller.signal);
    await started.promise;
    controller.abort();
    ready.resolve("alice");
    await pending;
    assert.equal(writes, 0);
    const retry = await call("complete");
    assert.deepEqual(retry, { status: 200, body: 1 });
  },
);

test("ordinary JSON with Effect's marker key stays ordinary data", async (t) => {
  const runtime = ManagedRuntime.make(Layer.empty);
  t.after(() => runtime.dispose());
  const record = { "~effect/Effect": "legacy" };
  const call = procedures(runtime, ({ query }) => ({ read: query({ handler: () => record }) }));
  const reply = await call("read");
  assert.deepEqual(reply, { status: 200, body: record });
});

test("concurrent handlers inherit separate spans and annotations across promise middleware", async (t) => {
  const runtime = ManagedRuntime.make(Layer.succeed(Session, "alice"));
  t.after(() => runtime.dispose());
  let calls = 0;
  const trace = effectMiddleware(({ next }) => {
    const id = ++calls;
    return next().pipe(Effect.annotateLogs({ id }), Effect.withSpan("read-" + id));
  });
  const call = procedures(
    runtime,
    ({ query }) => ({
      read: query({
        use: [effectMiddleware(({ next }) => next().pipe(Effect.annotateLogs({ inside: true })))],
        handler: () =>
          Effect.gen(function* () {
            const span = yield* Effect.currentSpan;
            const annotations = yield* References.CurrentLogAnnotations;
            return { span: span.name, annotations, user: yield* Session };
          }),
      }),
    }),
    trace,
    async ({ next }) => {
      await Promise.resolve();
      return next();
    },
  );
  const replies = await Promise.all([call("read"), call("read")]);
  for (const [index, reply] of replies.entries()) {
    const id = index + 1;
    assert.deepEqual(reply, {
      status: 200,
      body: { span: "read-" + id, annotations: { id, inside: true }, user: "alice" },
    });
  }
});

test("nested Effect middleware preserves promise rejections, declared failures and defects", async (t) => {
  const runtime = ManagedRuntime.make(Layer.empty);
  t.after(() => runtime.dispose());
  const log = t.mock.method(console, "error", () => {});
  const denied = new Error("Access denied");
  const failures = [];
  const trace = effectMiddleware(({ next }) =>
    next().pipe(
      Effect.tapError((failure) => Effect.sync(() => failures.push(failure))),
      Effect.withSpan("trace"),
    ),
  );
  const call = procedures(
    runtime,
    ({ query }) => ({
      denied: query({
        handler: async () => {
          throw denied;
        },
      }),
      expected: query({
        errors,
        handler: ({ errors }) => Effect.fail(errors.NOT_FOUND({ id: "gone" })),
      }),
      defect: query({
        errors,
        handler: ({ errors }) => Effect.die(errors.NOT_FOUND({ id: "gone" })),
      }),
      fake: query({
        handler: () => Effect.fail(Object.assign(new Error(), { code: "INVALID_INPUT" })),
      }),
    }),
    async ({ next }) => {
      try {
        return await next();
      } catch (error) {
        if (error === denied) {
          throw forbidden();
        }
        throw error;
      }
    },
    trace,
    trace,
  );
  const responses = [];
  for (const name of ["denied", "expected", "defect", "fake"]) {
    const reply = await call(name);
    responses.push(reply.status);
  }
  assert.deepEqual(responses, [403, 404, 500, 500]);
  assert.equal(failures.length, 2);
  assert.equal(failures[0], failures[1]);
  assert.equal(failures[0].code, "NOT_FOUND");
  assert.equal(
    log.mock.calls.filter(({ arguments: [message] }) => message.includes("didn't rethrow")).length,
    1,
  );
});

test("a second execution of next fails without repeating the mutation", async (t) => {
  const runtime = ManagedRuntime.make(Layer.empty);
  t.after(() => runtime.dispose());
  t.mock.method(console, "error", () => {});
  let writes = 0;
  const call = procedures(
    runtime,
    ({ mutation }) => ({
      write: mutation({ handler: () => Effect.sync(() => ++writes) }),
    }),
    effectMiddleware(({ next }) => Effect.andThen(next(), next())),
  );
  const reply = await call("write");
  assert.equal(reply.status, 500);
  assert.equal(writes, 1);
});

test("failed cleanup keeps both causes without logging a swallowed refusal", async (t) => {
  const runtime = ManagedRuntime.make(Layer.empty);
  t.after(() => runtime.dispose());
  const log = t.mock.method(console, "error", () => {});
  const cleanup = new Error("cleanup");
  let refusal;
  let observed;
  const observe = effectMiddleware(({ next }) =>
    next().pipe(
      Effect.tapCause((cause) =>
        Effect.sync(() => {
          observed = cause;
        }),
      ),
    ),
  );
  const finalize = effectMiddleware(({ next }) =>
    next().pipe(Effect.ensuring(Effect.die(cleanup))),
  );
  const call = procedures(
    runtime,
    ({ query }) => ({
      read: query({
        errors,
        handler: ({ errors }) => {
          refusal = errors.NOT_FOUND({ id: "gone" });
          return Effect.fail(refusal);
        },
      }),
    }),
    observe,
    finalize,
  );
  const reply = await call("read");
  assert.equal(reply.status, 500);
  assert.deepEqual(
    observed.reasons.map((item) => item.defect),
    [refusal, cleanup],
  );
  assert.equal(log.mock.calls.length, 1);
});

test("failed initialization keeps diagnostic annotations private on the defect", async (t) => {
  const diagnostic = Context.Service("test/diagnostic");
  const cause = Cause.annotate(Cause.fail(forbidden()), Context.make(diagnostic, "private-id"));
  const runtime = ManagedRuntime.make(Layer.effect(Session, Effect.failCause(cause)));
  t.after(() => runtime.dispose());
  const log = t.mock.method(console, "error", () => {});
  const call = procedures(runtime, ({ query }) => ({
    read: query({ handler: () => Effect.succeed("ok") }),
  }));
  const reply = await call("read");
  assert.equal(reply.status, 500);
  assert.doesNotMatch(JSON.stringify(reply.body), /private-id/);
  const [reason] = log.mock.calls[0].arguments[1].failure.reasons;
  assert.equal(reason._tag, "Die");
  assert.equal(reason.annotations.get(diagnostic.key), "private-id");
});

test("callProcedure requires a runtime and uses it for child stages, middleware and handlers", async (t) => {
  let starts = 0;
  const app = ManagedRuntime.make(
    Layer.effect(
      Session,
      Effect.sync(() => {
        starts++;
        return "production";
      }),
    ),
  );
  const runtime = ManagedRuntime.make(Layer.succeed(Session, "test"));
  t.after(() => Promise.all([app.dispose(), runtime.dispose()]));
  const parent = rootRoute("", {})
    .effect(app)
    .context(() => Effect.die("unexpected root lookup"));
  let seen;
  const trace = effectMiddleware(({ next }) =>
    Effect.gen(function* () {
      seen = yield* Session;
      return yield* next();
    }),
  );
  const child = defineRoute("todos", { parent })
    .context(({ context }) => Effect.map(Session, (stage) => ({ ...context, stage })))
    .use(trace)
    .remote(({ query }) => ({
      todos: {
        read: query({
          handler: ({ context }) => Effect.map(Session, (handler) => ({ ...context, handler })),
        }),
        plain: query({ handler: () => "plain" }),
      },
      archive: {
        read: query({ handler: () => "archived" }),
        plain: query({ handler: () => "archived plain" }),
      },
    }));
  const context = { user: "alice" };
  for (const options of [{ context }, { context, runtime: undefined }]) {
    await assert.rejects(
      callProcedure(child, { namespace: "todos", procedure: "plain" }, options),
      /explicit Effect runtime/,
    );
  }
  const selector = { namespace: "todos", procedure: "read" };
  const first = callProcedure(child, selector, { context, runtime });
  selector.procedure = "plain";
  const second = callProcedure(child, selector, { context, runtime });
  selector.namespace = "archive";
  const third = callProcedure(child, selector, { context, runtime });
  const [reply, plain, archived] = await Promise.all([first, second, third]);
  assert.equal(archived.result, "archived plain");
  assert.equal(plain.result, "plain");
  assert.deepEqual(reply.result, { user: "alice", stage: "test", handler: "test" });
  assert.equal(seen, "test");
  assert.equal(starts, 0);
});

test("callProcedure selects services before a caller can reuse its options", async (t) => {
  const alice = ManagedRuntime.make(Layer.succeed(Session, "alice"));
  const bob = ManagedRuntime.make(Layer.succeed(Session, "bob"));
  t.after(() => Promise.all([alice.dispose(), bob.dispose()]));
  const route = rootRoute("", {})
    .effect(alice)
    .remote(({ query }) => ({
      todos: { user: query({ handler: () => Effect.map(Session, String) }) },
    }));
  const options = { context: {}, runtime: alice };
  const first = callProcedure(route, { namespace: "todos", procedure: "user" }, options);
  options.runtime = bob;
  const second = callProcedure(route, { namespace: "todos", procedure: "user" }, options);
  const replies = await Promise.all([first, second]);
  assert.deepEqual(
    replies.map((reply) => reply.result),
    ["alice", "bob"],
  );
});

test(
  "query disconnect keeps middleware open through cleanup and reports only real failures",
  { timeout: 5000 },
  async (t) => {
    const runtime = ManagedRuntime.make(Layer.empty);
    t.after(() => runtime.dispose());
    const log = t.mock.method(console, "error", () => {});
    for (const fail of [false, true]) {
      const started = Promise.withResolvers();
      const release = Promise.withResolvers();
      const order = [];
      const cleanup = new Error("cleanup failed");
      const app = application(
        runtime,
        ({ query }) => ({
          read: query({
            handler: () =>
              Effect.gen(function* () {
                started.resolve();
                yield* Effect.never;
              }).pipe(
                Effect.onInterrupt(() =>
                  Effect.andThen(
                    Effect.promise(async () => {
                      await release.promise;
                      order.push("handler");
                    }),
                    fail ? Effect.die(cleanup) : Effect.void,
                  ),
                ),
              ),
          }),
        }),
        effectMiddleware(({ next }) =>
          next().pipe(
            Effect.withSpan("read"),
            Effect.ensuring(Effect.sync(() => order.push("middleware"))),
          ),
        ),
      );
      const controller = new AbortController();
      const settled = Promise.withResolvers();
      const pending = postRead(app, controller.signal, settled.resolve);
      await started.promise;
      controller.abort();
      await new Promise((resolve) => setImmediate(resolve));
      release.resolve();
      await pending;
      await settled.promise;
      assert.deepEqual(order, ["handler", "middleware"]);
      assert.equal(log.mock.callCount(), fail ? 1 : 0);
      const swallowed = log.mock.calls.filter(({ arguments: [message] }) =>
        message.includes("didn't rethrow"),
      );
      assert.equal(swallowed.length, fail ? 1 : 0);
      if (fail) {
        assert.ok(
          swallowed[0].arguments[1].failure.reasons.some((reason) => reason.defect === cleanup),
        );
      }
    }
  },
);
