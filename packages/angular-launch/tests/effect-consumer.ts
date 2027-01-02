import type { Schema } from "@loozo/angular-launch/server";
import { Context, Effect, Layer, ManagedRuntime } from "effect";
import { defineRoute as root } from "@loozo/angular-launch/effect";
import { defineRoute, type RemoteOf } from "@loozo/angular-launch";

class Session extends Context.Service<Session, string>()("Session") {}
class Cache extends Context.Service<Cache, string>()("Cache") {}
const session = Layer.succeed(Session, "alice");
const cache = Layer.succeed(Cache, "cached");
const runtime = ManagedRuntime.make(session);
const other = ManagedRuntime.make(cache);
const both = ManagedRuntime.make(Layer.merge(session, cache));
declare const usePrimary: boolean;
const readSession = Effect.map(Session, (user) => ({ user }));
const partial = root("", {}).effect(usePrimary ? runtime : other);
// @ts-expect-error The cache-only runtime cannot supply Session.
partial.context(() => readSession);
export const parent = root("", {})
  .effect(usePrimary ? runtime : both)
  .context(() => readSession);
export const todos = defineRoute("todos", { parent }).remote(({ query }) => ({
  todos: { current: query({ handler: ({ context }) => context.user }) },
}));
declare const client: RemoteOf<typeof todos>;
const _current: Promise<string> = client.todos.current();

partial.remote(({ query }) => ({
  invalid: {
    // @ts-expect-error One possible runtime lacks Session.
    missing: query({ handler: () => readSession }),
  },
}));
const routes = parent.remote(({ query, mutation }) => ({
  session: {
    read: query({ handler: () => readSession }),
    update: mutation({ handler: () => Effect.succeed({ saved: true }) }),
    // @ts-expect-error A domain error must be mapped.
    failure: query({ handler: () => Effect.fail(new Error("missing")) }),
    // @ts-expect-error An Effect success must still be JSON.
    invalid: query({ handler: () => Effect.succeed(new Date()) }),
    // @ts-expect-error This runtime does not guarantee Cache.
    cache: mutation({ handler: () => Effect.map(Cache, String) }),
  },
}));
declare const remote: RemoteOf<typeof routes>;
const _sessionResult: Promise<{ user: string }> = remote.session.read();
const _saved: Promise<{ saved: boolean }> = remote.session.update();

declare const data: Schema<{ id: string }, { id: string }>;
declare const findTodo: Effect.Effect<{ id: string }, { missing: string }, Session>;
export const todoRoute = parent.remote(({ query }) => ({
  todo: {
    find: query({
      errors: { NOT_FOUND: { status: 404, message: "Todo missing", data } },
      handler: ({ errors }) =>
        findTodo.pipe(Effect.mapError(({ missing }) => errors.NOT_FOUND({ id: missing }))),
    }),
  },
}));
declare const todoClient: RemoteOf<typeof todoRoute>;
const _result: Promise<{ id: string }> = todoClient.todo.find();

defineRoute("", {}).remote(({ query }) => ({
  unbound: {
    // @ts-expect-error An ordinary tree has no runtime, even for a service-free program.
    read: query({ handler: () => Effect.succeed("ok") }),
  },
}));
root("", {})
  .effect(runtime)
  .context(() => ({ "~effect/Effect": "legacy" }));

import { effectMiddleware } from "@loozo/angular-launch/server";
export const trace = effectMiddleware(({ next }) =>
  next().pipe(
    Effect.tapError((failure) => {
      if ("code" in failure) {
        // @ts-expect-error Error data stays private until validation.
        const _private = failure.data;
        return Effect.logWarning(failure.code);
      }
      return Effect.void;
    }),
    Effect.withSpan("todos"),
  ),
);
const needsSession = effectMiddleware(({ next }) => Effect.andThen(Session, next()));
parent.use(trace, needsSession).remote(({ query }) => ({
  wrapped: { read: query({ use: [trace, needsSession], handler: () => readSession }) },
}));
const needsCache = effectMiddleware(({ next }) => Effect.andThen(Cache, next()));
parent.remote(({ query }) => ({
  guarded: {
    read: query({
      use: [
        trace,
        // @ts-expect-error Only one possible runtime supplies Cache.
        needsCache,
      ],
      handler: () => readSession,
    }),
  },
}));
// @ts-expect-error Both possible runtimes must provide Session.
partial.use(needsSession);
// @ts-expect-error Effect middleware needs a bound runtime.
defineRoute("", {}).use(trace);
// @ts-expect-error A successful middleware must return the original token.
effectMiddleware(({ next }) => Effect.asVoid(next()));
// @ts-expect-error A recovered failure cannot become a successful void.
effectMiddleware(({ next }) => next().pipe(Effect.catch(() => Effect.void)));
root("", {})
  .effect(runtime)
  // @ts-expect-error No unmapped stage error.
  .context(() => Effect.fail(new Error("unmapped")));

import { callProcedure } from "@loozo/angular-launch/testing";
const context = { user: "bob" };
const call = await callProcedure(
  todoRoute,
  { namespace: "todo", procedure: "find" },
  { context, runtime },
);
if ("error" in call && call.error.code === "NOT_FOUND") {
  const _id: string = call.error.data.id;
}
if ("result" in call) {
  const _id: string = call.result.id;
}
const current = { namespace: "todos", procedure: "current" } as const;
// @ts-expect-error Even ordinary handlers on an Effect tree require a test runtime.
await callProcedure(todos, current, { context });
// @ts-expect-error The supplied runtime must provide Session.
await callProcedure(todos, current, { context, runtime: other });
// @ts-expect-error Explicit undefined cannot select the application runtime.
await callProcedure(todos, current, { context, runtime: undefined });

const fromSession = root("", {})
  .effect(runtime)
  .remote(({ query }) => ({
    lookup: { read: query({ handler: () => Effect.map(Session, String) }) },
  }));
const fromCache = root("", {})
  .effect(other)
  .remote(({ query }) => ({
    lookup: { read: query({ handler: () => Effect.map(Cache, String) }) },
  }));
const chosen = usePrimary ? fromSession : fromCache;
// @ts-expect-error The selected route might need Cache.
await callProcedure(chosen, { namespace: "lookup", procedure: "read" }, { context: {}, runtime });
await callProcedure(
  chosen,
  { namespace: "lookup", procedure: "read" },
  { context: {}, runtime: both },
);

declare const ordinaryContext: { then: string; user: string };
declare const schedule: { then: { at: number } };
defineRoute("", {}).context(() => ordinaryContext);
root("", {})
  .effect(runtime)
  .context(() => schedule);
// @ts-expect-error An unbound stage cannot execute a program.
defineRoute("", {}).context(() => Effect.succeed({ user: "alice" }));
// @ts-expect-error A promise cannot supply an Effect as the context.
defineRoute("", {}).context(async () => Effect.succeed({ user: "alice" }));
root("", {})
  .effect(runtime)
  // @ts-expect-error Binding does not make a promise of an Effect a stage.
  .context(async () => Effect.succeed({ user: "alice" }));

const stageRoot = root("", {}).effect(runtime);
stageRoot.context(() => Effect.succeed(schedule));
stageRoot.context(() => Effect.succeed(ordinaryContext));
stageRoot.context(async () => ordinaryContext);
stageRoot
  .context(() => Effect.promise(async () => ({ user: "alice" })))
  .remote(({ query }) => ({
    session: { read: query({ handler: ({ context }) => context.user }) },
  }));
// @ts-expect-error Dispatch would unwrap the promise before passing context to the handler.
stageRoot.context(() => Effect.sync(async () => ({ user: "alice" })));
// @ts-expect-error A child stage must also return its resolved context inside the Effect.
defineRoute("nested", { parent }).context(() => Effect.succeed(Promise.resolve(schedule)));
