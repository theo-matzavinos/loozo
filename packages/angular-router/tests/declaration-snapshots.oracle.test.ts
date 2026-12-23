/**
 * This oracle owns what a route declaration keeps of the values its URL facts and steps supply:
 * its own shallow snapshot of each container, in order, holding the application's values by
 * identity, with nothing the application supplied run. It owns `_core/src/route.ts#stage`, the
 * step engine and the validators that take each snapshot, `#facts` and `#copyCodecs`, which take
 * the codec maps and fragment list, and both factories (`#defineRoute` and an extension's
 * `_core/src/fluent.ts#factory`), which take the facts.
 *
 * ```ts
 * const guards = [first, second];
 * const route = defineRoute("p/$id", { params: { id: codec } }).canActivate(guards);
 * guards.reverse(); guards.push(third);  // the route still holds [first, second], frozen
 * codec.stringify = later;               // the codec itself is retained, so later URLs use it
 * route.resolve({ ["__proto__"]: load }); // TypeError: Angular would drop that result
 * route.resolve({ [Symbol("__proto__")]: load, constructor: load }); // ordinary keys, kept
 * ```
 *
 * The law. Declaration snapshots: for every admitted set of URL facts and behavior steps, in any
 * order, the declaration retains its own frozen shallow copy of each guard list, provider list,
 * resolver map, data record, codec map and fragment list as the call supplied it, with every
 * entry the caller's own value by identity, string and symbol keys alike; a caller that later
 * clears, reorders, replaces or adds to its containers changes neither that route nor any other,
 * while a route declared after the change takes the changed contents; the caller's containers,
 * callbacks and opaque values stay unfrozen; and no codec, guard, resolver, title, provider factory or
 * policy predicate runs. Either factory, and each step, takes its first value and ignores the
 * rest: a step called as an Array map callback (`titles.map(base.title)`) or with surplus values
 * keeps its first value by identity, and the surplus values stay unkept, unrun and unfrozen; a
 * list or map step refuses an invalid first value even when a valid one follows it. A resolver map with an own string key `"__proto__"` throws a TypeError
 * at `.resolve`: Angular assigns results onto a plain object, where that name sets no own
 * property, so the page would never see it. So does an entry that is undefined: a resolver is a
 * function. A symbol described `"__proto__"`, `constructor`, `""`
 * and integer-like keys are ordinary resolver keys, and data takes any key.
 *
 * How the oracle knows: every supplied value is a token the driver labels from the plan
 * (`canActivate[1]`, `resolve.constructor`, a replacement `canActivate[1]'`), and the driver
 * reads the retained values back through `routeMetadata(route).config`, the router's handoff to
 * the generated callbacks, and the codec maps and fragment list from the route's URL metadata, which
 * URL code reads, mapping each reference to its label. The model predicts the labels
 * from the plan: the inputs as supplied, or, for the later route, as the plan's mutation left
 * them. Lists compare in order, the fragment list (`["z", " a ", "", "z"]`) too, so a sorted,
 * trimmed, emptied or deduplicated copy differs; maps compare as sets of entries, since no key
 * order is promised.
 *
 * Limits: whether Angular then calls the guards in that order and delivers resolver data is the
 * generated application suites' (`tests/lifecycle.mjs`); here it is the retained handoff. A
 * redirect's snapshot belongs to the redirect checks. Which steps a stage offers is
 * `declaration-steps.oracle.test.ts`'s. Error messages are illustrative; only the class is judged.
 */
import { differs, oracleProperty, pass, type Observation } from "@tanstack/oracles";
import fc from "fast-check";
import { createRouteFactory, defineRoute, routeMetadata } from "../_core/src/index.js";

const listSteps = [
  "canMatch",
  "canActivate",
  "canActivateChild",
  "canDeactivate",
  "providers",
] as const;
const mapSteps = ["resolve", "data"] as const;
const scalarSteps = [
  "title",
  "runGuardsAndResolvers",
  "errorComponent",
  "onInvalidParams",
] as const;
const snapshotSteps = [...listSteps, ...mapSteps, ...scalarSteps] as const;
type ListStep = (typeof listSteps)[number];
type MapStep = (typeof mapSteps)[number];
type SnapshotStep = (typeof snapshotSteps)[number];

// Resolver and data keys: `@` marks a symbol with that description. `"__proto__"` as an own
// string key is the one resolver key Angular can't deliver; the rest are its neighbours.
const keyPool = ["a", "constructor", "toString", "", "0", "__proto__", "@s", "@__proto__"] as const;

const listDraw = fc.record({
  size: fc.integer({ min: 0, max: 3 }),
  mutation: fc.constantFrom("none", "clear", "reverse", "replace"),
});
const mapDraw = fc.record({
  keys: fc.uniqueArray(fc.constantFrom(...keyPool), { maxLength: 4 }),
  mutation: fc.constantFrom("none", "clear", "replace", "add"),
});
const snapshotDraw = fc.record({
  order: fc.uniqueArray(fc.constantFrom(...snapshotSteps), { maxLength: snapshotSteps.length }),
  lists: fc.record({
    canMatch: listDraw,
    canActivate: listDraw,
    canActivateChild: listDraw,
    canDeactivate: listDraw,
    providers: listDraw,
  }),
  maps: fc.record({ resolve: mapDraw, data: mapDraw }),
  title: fc.constantFrom("text", "callback"),
  policy: fc.constantFrom("always", "callback"),
  urls: fc.record({
    fragments: fc.integer({ min: 0, max: 4 }),
    mutation: fc.constantFrom("none", "replace"),
  }),
  // The router's factory or an extension's, each called with its two arguments only or with a
  // surplus one.
  factory: fc.constantFrom("router", "extension"),
  // How each step is called: directly with its value, as an Array map callback (the value, its
  // index and the array), or with surplus tokens after the value.
  calls: fc.constantFrom("direct", "map", "surplus"),
  // List and map steps called with an invalid value first and a valid one after it.
  invalidFirst: fc.boolean(),
  // A resolver map that also holds an entry `u` whose value is undefined.
  undefinedResolver: fc.constantFrom(false, false, false, true),
});
type SnapshotHistory = typeof snapshotDraw extends fc.Arbitrary<infer H> ? H : never;
// The supplied fragment list: out of order, a name padded with spaces, an empty name and a name
// repeated, so a list kept sorted, trimmed, without empty names or without repeats differs.
const fragmentsOf = (plan: SnapshotHistory): string[] =>
  ["z", " a ", "", "z"].slice(0, plan.urls.fragments);
type ListInput = SnapshotHistory["lists"][ListStep];
type MapInput = SnapshotHistory["maps"][MapStep];

// What a step retains, as labels: a list in order, a map as sorted entries, a scalar alone; or a
// call's outcome, which no label spells.
type Content =
  | { readonly frozen: boolean; readonly items: readonly string[] }
  | { readonly frozen: boolean; readonly entries: readonly (readonly [string, string])[] }
  | string;
type Outcome = "stage" | "TypeError" | "other";
interface Expected {
  readonly outcomes: readonly Outcome[];
  readonly retained: Readonly<Record<string, Content>>;
  readonly later: Content | null;
  readonly urls: UrlView;
}
interface UrlView {
  readonly params: readonly (readonly [string, string])[];
  readonly search: readonly (readonly [string, string])[];
  readonly fragments: readonly string[];
  readonly frozen: boolean;
}

const byKey = (entries: (readonly [string, string])[]): (readonly [string, string])[] =>
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

/** A canDeactivate entry may be a callback, an object or a string token; other lists hold callbacks or objects. */
function listItem(step: ListStep, index: number): string {
  return step === "canDeactivate" && index % 3 === 2
    ? `text canDeactivate[${index}]`
    : `${step}[${index}]`;
}

// The model's account of each container: the labels the plan supplies, before and after the
// caller's mutation.
function listLabels(step: ListStep, input: ListInput, mutated: boolean): string[] {
  const items = Array.from({ length: input.size }, (_, i) => listItem(step, i));

  if (!mutated || input.mutation === "none") {
    return items;
  }

  switch (input.mutation) {
    case "clear":
      return [];
    case "reverse":
      return items.reverse();
    default:
      return items.map((item) => (item.startsWith("text ") ? item : `${item}'`));
  }
}

function mapLabels(step: MapStep, input: MapInput, mutated: boolean): [string, string][] {
  const entries = input.keys.map((key): [string, string] => [key, `${step}.${key}`]);

  if (!mutated || input.mutation === "none") {
    return entries;
  }

  switch (input.mutation) {
    case "clear":
      return [];
    case "replace":
      return entries.map(([key, label]) => [key, `${label}'`]);
    default:
      return [...entries, ["added", `${step}.added`]];
  }
}

// Angular assigns resolver results onto a plain object, so only this own string key is lost.
const undeliverable = (entries: readonly (readonly [string, string])[]): boolean =>
  entries.some(([key]) => key === "__proto__");

/** The model: each step's content as supplied, unless it is a resolver map Angular can't deliver. */
function expectedFor(plan: SnapshotHistory, step: SnapshotStep, mutated: boolean): Content {
  if ((listSteps as readonly string[]).includes(step)) {
    return {
      frozen: true,
      items: listLabels(step as ListStep, plan.lists[step as ListStep], mutated),
    };
  }

  if ((mapSteps as readonly string[]).includes(step)) {
    const entries = mapLabels(step as MapStep, plan.maps[step as MapStep], mutated);

    if (step === "resolve" && (undeliverable(entries) || plan.undefinedResolver)) {
      return "TypeError";
    }

    return { frozen: true, entries: byKey(entries) };
  }

  if (step === "title") {
    return plan.title === "text" ? "text Title" : "title";
  }

  if (step === "runGuardsAndResolvers") {
    return plan.policy === "always" ? "text always" : "runGuardsAndResolvers";
  }

  return step;
}

/** List and map steps refuse an invalid first value, whatever follows it. */
const takesInvalid = (plan: SnapshotHistory, step: SnapshotStep): boolean =>
  plan.invalidFirst && (listSteps as readonly string[]).concat(mapSteps).includes(step);

function model(plan: SnapshotHistory): Expected {
  const outcomes: Outcome[] = [];
  const retained: Record<string, Content> = {};

  for (const step of plan.order) {
    const expected = takesInvalid(plan, step) ? "TypeError" : expectedFor(plan, step, false);

    if (expected === "TypeError") {
      outcomes.push("TypeError");
    } else {
      outcomes.push("stage");
      retained[step] = expected;
    }
  }

  const first = plan.order[0];
  const fragments = fragmentsOf(plan);

  return {
    outcomes,
    retained,
    later: first === undefined ? null : expectedFor(plan, first, true),
    urls: {
      params: [["id", "params.id"]],
      search: [["q", "search.q"]],
      fragments,
      frozen: true,
    },
  };
}

/** Labels every value the driver supplies, so a retained reference can be named. */
class Tokens {
  readonly labels = new Map<unknown, string>();
  readonly invoked: string[] = [];

  callback(label: string): (...args: unknown[]) => unknown {
    const value = (): unknown => {
      this.invoked.push(label);

      return undefined;
    };

    this.labels.set(value, label);

    return value;
  }

  object(label: string): object {
    const value = { label, useFactory: this.callback(`${label} factory`) };

    this.labels.set(value, label);

    return value;
  }

  label(value: unknown): string {
    return (
      this.labels.get(value) ??
      (typeof value === "string" ? `text ${value}` : `unknown ${typeof value}`)
    );
  }
}

const symbols = new Map<string, symbol>();
// One symbol per description per history, so a label names one key.
function keyOf(key: string): PropertyKey {
  if (!key.startsWith("@")) {
    return key;
  }

  let symbol = symbols.get(key);

  if (!symbol) {
    symbol = Symbol(key.slice(1));
    symbols.set(key, symbol);
  }

  return symbol;
}

function keyLabel(key: PropertyKey): string {
  return typeof key === "symbol" ? `@${key.description ?? ""}` : String(key);
}

// An own data property even for "__proto__", which a literal `{ __proto__: … }` would treat as
// the prototype instead.
function put(record: object, key: PropertyKey, value: unknown): void {
  Object.defineProperty(record, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

function listValue(step: ListStep, size: number, tokens: Tokens, prime = ""): unknown[] {
  return Array.from({ length: size }, (_, i) => {
    const label = `${step}[${i}]${prime}`;

    if (step === "providers") {
      return tokens.object(label);
    }

    if (step === "canDeactivate" && i % 3 === 1) {
      return tokens.object(label);
    }

    if (step === "canDeactivate" && i % 3 === 2) {
      return `canDeactivate[${i}]`;
    }

    return tokens.callback(label);
  });
}

function mutateList(step: ListStep, list: unknown[], input: ListInput, tokens: Tokens): void {
  switch (input.mutation) {
    case "clear":
      list.splice(0);
      break;
    case "reverse":
      list.reverse();
      break;
    case "replace":
      list.splice(0, list.length, ...listValue(step, list.length, tokens, "'"));
      break;
    case "none":
      break;
  }
}

function mapValue(step: MapStep, input: MapInput, tokens: Tokens): Record<PropertyKey, unknown> {
  const record: Record<PropertyKey, unknown> = {};

  for (const key of input.keys) {
    put(
      record,
      keyOf(key),
      step === "resolve" ? tokens.callback(`${step}.${key}`) : tokens.object(`${step}.${key}`),
    );
  }

  return record;
}

function mutateMap(
  step: MapStep,
  record: Record<PropertyKey, unknown>,
  input: MapInput,
  tokens: Tokens,
): void {
  for (const key of input.keys) {
    if (input.mutation === "clear") {
      delete record[keyOf(key)];
    } else if (input.mutation === "replace") {
      put(record, keyOf(key), tokens.callback(`${step}.${key}'`));
    }
  }

  if (input.mutation === "add") {
    put(record, "added", tokens.callback(`${step}.added`));
  }
}

function view(value: unknown, tokens: Tokens): Content {
  if (Array.isArray(value)) {
    return { frozen: Object.isFrozen(value), items: value.map((item) => tokens.label(item)) };
  }

  if (typeof value === "object" && value !== null && !tokens.labels.has(value)) {
    return {
      frozen: Object.isFrozen(value),
      entries: byKey(
        Reflect.ownKeys(value).map((key): [string, string] => [
          keyLabel(key),
          tokens.label((value as Record<PropertyKey, unknown>)[key]),
        ]),
      ),
    };
  }

  return tokens.label(value);
}

// The URL facts as URL code reads them: the route's own codec maps and fragment list.
function urlView(metadata: ReturnType<typeof routeMetadata>, tokens: Tokens): UrlView {
  const entries = (map: unknown): (readonly [string, string])[] =>
    byKey(
      Object.keys(map as object).map((key) => [
        key,
        tokens.label((map as Record<string, unknown>)[key]),
      ]),
    );

  return {
    params: entries(metadata.localParams),
    search: entries(metadata.localSearch),
    fragments: [...metadata.fragments],
    frozen: [metadata.localParams, metadata.localSearch, metadata.fragments].every((v) =>
      Object.isFrozen(v),
    ),
  };
}

function at(trace: ReadonlyArray<Observation>, checkpoint: string): unknown {
  return trace.find((o) => o.checkpoint === checkpoint)?.value;
}

/**
 * An error production threw where the law owes a result, kept as data so the check judges it
 * instead of the history crashing.
 */
function thrown(error: unknown): { readonly name: string; readonly message: string } {
  return error instanceof Error
    ? { name: error.constructor.name, message: error.message }
    : { name: typeof error, message: String(error) };
}

const done: Record<string, string> = {
  clear: "cleared",
  reverse: "reversed",
  replace: "replaced",
  add: "added to",
};

function reachedStates(plan: SnapshotHistory): string[] {
  const states = new Set<string>();

  for (const step of plan.order) {
    if ((listSteps as readonly string[]).includes(step)) {
      const input = plan.lists[step as ListStep];

      if (input.size >= 2) {
        states.add(step === "providers" ? "several providers" : "several guards");
      }

      if (input.size >= 1 && input.mutation !== "none") {
        states.add(`list ${done[input.mutation]}`);
      }
    }

    if ((mapSteps as readonly string[]).includes(step)) {
      const input = plan.maps[step as MapStep];

      for (const key of input.keys) {
        if (key === "__proto__") {
          states.add(`__proto__ ${step} key`);
        }

        if (key.startsWith("@")) {
          states.add(`symbol ${step} key`);
        }
      }

      if (step === "resolve" && plan.undefinedResolver) {
        states.add("undefined resolver refused");
      } else if (step === "resolve" && input.keys.length > 0 && !input.keys.includes("__proto__")) {
        states.add("resolver map kept");
      }

      if (input.keys.length > 0 && input.mutation !== "none") {
        states.add(`map ${done[input.mutation]}`);
      }
    }

    if (step === "title" && plan.title === "callback") {
      states.add("title callback");
    }
  }

  if (plan.urls.mutation === "replace") {
    states.add("url facts replaced");
  }

  if (plan.order.length > 0 && plan.calls !== "direct") {
    states.add(plan.calls === "map" ? "steps as map callbacks" : "steps with surplus values");
  }

  if (plan.factory === "extension") {
    states.add("extension factory");
  }

  if (plan.order.some((step) => takesInvalid(plan, step))) {
    states.add("invalid value beside a valid one");
  }

  return [...states];
}

// An extension with no contributed steps: its routes offer the router's steps.
const extension = createRouteFactory({
  steps: [],
  input: () => undefined,
  handle: () => undefined,
} as never) as unknown as (...args: unknown[]) => unknown;

const quiet: ListInput = { size: 0, mutation: "none" };
const noKeys: MapInput = { keys: [], mutation: "none" };

oracleProperty({
  id: "declaration keeps its own snapshot",
  law: {
    statement:
      'For every admitted set of URL facts and behavior steps, in any order, the declaration retains its own frozen shallow copy of each guard list, provider list, resolver map, data record, codec map and fragment list as supplied, every entry the caller\'s own value by identity, string and symbol keys alike; later caller edits change no declared route, a route declared after them takes the edited contents, caller containers, callbacks and opaque values stay unfrozen, and no application callback runs. Either factory and each step take their first value and ignore the rest, called as an Array map callback or with surplus values, which stay unkept, unrun and unfrozen; a list or map step refuses an invalid first value beside a valid one. A resolver map with an own string key "__proto__", or with an entry that is undefined, throws a TypeError at .resolve; a symbol described "__proto__", constructor, "" and integer-like keys are ordinary.',
    authority:
      'SPEC §2 "Route declarations" (declaration runs no parser, guard, resolver, title, provider factory or predicate; guard and fragment lists snapshotted without freezing caller objects) and "Immutability and public route type" (codec records copied, resolver maps copied and shallow-frozen with callback identities); decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: an own "__proto__" resolver key is rejected at declaration.',
    limits:
      "The retained handoff in routeMetadata(route).config, not whether Angular then runs the guards in that order or delivers the data: the generated application suites own that. A redirect's snapshot belongs to the redirect checks, the offer of steps to the steps oracle. Containers hold up to three list entries and four map keys from a fixed pool; only the error class is judged.",
  },
  owns: [
    "_core/src/route.ts#stage",
    "_core/src/route.ts#facts",
    "_core/src/route.ts#copyCodecs",
    "_core/src/route.ts#defineRoute",
    "_core/src/fluent.ts#factory",
  ],
  histories: {
    arbitrary: snapshotDraw,
    runs: 100,
    fixedSeeds: [1],
    states: [
      "several guards",
      "several providers",
      "list cleared",
      "list reversed",
      "list replaced",
      "map cleared",
      "map replaced",
      "map added to",
      "__proto__ resolve key",
      "__proto__ data key",
      "symbol resolve key",
      "symbol data key",
      "resolver map kept",
      "undefined resolver refused",
      "title callback",
      "url facts replaced",
      "steps as map callbacks",
      "steps with surplus values",
      "extension factory",
      "invalid value beside a valid one",
    ],
    constructed: [
      {
        name: "two guards and two providers, reversed and replaced",
        enters: [
          "several guards",
          "several providers",
          "list reversed",
          "list replaced",
          "title callback",
        ],
        build: (h: SnapshotHistory): SnapshotHistory => ({
          ...h,
          order: ["canActivate", "title", "providers", "canDeactivate"],
          lists: {
            ...h.lists,
            canActivate: { size: 2, mutation: "reverse" },
            providers: { size: 2, mutation: "replace" },
            canDeactivate: { size: 3, mutation: "clear" },
          },
          title: "callback",
          calls: "direct",
          invalidFirst: false,
          undefinedResolver: false,
        }),
      },
      {
        name: "titles, guards and providers through Array map",
        enters: ["steps as map callbacks", "title callback", "several guards", "several providers"],
        build: (h: SnapshotHistory): SnapshotHistory => ({
          ...h,
          order: ["title", "canMatch", "providers", "resolve"],
          lists: {
            ...h.lists,
            canMatch: { size: 2, mutation: "none" },
            providers: { size: 2, mutation: "none" },
          },
          maps: { ...h.maps, resolve: { keys: ["a"], mutation: "none" } },
          title: "callback",
          calls: "map",
          invalidFirst: false,
          undefinedResolver: false,
        }),
      },
      {
        name: "an extension's route with surplus values at every call",
        enters: ["steps with surplus values", "extension factory", "title callback"],
        build: (h: SnapshotHistory): SnapshotHistory => ({
          ...h,
          order: ["providers", "title", "data", "runGuardsAndResolvers"],
          title: "callback",
          policy: "callback",
          factory: "extension",
          calls: "surplus",
          invalidFirst: false,
          undefinedResolver: false,
        }),
      },
      {
        name: "invalid values first with valid ones after",
        enters: ["invalid value beside a valid one"],
        build: (h: SnapshotHistory): SnapshotHistory => ({
          ...h,
          order: ["canActivate", "data", "title"],
          lists: { ...h.lists, canActivate: { size: 1, mutation: "none" } },
          calls: "surplus",
          invalidFirst: true,
          undefinedResolver: false,
        }),
      },
      {
        name: "each guard list cleared after declaration",
        enters: ["several guards", "list cleared"],
        build: (h: SnapshotHistory): SnapshotHistory => ({
          ...h,
          invalidFirst: false,
          undefinedResolver: false,
          order: ["canMatch", "canActivateChild", "canActivate"],
          lists: {
            ...h.lists,
            canMatch: { size: 3, mutation: "clear" },
            canActivateChild: { size: 2, mutation: "reverse" },
            canActivate: { size: 1, mutation: "replace" },
          },
        }),
      },
      {
        name: "an own __proto__ resolver beside data under the same key",
        enters: ["__proto__ resolve key", "__proto__ data key", "symbol data key"],
        build: (h: SnapshotHistory): SnapshotHistory => ({
          ...h,
          invalidFirst: false,
          undefinedResolver: false,
          order: ["data", "resolve", "title"],
          maps: {
            resolve: { keys: ["__proto__", "a"], mutation: "none" },
            data: { keys: ["__proto__", "@__proto__", "constructor"], mutation: "replace" },
          },
        }),
      },
      {
        name: "symbol, constructor, empty and integer-like resolvers, then edited",
        enters: ["symbol resolve key", "resolver map kept", "map added to"],
        build: (h: SnapshotHistory): SnapshotHistory => ({
          ...h,
          invalidFirst: false,
          undefinedResolver: false,
          order: ["resolve", "canActivate"],
          lists: { ...h.lists, canActivate: quiet },
          maps: {
            ...h.maps,
            resolve: { keys: ["@__proto__", "constructor", "", "0"], mutation: "add" },
          },
        }),
      },
      {
        name: "a resolver map cleared and a data record replaced",
        enters: ["map cleared", "map replaced", "symbol data key", "resolver map kept"],
        build: (h: SnapshotHistory): SnapshotHistory => ({
          ...h,
          invalidFirst: false,
          undefinedResolver: false,
          order: ["data", "resolve"],
          maps: {
            resolve: { keys: ["toString", "@s"], mutation: "clear" },
            data: { keys: ["@s", "a"], mutation: "replace" },
          },
        }),
      },
      {
        name: "an undefined resolver beside a valid one",
        enters: ["undefined resolver refused"],
        build: (h: SnapshotHistory): SnapshotHistory => ({
          ...h,
          invalidFirst: false,
          undefinedResolver: true,
          order: ["resolve", "title"],
          maps: { ...h.maps, resolve: { keys: ["a"], mutation: "none" } },
        }),
      },
      {
        name: "codec maps and fragments replaced after declaration",
        enters: ["url facts replaced"],
        build: (h: SnapshotHistory): SnapshotHistory => ({
          ...h,
          invalidFirst: false,
          undefinedResolver: false,
          order: [],
          maps: { resolve: noKeys, data: noKeys },
          urls: { fragments: 4, mutation: "replace" },
        }),
      },
    ],
  },
  model,
  reached: (plan) => reachedStates(plan),
  driver: (plan, observe) => {
    try {
      const tokens = new Tokens();
      const codec = (label: string): object => {
        const value = {
          parse: tokens.callback(`${label} parse`),
          stringify: tokens.callback(`${label} stringify`),
        };

        tokens.labels.set(value, label);

        return value;
      };
      const params: Record<string, unknown> = { id: codec("params.id") };
      const search: Record<string, unknown> = { q: codec("search.q") };
      const fragments = fragmentsOf(plan);
      const factory = (plan.factory === "router" ? defineRoute : extension) as (
        ...args: unknown[]
      ) => unknown;
      const urlFacts = { params, search, fragments };
      // Values no step may keep, run or freeze.
      const surplus = [tokens.object("surplus"), tokens.callback("surplus")];
      const holders: unknown[][] = [];
      const base = (
        plan.calls === "surplus"
          ? factory("p/$id", urlFacts, ...surplus)
          : factory("p/$id", urlFacts)
      ) as Record<string, (...values: unknown[]) => unknown>;
      const invalid: Record<string, unknown> = Object.fromEntries([
        ...listSteps.map((step) => [step, tokens.object(`invalid ${step}`)]),
        ...mapSteps.map((step) => [step, 7]),
      ]);
      const call = (target: typeof base, step: SnapshotStep, value: unknown): unknown => {
        if (takesInvalid(plan, step)) {
          return target[step](invalid[step], value);
        }

        if (plan.calls === "map") {
          const holder = [value];

          holders.push(holder);

          return holder.map(target[step] as (value: unknown) => unknown)[0];
        }

        return plan.calls === "surplus" ? target[step](value, ...surplus) : target[step](value);
      };

      const lists = Object.fromEntries(
        listSteps.map((step) => [step, listValue(step, plan.lists[step].size, tokens)]),
      ) as Record<ListStep, unknown[]>;
      const maps = Object.fromEntries(
        mapSteps.map((step) => [step, mapValue(step, plan.maps[step], tokens)]),
      ) as Record<MapStep, Record<PropertyKey, unknown>>;

      if (plan.undefinedResolver) {
        maps.resolve.u = undefined;
      }
      const scalars: Record<string, unknown> = {
        title: plan.title === "text" ? "Title" : tokens.callback("title"),
        runGuardsAndResolvers:
          plan.policy === "always" ? "always" : tokens.callback("runGuardsAndResolvers"),
        errorComponent: tokens.callback("errorComponent"),
        onInvalidParams: tokens.callback("onInvalidParams"),
      };
      const supplied = (step: SnapshotStep): unknown =>
        step in lists
          ? lists[step as ListStep]
          : step in maps
            ? maps[step as MapStep]
            : scalars[step];

      let route = base;
      const outcomes: Outcome[] = [];

      for (const step of plan.order) {
        try {
          route = call(route, step, supplied(step)) as typeof route;
          outcomes.push("stage");
        } catch (error) {
          outcomes.push(error instanceof TypeError ? "TypeError" : "other");
        }
      }

      // The caller edits everything it supplied.
      for (const step of listSteps) {
        mutateList(step, lists[step], plan.lists[step], tokens);
      }

      for (const step of mapSteps) {
        mutateMap(step, maps[step], plan.maps[step], tokens);
      }

      for (const value of tokens.labels.keys()) {
        if (typeof value === "object" && value !== null) {
          (value as Record<string, unknown>).touched = true;
        }
      }

      if (plan.urls.mutation === "replace") {
        params.id = codec("params.id'");
        search.q = codec("search.q'");
        fragments.splice(0, fragments.length, "gone");
      }

      const config = routeMetadata(route).config;

      observe("outcomes", outcomes);
      observe(
        "retained",
        Object.fromEntries(
          plan.order
            .filter((step) => Object.hasOwn(config, step))
            .map((step) => [step, view(config[step], tokens)]),
        ),
      );

      const first = plan.order[0];
      let later: Content | null = null;

      if (first !== undefined) {
        try {
          later = view(routeMetadata(base[first](supplied(first))).config[first], tokens);
        } catch (error) {
          later = error instanceof TypeError ? "TypeError" : "other";
        }
      }

      observe("later", later);
      observe("urls", urlView(routeMetadata(route), tokens));
      // Every caller container and supplied value, callbacks included: a function can be frozen.
      observe(
        "caller frozen",
        [
          ...Object.values(lists),
          ...Object.values(maps),
          params,
          search,
          fragments,
          ...holders,
          ...tokens.labels.keys(),
        ].some(
          (value) =>
            ((typeof value === "object" && value !== null) || typeof value === "function") &&
            Object.isFrozen(value),
        ),
      );
      observe("invoked", tokens.invoked);
    } catch (error) {
      observe("threw", thrown(error));
    } finally {
      symbols.clear();
    }
  },
  check: (_plan, trace, expected) =>
    differs("threw", "declaration snapshots", at(trace, "threw"), undefined, "production threw") ??
    differs("outcomes", "declaration snapshots", at(trace, "outcomes"), expected.outcomes) ??
    differs("retained", "declaration snapshots", at(trace, "retained"), expected.retained) ??
    differs("later", "declaration snapshots", at(trace, "later"), expected.later) ??
    differs("urls", "declaration snapshots", at(trace, "urls"), expected.urls) ??
    differs("caller frozen", "declaration snapshots", at(trace, "caller frozen"), false) ??
    differs("invoked", "declaration snapshots", at(trace, "invoked"), []) ??
    pass,
  calibrations: [
    {
      name: "guards retained in reverse order",
      law: "declaration snapshots",
      history: { constructed: "two guards and two providers, reversed and replaced" },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint !== "retained") {
            return o;
          }

          const retained = o.value as Record<string, { frozen: boolean; items: string[] }>;

          return {
            ...o,
            value: {
              ...retained,
              canActivate: {
                ...retained.canActivate,
                items: [...retained.canActivate.items].reverse(),
              },
            },
          };
        }),
    },
    {
      name: "the caller's provider edit seen",
      law: "declaration snapshots",
      history: { constructed: "two guards and two providers, reversed and replaced" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "retained"
            ? {
                ...o,
                value: {
                  ...(o.value as object),
                  providers: { frozen: false, items: ["providers[0]'", "providers[1]'"] },
                },
              }
            : o,
        ),
    },
    {
      name: "a symbol resolver dropped",
      law: "declaration snapshots",
      history: {
        constructed: "symbol, constructor, empty and integer-like resolvers, then edited",
      },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint !== "retained") {
            return o;
          }

          const retained = o.value as Record<
            string,
            { frozen: boolean; entries: [string, string][] }
          >;

          return {
            ...o,
            value: {
              ...retained,
              resolve: {
                ...retained.resolve,
                entries: retained.resolve.entries.filter(([key]) => !key.startsWith("@")),
              },
            },
          };
        }),
    },
    {
      name: "an own __proto__ resolver accepted",
      law: "declaration snapshots",
      history: { constructed: "an own __proto__ resolver beside data under the same key" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "outcomes"
            ? { ...o, value: (o.value as Outcome[]).map(() => "stage") }
            : o,
        ),
    },
    {
      name: "every Object.prototype name refused as a resolver",
      law: "declaration snapshots",
      history: {
        constructed: "symbol, constructor, empty and integer-like resolvers, then edited",
      },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "outcomes"
            ? { ...o, value: (o.value as Outcome[]).map((c, i) => (i === 0 ? "TypeError" : c)) }
            : o,
        ),
    },
    {
      name: "a title callback run at declaration",
      law: "declaration snapshots",
      history: { constructed: "two guards and two providers, reversed and replaced" },
      corrupt: (trace) =>
        trace.map((o) => (o.checkpoint === "invoked" ? { ...o, value: ["title"] } : o)),
    },
    {
      name: "a replaced codec map seen",
      law: "declaration snapshots",
      history: { constructed: "codec maps and fragments replaced after declaration" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "urls"
            ? { ...o, value: { ...(o.value as UrlView), params: [["id", "params.id'"]] } }
            : o,
        ),
    },
    {
      name: "the fragment list kept sorted",
      law: "declaration snapshots",
      history: { constructed: "codec maps and fragments replaced after declaration" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "urls"
            ? { ...o, value: { ...(o.value as UrlView), fragments: ["", " a ", "z", "z"] } }
            : o,
        ),
    },
    {
      name: "an undefined resolver skipped",
      law: "declaration snapshots",
      history: { constructed: "an undefined resolver beside a valid one" },
      corrupt: (trace) =>
        trace.map((o) => (o.checkpoint === "outcomes" ? { ...o, value: ["stage", "stage"] } : o)),
    },
    {
      name: "fragment names trimmed",
      law: "declaration snapshots",
      history: { constructed: "codec maps and fragments replaced after declaration" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "urls"
            ? { ...o, value: { ...(o.value as UrlView), fragments: ["z", "a", "", "z"] } }
            : o,
        ),
    },
    {
      name: "an empty fragment name dropped",
      law: "declaration snapshots",
      history: { constructed: "codec maps and fragments replaced after declaration" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "urls"
            ? { ...o, value: { ...(o.value as UrlView), fragments: ["z", " a ", "z"] } }
            : o,
        ),
    },
    {
      name: "a repeated fragment kept once",
      law: "declaration snapshots",
      history: { constructed: "codec maps and fragments replaced after declaration" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "urls"
            ? { ...o, value: { ...(o.value as UrlView), fragments: ["z", " a ", ""] } }
            : o,
        ),
    },
    {
      name: "a map callback's index kept as the title",
      law: "declaration snapshots",
      history: { constructed: "titles, guards and providers through Array map" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "retained"
            ? { ...o, value: { ...(o.value as object), title: "unknown number" } }
            : o,
        ),
    },
    {
      name: "a surplus value run",
      law: "declaration snapshots",
      history: { constructed: "an extension's route with surplus values at every call" },
      corrupt: (trace) =>
        trace.map((o) => (o.checkpoint === "invoked" ? { ...o, value: ["surplus"] } : o)),
    },
    {
      name: "a valid value after an invalid one taken",
      law: "declaration snapshots",
      history: { constructed: "invalid values first with valid ones after" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "outcomes" ? { ...o, value: ["stage", "stage", "stage"] } : o,
        ),
    },
    {
      name: "the caller's list frozen",
      law: "declaration snapshots",
      history: { constructed: "each guard list cleared after declaration" },
      corrupt: (trace) =>
        trace.map((o) => (o.checkpoint === "caller frozen" ? { ...o, value: true } : o)),
    },
  ],
});
