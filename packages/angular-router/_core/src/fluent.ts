import type { Injector, Type } from "@angular/core";
import type { Route as NativeRoute, RunGuardsAndResolvers } from "@angular/router";
import type { PathCodec, SyncCodecs } from "./codecs.js";
import type { CatchallName, PathNames, ValidPath } from "./path.js";
import { copyRoute, declareRoute, defineRoute, routeMetadata, reservedStepNames } from "./route.js";
import type { Destination, LocalFacts, TargetOf } from "./destination.js";
import type {
  ActivationGuard,
  AnyRoute,
  CodecMap,
  EffectiveData,
  EffectiveOutlet,
  EffectiveParams,
  EffectiveSearch,
  EffectiveTitle,
  Entries,
  InvalidParamsHandler,
  KeyIdentity,
  LocalParams,
  MatchingGuard,
  OutletOf,
  ParamsOf,
  Redirect,
  Resolver,
  Route,
  SearchOf,
  TitleOf,
  TitleResolver,
} from "./types.js";

/**
 * URL facts: the only object `defineRoute` takes. Behavior goes in chained steps.
 * Local params/search cannot redeclare keys inherited from the parent; a search key is one
 * JavaScript property name, so `0` and `"0"` are the same key.
 *
 * @typeParam Parent - The parent's schema, which the inherited-key, catchall and outlet checks read.
 * @typeParam Outlet - The `outlet` fact, or undefined.
 * @typeParam ParentRef - What `parent` takes: the parent route itself, or, for a
 * destination, the parent destination whose target is `Parent`.
 */
export type UrlFacts<
  Path extends string,
  Parent extends AnyRoute | undefined,
  Params extends Record<string, PathCodec>,
  Search extends CodecMap,
  Fragments extends readonly string[],
  Outlet extends string | undefined = undefined,
  ParentRef = Parent,
> = {
  /** Genuine authored parent; pathless nodes retain inherited input ownership. */
  parent?: ParentRef &
    (Parent extends Route<string, any, any, any, any, true, any, any, any> ? never : unknown);
  /**
   * The named outlet this route and its descendants render in, beside the parent's primary
   * child: a known name, or a union of them, each a letter followed by letters, digits, `-` or
   * `_`, and not `primary`. Needs a nonempty path; a route inside a named outlet can't name another.
   */
  outlet?: Outlet &
    OutletName<Outlet> &
    (OutletOf<Parent> extends string ? never : unknown) &
    (Path extends "" ? never : unknown);
  /**
   * Local search codecs; a plain key is absent unless present and valid. withFallback and
   * arrayParam keys always read a value. Not in a named outlet: the query belongs to the primary route.
   */
  search?: Search &
    Record<OwnedKeys<MemberKeys<Search>, MemberKeys<SearchOf<Parent>>>, never> &
    // A map with an index signature (string, number, symbol or a pattern, alone or beside
    // named keys, in any member) may still hold an inherited key: each it has must be never.
    // TypeScript can see an inherited method such as `constructor`. Only a codec conflicts.
    (true extends IndexKey<MemberKeys<Search>>
      ? {
          [Key in KeyIdentity<MemberKeys<SearchOf<Parent>>>]?: Key extends keyof Apparent
            ? Apparent[Key] & { parse?: never }
            : never;
        }
      : unknown) &
    SyncCodecs<NoInfer<Search>> &
    (InBranch<Parent, Outlet> extends true ? never : unknown);
  /**
   * Local logical anchor names, never inherited; this does not enable scrolling. Not in a
   * named outlet: the fragment belongs to the primary route.
   */
  fragments?: Fragments & (InBranch<Parent, Outlet> extends true ? never : unknown);
} & (PathNames<Path> extends never
  ? {
      /** Paths without local placeholders cannot declare a params map. */
      params?: never;
    }
  : {
      /** Exactly the local placeholder names; catchall codecs apply per element. */
      params: Params &
        Record<PathNames<Path>, PathCodec> &
        Record<
          Exclude<keyof Params, PathNames<Path>> | Extract<keyof Params, keyof ParamsOf<Parent>>,
          never
        > &
        SyncCodecs<NoInfer<Params>>;
    });

// Outlet names: a letter, then letters, digits, "-" or "_".
type Characters<Text, Found = never> = Text extends `${infer Head}${infer Tail}`
  ? Characters<Tail, Found | Head>
  : Found;
type OutletLetter = Characters<"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ">;
type OutletRest = OutletLetter | Characters<"0123456789-_">;
// A pattern such as `${string}` matches neither branch, so it isn't a known name.
type OutletTail<Rest> = Rest extends ""
  ? true
  : Rest extends `${infer Head}${infer Tail}`
    ? Head extends OutletRest
      ? OutletTail<Tail>
      : false
    : false;
// Per name of a union; "primary" is Angular's own outlet, the other spellings are free.
type OutletSpelling<Name> = Name extends "primary"
  ? false
  : Name extends `${infer Head}${infer Rest}`
    ? Head extends OutletLetter
      ? OutletTail<Rest>
      : false
    : false;
/**
 * `unknown` for a known outlet name, or a union of them, that the outlet grammar admits; `never`
 * for a plain string, a pattern, or a union with any other name or with undefined (a present
 * outlet names one, with exact optional property types).
 */
type OutletName<Outlet> = string extends Outlet
  ? never
  : false extends OutletSpelling<Outlet>
    ? never
    : unknown;
// The apparent members TypeScript gives an object type, such as `constructor`.
type Apparent = ObjectConstructor["prototype"];
// A record of callbacks. A conditional held in a variable gives each alternative the other's keys
// as `?: undefined`, which may stay; every key a map has must hold a callback, and so must an
// optional key whose only value is `undefined`, such as a spread of `{ score: undefined }`, unless
// another alternative of a union supplies the callback.
type ResolverMap<New, Callback> = Record<PropertyKey, Callback | undefined> & {
  [Key in keyof New]: Callback;
} & Record<Uncallable<New>, Callback>;
// The keys of any union member that may be absent there and hold only `undefined`, where no
// member holds anything else: `1` and `"1"` are one key, and so are a string enum member and its
// string.
type Uncallable<New, Key = MemberKeys<New>> = Key extends PropertyKey
  ? unknown extends Entries<New, Key>
    ? never
    : [Entries<New, Key>] extends [undefined]
      ? New extends unknown
        ? Key extends keyof New
          ? Record<Key, undefined> extends Pick<New, Key>
            ? Key
            : never
          : never
        : never
      : never
  : never;
// Every union member's own keys: `keyof` a union holds only the keys all its members share.
type MemberKeys<Value> = Value extends unknown ? keyof Value : never;
// Each union member's literal `"__proto__"` key, which `keyof` loses beside an index signature.
// Emit the literal even for an enum key. Intersecting the member with its spelling gives never.
type ProtoKeys<Value> = Value extends unknown
  ? keyof { [K in keyof Value as K extends "__proto__" ? "__proto__" : never]: never }
  : never;
// `true` for a key that stands for many names (string, number, symbol or a template pattern):
// an object type can have every one of them, which no literal name allows.
type IndexKey<Key> = Key extends PropertyKey ? ({} extends Record<Key, 1> ? true : false) : false;
// A local search key an ancestor already owns: one JavaScript property name, so 0 and "0" are
// one key, while "00" or "1.0" is another.
type OwnedKeys<Local, Inherited> = Local extends unknown
  ? KeyIdentity<Local> extends KeyIdentity<Inherited>
    ? Local
    : never
  : never;

// A route in a named outlet: its own `outlet` fact, or a parent in one.
type InBranch<Parent, Outlet> = Outlet extends string
  ? true
  : OutletOf<Parent> extends string
    ? true
    : false;

type Guard = "canMatch" | "canActivate" | "canActivateChild" | "canDeactivate";
/** The router's own chained steps. */
export type RouterStep =
  | Guard
  | "resolve"
  | "title"
  | "providers"
  | "data"
  | "runGuardsAndResolvers"
  | "errorComponent"
  | "onInvalidParams"
  | "redirect";

/**
 * One contributed step's typing, as a higher-kinded type. The router writes `chain`
 * (root-first records, this route's own record last) and `args` (the inferred
 * argument tuple); the extension reads them.
 *
 * @internal
 */
export interface StepSignature {
  readonly chain: unknown;
  readonly args: unknown;
  /** The step's parameter list as a tuple or array type; callbacks in it are contextually typed. */
  readonly parameters: readonly unknown[];
  /**
   * This route's own-record entry for the step, from `args`: `args[0]` when the step's
   * `arity.max` is 1, otherwise the argument tuple itself.
   */
  readonly own: object;
}
type StepParameters<S extends StepSignature, C> = (S & { readonly chain: C })["parameters"];
type StepOwn<S extends StepSignature, C, A> = (S & { readonly chain: C; readonly args: A })["own"];

/**
 * One manifest entry. `name`, `serverOnly` and `arity` must be literal types.
 *
 * @internal
 */
export interface ExtensionStep {
  readonly name: string;
  readonly type: StepSignature;
  readonly serverOnly: boolean;
  /** Accepted argument counts; `max: null` is unbounded. */
  readonly arity: { readonly min: number; readonly max: number | null };
}

/**
 * A higher-kinded type: the extra callback-input members, from a route's contribution chain (root first).
 *
 * @internal
 */
export interface InputContribution {
  readonly chain: unknown;
  readonly input: object;
}
/**
 * An extension's callback-input members for one contribution chain.
 *
 * @internal
 */
export type Apply<C extends InputContribution, S extends readonly object[]> = (C & {
  readonly chain: S;
})["input"];

/**
 * What a route extension contributes.
 *
 * @internal
 */
export interface ExtensionSpec {
  /** Ordered: each step is optional and used at most once, in this order, before any router step. */
  readonly steps: readonly ExtensionStep[];
  readonly input: InputContribution;
  /** The extension's own unique symbol; keys the route's opaque type witness. */
  readonly witness: symbol;
}
/**
 * The router's own factory: no contributed steps, no extra input, no witness.
 *
 * @internal
 */
export interface NoExtension extends ExtensionSpec {
  readonly steps: readonly [];
  readonly input: { readonly chain: unknown; readonly input: {} };
  readonly witness: never;
}

/**
 * A route's contribution chain: same-extension ancestors' own records, then its own.
 *
 * @internal
 */
export type ContributionOf<T> = T extends { readonly __contribution?: infer S }
  ? S extends readonly object[]
    ? S
    : readonly []
  : readonly [];
// String-keyed like Route's other witnesses, so declaration emit can name it.
type Witness<E extends ExtensionSpec, S> = { readonly [K in E["witness"]]: S } & {
  /** Type-only witness for the route's contribution chain; not populated at runtime. */
  readonly __contribution?: S;
};
// A route that used no contributed step adds no record.
type Chain<Ancestors extends readonly object[], Own extends object> = keyof Own extends never
  ? Ancestors
  : readonly [...Ancestors, Own];
type ChainOf<Parent, Own extends object> = Chain<ContributionOf<Parent>, Own>;
type Merge<A, B> = keyof A extends never ? B : Omit<A, keyof B> & B;
type After<Steps extends readonly ExtensionStep[], Name> = Steps extends readonly [
  infer Head extends ExtensionStep,
  ...infer Tail extends readonly ExtensionStep[],
]
  ? Head["name"] extends Name
    ? Tail
    : After<Tail, Name>
  : readonly [];
// Adds an extension's input members to a callback's first argument.
type Enrich<Fn, Extra> = keyof Extra extends never
  ? Fn
  : Fn extends (input: infer Input, ...rest: infer Rest) => infer Output
    ? (input: Input & Extra, ...rest: Rest) => Output
    : never;
type X<E extends ExtensionSpec, Parent, Own extends object> = Apply<
  E["input"],
  ChainOf<Parent, Own>
>;
type Eff<P extends string, Params, Parent> = EffectiveParams<P, Params, Parent>;
type Srch<Search, Parent> = EffectiveSearch<Search, Parent>;

/** A compact parent witness: its effective types, outlet and contribution chain, without its steps. */
export type ParentSchema<Parent> = Parent extends AnyRoute
  ? Route<
      string,
      ParamsOf<Parent>,
      SearchOf<Parent>,
      {},
      never,
      boolean,
      Parent extends { readonly __data?: infer Data } ? Data : {},
      TitleOf<Parent>,
      OutletOf<Parent>
    > & { readonly __contribution?: ContributionOf<Parent> }
  : undefined;

/**
 * The router's chained steps. Each is offered at most once; a used step is gone from
 * the returned value.
 */
export interface RouteSteps<
  P extends string,
  Parent extends AnyRoute | undefined,
  Params extends Record<string, PathCodec>,
  Search extends CodecMap,
  R,
  F extends readonly string[],
  T,
  O extends string | undefined,
  Used extends RouterStep,
  E extends ExtensionSpec,
  Own extends object,
  Remaining extends readonly ExtensionStep[],
> {
  /**
   * Matching guards with local path params and effective search only.
   * After any guard step the route can no longer redirect.
   */
  canMatch(
    guards: readonly Enrich<
      MatchingGuard<LocalParams<P, Params>, Srch<Search, Parent>>,
      X<E, Parent, Own>
    >[],
  ): RouteBuilder<P, Parent, Params, Search, R, F, T, O, Used | "canMatch", E, Own, Remaining>;
  /** Activation guards with effective inherited and local parsed inputs. */
  canActivate(
    guards: readonly Enrich<
      ActivationGuard<Eff<P, Params, Parent>, Srch<Search, Parent>>,
      X<E, Parent, Own>
    >[],
  ): RouteBuilder<P, Parent, Params, Search, R, F, T, O, Used | "canActivate", E, Own, Remaining>;
  /** Guards with declaring-parent inputs and Angular's native child snapshot. */
  canActivateChild(
    guards: readonly Enrich<
      ActivationGuard<Eff<P, Params, Parent>, Srch<Search, Parent>>,
      X<E, Parent, Own>
    >[],
  ): RouteBuilder<
    P,
    Parent,
    Params,
    Search,
    R,
    F,
    T,
    O,
    Used | "canActivateChild",
    E,
    Own,
    Remaining
  >;
  /** Native component-first guard functions/tokens, without automatic input parsing. */
  canDeactivate(
    guards: NonNullable<NativeRoute["canDeactivate"]>,
  ): RouteBuilder<P, Parent, Params, Search, R, F, T, O, Used | "canDeactivate", E, Own, Remaining>;
  /**
   * Local parsed-input resolvers; not snapshot-first native ResolveFn callbacks. A key can't be
   * the string `"__proto__"`: Angular drops that result.
   */
  resolve<New>(
    resolvers: New &
      // `& "__proto__"` tells TypeScript no other key is never, so callbacks keep their inputs.
      Record<ProtoKeys<New> & "__proto__", never> &
      ResolverMap<
        New,
        Enrich<Resolver<Eff<P, Params, Parent>, Srch<Search, Parent>>, X<E, Parent, Own>>
      >,
  ): RouteBuilder<P, Parent, Params, Search, New, F, T, O, Used | "resolve", E, Own, Remaining>;
  /** A static title, or a parsed-input callback; not a snapshot-first native ResolveFn. */
  title(
    title:
      | string
      | Enrich<TitleResolver<Eff<P, Params, Parent>, Srch<Search, Parent>>, X<E, Parent, Own>>,
  ): RouteBuilder<P, Parent, Params, Search, R, F, string, O, Used | "title", E, Own, Remaining>;
  /** Native route-scoped providers; provider factories are not run at declaration. */
  providers(
    providers: NonNullable<NativeRoute["providers"]>,
  ): RouteBuilder<P, Parent, Params, Search, R, F, T, O, Used | "providers", E, Own, Remaining>;
  /** Native static data, forwarded as authored. */
  data(
    data: NonNullable<NativeRoute["data"]>,
  ): RouteBuilder<P, Parent, Params, Search, R, F, T, O, Used | "data", E, Own, Remaining>;
  /** Native rerun policy. Use paramsOrQueryParamsChange for query-dependent data. */
  runGuardsAndResolvers(
    policy: RunGuardsAndResolvers,
  ): RouteBuilder<
    P,
    Parent,
    Params,
    Search,
    R,
    F,
    T,
    O,
    Used | "runGuardsAndResolvers",
    E,
    Own,
    Remaining
  >;
  /**
   * Angular's per-route error component (developer preview), shown in place of this
   * route's page when the page throws while it's created or rendered; needs
   * `withErrorBoundaries`. After it the route can no longer redirect. Typed as core's
   * `Type<unknown>`, as Angular 22.3 declares it, so these declarations also check
   * against routers before 22.3.
   */
  errorComponent(
    component: Type<unknown>,
  ): RouteBuilder<
    P,
    Parent,
    Params,
    Search,
    R,
    F,
    T,
    O,
    Used | "errorComponent",
    E,
    Own,
    Remaining
  >;
  /**
   * Decides what happens when this route's own path params fail to parse; without it
   * the route doesn't match and Angular tries its next candidate. Only offered on
   * paths with local placeholders. After it the route can no longer redirect.
   */
  onInvalidParams(
    handler: InvalidParamsHandler,
  ): RouteBuilder<
    P,
    Parent,
    Params,
    Search,
    R,
    F,
    T,
    O,
    Used | "onInvalidParams",
    E,
    Own,
    Remaining
  >;
  /**
   * A typed native redirect to a destination. Terminal: no step follows it, and it
   * isn't offered after any guard step, onInvalidParams or errorComponent.
   */
  redirect<Target extends AnyRoute, Keys extends keyof SearchOf<NoInfer<Target>> = never>(
    redirect: Redirect<Eff<P, Params, Parent>, Target, Keys>,
  ): RouteEnd<P, Parent, Params, Search, R, F, T, O, E, Own>;
}

/** The method-free declaration with its witnesses. */
export type RouteEnd<
  P extends string,
  Parent extends AnyRoute | undefined,
  Params extends Record<string, PathCodec>,
  Search extends CodecMap,
  R,
  F extends readonly string[],
  T,
  O extends string | undefined,
  E extends ExtensionSpec,
  Own extends object,
> = Route<
  P,
  Eff<P, Params, Parent>,
  Srch<Search, Parent>,
  R,
  F[number],
  CatchallName<P> extends never ? false : true,
  EffectiveData<R, Parent>,
  EffectiveTitle<T, Parent>,
  O
> &
  Witness<E, ChainOf<Parent, Own>>;

/** Contributed steps still offered: the manifest suffix after the last one used. */
type ContributedSteps<
  P extends string,
  Parent extends AnyRoute | undefined,
  Params extends Record<string, PathCodec>,
  Search extends CodecMap,
  R,
  F extends readonly string[],
  T,
  O extends string | undefined,
  E extends ExtensionSpec,
  Own extends object,
  Remaining extends readonly ExtensionStep[],
> = {
  readonly [Entry in Remaining[number] as Entry["name"]]: <
    A extends StepParameters<Entry["type"], ChainOf<Parent, Own>>,
  >(
    ...args: A
  ) => RouteBuilder<
    P,
    Parent,
    Params,
    Search,
    R,
    F,
    T,
    O,
    never,
    E,
    Merge<Own, StepOwn<Entry["type"], ChainOf<Parent, Own>, A>>,
    After<Remaining, Entry["name"]>
  >;
};

/**
 * Every chain stage, including the exported chain end.
 *
 * @typeParam O - The route's outlet: its own `outlet` fact or its parent's, undefined in the primary outlet.
 */
export type RouteBuilder<
  P extends string,
  Parent extends AnyRoute | undefined,
  Params extends Record<string, PathCodec>,
  Search extends CodecMap,
  R,
  F extends readonly string[],
  T,
  O extends string | undefined = undefined,
  Used extends RouterStep = never,
  E extends ExtensionSpec = NoExtension,
  Own extends object = {},
  Remaining extends readonly ExtensionStep[] = E["steps"],
> = RouteEnd<P, Parent, Params, Search, R, F, T, O, E, Own> &
  Pick<
    RouteSteps<P, Parent, Params, Search, R, F, T, O, Used, E, Own, Remaining>,
    Exclude<
      RouterStep,
      | Used
      | (Extract<Used, Guard | "onInvalidParams" | "errorComponent"> extends never
          ? never
          : "redirect")
      | (PathNames<P> extends never ? "onInvalidParams" : never)
    >
  > &
  ([Used] extends [never]
    ? Remaining extends readonly []
      ? {}
      : ContributedSteps<P, Parent, Params, Search, R, F, T, O, E, Own, Remaining>
    : {});

/**
 * One route's own contributed record: `{ [step]: stored argument(s) }`.
 *
 * @internal
 */
export type ContributionRecord = Readonly<Record<string, unknown>>;

// Homomorphic over the tuple, so each position keeps its own literal entry.
type RuntimeSteps<Steps extends readonly ExtensionStep[]> = {
  readonly [K in keyof Steps]: Omit<Steps[K], "type">;
};
/**
 * The runtime half of an extension: names, order, flags and arity must match the spec.
 *
 * @internal
 */
export interface RuntimeExtension<E extends ExtensionSpec> {
  readonly steps: RuntimeSteps<E["steps"]>;
  /**
   * Builds the extra callback-input members for one callback phase of one route
   * snapshot. Runs synchronously in Angular's injection context, with the declaring
   * route's environment injector. It may not return `params` or `search`.
   */
  readonly input: (chain: readonly ContributionRecord[]) => object;
  /**
   * Builds the members a route's handles add: `injectRoute()`'s and a narrowed active
   * handle's, for a route this extension's factory made. Runs synchronously when the
   * handle is created; the handle takes the result's own property descriptors, so
   * getters stay lazy and nothing spreads them. Getters run later, outside any injection
   * context: build anything that injects inside `runInInjectionContext(injector, …)`.
   * `injector` is the handle creator's: the component's for `injectRoute()`, the
   * `injectActiveRoute()` caller's for an active handle.
   */
  readonly handle: (chain: readonly ContributionRecord[], injector: Injector) => object;
}

declare const routeFactory: unique symbol;
// Each factory's validated, frozen runtime; route metadata points at the same object.
const factories = new WeakMap<object, RuntimeExtension<ExtensionSpec>>();
/**
 * A route factory made by `createRouteFactory`: `defineRoute(path, facts)` with the
 * extension's steps offered first.
 *
 * @internal
 */
export interface RouteFactory<E extends ExtensionSpec> {
  /** Type-only brand; not populated at runtime. */
  readonly [routeFactory]: E;
  <
    const P extends string,
    Parent extends AnyRoute | undefined = undefined,
    Params extends Record<string, PathCodec> = {},
    Search extends CodecMap = {},
    const F extends readonly string[] = [],
    const Outlet extends string | undefined = undefined,
  >(
    path: P & ValidPath<P>,
    facts: UrlFacts<P, Parent, Params, Search, F, Outlet>,
  ): RouteBuilder<
    P,
    ParentSchema<Parent>,
    Params,
    Search,
    {},
    F,
    unknown,
    EffectiveOutlet<Outlet, Parent>,
    never,
    E
  >;
}

/**
 * Creates a route factory whose routes offer the extension's steps before the
 * router's own. Internal seam for Launch; not a supported application API.
 *
 * @throws TypeError for an invalid manifest: a reserved or duplicate step name, a
 * non-boolean `serverOnly`, or an invalid arity.
 *
 * @internal
 */
export function createRouteFactory<const E extends ExtensionSpec>(
  extension: RuntimeExtension<E>,
): RouteFactory<E> {
  const runtime = extension as unknown as RuntimeExtension<ExtensionSpec>;

  if (!Array.isArray(runtime.steps)) {
    throw new TypeError("Route extension steps must be an array");
  }

  if (typeof runtime.input !== "function") {
    throw new TypeError("Route extension input must be a function");
  }

  if (typeof runtime.handle !== "function") {
    throw new TypeError("Route extension handle must be a function");
  }

  const names = new Set<string>();
  const steps: Omit<ExtensionStep, "type">[] = [];

  for (const entry of runtime.steps as readonly unknown[]) {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      throw new TypeError("Route extension step must be an own record");
    }

    const { name, serverOnly, arity } = entry as Record<string, unknown>;

    if (typeof name !== "string") {
      throw new TypeError("Route extension step name must be a string");
    }

    if (reservedStepNames.has(name)) {
      throw new TypeError(`Reserved contributed step name: ${name}`);
    }

    if (names.has(name)) {
      throw new TypeError(`Duplicate contributed step name: ${name}`);
    }

    names.add(name);

    if (typeof serverOnly !== "boolean") {
      throw new TypeError(`serverOnly must be a boolean: ${name}`);
    }

    if (arity === null || typeof arity !== "object") {
      throw new TypeError(`Route extension step arity must be a record: ${name}`);
    }

    const { min, max } = arity as Record<string, unknown>;

    if (typeof min !== "number" || !Number.isInteger(min) || min < 0) {
      throw new TypeError(`arity.min must be a non-negative integer: ${name}`);
    }

    if (
      max !== null &&
      (typeof max !== "number" || !Number.isInteger(max) || max < Math.max(min, 1))
    ) {
      throw new TypeError(`arity.max must be null or an integer >= max(min, 1): ${name}`);
    }

    steps.push(Object.freeze({ name, serverOnly, arity: Object.freeze({ min, max }) }));
  }

  const frozen = Object.freeze({
    steps: Object.freeze(steps),
    input: runtime.input,
    handle: runtime.handle,
  });

  function factory(path: unknown, facts: unknown): AnyRoute {
    return declareRoute(frozen, path, facts);
  }

  factories.set(factory, frozen);

  return factory as unknown as RouteFactory<E>;
}

/**
 * A route's contribution chain for the extension that made `factory`: same-extension
 * ancestors' own records, then the route's own, root first. Undefined for a route
 * outside that extension. The chain and its records are frozen.
 *
 * @internal
 */
export function routeContributions(
  factory: RouteFactory<ExtensionSpec>,
  route: AnyRoute,
): readonly ContributionRecord[] | undefined {
  const slot = routeMetadata(route).extension;

  if (!slot || slot.runtime !== factories.get(factory)) {
    return undefined;
  }

  return slot.chain;
}

type CopyOf<D, Parent extends AnyRoute | undefined, E extends ExtensionSpec> =
  TargetOf<D> extends {
    readonly __facts?: LocalFacts<
      infer P extends string,
      infer Params extends Record<string, PathCodec>,
      infer Search extends CodecMap,
      infer F extends readonly string[],
      infer Outlet extends string | undefined
    >;
  }
    ? RouteBuilder<
        P,
        ParentSchema<Parent>,
        Params,
        Search,
        {},
        F,
        unknown,
        EffectiveOutlet<Outlet, Parent>,
        never,
        E
      >
    : never;

/**
 * Starts a route copy: the chain a generated `route.generated.ts` continues with its
 * route's kept steps. Generation emits the only calls; never call it from application code.
 *
 * @remarks
 * The copy takes its URL facts from `destination` and its behavior parent from
 * `parent`, the parent route's copy, and offers the steps `factory` offers. Every
 * stage of the copy keeps `destination` as its canonical identity.
 *
 * @param factory - The router's `defineRoute`, or a route factory made by `createRouteFactory`.
 * @param destination - The route's own genuine destination.
 * @param parent - The parent route's copy, whose destination is the destination's parent;
 * omitted for a top-level route.
 * @throws TypeError for an unknown factory, a nongenuine destination or parent, a parent
 * copy whose destination isn't the destination's parent, or mixed route extensions.
 *
 * @internal
 */
// Extension overload first: a RouteFactory<E> is also assignable to `typeof defineRoute`.
export function routeOf<
  E extends ExtensionSpec,
  D extends Destination<AnyRoute>,
  Parent extends AnyRoute | undefined = undefined,
>(factory: RouteFactory<E>, destination: D, parent?: Parent): CopyOf<D, Parent, E>;
export function routeOf<
  D extends Destination<AnyRoute>,
  Parent extends AnyRoute | undefined = undefined,
>(factory: typeof defineRoute, destination: D, parent?: Parent): CopyOf<D, Parent, NoExtension>;

export function routeOf(factory: unknown, destination: unknown, parent?: unknown): AnyRoute {
  let runtime: RuntimeExtension<ExtensionSpec> | undefined;

  if (factory !== defineRoute) {
    runtime = factories.get(factory as object);

    if (!runtime) {
      throw new TypeError("Expected a route factory");
    }
  }

  return copyRoute(runtime, destination, parent);
}

/**
 * A route's own contribution record, from its authored declaration's type: the authored
 * chain after the parent copy's chain. Empty when the authored route added no record.
 *
 * @internal
 */
export type OwnOf<Authored, Parent> =
  ContributionOf<Authored> extends readonly [...ContributionOf<Parent>, infer Own extends object]
    ? Own
    : {};

/**
 * A route copy typed from its authored declaration: the copy's URL facts and parent, with
 * the authored route's own contribution record, so kept router callbacks see what the
 * stripped contributed steps added. It offers no contributed step.
 *
 * @internal
 */
export type AuthoredCopy<
  Authored,
  D,
  Parent extends AnyRoute | undefined,
  E extends ExtensionSpec,
> =
  TargetOf<D> extends {
    readonly __facts?: LocalFacts<
      infer P extends string,
      infer Params extends Record<string, PathCodec>,
      infer Search extends CodecMap,
      infer F extends readonly string[],
      infer Outlet extends string | undefined
    >;
  }
    ? RouteBuilder<
        P,
        ParentSchema<Parent>,
        Params,
        Search,
        {},
        F,
        unknown,
        EffectiveOutlet<Outlet, Parent>,
        never,
        E,
        OwnOf<Authored, Parent>,
        readonly []
      >
    : never;

/**
 * Starts a route copy typed from its authored declaration (`Authored`, an erased type
 * import of the declaration). Generation emits the only calls, for extension routes with
 * a server-only step; never call it from application code.
 *
 * @remarks
 * Curried, so `Authored` is explicit while the factory, destination and parent infer.
 * The copy's runtime is `routeOf`'s, plus `own`: the extension's generation data for
 * this route, which becomes the copy's own contribution record. Its type is the authored
 * record's instead; only the extension reads either.
 *
 * @throws TypeError for the router's own `defineRoute` or an unknown factory, a
 * non-record `own`, and everything `routeOf` rejects.
 *
 * @internal
 */
export function authoredRouteOf<Authored>(): <
  E extends ExtensionSpec,
  D extends Destination<AnyRoute>,
  Parent extends AnyRoute | undefined = undefined,
>(
  factory: RouteFactory<E>,
  destination: D,
  parent?: Parent,
  own?: ContributionRecord,
) => AuthoredCopy<Authored, D, Parent, E> {
  return (factory, destination, parent, own) => {
    // Only extension factories have a runtime: the router's own defineRoute has none.
    const runtime = factories.get(factory);

    if (!runtime) {
      throw new TypeError("Expected a route factory");
    }

    return copyRoute(runtime, destination, parent, own) as never;
  };
}
