import type { ContributionOf, RouteFactory, StepSignature } from "@loozo/angular-router/_core";
import type { Effect, ManagedRuntime } from "effect";
import type { JsonShape } from "./json.js";
import type { ChainRuntime, RouteTypes } from "./effect-types.js";
import { defineRoute as factory } from "./route.js";
import type { LaunchStep, LaunchSpec } from "./route-spec.js";
import type {
  DeclaredError,
  EffectMiddlewareDefinition,
  MiddlewareArgs,
  MiddlewareResult,
} from "./server/definitions.js";
import type { OutcomeError } from "./server/outcomes.js";

declare module "./effect-types.js" {
  interface EffectIntegration {
    readonly types: EffectRouteTypes;
  }
}

type Services<Runtime> = [Runtime] extends [never]
  ? never
  : [Runtime] extends [ManagedRuntime.ManagedRuntime<infer Provided, unknown>]
    ? Provided
    : never;

// Effects are objects too. Exclude them from both ordinary return paths,
// including Promise<Effect>, which Launch would otherwise take as context.
type Context = object &
  ({ readonly [Key in Effect.TypeId]?: never } | { readonly [Symbol.iterator]?: never });
// A data property named then does not make a context a promise. Functions
// have Symbol.hasInstance, so a then method must satisfy the PromiseLike arm.
type ThenData =
  | string
  | number
  | boolean
  | bigint
  | symbol
  | null
  | undefined
  | (object & { readonly [Symbol.hasInstance]?: never });
type ResolvedContext = Context & { readonly then?: ThenData };
type Stage<Runtime> =
  | ResolvedContext
  | PromiseLike<Context>
  | ([Runtime] extends [never]
      ? never
      : Effect.Effect<ResolvedContext, OutcomeError, Services<Runtime>>);
type Success<Value> = Value extends Effect.Effect<infer Result, unknown, unknown> ? Result : Value;

// Infer requirements from the returned program, without letting them widen
// the services or declared errors inferred from the rest of the route.
type IsAny<T> = 0 extends 1 & T ? true : false;
type Handler<Runtime, Value, Allowed> =
  Value extends Effect.Effect<infer Result, infer Failure, infer Needs>
    ? [Runtime] extends [never]
      ? never
      : true extends IsAny<Result> | IsAny<Failure> | IsAny<Needs>
        ? never
        : [Result, Failure, Needs] extends [JsonShape<Result>, Allowed, Services<Runtime>]
          ? Value
          : never
    : Value extends Promise<infer Result>
      ? Promise<JsonShape<Result>>
      : JsonShape<Value>;

declare const refusedMessage: unique symbol;
type NextFailure =
  | DeclaredError
  | OutcomeError
  | (Error & { readonly [refusedMessage]: true; readonly code: "INVALID_INPUT" });
type Next = () => Effect.Effect<MiddlewareResult, NextFailure>;
type Middleware = <Needs = {}, Input = unknown, Required = never>(
  run: (
    args: Omit<MiddlewareArgs<Needs, Input>, "next"> & { readonly next: Next },
  ) => Effect.Effect<MiddlewareResult, NextFailure, Required>,
) => EffectMiddlewareDefinition<Needs, Input, Required>;

// A single route can rely only on services common to its possible bindings.
// A test choosing between routes must satisfy each route's requirements.
type RuntimeOf<Route> = ChainRuntime<ContributionOf<Route>>;
type TestServices<Route> = Route extends unknown ? Services<RuntimeOf<Route>> : never;
type TestOptions<Route> = [RuntimeOf<Route>] extends [never]
  ? {}
  : {
      /** The test owns this runtime and supplies the same required services. */
      readonly runtime: ManagedRuntime.ManagedRuntime<TestServices<Route>, unknown>;
    };

interface EffectRouteTypes extends RouteTypes {
  readonly testOptions: TestOptions<this["value"]>;
  readonly services: Services<this["runtime"]>;
  readonly middleware: Middleware;
  readonly next: Next;
  readonly middlewareResult: Effect.Effect<MiddlewareResult, NextFailure, this["value"]>;
  readonly handler: Handler<this["runtime"], this["value"], this["failures"]>;
  readonly stage: Stage<this["runtime"]>;
  readonly success: Success<this["value"]>;
}

// Naming the contribution keeps this entry and its augmentation reachable
// when a consumer imports only an emitted descendant declaration.
/** The application runtime inherited by the root's descendants. */
export interface EffectBinding<Runtime> {
  /** The runtime supplied by the app. Launch never disposes it. */
  readonly effect: Runtime;
}

/** The root's server-only runtime binding, before its context stage. */
export interface EffectStep extends StepSignature {
  /** Accept a managed runtime even when its service layer can fail. */
  readonly parameters: [runtime: ManagedRuntime.ManagedRuntime<never, unknown>];
  /** Preserve the supplied services in the route's contribution. */
  readonly own: this["args"] extends readonly [infer Runtime] ? EffectBinding<Runtime> : {};
}

/** Launch's route extension with an initial runtime binding. */
export interface EffectLaunchSpec extends Omit<LaunchSpec, "steps"> {
  /** Bind the runtime before any ordinary Launch step. */
  readonly steps: readonly [LaunchStep<"effect", EffectStep, 1>, ...LaunchSpec["steps"]];
}

/**
 * Declares the root of an application using Effect 4. Call `.effect(runtime)`
 * before `.context()`. Descendants import `defineRoute` from `@loozo/angular-launch`.
 * The application owns the runtime and disposes it after draining requests.
 */
export const defineRoute = factory as unknown as RouteFactory<EffectLaunchSpec>;
