/**
 * This oracle owns how a route extension's steps and records travel through declarations and
 * route copies: the manifest `createRouteFactory` admits, which contributed steps each stage
 * offers, what each contributed call stores, the contribution chain a route carries, and which
 * parents a route copy accepts. It owns `_core/src/fluent.ts#createRouteFactory`,
 * `#routeContributions`, `#routeOf` and `#authoredRouteOf`, and `_core/src/route.ts#stage`,
 * `#start` and `#copyRoute`.
 *
 * ```ts
 * const define = createRouteFactory({ steps: [context(1…1), use(0…∞)], input, handle });
 * const team = define("team", {}).context(X);        // chain [{ context: X }]
 * const people = defineRoute("people", { parent: team }).title("People"); // forwards the same chain
 * const friends = define("friends", { parent: people }).use(Y); // chain [team's record, { use: [Y] }]
 * friends.data({}).use;                               // undefined: a router step closes them
 * routeOf(define, child, copyOfAnotherParentAtTheSamePath); // TypeError: wrong parent
 * ```
 *
 * The laws. Contributed steps (SPEC §2 "Route extensions"): for every manifest, a factory exists
 * exactly when the manifest is valid (an array of records, `input` and `handle` functions, unique
 * string names, none reserved, boolean `serverOnly`, a record `arity` with integer `min ≥ 0` and
 * `max` null or an integer `≥ max(min, 1)`). Every route's metadata then points at one frozen
 * copy of the manifest with the caller's `input` and `handle`, and later edits to the caller's
 * manifest change nothing. For every call sequence and ancestry, a stage offers the manifest's entries
 * after the last one used, and none once a router step was used; a call inside its arity stores,
 * in the route's own record, its single argument when `max` is 1 (`undefined` when omitted) and
 * otherwise a frozen list of its arguments, by identity; outside its arity it throws a TypeError.
 * The chain is the same-extension ancestors' records then the route's own, root first, all
 * frozen; a route that adds no record, made by the extension or by the router's `defineRoute`,
 * carries its parent's chain itself; a route of another extension below one fails at
 * declaration; `routeContributions` gives the chain to its own factory only; nothing calls
 * `input` or `handle`.
 *
 * Route copies (SPEC §2 "Route extensions", "Copies"; §11): for every factory, destination,
 * parent and own record, a copy exists exactly when the factory is the router's `defineRoute`
 * (for `routeOf` only) or an extension's, the destination is genuine, the parent is the copy of
 * exactly the destination's parent destination (absent at the top), the ancestry doesn't mix
 * extensions, and an own record, when given, is a plain record. The copy keeps the destination
 * and parent by identity, offers every router step and, without an own record, every
 * contributed step; its chain is the parent copy's records by identity, then a frozen copy of
 * the own record that later caller edits don't reach.
 *
 * How the oracle knows: the model is a small simulation of the manifest, the stages and the
 * chain, written from the rules above; it never asks production what a manifest or a copy is.
 * Every argument and own value is a labelled token, so the driver reports stored values and
 * records as labels and identity relations as booleans it computed against the objects it made.
 *
 * Limits: what `input` and `handle` build, and how Launch's generation strips server-only steps,
 * are Launch's and the application suites' (`tests/lifecycle.mjs`); the TypeScript of
 * contributed steps is the consumer compiler check's. Manifests hold up to four entries from a
 * small name pool plus reserved names, and one part of the wrong shape stands for each shape rule
 * (a Set of steps, a function or array entry, a number name, a function arity, a non-function
 * `input` or `handle`); ancestries are up to three levels. Error messages are
 * illustrative; only the class is judged.
 */
import { differs, oracleProperty, pass, type Observation } from "@tanstack/oracles";
import fc from "fast-check";
import {
  authoredRouteOf,
  createRouteFactory,
  defineDestination,
  defineRoute,
  routeContributions,
  routeMetadata,
  routeOf,
} from "../_core/src/index.js";

type Factory = Parameters<typeof routeContributions>[0];
type AnyFactory = (path: unknown, facts: unknown) => unknown;
type Callable = Record<string, (...args: unknown[]) => unknown>;

const routerSteps = [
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
// SPEC §2 "Names": router steps, the route's own and witness names, then, and every
// Object.prototype member. A sample, with the ordinary names they sit beside.
const reservedSample = [
  "title",
  "redirect",
  "path",
  "then",
  "__outlet",
  "__contribution",
  "__proto__",
  "constructor",
  "toString",
  "hasOwnProperty",
];
const reserved = new Set([
  ...routerSteps,
  "path",
  "then",
  "__params",
  "__search",
  "__data",
  "__title",
  "__outlet",
  "__contribution",
  "__proto__",
  "constructor",
  "toString",
  "toLocaleString",
  "valueOf",
  "hasOwnProperty",
  "isPrototypeOf",
  "propertyIsEnumerable",
  "__defineGetter__",
  "__defineSetter__",
  "__lookupGetter__",
  "__lookupSetter__",
]);
const ordinaryNames = ["context", "use", "remote", "good"] as const;

/** Labels the values the driver hands over and counts calls of `input` and `handle`. */
class Tokens {
  readonly labels = new Map<unknown, string>();
  readonly invoked: string[] = [];

  object(label: string): object {
    const value = { label };

    this.labels.set(value, label);

    return value;
  }

  callback(label: string): () => object {
    return (): object => {
      this.invoked.push(label);

      return {};
    };
  }

  label(value: unknown): string {
    return value === undefined
      ? "undefined"
      : (this.labels.get(value) ?? `unknown ${typeof value}`);
  }
}

// A contribution record as labels, in insertion order, each value a label or a list of them.
type Stored = string | { readonly frozen: boolean; readonly items: readonly string[] };
interface RecordView {
  readonly frozen: boolean;
  readonly entries: readonly (readonly [string, Stored])[];
}

function recordView(record: object, tokens: Tokens): RecordView {
  return {
    frozen: Object.isFrozen(record),
    entries: Object.entries(record).map(([name, value]): [string, Stored] => [
      name,
      Array.isArray(value)
        ? { frozen: Object.isFrozen(value), items: value.map((item) => tokens.label(item)) }
        : tokens.label(value),
    ]),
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

// ---------------------------------------------------------------------------------------------
// Contributed steps.

const entryDraw = fc.record({
  name: fc.oneof(
    { weight: 5, arbitrary: fc.constantFrom(...ordinaryNames) },
    { weight: 1, arbitrary: fc.constantFrom(...reservedSample) },
  ),
  serverOnly: fc.oneof(
    { weight: 8, arbitrary: fc.boolean() },
    { weight: 1, arbitrary: fc.constant("yes") },
  ),
  min: fc.oneof(
    { weight: 8, arbitrary: fc.integer({ min: 0, max: 2 }) },
    { weight: 1, arbitrary: fc.constantFrom(-1, 1.5, "1") },
  ),
  max: fc.oneof(
    { weight: 8, arbitrary: fc.option(fc.integer({ min: 0, max: 3 }), { nil: null }) },
    { weight: 1, arbitrary: fc.constantFrom(2.5, "2") },
  ),
});
const levelDraw = fc.record({
  factory: fc.constantFrom("extension", "router", "other extension"),
  // Each call picks a manifest entry by position, offered or not, and an argument count.
  calls: fc.array(fc.record({ pick: fc.nat(5), argc: fc.nat(3) }), { maxLength: 3 }),
  // A router step after the contributions, then one more contributed call.
  closes: fc.boolean(),
});
// How the caller hands the manifest over: as written, or with one part of the wrong shape.
const malformedShapes = [
  "steps in a Set",
  "input not a function",
  "handle not a function",
  "first entry a function",
  "first entry an array",
  "first name a number",
  "first arity a function",
] as const;
type Shape = "as written" | (typeof malformedShapes)[number];
const chainDraw = fc.record({
  manifest: fc.array(entryDraw, { maxLength: 4 }),
  shape: fc.oneof(
    { weight: 16, arbitrary: fc.constant<Shape>("as written") },
    { weight: 1, arbitrary: fc.constantFrom<Shape>(...malformedShapes) },
  ),
  // The caller renames, re-bounds and drops manifest entries after making the factory.
  edits: fc.boolean(),
  levels: fc.array(levelDraw, { minLength: 1, maxLength: 3 }),
});
type ChainHistory = typeof chainDraw extends fc.Arbitrary<infer H> ? H : never;
type Entry = ChainHistory["manifest"][number];

/** The manifest rule, from SPEC §2 "Spec" and "Names". */
function validManifest(manifest: readonly Entry[]): boolean {
  const names = new Set<string>();

  for (const { name, serverOnly, min, max } of manifest) {
    if (reserved.has(name) || names.has(name) || typeof serverOnly !== "boolean") {
      return false;
    }

    names.add(name);

    if (typeof min !== "number" || !Number.isInteger(min) || min < 0) {
      return false;
    }

    if (
      max !== null &&
      (typeof max !== "number" || !Number.isInteger(max) || max < Math.max(min, 1))
    ) {
      return false;
    }
  }

  return true;
}

/** Whether the handed-over manifest has a part of the wrong shape, from SPEC §2 "Spec". */
function malformed(plan: ChainHistory): boolean {
  if (plan.shape === "as written") {
    return false;
  }

  // A shape that deforms the first entry changes nothing in an empty manifest.
  return !plan.shape.startsWith("first ") || plan.manifest.length > 0;
}

type CallOutcome = "absent" | "stage" | "TypeError" | "other";
interface LevelView {
  readonly declared: "stage" | "TypeError" | "other";
  readonly calls: readonly CallOutcome[];
  readonly offered: readonly string[];
  readonly chain: readonly RecordView[] | null;
  readonly chainFrozen: boolean | null;
  // The parent's chain itself, and each of its records, by identity.
  readonly sameChain: boolean | null;
  readonly sharedRecords: readonly boolean[] | null;
  readonly declaredByExtension: boolean | null;
  readonly otherSees: boolean;
}
interface RuntimeView {
  readonly steps: readonly Entry[];
  // The runtime, its step list and each entry and arity, all frozen.
  readonly frozen: boolean;
  // The caller's input and handle, by identity.
  readonly input: boolean;
  readonly handle: boolean;
}
type ChainExpected =
  | { readonly factory: "TypeError" }
  | {
      readonly factory: "made";
      readonly runtime: RuntimeView;
      readonly levels: readonly LevelView[];
      readonly invoked: readonly string[];
    };

const argLabel = (level: number, call: number, k: number): string => `L${level}.c${call}.a${k}`;

/**
 * The model: the manifest as made, then each level's route. A level's lineage is the extension
 * that made it or an ancestor, or none; its chain is undefined outside this extension.
 */
function chainModel(plan: ChainHistory): ChainExpected {
  if (malformed(plan) || !validManifest(plan.manifest)) {
    return { factory: "TypeError" };
  }

  const manifest = plan.manifest;
  const levels: LevelView[] = [];
  let lineage: "extension" | "other" | null = null;
  let parentChain: RecordView[] | null = null;

  for (const [index, level] of plan.levels.entries()) {
    if (
      level.factory === "other extension"
        ? lineage === "extension"
        : level.factory === "extension" && lineage === "other"
    ) {
      levels.push({
        declared: "TypeError",
        calls: [],
        offered: [],
        chain: null,
        chainFrozen: null,
        sameChain: null,
        sharedRecords: null,
        declaredByExtension: null,
        otherSees: false,
      });

      break;
    }

    if (level.factory !== "router") {
      lineage = level.factory === "extension" ? "extension" : "other";
    }

    const contributes = level.factory === "extension";
    let next = 0;
    let closed = false;
    const own: [string, Stored][] = [];
    const calls: CallOutcome[] = [];
    const attempt = (pick: number, argc: number, call: number): void => {
      if (manifest.length === 0) {
        return;
      }

      const position = pick % manifest.length;
      const { name, min, max } = manifest[position];

      if (!contributes || closed || position < next) {
        calls.push("absent");

        return;
      }

      if (argc < (min as number) || (max !== null && argc > (max as number))) {
        calls.push("TypeError");

        return;
      }

      const args = Array.from({ length: argc }, (_, k) => argLabel(index, call, k));

      calls.push("stage");
      own.push([name, max === 1 ? (args[0] ?? "undefined") : { frozen: true, items: args }]);
      next = position + 1;
    };

    for (const [call, { pick, argc }] of level.calls.entries()) {
      attempt(pick, argc, call);
    }

    if (level.closes) {
      closed = true;

      const last = level.calls.at(-1);

      if (last) {
        attempt(last.pick, last.argc, level.calls.length);
      }
    }

    const inherited: RecordView[] | null = lineage === "extension" ? (parentChain ?? []) : null;
    // A route that used no contributed step adds no record.
    const record: RecordView[] = own.length > 0 ? [{ frozen: true, entries: own }] : [];
    const chain: RecordView[] | null = inherited === null ? null : [...inherited, ...record];

    levels.push({
      declared: "stage",
      calls,
      offered: closed
        ? []
        : contributes
          ? manifest
              .slice(next)
              .map((e) => e.name)
              .sort()
          : level.factory === "other extension"
            ? ["other"]
            : [],
      chain,
      chainFrozen: chain === null ? null : true,
      sameChain: chain === null || parentChain === null ? null : record.length === 0,
      sharedRecords: chain === null || parentChain === null ? null : parentChain.map(() => true),
      declaredByExtension: lineage === null ? null : level.factory !== "router",
      otherSees: lineage === "other",
    });
    parentChain = chain;
  }

  // A copy of the manifest as made: the caller's later edits don't reach it.
  const runtime = {
    steps: manifest.map(({ name, serverOnly, min, max }) => ({ name, serverOnly, min, max })),
    frozen: true,
    input: true,
    handle: true,
  };

  return { factory: "made", runtime, levels, invoked: [] };
}

const otherManifest = [{ name: "other", serverOnly: false, arity: { min: 1, max: 1 } }];

type DrawnStep = { name: string; serverOnly: unknown; arity: { min: unknown; max: unknown } };

/** The first entry with the part `shape` names given the wrong shape. */
function deformedEntry(shape: Shape, entry: DrawnStep): unknown {
  switch (shape) {
    case "first entry a function":
      return Object.defineProperties(() => undefined, {
        name: { value: entry.name },
        serverOnly: { value: entry.serverOnly },
        arity: { value: entry.arity },
      });
    case "first entry an array":
      return Object.assign([], entry);
    case "first name a number":
      return { ...entry, name: 7 };
    case "first arity a function":
      return { ...entry, arity: Object.assign(() => undefined, entry.arity) };
    default:
      return entry;
  }
}

/** The runtime extension as the caller hands it over, deformed as `shape` says. */
function handedOver(shape: Shape, steps: DrawnStep[], input: unknown, handle: unknown): object {
  const [first, ...rest] = steps;
  let entries: unknown = steps;

  if (shape === "steps in a Set") {
    entries = new Set(steps);
  } else if (first !== undefined && shape.startsWith("first ")) {
    entries = [deformedEntry(shape, first), ...rest];
  }

  return {
    steps: entries,
    input: shape === "input not a function" ? {} : input,
    handle: shape === "handle not a function" ? {} : handle,
  };
}

/** The contributed-steps driver; the registered driver records anything it throws. */
function chainDriverBody(
  plan: ChainHistory,
  observe: (checkpoint: string, value: unknown) => void,
): void {
  const tokens = new Tokens();
  const steps = plan.manifest.map(({ name, serverOnly, min, max }) => ({
    name,
    serverOnly,
    arity: { min, max },
  }));
  const input = tokens.callback("input");
  const handle = tokens.callback("handle");
  let extension: AnyFactory;

  try {
    extension = createRouteFactory(
      handedOver(plan.shape, steps, input, handle) as never,
    ) as unknown as AnyFactory;
  } catch (error) {
    observe("factory", error instanceof TypeError ? "TypeError" : "other");

    return;
  }

  observe("factory", "made");

  if (plan.edits && steps.length > 0) {
    steps[0].name = "renamed";
    steps.at(-1)!.arity.min = 3;
    steps.pop();
  }

  // The runtime every route's metadata points at, read from a route of its own.
  const runtime = routeMetadata(extension("probe", {}) as never).extension?.runtime;
  observe(
    "runtime",
    runtime === undefined
      ? null
      : {
          steps: runtime.steps.map(({ name, serverOnly, arity }) => ({
            name,
            serverOnly,
            min: arity.min,
            max: arity.max,
          })),
          frozen:
            Object.isFrozen(runtime) &&
            Object.isFrozen(runtime.steps) &&
            runtime.steps.every((step) => Object.isFrozen(step) && Object.isFrozen(step.arity)),
          input: runtime.input === input,
          handle: runtime.handle === handle,
        },
  );

  const other = createRouteFactory({
    steps: otherManifest,
    input: tokens.callback("other input"),
    handle: tokens.callback("other handle"),
  } as never) as unknown as AnyFactory;
  const factories = {
    extension,
    router: defineRoute as unknown as AnyFactory,
    "other extension": other,
  };
  const names = new Set([...plan.manifest.map((e) => e.name), "renamed", "other"]);
  const levels: LevelView[] = [];
  let parent: object | undefined;

  for (const [index, level] of plan.levels.entries()) {
    let route: Callable;

    try {
      route = factories[level.factory](
        `l${index}`,
        parent === undefined ? {} : { parent },
      ) as Callable;
    } catch (error) {
      levels.push({
        declared: error instanceof TypeError ? "TypeError" : "other",
        calls: [],
        offered: [],
        chain: null,
        chainFrozen: null,
        sameChain: null,
        sharedRecords: null,
        declaredByExtension: null,
        otherSees: false,
      });

      break;
    }

    const calls: CallOutcome[] = [];
    const attempt = (pick: number, argc: number, call: number): void => {
      if (plan.manifest.length === 0) {
        return;
      }

      const name = plan.manifest[pick % plan.manifest.length].name;
      const method = Object.hasOwn(route, name) ? route[name] : undefined;

      if (typeof method !== "function") {
        calls.push("absent");

        return;
      }

      const args = Array.from({ length: argc }, (_, k) => tokens.object(argLabel(index, call, k)));

      try {
        route = method(...args) as Callable;
        calls.push("stage");
      } catch (error) {
        calls.push(error instanceof TypeError ? "TypeError" : "other");
      }
    };

    for (const [call, { pick, argc }] of level.calls.entries()) {
      attempt(pick, argc, call);
    }

    if (level.closes) {
      route = route.data({}) as Callable;

      const last = level.calls.at(-1);

      if (last) {
        attempt(last.pick, last.argc, level.calls.length);
      }
    }

    const chain = routeContributions(extension as unknown as Factory, route as never);
    const parentChain =
      parent === undefined
        ? undefined
        : routeContributions(extension as unknown as Factory, parent as never);

    levels.push({
      declared: "stage",
      calls,
      offered: Object.getOwnPropertyNames(route)
        .filter((name) => names.has(name) && typeof route[name] === "function")
        .sort(),
      chain: chain === undefined ? null : chain.map((record) => recordView(record, tokens)),
      chainFrozen: chain === undefined ? null : Object.isFrozen(chain),
      sameChain: chain === undefined || parentChain === undefined ? null : chain === parentChain,
      sharedRecords:
        chain === undefined || parentChain === undefined
          ? null
          : parentChain.map((record, i) => chain[i] === record),
      declaredByExtension: routeMetadata(route).extension?.declared ?? null,
      otherSees: routeContributions(other as unknown as Factory, route as never) !== undefined,
    });
    parent = route;
  }

  observe("levels", levels);
  observe("invoked", tokens.invoked);
}

function chainStates(plan: ChainHistory): string[] {
  const states = new Set<string>();

  if (malformed(plan)) {
    states.add("malformed manifest");

    return [...states];
  }

  if (!validManifest(plan.manifest)) {
    states.add(
      plan.manifest.some((e) => reserved.has(e.name)) ? "reserved name" : "invalid manifest",
    );

    return [...states];
  }

  if (plan.edits && plan.manifest.length > 0) {
    states.add("manifest edited");
  }

  const expected = chainModel(plan);

  if (expected.factory !== "made") {
    return [...states];
  }

  for (const [index, level] of plan.levels.entries()) {
    const view = expected.levels[index];

    if (!view) {
      break;
    }

    if (view.declared === "TypeError") {
      states.add("mixed extensions");
    }

    for (const [call, outcome] of view.calls.entries()) {
      const pick = level.calls[call]?.pick ?? level.calls.at(-1)?.pick ?? 0;
      const entry = plan.manifest[pick % plan.manifest.length];

      if (outcome === "TypeError") {
        states.add(
          entry.max !== null && (level.calls[call]?.argc ?? 0) > (entry.max as number)
            ? "past the maximum"
            : "under the minimum",
        );
      }

      if (outcome === "stage") {
        const argc = level.calls[call].argc;

        if (entry.max === 1 && argc === 0) {
          states.add("optional single omitted");
        }

        if (entry.max !== 1 && argc === 1) {
          states.add("list of one");
        }
      }

      if (
        outcome === "absent" &&
        level.closes &&
        call === view.calls.length - 1 &&
        level.factory === "extension"
      ) {
        states.add("closed by a router step");
      }
    }

    if (view.calls.filter((outcome) => outcome === "stage").length >= 2) {
      states.add("several contributed calls");
    }

    if (level.factory === "router" && view.chain !== null && index > 0) {
      states.add("forwarded through a router route");
    }

    if (
      level.factory === "extension" &&
      index > 0 &&
      view.sameChain === false &&
      view.chain !== null &&
      view.chain.length > 1
    ) {
      states.add("chain of two records");
    }

    if (level.factory === "extension" && index > 0 && view.sameChain === true) {
      states.add("extension route without a record");
    }
  }

  return [...states];
}

const entry = (name: string, min: number, max: number | null): Entry => ({
  name,
  serverOnly: true,
  min,
  max,
});
const launchLike = [entry("context", 0, 1), entry("use", 0, null), entry("remote", 1, 2)];

oracleProperty({
  id: "contributed steps follow the manifest",
  law: {
    statement:
      "For every manifest, a factory exists exactly when steps is an array of records, input and handle are functions, its names are unique unreserved strings, serverOnly is boolean, arity a record, min a non-negative integer and max null or an integer at least max(min, 1); every route's metadata points at one frozen copy of the manifest with the caller's input and handle, and later manifest edits change nothing. A stage offers the entries after the last one used and none after a router step; a call inside its arity stores its single argument when max is 1 (undefined when omitted) and otherwise a frozen list, by identity, and outside it throws a TypeError. The chain is the same-extension ancestors' records then the route's own, all frozen; a route adding no record carries its parent's chain itself; another extension below fails at declaration; routeContributions answers its own factory only; nothing calls input or handle.",
    authority:
      'SPEC §2 "Route extensions" ("Spec", "Order", "Storage", "Chain", "Names", "One extension per ancestry", "Input", "Handle").',
    limits:
      "What input and handle build, generation's stripping of server-only steps and contributed steps' types are Launch's, the application suites' and the consumer compiler check's. Manifests hold up to four entries from four ordinary names and a sample of reserved ones, and one wrongly shaped part stands for each shape rule; argument counts up to three, ancestries up to three levels; only the error class is judged.",
  },
  owns: [
    "_core/src/fluent.ts#createRouteFactory",
    "_core/src/fluent.ts#routeContributions",
    "_core/src/route.ts#stage",
    "_core/src/route.ts#start",
  ],
  histories: {
    arbitrary: chainDraw,
    runs: 100,
    fixedSeeds: [1],
    states: [
      "reserved name",
      "invalid manifest",
      "malformed manifest",
      "manifest edited",
      "mixed extensions",
      "under the minimum",
      "past the maximum",
      "optional single omitted",
      "list of one",
      "closed by a router step",
      "forwarded through a router route",
      "chain of two records",
      "extension route without a record",
      "several contributed calls",
    ],
    constructed: [
      {
        name: "every contributed step in manifest order",
        enters: ["several contributed calls", "list of one"],
        build: (h: ChainHistory): ChainHistory => ({
          ...h,
          shape: "as written",
          manifest: launchLike,
          edits: false,
          levels: [
            {
              factory: "extension",
              calls: [
                { pick: 0, argc: 1 },
                { pick: 1, argc: 1 },
                { pick: 2, argc: 2 },
              ],
              closes: false,
            },
          ],
        }),
      },
      {
        name: "Launch's shape through a router route and back",
        enters: [
          "forwarded through a router route",
          "chain of two records",
          "optional single omitted",
          "list of one",
        ],
        build: (h: ChainHistory): ChainHistory => ({
          ...h,
          shape: "as written",
          manifest: launchLike,
          edits: false,
          levels: [
            { factory: "extension", calls: [{ pick: 0, argc: 0 }], closes: false },
            { factory: "router", calls: [], closes: true },
            { factory: "extension", calls: [{ pick: 1, argc: 1 }], closes: false },
          ],
        }),
      },
      {
        name: "each bound broken, then a router step",
        enters: [
          "under the minimum",
          "past the maximum",
          "closed by a router step",
          "extension route without a record",
        ],
        build: (h: ChainHistory): ChainHistory => ({
          ...h,
          shape: "as written",
          manifest: launchLike,
          edits: false,
          levels: [
            {
              factory: "extension",
              calls: [
                { pick: 2, argc: 0 },
                { pick: 2, argc: 3 },
                { pick: 1, argc: 2 },
              ],
              closes: false,
            },
            { factory: "extension", calls: [{ pick: 0, argc: 2 }], closes: true },
          ],
        }),
      },
      {
        name: "every reserved name in the sample",
        enters: ["reserved name"],
        build: (h: ChainHistory): ChainHistory => ({
          ...h,
          shape: "as written",
          manifest: [entry(reservedSample[h.manifest.length % reservedSample.length], 1, 1)],
        }),
      },
      {
        name: "__outlet as a step name",
        enters: ["reserved name"],
        build: (h: ChainHistory): ChainHistory => ({
          ...h,
          shape: "as written",
          manifest: [entry("context", 1, 1), entry("__outlet", 0, 1)],
        }),
      },
      {
        name: "a duplicate name and an inverted arity",
        enters: ["invalid manifest"],
        build: (h: ChainHistory): ChainHistory => ({
          ...h,
          shape: "as written",
          manifest:
            h.manifest.length % 2 === 0
              ? [entry("use", 0, null), entry("use", 1, 1)]
              : [entry("use", 2, 1)],
        }),
      },
      {
        name: "a fractional minimum",
        enters: ["invalid manifest"],
        build: (h: ChainHistory): ChainHistory => ({
          ...h,
          shape: "as written",
          manifest: [entry("use", 1.5, null)],
        }),
      },
      ...malformedShapes.map((shape) => ({
        name: `malformed manifest: ${shape}`,
        enters: ["malformed manifest"],
        build: (h: ChainHistory): ChainHistory => ({ ...h, shape, manifest: launchLike }),
      })),
      {
        name: "the manifest edited after the factory",
        enters: ["manifest edited", "list of one"],
        build: (h: ChainHistory): ChainHistory => ({
          ...h,
          shape: "as written",
          manifest: launchLike,
          edits: true,
          levels: [{ factory: "extension", calls: [{ pick: 2, argc: 1 }], closes: false }],
        }),
      },
      {
        name: "another extension below this one",
        enters: ["mixed extensions"],
        build: (h: ChainHistory): ChainHistory => ({
          ...h,
          shape: "as written",
          manifest: launchLike,
          levels: [
            { factory: "extension", calls: [{ pick: 0, argc: 1 }], closes: false },
            { factory: "router", calls: [], closes: false },
            { factory: "other extension", calls: [], closes: false },
          ],
        }),
      },
    ],
  },
  model: (plan) => chainModel(plan),
  reached: (plan) => chainStates(plan),
  driver: (plan, observe) => {
    try {
      chainDriverBody(plan, observe);
    } catch (error) {
      observe("threw", thrown(error));
    }
  },
  check: (_plan, trace, expected) => {
    const law = "contributed steps";
    const threw = differs("threw", law, at(trace, "threw"), undefined, "production threw");

    if (threw) {
      return threw;
    }

    if (expected.factory === "TypeError") {
      return differs("factory", law, at(trace, "factory"), "TypeError") ?? pass;
    }

    return (
      differs("factory", law, at(trace, "factory"), "made") ??
      differs("runtime", law, at(trace, "runtime"), expected.runtime) ??
      differs("levels", law, at(trace, "levels"), expected.levels) ??
      differs("invoked", law, at(trace, "invoked"), expected.invoked) ??
      pass
    );
  },
  calibrations: [
    {
      name: "a plain route drops its parent's chain",
      law: "contributed steps",
      history: { constructed: "Launch's shape through a router route and back" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "levels"
            ? {
                ...o,
                value: (o.value as LevelView[]).map((level, i) =>
                  i === 1 ? { ...level, chain: [], sameChain: false } : level,
                ),
              }
            : o,
        ),
    },
    {
      name: "a variadic step's one argument stored alone",
      law: "contributed steps",
      history: { constructed: "Launch's shape through a router route and back" },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint !== "levels") {
            return o;
          }

          return {
            ...o,
            value: (o.value as LevelView[]).map((level, i) =>
              i === 2 && level.chain
                ? {
                    ...level,
                    chain: [
                      ...level.chain.slice(0, -1),
                      { frozen: true, entries: [["use", "L2.c0.a0"]] },
                    ],
                  }
                : level,
            ),
          };
        }),
    },
    {
      name: "contributed steps offered after a router step",
      law: "contributed steps",
      history: { constructed: "each bound broken, then a router step" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "levels"
            ? {
                ...o,
                value: (o.value as LevelView[]).map((level) => ({
                  ...level,
                  offered: ["context", "remote", "use"],
                })),
              }
            : o,
        ),
    },
    {
      name: "__outlet admitted",
      law: "contributed steps",
      history: { constructed: "__outlet as a step name" },
      corrupt: () => [{ checkpoint: "factory", value: "made" }],
    },
    {
      name: "input called at declaration",
      law: "contributed steps",
      history: { constructed: "Launch's shape through a router route and back" },
      corrupt: (trace) =>
        trace.map((o) => (o.checkpoint === "invoked" ? { ...o, value: ["input"] } : o)),
    },
  ],
});

// ---------------------------------------------------------------------------------------------
// Route copies.

// A parent destination and another at the same path, a child of the first, and a top-level one,
// declared inside each run, so a mutant that breaks declaring them is observed by the law.
function copyDestinations() {
  const parent = defineDestination("p", {}, { id: "p" });

  return {
    parent,
    samePath: defineDestination("p", {}, { id: "same-path" }),
    child: defineDestination("child", { parent }, { id: "child" }),
    top: defineDestination("top", {}, { id: "top" }),
  };
}

const copyManifest = [
  { name: "context", serverOnly: true, arity: { min: 1, max: 1 } },
  { name: "use", serverOnly: true, arity: { min: 0, max: null } },
];

const copyDraw = fc.record({
  api: fc.constantFrom("routeOf", "authoredRouteOf"),
  factory: fc.constantFrom("router", "extension", "other extension", "unknown"),
  destination: fc.constantFrom("child", "top", "spread", "route", "null"),
  parent: fc.constantFrom(
    "matching copy",
    "same-path copy",
    "none",
    "authored route",
    "spread copy",
    "child copy",
  ),
  parentFactory: fc.constantFrom("router", "extension", "other extension"),
  // Whether the parent copy adds a record of its own.
  parentContributes: fc.boolean(),
  own: fc.constantFrom(
    "absent",
    "empty",
    "record",
    "null-prototype",
    "map",
    "array",
    // An array or a function is no plain record whatever its prototype: these pass a prototype
    // check alone.
    "prototype-free array",
    "object-prototype array",
    "prototype-free function",
    "object-prototype function",
    "inherited",
    "null",
  ),
  editsOwn: fc.boolean(),
});
type CopyHistory = typeof copyDraw extends fc.Arbitrary<infer H> ? H : never;

interface CopyView {
  readonly path: string;
  readonly keepsDestination: boolean;
  readonly keepsParent: boolean;
  readonly offered: readonly string[];
  // Each extension's view of the copy, through its own factory: only the copy's lineage has one.
  readonly chains: {
    readonly extension: readonly RecordView[] | null;
    readonly other: readonly RecordView[] | null;
  };
  // The parent copy's records, by identity, at the head of the copy's chain.
  readonly sharedRecords: readonly boolean[] | null;
  // Whether a copy that adds no record carries the parent copy's chain itself.
  readonly reusesParentChain: boolean | null;
  // The extension whose runtime the copy's metadata holds, by identity.
  readonly runtime: Lineage | "an unknown runtime" | null;
  // Whether the copy's own record is the caller's object.
  readonly ownIsCallers: boolean;
  readonly declaredByExtension: boolean | null;
  // The handoff the generated callbacks read: a frozen record that holds no step value yet.
  readonly config: { readonly frozen: boolean; readonly steps: readonly string[] };
}
type CopyExpected = "TypeError" | CopyView;
type Lineage = "extension" | "other extension";

const plainOwn = new Set(["empty", "record", "null-prototype"]);
// The destination each parent choice is the copy of, as the model sees it: none for a
// structural lookalike or an authored route.
const parentOf: Record<CopyHistory["parent"], "p" | "same-path" | "child" | "none" | "not a copy"> =
  {
    "matching copy": "p",
    "same-path copy": "same-path",
    "child copy": "child",
    none: "none",
    "authored route": "not a copy",
    "spread copy": "not a copy",
  };

/** The model: every rule a copy must meet, then what it carries. */
function copyModel(plan: CopyHistory): CopyExpected {
  const own = plan.api === "authoredRouteOf" ? plan.own : "absent";

  if (plan.factory === "unknown" || (plan.api === "authoredRouteOf" && plan.factory === "router")) {
    return "TypeError";
  }

  if (plan.destination !== "child" && plan.destination !== "top") {
    return "TypeError";
  }

  if (own !== "absent" && !plainOwn.has(own)) {
    return "TypeError";
  }

  const wanted = plan.destination === "child" ? "p" : "none";

  if (parentOf[plan.parent] !== wanted) {
    return "TypeError";
  }

  // The parent copy's extension, and its chain: its one record when it used its first step.
  const parentLineage: Lineage | null =
    plan.parent === "none" || plan.parentFactory === "router" ? null : plan.parentFactory;
  const parentStep = plan.parentFactory === "other extension" ? "other" : "context";
  const parentChain: RecordView[] | null =
    parentLineage === null
      ? null
      : plan.parentContributes
        ? [{ frozen: true, entries: [[parentStep, "parent context"]] }]
        : [];

  if (plan.factory !== "router" && parentLineage !== null && parentLineage !== plan.factory) {
    return "TypeError";
  }

  const ownRecord: RecordView[] =
    own === "absent"
      ? []
      : [{ frozen: true, entries: own === "empty" ? [] : [["context", "own context"]] }];
  // A router copy forwards its parent's lineage; an extension's copy is of its own.
  const lineage: Lineage | null = plan.factory === "router" ? parentLineage : plan.factory;
  const chain =
    lineage === null
      ? null
      : plan.factory === "router"
        ? parentChain
        : [...(parentChain ?? []), ...ownRecord];

  return {
    path: plan.destination,
    keepsDestination: true,
    keepsParent: true,
    offered: [
      ...routerSteps.filter((step) => step !== "onInvalidParams"),
      ...(plan.factory !== "router" && own === "absent"
        ? plan.factory === "extension"
          ? ["context", "use"]
          : ["other"]
        : []),
    ].sort(),
    chains: {
      extension: lineage === "extension" ? chain : null,
      other: lineage === "other extension" ? chain : null,
    },
    sharedRecords: chain === null || parentChain === null ? null : parentChain.map(() => true),
    reusesParentChain: chain === null || parentChain === null ? null : ownRecord.length === 0,
    runtime: lineage,
    ownIsCallers: false,
    declaredByExtension: plan.factory === "router" ? (parentLineage === null ? null : false) : true,
    config: { frozen: true, steps: [] },
  };
}

/** The copy driver: builds the parent copies and lookalikes, then the copy the plan asks for. */
function copyDriverBody(
  plan: CopyHistory,
  observe: (checkpoint: string, value: unknown) => void,
): void {
  const tokens = new Tokens();
  const extension = createRouteFactory({
    steps: copyManifest,
    input: tokens.callback("input"),
    handle: tokens.callback("handle"),
  } as never);
  const other = createRouteFactory({
    steps: otherManifest,
    input: tokens.callback("other input"),
    handle: tokens.callback("other handle"),
  } as never);
  const factories = {
    router: defineRoute,
    extension,
    "other extension": other,
    unknown: ((path: string, facts: object) => defineRoute(path as "x", facts as never)) as unknown,
  };
  const parentFactory = factories[plan.parentFactory] as Parameters<typeof routeOf>[0];
  const contribute = (route: unknown): unknown => {
    if (!plan.parentContributes) {
      return route;
    }

    const step = (route as Callable)[
      plan.parentFactory === "other extension" ? "other" : "context"
    ];

    return typeof step === "function" ? step(tokens.object("parent context")) : route;
  };
  const declared = copyDestinations();
  const matching = contribute(routeOf(parentFactory, declared.parent));
  const parents: Record<CopyHistory["parent"], unknown> = {
    "matching copy": matching,
    "same-path copy": contribute(routeOf(parentFactory, declared.samePath)),
    "child copy": routeOf(parentFactory, declared.child, matching as never),
    none: undefined,
    "authored route": (parentFactory as unknown as AnyFactory)("p", {}),
    "spread copy": { ...(matching as object) },
  };
  const destinations: Record<CopyHistory["destination"], unknown> = {
    child: declared.child,
    top: declared.top,
    spread: { ...(declared.child as object) },
    route: matching,
    null: null,
  };
  const own: Record<CopyHistory["own"], unknown> = {
    absent: undefined,
    empty: {},
    record: { context: tokens.object("own context") },
    "null-prototype": Object.assign(Object.create(null) as object, {
      context: tokens.object("own context"),
    }),
    map: new Map([["context", 1]]),
    array: [],
    "prototype-free array": Object.setPrototypeOf([], null) as unknown,
    "object-prototype array": Object.setPrototypeOf([], Object.prototype) as unknown,
    "prototype-free function": Object.setPrototypeOf(() => undefined, null) as unknown,
    "object-prototype function": Object.setPrototypeOf(
      () => undefined,
      Object.prototype,
    ) as unknown,
    inherited: Object.create({ context: 1 }) as object,
    null: null,
  };
  const parent = parents[plan.parent];
  const destination = destinations[plan.destination];
  const ownValue = own[plan.own];

  // The handoff refuses a lookalike itself, not only through the copy functions that read it.
  try {
    routeMetadata(parents["spread copy"] as never);
    observe("lookalike metadata", "returned");
  } catch (error) {
    observe("lookalike metadata", error instanceof TypeError ? "TypeError" : "other");
  }

  // Each extension's frozen runtime, read from a route of its own.
  const runtimeOf = (factory: unknown) =>
    routeMetadata((factory as AnyFactory)("probe", {}) as never).extension?.runtime;
  const runtimes = new Map<unknown, Lineage>([
    [runtimeOf(extension), "extension"],
    [runtimeOf(other), "other extension"],
  ]);
  let copy: Callable;

  try {
    copy = (plan.api === "routeOf"
      ? routeOf(factories[plan.factory] as never, destination as never, parent as never)
      : authoredRouteOf<unknown>()(
          factories[plan.factory] as never,
          destination as never,
          parent as never,
          ownValue as never,
        )) as unknown as Callable;
  } catch (error) {
    observe("copy", error instanceof TypeError ? "TypeError" : "other");

    return;
  }

  if (plan.editsOwn && typeof ownValue === "object" && ownValue !== null) {
    (ownValue as Record<string, unknown>).context = tokens.object("edited");
  }

  const metadata = routeMetadata(copy);
  // Each extension asks through its own factory; at most one answers.
  const chains = {
    extension: routeContributions(extension, copy as never),
    other: routeContributions(other, copy as never),
  };
  const chain = chains.extension ?? chains.other;
  const parentChain = parent === undefined ? undefined : routeMetadata(parent).extension?.chain;
  const view = (records: readonly object[] | undefined) =>
    records === undefined ? null : records.map((record) => recordView(record, tokens));

  observe("copy", {
    path: (copy as unknown as { path: string }).path,
    keepsDestination: metadata.destination === destination,
    keepsParent: metadata.parent === parent,
    offered: Object.getOwnPropertyNames(copy)
      .filter((name) => typeof copy[name] === "function")
      .sort(),
    chains: { extension: view(chains.extension), other: view(chains.other) },
    sharedRecords:
      chain === undefined || parentChain === undefined
        ? null
        : parentChain.map((record, i) => chain[i] === record),
    reusesParentChain:
      chain === undefined || parentChain === undefined ? null : chain === parentChain,
    runtime:
      metadata.extension === undefined
        ? null
        : (runtimes.get(metadata.extension.runtime) ?? "an unknown runtime"),
    ownIsCallers: chain !== undefined && chain.some((record) => record === ownValue),
    declaredByExtension: metadata.extension?.declared ?? null,
    config: {
      frozen: Object.isFrozen(metadata.config),
      steps: Object.keys(metadata.config).filter((key) => routerSteps.includes(key)),
    },
  } satisfies CopyView);
}

function copyStates(plan: CopyHistory): string[] {
  const states = new Set<string>();
  const expected = copyModel(plan);

  if (expected === "TypeError") {
    if (
      plan.parent === "same-path copy" &&
      plan.destination === "child" &&
      plan.factory !== "unknown"
    ) {
      states.add("same-path parent refused");
    }

    if (plan.parent === "child copy") {
      states.add("deeper copy as parent");
    }

    if (plan.api === "authoredRouteOf" && !plainOwn.has(plan.own) && plan.own !== "absent") {
      states.add("own record refused");
    }

    states.add("copy refused");

    return [...states];
  }

  states.add(plan.destination === "child" ? "child copy made" : "top-level copy made");

  if (plan.api === "authoredRouteOf" && plan.own !== "absent") {
    states.add(plan.editsOwn ? "own record edited" : "own record kept");
  }

  if (plan.factory === "router" && expected.runtime !== null) {
    states.add("router copy forwards");
  }

  if (expected.sharedRecords !== null && expected.sharedRecords.length > 0) {
    states.add("parent record shared");
  }

  if (expected.reusesParentChain === true) {
    states.add("parent chain reused");
  }

  if (expected.runtime === "other extension") {
    states.add("second extension's copy");
  }

  return [...states];
}

const copyBase: CopyHistory = {
  api: "authoredRouteOf",
  factory: "extension",
  destination: "child",
  parent: "matching copy",
  parentFactory: "extension",
  parentContributes: true,
  own: "record",
  editsOwn: true,
};

oracleProperty({
  id: "route copies match their destination",
  law: {
    statement:
      "For every factory, destination, parent and own record, a copy exists exactly when the factory is the router's defineRoute (routeOf only) or an extension's, the destination is genuine, the parent is the copy of exactly the destination's parent destination (none at the top), the ancestry doesn't mix extensions and an own record is a plain record (no array or function, whatever its prototype), while routeMetadata refuses a lookalike of a copy with a TypeError; it keeps the destination and parent by identity, offers every router step and, without an own record, every contributed step, holds its lineage's runtime by identity, and only its lineage's factory reads its chain: the parent copy's records by identity then a frozen copy of the own record that later caller edits don't reach, or, when it adds no record, the parent copy's chain itself.",
    authority:
      'SPEC §2 "Route extensions" ("Copies", "Chain", "One extension per ancestry"); SPEC §11 (route copies); routeOf and authoredRouteOf\'s @throws.',
    limits:
      "Generation chooses which copy function and own data a route gets; this oracle takes them as given. Destinations are a fixed two-level tree with a same-path sibling; parents are copies, lookalikes and an authored route; only the error class is judged.",
  },
  owns: [
    "_core/src/fluent.ts#routeOf",
    "_core/src/fluent.ts#authoredRouteOf",
    "_core/src/route.ts#copyRoute",
  ],
  histories: {
    arbitrary: copyDraw,
    runs: 150,
    fixedSeeds: [1],
    states: [
      "copy refused",
      "same-path parent refused",
      "deeper copy as parent",
      "own record refused",
      "child copy made",
      "top-level copy made",
      "own record kept",
      "own record edited",
      "router copy forwards",
      "parent record shared",
      "parent chain reused",
      "second extension's copy",
    ],
    constructed: [
      {
        name: "an authored copy whose own record is edited after",
        enters: ["child copy made", "own record edited", "parent record shared"],
        build: (): CopyHistory => copyBase,
      },
      {
        name: "an authored copy with a null-prototype own record",
        enters: ["child copy made", "own record kept", "parent record shared"],
        build: (): CopyHistory => ({ ...copyBase, own: "null-prototype", editsOwn: false }),
      },
      {
        name: "a parent copy at the same path elsewhere",
        enters: ["same-path parent refused", "copy refused"],
        build: (h: CopyHistory): CopyHistory => ({
          ...copyBase,
          api: h.api,
          parent: "same-path copy",
        }),
      },
      {
        name: "the child's own copy as its parent",
        enters: ["deeper copy as parent", "copy refused"],
        build: (): CopyHistory => ({ ...copyBase, parent: "child copy" }),
      },
      {
        name: "an own record that isn't plain",
        enters: ["own record refused", "copy refused"],
        build: (h: CopyHistory): CopyHistory => ({
          ...copyBase,
          own: (["map", "array", "inherited", "null"] as const)[h.own.length % 4],
        }),
      },
      ...(
        [
          "prototype-free array",
          "object-prototype array",
          "prototype-free function",
          "object-prototype function",
        ] as const
      ).map((own) => ({
        name: `a ${own} as a copy's own record`,
        enters: ["own record refused", "copy refused"],
        build: (): CopyHistory => ({ ...copyBase, own }),
      })),
      {
        name: "a router copy below an extension copy",
        enters: ["router copy forwards", "child copy made", "parent record shared"],
        build: (): CopyHistory => ({ ...copyBase, api: "routeOf", factory: "router" }),
      },
      {
        name: "a second extension's child copy that adds no record",
        enters: [
          "child copy made",
          "parent record shared",
          "parent chain reused",
          "second extension's copy",
        ],
        build: (): CopyHistory => ({
          ...copyBase,
          api: "routeOf",
          factory: "other extension",
          parentFactory: "other extension",
          own: "absent",
        }),
      },
      {
        name: "a router copy below a second extension's copy",
        enters: [
          "router copy forwards",
          "parent record shared",
          "parent chain reused",
          "second extension's copy",
        ],
        build: (): CopyHistory => ({
          ...copyBase,
          api: "routeOf",
          factory: "router",
          parentFactory: "other extension",
        }),
      },
      {
        name: "a second extension's authored copy with an own record",
        enters: ["child copy made", "own record edited", "second extension's copy"],
        build: (): CopyHistory => ({
          ...copyBase,
          factory: "other extension",
          parentFactory: "other extension",
          parentContributes: false,
        }),
      },
      {
        name: "an extension copy below a parent copy without a record",
        enters: ["child copy made", "parent chain reused"],
        build: (): CopyHistory => ({
          ...copyBase,
          api: "routeOf",
          parentContributes: false,
          own: "absent",
        }),
      },
      {
        name: "a top-level copy",
        enters: ["top-level copy made"],
        build: (h: CopyHistory): CopyHistory => ({
          ...h,
          api: "routeOf",
          factory: "extension",
          destination: "top",
          parent: "none",
        }),
      },
    ],
  },
  model: (plan) => copyModel(plan),
  reached: (plan) => copyStates(plan),
  driver: (plan, observe) => {
    try {
      copyDriverBody(plan, observe);
    } catch (error) {
      observe("threw", thrown(error));
    }
  },
  check: (_plan, trace, expected) =>
    differs("threw", "route copies", at(trace, "threw"), undefined, "production threw") ??
    differs("lookalike metadata", "route copies", at(trace, "lookalike metadata"), "TypeError") ??
    differs("copy", "route copies", at(trace, "copy"), expected) ??
    pass,
  calibrations: [
    {
      name: "a same-path parent accepted",
      law: "route copies",
      history: { constructed: "a parent copy at the same path elsewhere" },
      corrupt: () => [{ checkpoint: "copy", value: { path: "child" } }],
    },
    {
      name: "the caller's own record kept",
      law: "route copies",
      history: { constructed: "an authored copy whose own record is edited after" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "copy"
            ? { ...o, value: { ...(o.value as CopyView), ownIsCallers: true } }
            : o,
        ),
    },
    {
      name: "a second extension's chain read through the first extension's factory",
      law: "route copies",
      history: { constructed: "a second extension's child copy that adds no record" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "copy"
            ? {
                ...o,
                value: {
                  ...(o.value as CopyView),
                  chains: { extension: (o.value as CopyView).chains.other, other: null },
                },
              }
            : o,
        ),
    },
    {
      name: "the parent's chain rebuilt for a copy that adds no record",
      law: "route copies",
      history: { constructed: "a router copy below a second extension's copy" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "copy"
            ? { ...o, value: { ...(o.value as CopyView), reusesParentChain: false } }
            : o,
        ),
    },
    {
      name: "a lookalike's metadata read",
      law: "route copies",
      history: { constructed: "a top-level copy" },
      corrupt: (trace) =>
        trace.map((o) => (o.checkpoint === "lookalike metadata" ? { ...o, value: "returned" } : o)),
    },
    {
      name: "a cloned runtime",
      law: "route copies",
      history: { constructed: "a second extension's child copy that adds no record" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "copy"
            ? { ...o, value: { ...(o.value as CopyView), runtime: "an unknown runtime" } }
            : o,
        ),
    },
    {
      name: "the parent's records copied",
      law: "route copies",
      history: { constructed: "an authored copy whose own record is edited after" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "copy"
            ? { ...o, value: { ...(o.value as CopyView), sharedRecords: [false] } }
            : o,
        ),
    },
  ],
});
