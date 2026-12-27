import {
  createRouteFactory,
  type RouteFactory,
  type StepSignature,
} from "@loozo/angular-router/_core";
import type { LaunchStep, LaunchSpec } from "./route-spec.js";

export const steps = [
  { name: "context", serverOnly: true, arity: { min: 1, max: 1 } },
  { name: "use", serverOnly: true, arity: { min: 1, max: null } },
  { name: "remote", serverOnly: true, arity: { min: 1, max: 1 } },
] as const;

// Both server entries must share one factory for routeContributions. The
// ordinary type hides the first step and never imports the optional peer.
interface ServerSpec extends Omit<LaunchSpec, "steps"> {
  readonly steps: readonly [LaunchStep<"effect", StepSignature, 1>, ...LaunchSpec["steps"]];
}

/**
 * Declares a route, like the router's `defineRoute`, with Launch's server steps offered
 * first: `.context(stage)`, then `.use(...middleware)`, then `.remote(build)`, each at most
 * once and in that order, before any router step.
 *
 * @remarks
 * Import it from `@loozo/angular-launch` except on an Effect root. Its steps are
 * server-only: generation strips them from the route's browser copy, and the server reads
 * them from `server.generated.ts`.
 *
 * - `.context(stage)` derives the route's context from its ancestors'. The stage receives
 *   `StageArgs` from `@loozo/angular-launch/server` and returns the route's whole context:
 *   spread the context above, `{ ...context, user }`, to keep its keys. It runs at most once
 *   per request scope, only when a call needs it.
 * - `.use(...middleware)` runs around this route's own procedures, after the stages and
 *   before input validation. Each entry is a shared `middleware()` or a bare async function,
 *   which receives the route's context typed. A child route's procedures don't run it.
 * - `.remote(({ query, mutation, stream, channel, file }) => ({ namespace: { … } }))` declares
 *   procedures in namespaces, each unique across the app and called at
 *   `/_rpc/<namespace>/<procedure>`. The route and its descendants see them as
 *   `injectRoute().remote.<namespace>` and as `remote` in their kept `resolve`, guards and
 *   `title`.
 *
 * Generation reads every step statically: write the chain as a direct default export, and
 * each `.remote()` callback as an arrow function destructuring the builders it uses,
 * returning a parenthesized object literal of namespaces whose procedures are direct
 * builder calls with inline options.
 *
 * @example
 * ```ts
 * import { defineRoute } from "@loozo/angular-launch";
 * import parent from "../route";
 *
 * export default defineRoute("todos", { parent })
 *   .remote(({ query }) => ({
 *     todos: {
 *       list: query({ handler: ({ context }) => context.db.todos.listForUser(context.user.id) }),
 *     },
 *   }))
 *   .resolve({ todos: ({ remote }) => remote.todos.list() });
 * ```
 */
export const defineRoute: RouteFactory<LaunchSpec> = createRouteFactory<ServerSpec>({
  steps: [{ name: "effect", serverOnly: true, arity: { min: 1, max: 1 } }, ...steps],
  // Authored routes only contribute server steps. Angular runs the generated copies.
  input: () => ({}),
  handle: () => ({}),
}) as unknown as RouteFactory<LaunchSpec>;
