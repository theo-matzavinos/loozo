import {
  codecFallback,
  isArrayCodec,
  isRetained,
  rememberedId,
  validateCodec,
  type ParamCodec,
  type PathCodec,
} from "./codecs.js";
import { isStaticSegment, parsePath, type Segment, type ValidPath } from "./path.js";
import { checkKeys, checkDeclared, ownRecord } from "./records.js";
import {
  destinationRecord,
  findDestination,
  registerDestination,
  type Branch,
  type Destination,
  type TargetOf,
  type UrlMetadata,
  type UrlTarget,
} from "./destination.js";
import type {
  ContributionRecord,
  ExtensionSpec,
  NoExtension,
  ParentSchema,
  RouteBuilder,
  RouterStep,
  RuntimeExtension,
  UrlFacts,
} from "./fluent.js";
import type { AnyRoute, CodecMap, EffectiveOutlet } from "./types.js";

export interface RouteMetadata extends Omit<UrlMetadata, "parent"> {
  readonly parent?: AnyRoute;
  /** A route copy's own destination, kept by every later stage: the route's canonical identity. */
  readonly destination?: Destination<AnyRoute>;
  /**
   * The declaration's options as given and each router step's kept value, with local params,
   * search and fragments normalized. A route copy starts from those three alone.
   */
  readonly config: Readonly<Record<string, unknown>>;
  /** Present once this route or an ancestor was made by an extension factory. Frozen. */
  readonly extension?: {
    readonly runtime: RuntimeExtension<ExtensionSpec>;
    /** Same-extension ancestors' own records, then this route's own (if any), root first. */
    readonly chain: readonly ContributionRecord[];
    /** True only when this route was made by that extension's factory. */
    readonly declared: boolean;
  };
}

const routes = new WeakMap<object, RouteMetadata>();
const factsKeys = new Set(["parent", "params", "search", "fragments", "outlet"]);
// Characters Angular's URL grammar can't misread in `(name:…)`; "primary" is Angular's own.
const outletName = /^[A-Za-z][A-Za-z0-9_-]*$/;
const routerSteps: readonly RouterStep[] = [
  "canMatch",
  "canActivate",
  "canActivateChild",
  "canDeactivate",
  "resolve",
  "title",
  "providers",
  "data",
  "runGuardsAndResolvers",
  "errorComponent",
  "onInvalidParams",
  "redirect",
];
// Any of these steps rules a redirect out.
const redirectBlockers = new Set<string>([
  "canMatch",
  "canActivate",
  "canActivateChild",
  "canDeactivate",
  "onInvalidParams",
  "errorComponent",
]);
/**
 * Names a contributed step can't take: the router's steps, the route's own
 * property and witness names, `then`, which would make a route thenable, and
 * every Object.prototype member, which a route inherits whether or not it's offered.
 */
export const reservedStepNames: ReadonlySet<string> = new Set([
  ...routerSteps,
  "path",
  "then",
  "__params",
  "__search",
  "__data",
  "__title",
  "__outlet",
  "__contribution",
  ...Object.getOwnPropertyNames(Object.prototype),
]);
const policies = new Set([
  "pathParamsChange",
  "pathParamsOrQueryParamsChange",
  "paramsChange",
  "paramsOrQueryParamsChange",
  "always",
]);
/** The metadata of a genuine route from this package instance, or undefined. */
export function findRoute(value: unknown): RouteMetadata | undefined {
  if (value === null || typeof value !== "object") {
    return undefined;
  }

  return routes.get(value);
}

export function routeMetadata(route: unknown): RouteMetadata {
  const metadata = findRoute(route);

  if (!metadata) {
    throw new TypeError("Expected a genuine route from this package instance");
  }

  return metadata;
}

function copyCodecs(value: unknown, path: boolean): Readonly<Record<string, ParamCodec<any>>> {
  const record = ownRecord(value, "Codec map");
  const result: Record<string, ParamCodec<any>> = Object.create(null);

  for (const key of Object.keys(record)) {
    const codec = record[key];

    validateCodec(codec);

    if (path && codecFallback(codec)) {
      throw new TypeError("withFallback codecs are search-only");
    }

    if (path && isArrayCodec(codec)) {
      throw new TypeError("arrayParam codecs are search-only");
    }

    if (path && isRetained(codec)) {
      throw new TypeError("retained codecs are search-only");
    }

    if (path && rememberedId(codec) !== undefined) {
      throw new TypeError("remembered codecs are search-only");
    }

    result[key] = codec;
  }

  return Object.freeze(result);
}

const redirectKeys = new Set(["to", "params", "search", "fragment"]);
const replaceSearchKeys = new Set(["mode", "values"]);
const replaceFragmentKeys = new Set(["mode", "value"]);
const modeOnlyKeys = new Set(["mode"]);

function snapshotRedirect(
  value: unknown,
  source: RouteMetadata,
): Readonly<Record<string, unknown>> {
  const redirect = ownRecord(value, "Redirect");

  checkKeys(redirect, redirectKeys, "redirect");

  const destination = findDestination(redirect.to);

  if (!destination) {
    throw new TypeError("Redirect target must be a genuine destination");
  }

  const target = destination.url;
  const mapping: Record<string, string> = Object.create(null);

  if (Object.hasOwn(redirect, "params")) {
    const supplied = ownRecord(redirect.params, "Redirect params");

    checkDeclared(supplied, target.params, "redirect params");

    for (const key of Object.keys(target.params)) {
      const sourceKey = supplied[key];

      if (
        !Object.hasOwn(supplied, key) ||
        typeof sourceKey !== "string" ||
        !Object.hasOwn(source.params, sourceKey)
      ) {
        throw new TypeError(`Missing or invalid redirect mapping: ${key}`);
      }

      mapping[key] = sourceKey;
    }
  } else {
    for (const key of Object.keys(target.params)) {
      if (!Object.hasOwn(source.params, key)) {
        throw new TypeError(`Cannot forward redirect param: ${key}`);
      }

      mapping[key] = key;
    }
  }

  const search = ownRecord(redirect.search, "Redirect search");
  let searchSnapshot: Record<string, unknown>;

  if (search.mode === "replace") {
    checkKeys(search, replaceSearchKeys, "redirect search");

    const values = ownRecord(search.values, "Redirect replacement");

    checkDeclared(values, target.search, "search values");

    // A structural check only: it runs no codec. Each `arrayParam` list is copied as it stands
    // now, so the caller's later edits to its own array don't change where the redirect sends
    // people; its elements, and every other value, stay the caller's own.
    const captured: Record<string, unknown> = { ...values };

    for (const key of Object.keys(captured)) {
      const value = captured[key];

      if (!isArrayCodec(target.search[key]) || value === undefined) {
        continue;
      }

      if (!Array.isArray(value)) {
        throw new TypeError(`Redirect search array requires an array: ${key}`);
      }

      captured[key] = Object.freeze([...value]);
    }

    searchSnapshot = { mode: "replace", values: Object.freeze(captured) };
  } else if (search.mode === "preserve" || search.mode === "drop") {
    checkKeys(search, modeOnlyKeys, "redirect search");
    searchSnapshot = { mode: search.mode };
  } else {
    throw new TypeError("Invalid redirect search policy");
  }

  const fragment = ownRecord(redirect.fragment, "Redirect fragment");

  if (fragment.mode === "replace") {
    checkKeys(fragment, replaceFragmentKeys, "redirect fragment");

    if (typeof fragment.value !== "string" || !target.fragments.includes(fragment.value)) {
      throw new TypeError("Redirect fragment must belong to target declaration");
    }
  } else if (fragment.mode === "preserve" || fragment.mode === "drop") {
    checkKeys(fragment, modeOnlyKeys, "redirect fragment");
  } else {
    throw new TypeError("Invalid redirect fragment policy");
  }

  return Object.freeze({
    to: redirect.to,
    params: Object.freeze(mapping),
    search: Object.freeze(searchSnapshot),
    fragment: Object.freeze({ ...fragment }),
  });
}

interface Facts<Parent> extends Omit<UrlMetadata, "parent"> {
  readonly parent?: Parent;
  readonly config: Readonly<Record<string, unknown>>;
}

/**
 * Where local segments land: below the parent's effective segments in its outlet, or, for
 * a branch root (`outlet` given), inside a new outlet group whose anchor is the parent's
 * effective primary segments. A pathless or empty-path parent adds no anchor segment.
 */
function placement(
  inherited: Pick<UrlMetadata, "segments" | "branch"> | undefined,
  localSegments: readonly Segment[],
  outlet: string | undefined,
): Pick<UrlMetadata, "segments" | "branch"> {
  if (outlet !== undefined) {
    const branch: Branch = Object.freeze({
      outlet,
      anchor: inherited?.segments ?? Object.freeze([]),
    });

    return { segments: localSegments, branch };
  }

  const segments = Object.freeze([...(inherited?.segments ?? []), ...localSegments]);

  if (inherited?.branch) {
    return { segments, branch: inherited.branch };
  }

  return { segments };
}

function ownOutlet(
  supplied: Readonly<Record<string, unknown>>,
  inherited: Omit<UrlMetadata, "parent"> | undefined,
  localSegments: readonly Segment[],
): string | undefined {
  if (!Object.hasOwn(supplied, "outlet")) {
    return undefined;
  }

  const outlet = supplied.outlet;

  if (typeof outlet !== "string" || !outletName.test(outlet) || outlet === "primary") {
    throw new TypeError(
      `Outlet name must be a letter followed by letters, digits, '-' or '_', and not "primary": ${String(outlet)}`,
    );
  }

  if (inherited?.branch) {
    throw new TypeError(
      `Named outlets don't nest: the parent is in outlet ${inherited.branch.outlet}`,
    );
  }

  if (localSegments.length === 0) {
    throw new TypeError(
      "A named-outlet route needs a path: an empty one activates with its anchor and can't be closed",
    );
  }

  return outlet;
}

/**
 * A local search key an ancestor already declares, compared as the property name the URL
 * spells: one query key can't hold two codecs.
 */
function checkInheritedSearch(
  key: string,
  inherited: Omit<UrlMetadata, "parent"> | undefined,
): void {
  if (inherited && Object.hasOwn(inherited.search, key)) {
    throw new TypeError(`Inherited search already owned: ${key}`);
  }
}

/** A parent's URL facts, with its own parent in the same registry. */
type Inherited = Omit<UrlMetadata, "parent"> & { readonly parent?: unknown };

/**
 * Remembered ids are unique within one effective search map: the keys a route and its
 * ancestors declare. Inherited ids are unique already, checked when each ancestor composed.
 */
function checkRememberedIds(
  localSearch: Readonly<Record<string, ParamCodec<any>>>,
  inherited: Inherited | undefined,
  parent: unknown,
  inheritedOf: (parent: unknown) => Inherited,
): void {
  const users = new Map<string, string>();

  for (const key of Object.keys(inherited?.search ?? {})) {
    const id = rememberedId(inherited!.search[key]);

    if (id !== undefined) {
      users.set(id, key);
    }
  }

  const local = new Set<string>();

  for (const key of Object.keys(localSearch)) {
    const id = rememberedId(localSearch[key]);

    if (id === undefined) {
      continue;
    }

    const other = users.get(id);

    if (other === undefined) {
      users.set(id, key);
      local.add(key);

      continue;
    }

    let where = "";

    if (!local.has(other)) {
      where = `, inherited from ${ownerPath(other, parent, inheritedOf)}`;
    }

    throw new TypeError(`Remembered search id "${id}" is used by ${key} and by ${other}${where}`);
  }
}

// The effective path of the ancestor that declares an inherited key, as authored: "/orders/$id".
function ownerPath(
  key: string,
  parent: unknown,
  inheritedOf: (parent: unknown) => Inherited,
): string {
  let facts = inheritedOf(parent);

  while (!Object.hasOwn(facts.localSearch, key) && facts.parent !== undefined) {
    facts = inheritedOf(facts.parent);
  }

  // Catchall declarations have no children, so an owner's segments are static or scalar.
  const parts = facts.segments.map((segment) =>
    segment.kind === "static" ? segment.text : `$${segment.name}`,
  );

  return JSON.stringify(`/${parts.join("/")}`);
}

/**
 * Rejects a search key no URL can carry back: Angular's URL parser skips a pair with an empty
 * key and keeps the others on a plain object, where `__proto__` isn't an own key. A path name
 * rejects the same two.
 */
function checkSearchKey(key: string): void {
  if (key === "" || key === "__proto__") {
    throw new TypeError(`Invalid search key: ${JSON.stringify(key)}`);
  }
}

/**
 * Path grammar, parent, local codecs and fragments: everything but behavior.
 * `inheritedOf` authenticates the parent in the registry the caller means (routes
 * for `defineRoute`, destinations for `defineDestination`) and returns its URL facts.
 */
function facts<Parent>(
  path: unknown,
  value: unknown,
  inheritedOf: (parent: unknown) => Inherited,
): Facts<Parent> {
  const supplied = ownRecord(value, "URL facts");

  checkKeys(supplied, factsKeys, "URL facts");

  const localSegments = parsePath(path);
  let parent: Parent | undefined;
  let inherited: Inherited | undefined;

  if (Object.hasOwn(supplied, "parent")) {
    inherited = inheritedOf(supplied.parent);
    parent = supplied.parent as Parent;

    for (const segment of inherited.segments) {
      if (segment.kind === "catchall") {
        throw new TypeError("Catchall declarations cannot have children");
      }
    }
  }

  const outlet = ownOutlet(supplied, inherited, localSegments);

  if (
    (outlet !== undefined || inherited?.branch) &&
    (Object.hasOwn(supplied, "search") || Object.hasOwn(supplied, "fragments"))
  ) {
    throw new TypeError(
      "Routes in a named outlet can't declare search or fragments: the query and fragment belong to the primary route",
    );
  }

  const localNames = new Set<string>();

  for (const segment of localSegments) {
    if (segment.kind !== "static") {
      localNames.add(segment.name);
    }
  }

  let localParams: Readonly<Record<string, ParamCodec<any>>> = Object.freeze(Object.create(null));

  if (localNames.size === 0) {
    if (Object.hasOwn(supplied, "params")) {
      throw new TypeError("Static paths cannot declare params");
    }
  } else {
    localParams = copyCodecs(supplied.params, true);
    checkKeys(localParams, localNames, "local params");

    for (const key of localNames) {
      if (!Object.hasOwn(localParams, key)) {
        throw new TypeError(`Missing local codec: ${key}`);
      }

      if (inherited && Object.hasOwn(inherited.params, key)) {
        throw new TypeError(`Inherited param already owned: ${key}`);
      }
    }
  }

  let localSearch: Readonly<Record<string, ParamCodec<any>>> = Object.freeze(Object.create(null));

  if (Object.hasOwn(supplied, "search")) {
    localSearch = copyCodecs(supplied.search, false);
  }

  for (const key of Object.keys(localSearch)) {
    checkSearchKey(key);
    checkInheritedSearch(key, inherited);
  }

  checkRememberedIds(localSearch, inherited, supplied.parent, inheritedOf);

  const fragments: string[] = [];

  if (Object.hasOwn(supplied, "fragments")) {
    if (!Array.isArray(supplied.fragments)) {
      throw new TypeError("Fragments must be a string list");
    }

    for (const name of supplied.fragments) {
      if (typeof name !== "string") {
        throw new TypeError("Fragment names must be strings");
      }

      fragments.push(name);
    }
  }

  Object.freeze(fragments);

  const config: Record<string, unknown> = { ...supplied };

  config.fragments = fragments;
  config.params = localParams;
  config.search = localSearch;

  return {
    parent,
    localSegments,
    ...placement(inherited, localSegments, outlet),
    localParams,
    localSearch,
    params: Object.freeze({ ...inherited?.params, ...localParams }),
    search: Object.freeze({ ...inherited?.search, ...localSearch }),
    fragments,
    config: Object.freeze(config),
  };
}

function callbackList(value: unknown, step: string): readonly unknown[] {
  if (!Array.isArray(value)) {
    throw new TypeError(`${step} must be an array`);
  }

  for (const callback of value) {
    if (typeof callback !== "function") {
      throw new TypeError(`${step} entries must be callbacks`);
    }
  }

  return Object.freeze([...value]);
}

// One validator per router step. Each returns the value retained in the route's config.
const stepValues: Record<RouterStep, (value: unknown, route: RouteMetadata) => unknown> = {
  canMatch: (value) => callbackList(value, "canMatch"),
  canActivate: (value) => callbackList(value, "canActivate"),
  canActivateChild: (value) => callbackList(value, "canActivateChild"),
  canDeactivate(value) {
    if (!Array.isArray(value)) {
      throw new TypeError("canDeactivate must be an array");
    }

    for (const guard of value) {
      if (
        guard === null ||
        (typeof guard !== "function" && typeof guard !== "object" && typeof guard !== "string")
      ) {
        throw new TypeError("canDeactivate entries must be native callbacks or tokens");
      }
    }

    return Object.freeze([...value]);
  },
  resolve(value) {
    const resolve = ownRecord(value, "Resolvers", true) as Record<PropertyKey, unknown>;
    const copied: Record<PropertyKey, unknown> = Object.create(null);

    for (const key of Reflect.ownKeys(resolve)) {
      // Angular assigns results onto a plain object, where this name sets no own property.
      if (key === "__proto__") {
        throw new TypeError(
          'A resolver can\'t be named "__proto__": Angular drops its result, so data never has it',
        );
      }

      if (typeof resolve[key] !== "function") {
        throw new TypeError(`Invalid resolver: ${String(key)}`);
      }

      copied[key] = resolve[key];
    }

    return Object.freeze(copied);
  },
  title(value) {
    if (typeof value !== "string" && typeof value !== "function") {
      throw new TypeError("Title must be a string or a callback");
    }

    return value;
  },
  providers(value) {
    if (!Array.isArray(value)) {
      throw new TypeError("providers must be an array");
    }

    return Object.freeze([...value]);
  },
  data(value) {
    const data = ownRecord(value, "Static data", true);

    return Object.freeze({ ...data });
  },
  runGuardsAndResolvers(value) {
    if (typeof value !== "function" && (typeof value !== "string" || !policies.has(value))) {
      throw new TypeError("Invalid native rerun policy");
    }

    return value;
  },
  errorComponent(value) {
    if (typeof value !== "function") {
      throw new TypeError("errorComponent must be a component class");
    }

    return value;
  },
  onInvalidParams(value) {
    if (typeof value !== "function") {
      throw new TypeError("onInvalidParams must be a callback");
    }

    return value;
  },
  redirect: (value, route) => snapshotRedirect(value, route),
};

interface Stage {
  readonly path: string;
  readonly metadata: RouteMetadata;
  readonly used: ReadonlySet<string>;
  // Undefined for the router's own factory.
  readonly runtime?: RuntimeExtension<ExtensionSpec>;
  readonly ancestors: readonly ContributionRecord[];
  readonly own?: ContributionRecord;
  // The first manifest entry still offered.
  readonly next: number;
}

// A stage is a frozen { path } whose offered steps are non-enumerable own functions.
// Each step returns a new stage; earlier stages stay valid and unchanged.
function stage(state: Stage): AnyRoute {
  const route = { path: state.path };
  const steps = new Map<string, (...args: unknown[]) => AnyRoute>();

  if (!state.used.has("redirect")) {
    let blocked = false;

    for (const name of state.used) {
      if (redirectBlockers.has(name)) {
        blocked = true;
      }
    }

    for (const name of routerSteps) {
      const offered =
        !state.used.has(name) &&
        !(name === "redirect" && blocked) &&
        !(name === "onInvalidParams" && Object.keys(state.metadata.localParams).length === 0);

      if (!offered) {
        continue;
      }

      steps.set(name, (value: unknown) => {
        const retained = stepValues[name](value, state.metadata);
        const config = Object.freeze({ ...state.metadata.config, [name]: retained });

        return stage({
          ...state,
          metadata: { ...state.metadata, config },
          used: new Set([...state.used, name]),
        });
      });
    }
  }

  const runtime = state.runtime;

  if (runtime && state.used.size === 0) {
    for (let index = state.next; index < runtime.steps.length; index += 1) {
      const entry = runtime.steps[index];

      steps.set(entry.name, (...args: unknown[]) => {
        const { min, max } = entry.arity;

        if (args.length < min || (max !== null && args.length > max)) {
          if (max === null) {
            throw new TypeError(`Route step ${entry.name} takes at least ${min} arguments`);
          }

          throw new TypeError(`Route step ${entry.name} takes ${min}…${max} arguments`);
        }

        let value: unknown = Object.freeze([...args]);

        if (max === 1) {
          value = args[0];
        }

        const own = Object.freeze({ ...state.own, [entry.name]: value });
        const chain = Object.freeze([...state.ancestors, own]);

        return stage({
          ...state,
          metadata: {
            ...state.metadata,
            extension: Object.freeze({ runtime, chain, declared: true }),
          },
          own,
          next: index + 1,
        });
      });
    }
  }

  // defineProperty's defaults: non-enumerable, non-writable, non-configurable.
  for (const [name, step] of steps) {
    Object.defineProperty(route, name, { value: step });
  }

  routes.set(route, Object.freeze({ ...state.metadata }));

  return Object.freeze(route) as unknown as AnyRoute;
}

// Starts a chain: same-extension ancestry is kept, mixed extensions are rejected. A route
// copy's `own` record, when given, ends the chain and closes the contributed steps.
function start(
  runtime: RuntimeExtension<ExtensionSpec> | undefined,
  path: string,
  metadata: RouteMetadata,
  own?: ContributionRecord,
): AnyRoute {
  const inherited = metadata.parent && routeMetadata(metadata.parent).extension;
  let extension: RouteMetadata["extension"];
  let ancestors: readonly ContributionRecord[] = Object.freeze([]);
  let next = 0;

  if (runtime) {
    if (inherited && inherited.runtime !== runtime) {
      throw new TypeError("Route ancestry mixes route extensions");
    }

    if (inherited) {
      ancestors = inherited.chain;
    }

    let chain = ancestors;

    if (own) {
      chain = Object.freeze([...ancestors, own]);
      next = runtime.steps.length;
    }

    extension = Object.freeze({ runtime, chain, declared: true });
  } else if (inherited) {
    // A router-made route forwards its parent's slot; its own callbacks get base inputs.
    extension = Object.freeze({
      runtime: inherited.runtime,
      chain: inherited.chain,
      declared: false,
    });
  }

  // A copy's own record closes the contributed steps, so no later step reads it from the stage.
  return stage({
    path,
    metadata: { ...metadata, extension },
    used: new Set(),
    runtime,
    ancestors,
    next,
  });
}

/** The fluent engine behind the router's `defineRoute` and every extension factory. */
export function declareRoute(
  runtime: RuntimeExtension<ExtensionSpec> | undefined,
  path: unknown,
  value: unknown,
): AnyRoute {
  return start(runtime, path as string, facts<AnyRoute>(path, value, routeMetadata));
}

/**
 * The fluent engine behind `routeOf` and `authoredRouteOf`: a route copy's first stage,
 * from a genuine destination and its parent's route copy. Runs no codec or callback.
 * `own`, given only with an extension runtime, becomes the copy's own contribution
 * record, frozen, and the copy offers no contributed step.
 */
export function copyRoute(
  runtime: RuntimeExtension<ExtensionSpec> | undefined,
  destination: unknown,
  parent: unknown,
  own?: unknown,
): AnyRoute {
  const record = destinationRecord(destination);
  let ownRecord: ContributionRecord | undefined;

  if (own !== undefined) {
    if (own === null || typeof own !== "object" || Array.isArray(own)) {
      throw new TypeError("Route copy own record must be a plain record");
    }

    const prototype = Object.getPrototypeOf(own);

    if (prototype !== Object.prototype && prototype !== null) {
      throw new TypeError("Route copy own record must be a plain record");
    }

    ownRecord = Object.freeze({ ...own });
  }
  let parentDestination: Destination<AnyRoute> | undefined;

  if (parent !== undefined) {
    parentDestination = routeMetadata(parent).destination;

    if (parentDestination === undefined) {
      throw new TypeError("Route copy parent does not match its destination");
    }
  }

  if (parentDestination !== record.url.parent) {
    throw new TypeError("Route copy parent does not match its destination");
  }

  const config = {
    params: record.url.localParams,
    search: record.url.localSearch,
    fragments: record.url.fragments,
  };

  return start(
    runtime,
    record.path,
    {
      ...record.url,
      parent: parent as AnyRoute | undefined,
      destination: destination as Destination<AnyRoute>,
      config: Object.freeze(config),
    },
    ownRecord,
  );
}

/**
 * Declares a nominal typed route from its URL facts, without executing codecs or
 * native callbacks. Behavior follows as chained steps.
 *
 * @remarks
 * Paths are decoded authored text, not URLs: use `""` for root/pathless nodes,
 * `$name` for a scalar segment and terminal `$name[]` for a zero-or-more
 * catchall. Repeated local scalar names reuse one value. Leading/trailing or
 * repeated slashes, dot segments and Angular `:name`/wildcard notation are invalid.
 *
 * Parents compose effective params/search and resolver data transitively,
 * including through pathless nodes; a local resolver key hides an inherited
 * one. Children cannot redeclare ancestor-owned param or search keys or have a
 * catchall parent. Fragment names belong only to this declaration.
 *
 * Steps (`canMatch`, `canActivate`, `canActivateChild`, `canDeactivate`, `resolve`,
 * `title`, `providers`, `data`, `runGuardsAndResolvers`, `errorComponent`,
 * `onInvalidParams`, `redirect`) come in any order, each at most once; a used step
 * is gone from the returned value. `redirect` is terminal and isn't offered after a
 * guard step, `onInvalidParams` or `errorComponent`; `onInvalidParams` needs local
 * path params. Each call returns a
 * new frozen route; application codecs, callbacks, providers and opaque values
 * retain identity and are not deep-frozen.
 *
 * For generation, author a direct default export of this call chain with a literal
 * path, inline URL facts and one argument per step. The parent must be a direct
 * default import of the parent's `route.ts`; a redirect target is the target route's
 * destination, imported from its `destination.generated.ts`. Angular owns activation
 * and navigation; declaration alone does not register a route with Angular.
 *
 * @param path - The literal local path, relative to the authored parent.
 * A route with `outlet` renders in that named outlet of its parent's level, and so do its
 * descendants: it needs a nonempty path, can't sit below another named-outlet route, and
 * neither it nor its descendants declare search or fragments.
 *
 * @param facts - Local codecs, parent, fragments and outlet. Behavior goes in chained steps;
 * structural Angular options such as children, component and matcher are
 * generator-owned and cannot be set.
 * @returns A frozen route preserving inferred effective input types, offering its steps.
 * @throws TypeError for invalid paths or URL facts, missing or extra local codecs,
 * fallback or array codecs in path params, a search key `""` or `"__proto__"`, which no URL
 * reads back, inherited key conflicts, a broken outlet rule, and, from the
 * step that supplies them, invalid behavior values, nonarray redirect replacements
 * for array search keys, an own `"__proto__"` resolver key, which Angular would drop, a
 * nongenuine parent route, or a redirect target that isn't a genuine destination.
 *
 * @example
 * ```ts
 * const product = defineRoute("products/$productId", {
 *   params: { productId: numberParam },
 *   search: { tab: withFallback(enumParam(["details", "reviews"]), "details") },
 *   fragments: ["summary", "reviews"],
 * }).title(({ params }) => `Product ${params.productId}`);
 * ```
 */
export function defineRoute<
  const Path extends string,
  Parent extends AnyRoute | undefined = undefined,
  Params extends Record<string, PathCodec> = {},
  Search extends CodecMap = {},
  const Fragments extends readonly string[] = [],
  const Outlet extends string | undefined = undefined,
>(
  path: Path & ValidPath<Path>,
  facts: UrlFacts<Path, Parent, Params, Search, Fragments, Outlet>,
): RouteBuilder<
  Path,
  ParentSchema<Parent>,
  Params,
  Search,
  {},
  Fragments,
  unknown,
  EffectiveOutlet<Outlet, Parent>,
  never,
  NoExtension
>;

export function defineRoute(path: unknown, facts: unknown): AnyRoute {
  return declareRoute(undefined, path, facts);
}

/**
 * Declares a route's destination from its URL facts. Generation emits the only
 * calls, in `destination.generated.ts`; never call it from application code.
 *
 * @remarks
 * Validates the facts exactly like `defineRoute` (path grammar, exact local codecs,
 * inherited keys, fragments), with a genuine destination as `parent`. Evaluates no
 * codec and nothing else.
 *
 * @param path - The literal local path, relative to the parent destination.
 * @param facts - Local codecs, parent destination and fragments.
 * @param id - The exact generated declaration identity.
 * @param segments - This build's text for each local static segment, in order, when the
 * application translates static segments. Types and `path` stay canonical; only the URL
 * metadata (and so URLs and Angular paths) reads this text.
 * @returns A frozen empty object registered as a genuine destination.
 * @throws TypeError for invalid paths or URL facts, a parent that isn't a genuine destination,
 * or translated segments of the wrong count or that aren't valid static segments.
 *
 * @internal
 */
export function defineDestination<
  const P extends string,
  ParentDestination extends Destination<AnyRoute> | undefined = undefined,
  Params extends Record<string, PathCodec> = {},
  Search extends CodecMap = {},
  const F extends readonly string[] = [],
  const Id extends string = string,
  const Outlet extends string | undefined = undefined,
>(
  path: P & ValidPath<P>,
  facts: UrlFacts<P, TargetOf<ParentDestination>, Params, Search, F, Outlet, ParentDestination>,
  id: Id,
  segments?: readonly string[],
): Destination<UrlTarget<P, TargetOf<ParentDestination>, Params, Search, F, Outlet>, Id>;

export function defineDestination(
  path: unknown,
  value: unknown,
  id: string,
  segments?: unknown,
): unknown {
  const { config: _config, ...url } = facts<Destination<AnyRoute>>(
    path,
    value,
    (parent) => destinationRecord(parent).url,
  );

  if (segments === undefined) {
    return registerDestination({ id, path: path as string, url: Object.freeze(url) });
  }

  const statics = url.localSegments.filter((segment) => segment.kind === "static").length;

  if (!Array.isArray(segments) || segments.length !== statics) {
    throw new TypeError(`Translated segments of ${id} must list ${statics} static segments`);
  }

  // Each translation replaces its static segment's text; the parent's part is already its own
  // destination's translated text.
  const localSegments: Segment[] = [];
  let index = 0;

  for (const segment of url.localSegments) {
    if (segment.kind !== "static") {
      localSegments.push(segment);

      continue;
    }

    const text: unknown = segments[index];

    index += 1;

    if (typeof text !== "string" || !isStaticSegment(text)) {
      throw new TypeError(
        `Translated segment ${index} of ${id} is not a valid static segment: ${JSON.stringify(text)}`,
      );
    }

    // The authored word stays beside its translation for localeUrls.
    localSegments.push(Object.freeze({ kind: "static", text, canonical: segment.text }));
  }

  let inherited: UrlMetadata | undefined;

  if (url.parent) {
    inherited = destinationRecord(url.parent).url;
  }

  // A branch root's anchor is the parent's already-translated text, kept as facts() split it.
  let outlet: string | undefined;

  if (url.branch && !inherited?.branch) {
    outlet = url.branch.outlet;
  }

  const translated: UrlMetadata = {
    ...url,
    localSegments: Object.freeze(localSegments),
    ...placement(inherited, Object.freeze(localSegments), outlet),
  };

  return registerDestination({ id, path: path as string, url: Object.freeze(translated) });
}
