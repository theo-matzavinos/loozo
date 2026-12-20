/// <reference lib="esnext.disposable" />

/**
 * This oracle owns what a server-rendered page sends for active-route hydration: the
 * TransferState entry `provideActiveRouteHydration()` records when Angular serializes
 * TransferState on the server, or its absence. It owns `_generated/src/hydration.ts#capture` and,
 * with hydration admission, `provideActiveRouteHydration`, whose server half only it reaches.
 *
 * ```ts
 * // Server, committed /w0/l0/7/l1/8;m=1;p1=999(side:l0/1)?q=1#top, l1 resolving { price: { x: [1, "a"] } }
 * transferState.toJson() // → { url: "/w0/l0/7/l1/8;m=1;p1=999(side:l0/1)?q=1", routes: [{ id: "level0", from: 1, to: 3 },
 *                        //     { id: "level1", from: 3, to: 5, data: { price: { x: [1, "a"] } } }] }
 * // Any authored resolver result JSON can't carry unchanged, anywhere in the chain
 * transferState.toJson() // → no entry at all, and one dev-mode warning naming that route and key
 * ```
 *
 * Why is `-0` refused when `JSON.stringify(-0)` happily writes `0`? Because the browser would
 * show `0`: the promise is that the browser receives the server's results unchanged, and a JSON
 * round trip quietly changes `-0`, drops `undefined` and functions, calls getters, turns a Date
 * into a string and a sparse array into nulls. A serializer that checks only "does
 * `JSON.stringify` succeed" accepts all of those. The other side of the same rule: a plain
 * object reached twice through different paths is fine (it arrives as two equal copies), while
 * a cycle is not.
 *
 * Three parts decide. The committed chain: the server's last successful navigation, its final
 * URL (named-outlet groups included, as Angular serializes it) and a router state whose records
 * hold that state's snapshots (a pending navigation counts only when the state is that final
 * URL). The ranges: every primary record of that chain, native wrappers and native segments
 * after the last generated record included, consumes its URL segments, so a generated record's
 * range starts after its wrapper's segments; a named outlet's segments and record are never
 * part of them. The values: each generated record's own authored resolver results, judged one
 * property at a time.
 *
 * The law. Complete transfer: for every server state and generated primary chain, the
 * TransferState JSON holds exactly the committed URL without its fragment and, top-level first,
 * one entry per generated record with its private id, its segment range, its own authored resolver
 * results when it declares resolvers and its resolved title when it declares one; or it holds no
 * entry when there is no committed chain, no generated record, a symbol resolver key, or any
 * authored result that isn't transferable. Transferable is null, booleans, strings, finite numbers
 * other than `-0`, arrays with `Array.prototype`, no holes and no other own keys, and objects with
 * `Object.prototype` or a null prototype and only enumerable string-keyed data properties, all
 * transferable, with no cycle. No getter runs. In dev mode an omission for a value or a symbol key
 * warns once, naming the route and the key; a production build doesn't warn. (SPEC §7 "Hydrated pages" step 1 and its
 * transferable-values paragraph; decision by Theophilos Matzavinos (GitHub theo-matzavinos),
 * 2026-12-17: rule A of the hydration design.)
 *
 * How the oracle knows: values are generated as tagged constructions whose verdict and JSON form
 * the tag alone decides, so the model never inspects a value; the URL, ranges, ids and titles come
 * from the plan's chain description. The driver builds real declarations and generated records
 * (`declareChain`), installs a controlled router state after the provider started, as Angular
 * commits after bootstrap, with a named-outlet record and its URL group only when the history
 * draws one, and reads `TransferState.toJson()`: the bytes the server embeds. It also counts
 * getter calls, dev-mode warnings, router-event subscriptions and children loads.
 *
 * Limits: the JSON is compared as data, so key order isn't judged. Warnings are judged by count in
 * both modes and, in dev mode, by the route id and key text they contain (§1 "Diagnostics": wording
 * is illustrative); with several offending results any one may be named. Values nest at most three
 * containers deep, three entries each, from a fixed key vocabulary. URL texts are plain ASCII, so
 * encoding isn't exercised here (the URL oracles own it); a root sibling consumes one native or
 * two generated segments in its own group. Neither contributes to a primary range.
 * Angular's own serialization, the HTML escaping and the real HTTP response are the SSR suite's
 * (`tests/ssr.mjs`), and real named branches with seeds are `tests/outlets.mjs`'.
 */
import { TransferState } from "@angular/core";
import { differs, oracleProperty, pass, type Observation } from "@tanstack/oracles";
import fc from "fast-check";
import {
  application,
  controlledLocation,
  controlledRouter,
  declareChain,
  installState,
  seedKey,
  warningsDuring,
  type Application,
  type ExtensionLog,
  type KeyName,
  type LevelFacts,
  type StateNode,
} from "./hydration-oracle-driver.js";
import {
  chainSegments,
  levelId,
  namesWord,
  ranges,
  spellUrl,
  type Level,
  type QueryEntry,
  type TitleKind,
} from "./hydration-oracle.js";
import { at, errorClass } from "./native-oracle.js";

const law = "complete transfer";

// ---------------------------------------------------------------------------------------------
// Values. A tag says how to build one value and decides, alone, whether it is transferable and
// what JSON brings to the browser.

/** Values JSON can't carry unchanged, each a construction the driver knows how to build. */
const badKinds = [
  "negative zero",
  "NaN",
  "Infinity",
  "-Infinity",
  "bigint",
  "undefined",
  "function",
  "symbol",
  "Date",
  "Map",
  "Set",
  "class instance",
  "Array subclass",
  "hole",
  "hole and extra key",
  "extra array key",
  "hidden property",
  "hidden index",
  "getter",
  "index getter",
  "symbol key",
  "cycle",
  "custom prototype",
] as const;
type BadKind = (typeof badKinds)[number];

type Tag =
  | { readonly kind: "null" }
  | { readonly kind: "boolean"; readonly value: boolean }
  | { readonly kind: "string"; readonly value: string }
  | { readonly kind: "number"; readonly value: number }
  | { readonly kind: "array"; readonly items: readonly Tag[]; readonly frozen: boolean }
  | {
      readonly kind: "object";
      readonly entries: readonly (readonly [string, Tag])[];
      readonly prototype: "object" | "null";
      readonly frozen: boolean;
    }
  /** One container value under two keys, `{ a: v, b: v }`. */
  | { readonly kind: "shared"; readonly inner: Tag }
  | { readonly kind: "bad"; readonly what: BadKind };

const objectKeys = ["a", "b", "__proto__", "constructor", "toString", "0", "", "x y"] as const;
// Finite numbers other than -0: integers never draw -0, and the constants cover fractions, the
// extremes and the precision edge.
const finiteNumber = fc.oneof(
  fc.integer({ min: -1_000_000, max: 1_000_000 }),
  fc.constantFrom(0, -1.75, Number.MAX_VALUE, Number.MIN_VALUE, 1e-7, 2 ** 53),
);
// Every code point, lone surrogates included, plus HTML-significant and prototype-named texts.
const text = fc.oneof(
  fc.string({ unit: "binary", maxLength: 4 }),
  fc.constantFrom("</script>", "\ud800", "", "__proto__", 'a"b\\c'),
);
const { tag: tagDraw } = fc.letrec<{
  tag: Tag;
  container: Tag;
  array: Tag;
  object: Tag;
}>((tie) => ({
  tag: fc.oneof(
    { maxDepth: 3, depthIdentifier: "tag" },
    fc.record({ kind: fc.constant("null" as const) }),
    fc.record({ kind: fc.constant("boolean" as const), value: fc.boolean() }),
    fc.record({ kind: fc.constant("string" as const), value: text }),
    fc.record({ kind: fc.constant("number" as const), value: finiteNumber }),
    fc.record({ kind: fc.constant("bad" as const), what: fc.constantFrom(...badKinds) }),
    tie("container"),
    fc.record({ kind: fc.constant("shared" as const), inner: tie("container") }),
  ),
  container: fc.oneof({ depthIdentifier: "tag" }, tie("array"), tie("object")),
  array: fc.record({
    kind: fc.constant("array" as const),
    items: fc.array(tie("tag"), { maxLength: 3, depthIdentifier: "tag" }),
    frozen: fc.boolean(),
  }),
  object: fc.record({
    kind: fc.constant("object" as const),
    entries: fc.uniqueArray(fc.tuple(fc.constantFrom(...objectKeys), tie("tag")), {
      maxLength: 3,
      selector: (entry) => entry[0],
      depthIdentifier: "tag",
    }),
    prototype: fc.constantFrom("object" as const, "null" as const),
    frozen: fc.boolean(),
  }),
}));

/** The disqualifying constructions in a tag, with whether each sits inside a container. */
function disqualifiers(tag: Tag, nested = false): { what: BadKind; nested: boolean }[] {
  switch (tag.kind) {
    case "bad":
      return [{ what: tag.what, nested }];
    case "array":
      return tag.items.flatMap((item) => disqualifiers(item, true));
    case "object":
      return tag.entries.flatMap(([, value]) => disqualifiers(value, true));
    case "shared":
      return disqualifiers(tag.inner, true);
    default:
      return [];
  }
}

/** SPEC §7: transferable exactly when no disqualifying construction occurs anywhere in it. */
function transferable(tag: Tag): boolean {
  return disqualifiers(tag).length === 0;
}

/**
 * What the browser receives for a transferable tag: the same data, a shared value as two equal
 * copies, a null-prototype object as a plain one, an own `__proto__` key as an own key.
 */
function received(tag: Tag): unknown {
  switch (tag.kind) {
    case "null":
      return null;
    case "boolean":
    case "string":
    case "number":
      return tag.value;
    case "array":
      return tag.items.map(received);
    case "object":
      return ownEntries(tag.entries.map(([key, value]) => [key, received(value)]));
    case "shared":
      return { a: received(tag.inner), b: received(tag.inner) };
    case "bad":
      throw new Error("A disqualified tag has no received form");
  }
}

/** A plain object with these own properties, `__proto__` included as an own key. */
function ownEntries(entries: readonly (readonly [string, unknown])[]): Record<string, unknown> {
  const object: Record<string, unknown> = {};

  for (const [key, value] of entries) {
    Object.defineProperty(object, key, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }

  return object;
}

function containsShared(tag: Tag): boolean {
  switch (tag.kind) {
    case "shared":
      return true;
    case "array":
      return tag.items.some(containsShared);
    case "object":
      return tag.entries.some(([, value]) => containsShared(value));
    default:
      return false;
  }
}

function containsObject(
  tag: Tag,
  test: (tag: Extract<Tag, { kind: "object" }>) => boolean,
): boolean {
  switch (tag.kind) {
    case "object":
      return test(tag) || tag.entries.some(([, value]) => containsObject(value, test));
    case "array":
      return tag.items.some((item) => containsObject(item, test));
    case "shared":
      return containsObject(tag.inner, test);
    default:
      return false;
  }
}

// ---------------------------------------------------------------------------------------------
// Histories: a chain of generated levels with their resolvers and titles, the URL around it, and
// the state the server's router is in when TransferState is serialized.

const treeStates = [
  "committed",
  "pending on the committed URL",
  "no success",
  "no final URL",
  "stale snapshot",
  "pending on another URL",
] as const;
type TreeState = (typeof treeStates)[number];
const keyNames = ["price", "owner", "toString", "constructor", "0", "symbol"] as const;

const keyDraw = fc.record({
  name: fc.constantFrom(...keyNames),
  present: fc.boolean(),
  value: tagDraw,
});
const levelDraw = fc.record({
  wrapper: fc.constantFrom("none" as const, "segment" as const, "pathless" as const),
  pathless: fc.boolean(),
  raw: fc.constantFrom("7", "8", "v9", "ab"),
  matrix: fc.boolean(),
  keys: fc.uniqueArray(keyDraw, { maxLength: 3, selector: (key) => key.name }),
  title: fc.constantFrom("none" as const, "static" as const, "dynamic" as const),
});
const historyDraw = fc.record({
  levels: fc.array(levelDraw, { maxLength: 3 }),
  tail: fc.integer({ min: 0, max: 1 }),
  side: fc.constantFrom("none" as const, "native" as const, "generated" as const),
  query: fc.boolean(),
  fragment: fc.boolean(),
  state: fc.constantFrom(...treeStates),
  // Angular's dev mode, which only decides whether an omission warns.
  production: fc.boolean(),
});

type History = typeof historyDraw extends fc.Arbitrary<infer H> ? H : never;
type LevelDraw = History["levels"][number];
type KeyDraw = LevelDraw["keys"][number];

const query = (history: History): QueryEntry[] => (history.query ? [["q", "1"]] : []);
/** The named outlet's URL group: its record's path with its param's raw text. */
const sideGroup = "l0/1";
function group(history: History): string | undefined {
  switch (history.side) {
    case "native":
      return "aside";
    case "generated":
      return sideGroup;
    case "none":
      return undefined;
  }
}
const keyText = (name: (typeof keyNames)[number]): string =>
  name === "symbol" ? "Symbol(private)" : name;

// ---------------------------------------------------------------------------------------------
// The model.

interface Expected {
  /** The TransferState JSON, parsed: `{}` or the one entry. */
  readonly transfer: Record<string, unknown>;
  /** Dev-mode warnings: how many, and the (route id, key) pairs one of which each must name. */
  readonly warnings: number;
  readonly named: readonly (readonly [string, string])[];
}

/** Whether the server has a committed chain to describe (SPEC §7 "Active route values"). */
function committed(state: TreeState): boolean {
  return state === "committed" || state === "pending on the committed URL";
}

function model(history: History): Expected {
  if (!committed(history.state) || history.levels.length === 0) {
    return { transfer: {}, warnings: 0, named: [] };
  }

  const offending: [string, string][] = [];

  history.levels.forEach((level, index) => {
    for (const key of level.keys) {
      if (key.name === "symbol" || (key.present && !transferable(key.value))) {
        offending.push([levelId(index), keyText(key.name)]);
      }
    }
  });

  if (offending.length > 0) {
    return { transfer: {}, warnings: history.production ? 0 : 1, named: offending };
  }

  const spans = ranges(history.levels);
  const routes = history.levels.map((level, index) => {
    const entry: Record<string, unknown> = { id: levelId(index), ...spans[index] };

    if (level.keys.length > 0) {
      entry.data = ownEntries(
        level.keys.filter((key) => key.present).map((key) => [key.name, received(key.value)]),
      );
    }

    if (level.title !== "none") {
      entry.title = resolvedTitle(index);
    }

    return entry;
  });
  const url = spellUrl(
    chainSegments(history.levels, history.tail),
    query(history),
    undefined,
    group(history),
  );

  return { transfer: { [seedKey]: { url, routes } }, warnings: 0, named: [] };
}

/** The title Angular resolved for a level that declares one: its own, not the declared text. */
const resolvedTitle = (index: number): string => `resolved title ${index}`;

// ---------------------------------------------------------------------------------------------
// Reach, from the plan alone.

function reached(history: History): string[] {
  const states = new Set<string>();
  const values = history.levels.flatMap((level) =>
    level.keys.filter((key) => key.present && key.name !== "symbol").map((key) => key.value),
  );
  const symbol = history.levels.some((level) => level.keys.some((key) => key.name === "symbol"));
  const expected = model(history);
  const isSent = Object.keys(expected.transfer).length > 0;

  if (!committed(history.state)) {
    states.add(`omitted: ${history.state}`);
  } else if (history.levels.length === 0) {
    states.add("omitted: native records only");
  } else if (symbol) {
    states.add("omitted: symbol resolver key");
  }

  if (committed(history.state) && history.levels.length > 0 && !symbol) {
    const found = values.flatMap((value) => disqualifiers(value));

    for (const { what, nested } of found) {
      states.add(`refused: ${what}`);

      if (nested) {
        states.add("refused: nested disqualifier");
      }
    }

    if (found.length > 0 && expected.named.length > 1) {
      states.add("two offending results");
    }
  }

  if (history.production && expected.named.length > 0) {
    states.add("omitted without a warning in production");
  }

  if (!isSent) {
    return [...states];
  }

  states.add("seed sent");

  if (history.state === "pending on the committed URL") {
    states.add("sent during a navigation pending on the committed URL");
  }

  if (history.levels.some((level) => level.wrapper === "segment")) {
    states.add("a native wrapper offsets a range");
  }

  if (history.levels.some((level) => level.pathless)) {
    states.add("an empty range");
  }

  if (history.tail > 0) {
    states.add("native segments after the last record");
  }

  if (
    history.levels.some((level) => level.keys.length > 0 && level.keys.some((key) => !key.present))
  ) {
    states.add("a declared resolver without a result");
  }

  if (history.levels.some((level) => level.keys.length === 0)) {
    states.add("a record without resolvers");
  }

  if (history.levels.some((level) => level.title === "static")) {
    states.add("a static title");
  }

  if (history.levels.some((level) => level.title === "dynamic")) {
    states.add("a resolved title");
  }

  if (history.fragment) {
    states.add("the fragment left out");
  }

  if (history.side !== "none") {
    states.add(`a ${history.side} sibling consumes its own segments`);
    states.add("a named outlet's group sent, its record left out");
  } else {
    states.add("sent with only the primary outlet");
  }

  if (values.some(containsShared)) {
    states.add("a shared value sent");
  }

  if (values.some((value) => containsObject(value, (object) => object.prototype === "null"))) {
    states.add("a null-prototype object sent");
  }

  if (
    values.some((value) =>
      containsObject(value, (object) => object.entries.some(([key]) => key === "__proto__")),
    )
  ) {
    states.add("an own __proto__ key sent");
  }

  return [...states];
}

// ---------------------------------------------------------------------------------------------
// The driver.

/** Builds a tag's value, counting getter calls into `getters`. */
function build(tag: Tag, getters: { count: number }): unknown {
  switch (tag.kind) {
    case "null":
      return null;
    case "boolean":
    case "string":
    case "number":
      return tag.value;
    case "array": {
      const array = tag.items.map((item) => build(item, getters));

      return tag.frozen ? Object.freeze(array) : array;
    }
    case "object": {
      const object: Record<string, unknown> =
        tag.prototype === "null" ? (Object.create(null) as Record<string, unknown>) : {};

      for (const [key, value] of tag.entries) {
        Object.defineProperty(object, key, {
          value: build(value, getters),
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }

      return tag.frozen ? Object.freeze(object) : object;
    }
    case "shared": {
      const inner = build(tag.inner, getters);

      return { a: inner, b: inner };
    }
    case "bad":
      return buildBad(tag.what, getters);
  }
}

function buildBad(what: BadKind, getters: { count: number }): unknown {
  switch (what) {
    case "negative zero":
      return -0;
    case "NaN":
      return Number.NaN;
    case "Infinity":
      return Number.POSITIVE_INFINITY;
    case "-Infinity":
      return Number.NEGATIVE_INFINITY;
    case "bigint":
      return 12n;
    case "undefined":
      return undefined;
    case "function":
      return () => true;
    case "symbol":
      return Symbol("value");
    case "Date":
      return new Date(5);
    case "Map":
      return new Map();
    case "Set":
      return new Set();
    case "class instance":
      return new (class Value {
        a = 2;
      })();
    case "Array subclass":
      return class List extends Array<number> {}.from([1, 2]);
    case "hole":
      return holey();
    case "hole and extra key":
      return Object.assign(holey(), { extra: true });
    case "extra array key":
      return Object.assign([1, 2], { extra: 0 });
    case "hidden property":
      return Object.defineProperty({}, "x", { value: 1, enumerable: false });
    case "hidden index":
      return Object.defineProperty([5], "0", { value: 5, enumerable: false });
    case "getter":
      return Object.defineProperty({}, "x", {
        enumerable: true,
        get() {
          getters.count += 1;

          return true;
        },
      });
    case "index getter":
      return Object.defineProperty([3], "0", {
        enumerable: true,
        get() {
          getters.count += 1;

          return 3;
        },
      });
    case "symbol key":
      return { [Symbol("key")]: true };
    case "cycle": {
      const cycle: Record<string, unknown> = {};

      cycle.self = cycle;

      return cycle;
    }
    case "custom prototype":
      return Object.create({ x: true }) as unknown;
  }
}

/** `[1, <hole>, 3]`: a length-3 array with no own index 1. */
function holey(): number[] {
  const array: number[] = [];

  array[0] = 1;
  array[2] = 3;

  return array;
}

const keyName = (name: (typeof keyNames)[number]): KeyName =>
  name === "symbol" ? { symbol: "private" } : name;

async function driver(history: History, observe: (checkpoint: string, value: unknown) => void) {
  const parses: string[] = [];
  const extensionLog: ExtensionLog = { builds: 0, injectors: [] };
  const levels: Level[] = history.levels;
  const facts: LevelFacts[] = history.levels.map((level) => ({
    keys: level.keys.map((key: KeyDraw) => keyName(key.name)),
    title: level.title as TitleKind,
  }));
  const chain = declareChain(levels, facts, parses, extensionLog);
  const side = declareChain(
    [{ wrapper: "none", pathless: false, raw: "1", matrix: false }],
    [{ keys: ["value"], title: "none" }],
    parses,
    extensionLog,
    "side-",
  );
  const getters = { count: 0 };
  let loads = 0;

  // A children loader on every record: the server must never call one.
  const configs = chain.configs.map((config) => ({
    ...config,
    loadChildren: () => {
      loads += 1;

      return [];
    },
  }));
  const router = controlledRouter();
  const location = controlledLocation("/");
  using cleanup = new DisposableStack();
  let app: Application;

  // The provider's server half registers the serialization callback while the injector is made.
  try {
    app = application("server", router, location, new TransferState());
    cleanup.defer(() => app.injector.destroy());
    await app.start();
  } catch (error) {
    observe("completed", `threw ${errorClass(error)} while starting`);

    return;
  }

  const url = spellUrl(
    chainSegments(levels, history.tail),
    query(history),
    history.fragment ? "top" : undefined,
    group(history),
  );
  const nodes: StateNode[] = [];

  history.levels.forEach((level: LevelDraw, index) => {
    if (level.wrapper !== "none") {
      nodes.push({
        config: { path: level.wrapper === "segment" ? `w${index}` : "" },
        segments: level.wrapper === "segment" ? 1 : 0,
        data: { wrapper: index },
        title: undefined,
      });
    }

    const data: Record<PropertyKey, unknown> = {
      inherited: "parent",
      [Symbol("angular title")]: "title",
    };

    level.keys.forEach((key: KeyDraw, position) => {
      if (key.present) {
        data[chain.keys[index][position]] = build(key.value, getters);
      }
    });
    nodes.push({
      config: configs[index],
      segments: level.pathless ? 0 : 2,
      data,
      title: level.title === "none" ? "inherited title" : resolvedTitle(index),
    });
  });

  for (let index = 0; index < history.tail; index += 1) {
    nodes.push({ config: { path: `t${index}` }, segments: 1, data: {}, title: undefined });
  }

  let sibling: StateNode | undefined;
  if (history.side === "native") {
    sibling = {
      config: { path: "aside", outlet: "side" },
      segments: 1,
      data: {},
      title: undefined,
    };
  } else if (history.side === "generated") {
    sibling = {
      config: side.configs[0],
      segments: 2,
      data: { value: new Date(1) },
      title: undefined,
    };
  }
  const records = installState(router, url, nodes, sibling);
  const finalUrl = router.parseUrl(url);

  switch (history.state) {
    case "committed":
      router.lastSuccessfulNavigation.set({ id: 1, finalUrl });
      break;
    case "pending on the committed URL":
      router.lastSuccessfulNavigation.set({ id: 1, finalUrl });
      router.currentNavigation.set({ id: 2 });
      break;
    case "no success":
      break;
    case "no final URL":
      router.lastSuccessfulNavigation.set({ id: 1 });
      break;
    case "stale snapshot": {
      router.lastSuccessfulNavigation.set({ id: 1, finalUrl });

      // The deepest record holds a snapshot other than the state's: activation is under way.
      const deepest = records.at(-1)!;

      deepest.snapshot = { ...deepest.snapshot };
      break;
    }
    case "pending on another URL":
      router.lastSuccessfulNavigation.set({ id: 1, finalUrl });
      router.currentNavigation.set({ id: 2 });
      router.routerState.snapshot.url = "/elsewhere";
      break;
  }

  let json: string | undefined;
  let threw: string | undefined;
  const scope = globalThis as { ngDevMode?: unknown };
  const devMode = scope.ngDevMode;
  const { warnings } = await warningsDuring(() => {
    // Angular's isDevMode() reads this global: false is a production build.
    if (history.production) {
      scope.ngDevMode = false;
    }

    try {
      json = app.transfer.toJson();
    } catch (error) {
      threw = errorClass(error);
    } finally {
      scope.ngDevMode = devMode;
    }
  });

  observe("completed", threw === undefined ? true : `threw ${threw}`);
  observe("transfer", json === undefined ? null : (JSON.parse(json) as unknown));
  observe("warnings", warnings);
  observe("getters", getters.count);
  observe("server subscriptions", router.events.observers.length);
  observe("loads", loads);
}

// ---------------------------------------------------------------------------------------------
// The check.

function check(_plan: History, trace: ReadonlyArray<Observation>, expected: Expected) {
  const warnings = (at(trace, "warnings") ?? []) as readonly string[];

  return (
    differs("completed", law, at(trace, "completed"), true, "serializing TransferState threw") ??
    differs("transfer", law, at(trace, "transfer"), expected.transfer) ??
    differs("getters", law, at(trace, "getters"), 0, "a getter of an authored result ran") ??
    differs(
      "warnings",
      law,
      warnings.length,
      expected.warnings,
      "the number of dev-mode warnings differs",
    ) ??
    differs(
      "warnings",
      law,
      warnings.every((warning) =>
        expected.named.some(([id, key]) => namesWord(warning, id) && namesWord(warning, key)),
      ),
      true,
      "a warning names no offending route and key",
    ) ??
    differs(
      "server subscriptions",
      law,
      at(trace, "server subscriptions"),
      0,
      "the server follows navigations",
    ) ??
    differs("loads", law, at(trace, "loads"), 0, "the server loaded a children table") ??
    pass
  );
}

// ---------------------------------------------------------------------------------------------
// Constructed histories: each enters the states the law depends on from any generated base.

const plain = (value: Tag): KeyDraw => ({ name: "price", present: true, value });
const leaf = (value: number): Tag => ({ kind: "number", value });
const bad = (what: BadKind): Tag => ({ kind: "bad", what });
const segmentLevel = (overrides: Partial<LevelDraw> = {}): LevelDraw => ({
  wrapper: "none",
  pathless: false,
  raw: "7",
  matrix: false,
  keys: [],
  title: "none",
  ...overrides,
});
const committedBase = (h: History): History => ({ ...h, state: "committed", production: false });
const refusing =
  (what: BadKind, nested = false): ((h: History) => History) =>
  (h) => ({
    ...committedBase(h),
    levels: [
      segmentLevel({ keys: [{ name: "owner", present: true, value: leaf(1) }] }),
      segmentLevel({
        keys: [
          plain(nested ? { kind: "array", items: [leaf(2), bad(what)], frozen: false } : bad(what)),
        ],
      }),
    ],
  });

const refusalStates = badKinds.map((what) => ({
  name: `refuses ${what}`,
  enters: [`refused: ${what}`],
  build: refusing(what),
}));

oracleProperty({
  id: "hydration complete transfer",
  law: {
    statement:
      "For every server state and generated primary chain, the TransferState JSON holds exactly the committed URL without its fragment and, top-level first, each generated record's private id, primary segment range (native wrappers consume segments), own authored resolver results when it declares resolvers and resolved title when it declares one; or no entry when there is no committed chain, no generated record, a symbol resolver key, or any authored result that isn't transferable. No getter runs, and an omission for a result or symbol key warns once in dev mode, naming the route and key, and never in production.",
    authority:
      'SPEC §7 "Hydrated pages" step 1 and its transferable-values paragraph; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-17: rule A of the hydration design (complete transfer or omission, tagged values, warnings naming route and key).',
    limits:
      "JSON compared as data, so key order isn't judged. Warnings judged by count in both modes and, in dev mode, by the route id and key they contain; with several offending results any one may be named. The provider's browser half is hydration admission's. Values nest at most three containers, three entries each, from a fixed key vocabulary; URL texts are plain ASCII. A controlled router supplies the committed state; Angular's real commit, HTML embedding and HTTP response are the SSR suite's.",
  },
  owns: [
    "_generated/src/hydration.ts#capture",
    "_generated/src/hydration.ts#provideActiveRouteHydration",
  ],
  histories: {
    arbitrary: historyDraw,
    runs: 60,
    fixedSeeds: [1],
    states: [
      "seed sent",
      "omitted: no success",
      "omitted: no final URL",
      "omitted: stale snapshot",
      "omitted: pending on another URL",
      "omitted: native records only",
      "omitted: symbol resolver key",
      "sent during a navigation pending on the committed URL",
      "a native wrapper offsets a range",
      "an empty range",
      "native segments after the last record",
      "a declared resolver without a result",
      "a record without resolvers",
      "a static title",
      "a resolved title",
      "the fragment left out",
      "a named outlet's group sent, its record left out",
      "sent with only the primary outlet",
      "a generated sibling consumes its own segments",
      "a native sibling consumes its own segments",
      "a shared value sent",
      "a null-prototype object sent",
      "an own __proto__ key sent",
      ...badKinds.map((what) => `refused: ${what}`),
      "refused: nested disqualifier",
      "omitted without a warning in production",
    ],
    measured: ["two offending results"],
    constructed: [
      {
        name: "a full chain with wrappers, pathless levels and every value shape",
        enters: [
          "seed sent",
          "a native wrapper offsets a range",
          "an empty range",
          "native segments after the last record",
          "a declared resolver without a result",
          "a record without resolvers",
          "a static title",
          "a resolved title",
          "the fragment left out",
          "a named outlet's group sent, its record left out",
          "a generated sibling consumes its own segments",
          "a shared value sent",
          "a null-prototype object sent",
          "an own __proto__ key sent",
        ],
        build: (h: History): History => ({
          ...committedBase(h),
          tail: 1,
          side: "generated",
          fragment: true,
          levels: [
            segmentLevel({
              wrapper: "segment",
              title: "static",
              keys: [{ name: "owner", present: false, value: leaf(1) }],
            }),
            segmentLevel({ wrapper: "pathless", pathless: true }),
            segmentLevel({
              matrix: true,
              title: "dynamic",
              keys: [
                plain({
                  kind: "shared",
                  inner: {
                    kind: "object",
                    prototype: "null",
                    frozen: true,
                    entries: [
                      ["__proto__", { kind: "string", value: "\ud800" }],
                      ["constructor", { kind: "string", value: "</script>" }],
                    ],
                  },
                }),
                {
                  name: "0",
                  present: true,
                  value: {
                    kind: "array",
                    items: [leaf(-1.75), { kind: "null" }, leaf(Number.MAX_VALUE)],
                    frozen: true,
                  },
                },
              ],
            }),
          ],
        }),
      },
      {
        name: "a primary record beside a one-segment native sibling",
        enters: ["seed sent", "a native sibling consumes its own segments"],
        build: (h: History): History => ({
          ...committedBase(h),
          side: "native",
          levels: [segmentLevel({ keys: [plain(leaf(1))] })],
        }),
      },
      {
        name: "the primary outlet alone",
        enters: ["seed sent", "sent with only the primary outlet"],
        build: (h: History): History => ({
          ...committedBase(h),
          side: "none",
          levels: [segmentLevel({ keys: [plain(leaf(1))] })],
        }),
      },
      {
        name: "a pending navigation on the committed URL",
        enters: ["seed sent", "sent during a navigation pending on the committed URL"],
        build: (h: History): History => ({
          ...h,
          state: "pending on the committed URL",
          levels: [segmentLevel({ keys: [plain(leaf(0))] })],
        }),
      },
      ...(["no success", "no final URL", "stale snapshot", "pending on another URL"] as const).map(
        (state) => ({
          name: `no committed chain: ${state}`,
          enters: [`omitted: ${state}`],
          build: (h: History): History => ({
            ...h,
            state,
            levels: [segmentLevel({ keys: [plain(leaf(3))] })],
          }),
        }),
      ),
      {
        name: "native records only",
        enters: ["omitted: native records only"],
        build: (h: History): History => ({ ...committedBase(h), levels: [], tail: 1 }),
      },
      {
        name: "a symbol resolver key, with or without a result",
        enters: ["omitted: symbol resolver key"],
        build: (h: History): History => ({
          ...committedBase(h),
          levels: [
            segmentLevel({ keys: [plain(leaf(1))] }),
            segmentLevel({ keys: [{ name: "symbol", present: false, value: leaf(1) }] }),
          ],
        }),
      },
      ...refusalStates,
      {
        name: "an omission in production",
        enters: ["omitted without a warning in production", "refused: Map"],
        build: (h: History): History => ({ ...refusing("Map")(h), production: true }),
      },
      {
        name: "a disqualifier inside a transferable container",
        enters: ["refused: nested disqualifier", "refused: negative zero"],
        build: refusing("negative zero", true),
      },
    ],
  },
  model,
  reached,
  driver,
  check,
  calibrations: [
    {
      name: "negative zero arrives as zero",
      law,
      history: { constructed: "refuses negative zero" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "transfer"
            ? { ...o, value: { [seedKey]: { url: "/l0/7/l1/7", routes: [] } } }
            : o.checkpoint === "warnings"
              ? { ...o, value: [] }
              : o,
        ),
    },
    {
      name: "the fragment stays on the URL",
      law,
      history: { constructed: "a full chain with wrappers, pathless levels and every value shape" },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint !== "transfer") {
            return o;
          }

          const seed = (o.value as Record<string, { url: string }>)[seedKey];

          return { ...o, value: { [seedKey]: { ...seed, url: `${seed.url}#top` } } };
        }),
    },
    {
      name: "ranges that ignore native wrappers",
      law,
      history: { constructed: "a full chain with wrappers, pathless levels and every value shape" },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint !== "transfer") {
            return o;
          }

          const seed = (o.value as Record<string, { routes: { from: number; to: number }[] }>)[
            seedKey
          ];

          return {
            ...o,
            value: {
              [seedKey]: {
                ...seed,
                routes: seed.routes.map((r) => ({ ...r, from: r.from - 1, to: r.to - 1 })),
              },
            },
          };
        }),
    },
    {
      name: "the named-outlet group dropped from the URL",
      law,
      history: { constructed: "a full chain with wrappers, pathless levels and every value shape" },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint !== "transfer") {
            return o;
          }

          const seed = (o.value as Record<string, { url: string }>)[seedKey];

          return {
            ...o,
            value: { [seedKey]: { ...seed, url: seed.url.replace(`(side:${sideGroup})`, "") } },
          };
        }),
    },
    {
      name: "a warning that names another key",
      law,
      history: { constructed: "refuses Date" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "warnings"
            ? {
                ...o,
                value: [
                  "@loozo/angular-router: active route not seeded (resolver owner of level1)",
                ],
              }
            : o,
        ),
    },
    {
      name: "a getter that ran",
      law,
      history: { constructed: "refuses getter" },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === "getters" ? { ...o, value: 1 } : o)),
    },
  ],
});
