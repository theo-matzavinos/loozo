/**
 * This oracle owns what `.redirect(…)` keeps when it runs: the genuine destination, the param
 * mapping, the search and fragment policies, and each `arrayParam` replacement list as it stood
 * at that call, read from `routeMetadata(route).config.redirect`. It owns
 * `_core/src/route.ts#snapshotRedirect`.
 *
 * ```ts
 * const tags = ["a", "b", "a"];
 * const old = defineRoute("old", {}).redirect({ to: items, search: { mode: "replace", values: { tag: tags } }, fragment: { mode: "drop" } });
 * tags.push("plus");                                   // → old still sends tag=a&tag=b&tag=a
 * defineRoute("old", {}).redirect({ ...valid, to: { ...items } }) // → TypeError("Redirect target must be a genuine destination")
 * defineRoute("old", {}).redirect({ ...valid, extra: 1 })        // → TypeError naming extra, no codec called
 * createUrl(old, {})                                    // → "/old": the source's own URL
 * ```
 *
 * Why does pushing onto the array a redirect was declared with change where it sends people?
 * It mustn't: the declaration copies the replacement record, but a list inside it is the caller's
 * own array, and an `arrayParam` key writes one query value per element. Copying the record
 * alone leaves the list live: a caller who reuses that array for a filter changes every later
 * redirect without touching the route.
 *
 * Three parts decide. The captured list: each supplied `arrayParam` value is copied when the
 * call runs, with its order, duplicates and emptiness, and its elements are the caller's own
 * objects. The opaque value: every other supplied value, an array given to a scalar codec
 * included, is kept as itself, since only the destination's codec gives it meaning. The caller's
 * objects: never frozen, so the caller can go on editing them, which no longer reaches the route.
 *
 * The law. Redirect declaration: for every redirect value and every edit the caller makes after
 * the call, `.redirect` accepts exactly the runtime shapes SPEC §9 admits, keeping the genuine
 * destination itself, the mapping (supplied, or forwarded by the same names), the policies and
 * a frozen snapshot of the replacement record and fragment; each supplied `arrayParam` list is a
 * frozen copy of the list as it was at the call, holding the caller's own elements, and every
 * other value is the caller's own; the caller's objects stay unfrozen, and no codec runs. A
 * target that isn't a genuine destination throws `TypeError("Redirect target must be a genuine
 * destination")`; any other refused shape throws a TypeError at the call, naming the key when
 * one key is at fault (an unknown key, a target key whose mapping is missing or invalid, or an
 * `arrayParam` key given a non-array). The source's own URL comes from its own inputs and never
 * from the redirect. (SPEC §9 "Runtime declaration"; decision by Theophilos Matzavinos (GitHub
 * theo-matzavinos), 2026-12-16: copy the outer list of each supplied `arrayParam` at
 * declaration, keep element and scalar identities and leave caller arrays mutable; his decision
 * of 2026-12-16 to check which key a declaration error is about, not its wording.)
 *
 * How the oracle knows: the model reads the plan only. It predicts the snapshot from what the
 * caller supplied and the edits from a copy of the caller's arrays it updates itself, labelling
 * every element by identity, so a clone, a frozen original or a live list each give a different
 * view. Codecs count every call. The driver declares a route or a route copy, with or without a
 * parent, then edits the caller's arrays and records after the call, and reads the snapshot
 * before and after the edits.
 *
 * Limits: whether Angular then sends the captured list is the execution oracles' and the
 * application suites'; static typing and generation preflight keep their own tests. One defect
 * per history, so which of two faults a call reports first isn't judged. The message's other
 * words, which SPEC "Stability" calls illustrative, aren't judged. Lists hold up to four entries
 * from three strings or two objects.
 */
import { differs, oracleProperty, pass, violation, type Observation } from "@tanstack/oracles";
import fc from "fast-check";
import {
  arrayParam,
  createUrl,
  defineDestination,
  defineRoute,
  routeMetadata,
  routeOf,
} from "../_core/src/index.js";

const law = "redirect declaration";
const targetMessage = "Redirect target must be a genuine destination";

/**
 * `Error.isError` (ES2026) reads the internal error slot, so neither a renamed object nor one
 * with a borrowed `Error` prototype passes. The ES2024 lib this package compiles with doesn't
 * declare it yet.
 */
const isError = (Error as unknown as { isError(this: void, value: unknown): value is Error })
  .isError;
const errorClasses = [TypeError, RangeError, SyntaxError, URIError, Error];

function errorClass(value: unknown): string {
  if (!isError(value)) {
    return "not an Error";
  }

  return (
    errorClasses.find((kind) => kind.prototype === Object.getPrototypeOf(value))?.name ??
    "Error subclass"
  );
}

function at(trace: ReadonlyArray<Observation>, checkpoint: string): unknown {
  return trace.find((observation) => observation.checkpoint === checkpoint)?.value;
}

// ---------------------------------------------------------------------------------------------
// The history grammar.

// Path keys: x and y are scalars, z a catchall, p a parent's scalar. Source and target draw from
// the same names, so forwarding by name has something to find.
type PathKey = "x" | "y" | "z" | "p";
// Target search keys: two arrayParam keys (strings, objects) and two scalars, one of whose codec
// takes a whole array.
const searchKeys = ["tag", "entry", "q", "packed"] as const;
type SearchKey = (typeof searchKeys)[number];
const arrayKeys: ReadonlySet<SearchKey> = new Set(["tag", "entry"]);

const defects = [
  "none",
  "target is a route",
  "target is a spread copy",
  "target inherits from a destination",
  "target is an empty record",
  "target is missing",
  "redirect is null",
  "redirect is an array",
  "redirect inherits its fields",
  "redirect has a symbol key",
  "redirect has a non-enumerable key",
  "unknown redirect key",
  "params is a string",
  "mapping misses a target key",
  "mapping names an unknown source key",
  "mapping value is a number",
  "mapping value is a list naming a source key",
  "unknown params key",
  "forwarding misses a target key",
  "search is missing",
  "search mode is unknown",
  "drop carries values",
  "preserve carries values",
  "replace has no values",
  "replacement is an array",
  "unknown replacement key",
  "array key given a string",
  "array key given an object",
  "unknown search key",
  "fragment is missing",
  "fragment mode is unknown",
  "fragment names an undeclared fragment",
  "fragment value is a number",
  "fragment replace on a target without fragments",
  "unknown fragment key",
] as const;
type Defect = (typeof defects)[number];

const editOps = [
  "push",
  "clear",
  "reverse",
  "replace first",
  "reassign",
  "delete",
  "search mode",
  "fragment value",
  "target",
  "mapping",
] as const;
type EditOp = (typeof editOps)[number];

const suppliedDraw = fc.record({
  supplied: fc.constantFrom("absent", "undefined", "value"),
  list: fc.array(fc.constantFrom("a", "b", "c"), { maxLength: 4 }),
});
const keyFlags = fc.record({ x: fc.boolean(), y: fc.boolean(), z: fc.boolean() });

const historyDraw = fc.record({
  sourceForm: fc.constantFrom("route", "copy"),
  sourceParent: fc.boolean(),
  sourceKeys: keyFlags,
  targetParent: fc.boolean(),
  targetKeys: keyFlags,
  targetSearch: fc.record({
    tag: fc.boolean(),
    entry: fc.boolean(),
    q: fc.boolean(),
    packed: fc.boolean(),
  }),
  targetFragments: fc.boolean(),
  mapping: fc.constantFrom("explicit", "swapped", "forward"),
  search: fc.constantFrom("preserve", "drop", "replace"),
  replacement: fc.record({
    tag: suppliedDraw,
    entry: suppliedDraw,
    q: suppliedDraw,
    packed: suppliedDraw,
  }),
  fragment: fc.constantFrom("preserve", "drop", "replace"),
  callerFrozen: fc.boolean(),
  defect: fc.constantFrom(...defects),
  edits: fc.array(
    fc.record({ op: fc.constantFrom(...editOps), key: fc.constantFrom(...searchKeys) }),
    { maxLength: 4 },
  ),
});
type History = typeof historyDraw extends fc.Arbitrary<infer H> ? H : never;
type Supplied = History["replacement"]["tag"];

/** A replacement value: absent, an own undefined, a list of labels, or the one scalar text. */
type Value =
  | { readonly kind: "undefined" }
  | { readonly kind: "list"; readonly labels: readonly string[] }
  | { readonly kind: "text" };

interface Plan {
  readonly source: {
    readonly form: "route" | "copy";
    readonly parent: boolean;
    readonly keys: readonly PathKey[];
  };
  readonly target: {
    readonly parent: boolean;
    readonly keys: readonly PathKey[];
    readonly search: readonly SearchKey[];
    readonly fragments: boolean;
  };
  // Target key → source key, or null when the call forwards by name.
  readonly mapping: ReadonlyArray<readonly [PathKey, PathKey]> | null;
  readonly search: "preserve" | "drop" | "replace";
  readonly values: ReadonlyArray<readonly [SearchKey, Value]>;
  readonly fragment: "preserve" | "drop" | "replace";
  readonly callerFrozen: boolean;
  readonly defect: Defect;
  readonly edits: ReadonlyArray<{ readonly op: EditOp; readonly key: SearchKey }>;
}

const own = (flags: History["sourceKeys"]): PathKey[] =>
  (["x", "y", "z"] as const).filter((key) => flags[key]);

/**
 * Legality: a defect-free redirect is valid, so the source holds every key the mapping reads
 * (forwarding needs the same names) and a fragment replacement has names to choose from. Each
 * defect then needs the parts it spoils: a key to map, a replacement to break, a fragment to
 * replace. Values are supplied only for keys the target declares.
 */
function resolve(history: History): Plan {
  const defect = history.defect;
  let mappingMode = history.mapping;
  let search = history.search;
  let fragment = history.fragment;
  let targetFragments = history.targetFragments;
  const targetParent = history.targetParent;
  let targetKeys = own(history.targetKeys);
  const targetSearch = searchKeys.filter((key) => history.targetSearch[key]);
  let sourceParent = history.sourceParent;
  let sourceKeys = own(history.sourceKeys);

  const needsMappedKey =
    defect === "mapping misses a target key" ||
    defect === "mapping names an unknown source key" ||
    defect === "mapping value is a number" ||
    defect === "mapping value is a list naming a source key" ||
    defect === "forwarding misses a target key";

  if (needsMappedKey && !targetKeys.includes("x")) {
    targetKeys = ["x", ...targetKeys];
  }

  if (defect === "forwarding misses a target key") {
    mappingMode = "forward";
  } else if (needsMappedKey || defect === "unknown params key" || defect === "params is a string") {
    mappingMode = "explicit";
  }

  const searchDefects: Partial<Record<Defect, "preserve" | "drop" | "replace">> = {
    "drop carries values": "drop",
    "preserve carries values": "preserve",
    "replace has no values": "replace",
    "replacement is an array": "replace",
    "unknown replacement key": "replace",
    "array key given a string": "replace",
    "array key given an object": "replace",
  };

  search = searchDefects[defect] ?? search;

  if (defect === "array key given a string" || defect === "array key given an object") {
    if (!targetSearch.includes("tag")) {
      targetSearch.unshift("tag");
    }
  }

  if (
    defect === "fragment names an undeclared fragment" ||
    defect === "fragment value is a number"
  ) {
    fragment = "replace";
    targetFragments = true;
  } else if (defect === "fragment replace on a target without fragments") {
    fragment = "replace";
    targetFragments = false;
  } else if (fragment === "replace") {
    targetFragments = true;
  }

  // The scalars and catchall the target needs, so an explicit map has a source of each kind.
  const targetScalars = [...(targetParent ? ["p" as const] : []), ...targetKeys].filter(
    (key) => key !== "z",
  );
  const sourceHas = (key: PathKey): boolean =>
    key === "p" ? sourceParent : sourceKeys.includes(key);

  if (mappingMode === "forward") {
    for (const key of targetScalars) {
      if (key === "p") {
        sourceParent = true;
      } else if (!sourceKeys.includes(key)) {
        sourceKeys = [...sourceKeys, key];
      }
    }
  } else if (targetScalars.length > 0 && !(["x", "y", "p"] as const).some(sourceHas)) {
    sourceKeys = ["x", ...sourceKeys];
  }

  if (targetKeys.includes("z") && !sourceKeys.includes("z")) {
    sourceKeys = [...sourceKeys, "z"];
  }

  if (defect === "forwarding misses a target key") {
    sourceKeys = sourceKeys.filter((key) => key !== "x");
  }

  // Path keys in path order: x, y, then the catchall last.
  const order = (keys: readonly PathKey[]): PathKey[] =>
    (["x", "y", "z"] as const).filter((key) => keys.includes(key));
  sourceKeys = order(sourceKeys);
  targetKeys = order(targetKeys);

  let mapping: Array<[PathKey, PathKey]> | null = null;

  if (mappingMode !== "forward") {
    const scalars: PathKey[] = [
      ...(sourceParent ? ["p" as const] : []),
      ...sourceKeys.filter((key) => key !== "z"),
    ];
    let index = 0;

    mapping = [];

    // Explicit maps a key to its namesake when the source has one; swapped takes the source's
    // scalars from the end, so a target key reads a differently named source key.
    for (const key of [...(targetParent ? ["p" as const] : []), ...targetKeys]) {
      if (key === "z") {
        mapping.push([key, "z"]);
      } else if (mappingMode === "swapped") {
        mapping.push([key, scalars[scalars.length - 1 - (index % scalars.length)]]);
        index += 1;
      } else {
        mapping.push([key, scalars.includes(key) ? key : scalars[0]]);
      }
    }
  }

  const values: Array<[SearchKey, Value]> = [];

  if (search === "replace") {
    for (const key of targetSearch) {
      const supplied: Supplied = history.replacement[key];

      if (supplied.supplied === "undefined") {
        values.push([key, { kind: "undefined" }]);
      } else if (supplied.supplied === "value") {
        values.push([key, valueFor(key, supplied.list)]);
      }
    }
  }

  return {
    source: { form: history.sourceForm, parent: sourceParent, keys: sourceKeys },
    target: {
      parent: targetParent,
      keys: targetKeys,
      search: targetSearch,
      fragments: targetFragments,
    },
    mapping,
    search,
    values,
    fragment,
    callerFrozen: history.callerFrozen,
    defect,
    edits: history.edits,
  };

  function valueFor(key: SearchKey, list: readonly string[]): Value {
    if (key === "q") {
      return { kind: "text" };
    }

    // entry holds objects: two of them, a label naming each, so a repeat is the same object.
    if (key === "entry") {
      return { kind: "list", labels: list.map((label) => (label === "a" ? "e1" : "e2")) };
    }

    return { kind: "list", labels: list };
  }
}

// ---------------------------------------------------------------------------------------------
// The model.

/** A value as the snapshot should hold it: a list by element labels, or one label. */
type View =
  | { readonly list: readonly string[]; readonly same: boolean }
  | { readonly scalar: string; readonly same: boolean };

interface Snapshot {
  readonly to: "target" | "other";
  readonly params: ReadonlyArray<readonly [string, string]>;
  readonly search: {
    readonly mode: string;
    readonly values?: ReadonlyArray<readonly [string, View]>;
  };
  readonly fragment: { readonly mode: string; readonly value?: string };
  readonly frozen: readonly boolean[];
}

type Expected =
  | {
      readonly error: string;
      readonly message?: string;
      readonly names?: string;
    }
  | {
      readonly snapshot: Snapshot;
      readonly callerFrozen: readonly boolean[];
      readonly edits: readonly string[];
      readonly after: Snapshot;
      readonly sourceUrl: string;
    };

// Which key a refusal is about, where one key is at fault.
const namedKey: Partial<Record<Defect, string>> = {
  "unknown redirect key": "extra",
  "mapping misses a target key": "x",
  "mapping names an unknown source key": "x",
  "mapping value is a number": "x",
  "mapping value is a list naming a source key": "x",
  "unknown params key": "extra",
  "forwarding misses a target key": "x",
  "drop carries values": "values",
  "preserve carries values": "values",
  "unknown replacement key": "extra",
  "array key given a string": "tag",
  "array key given an object": "tag",
  "unknown search key": "extra",
  "unknown fragment key": "extra",
};

const targetDefects: ReadonlySet<Defect> = new Set([
  "target is a route",
  "target is a spread copy",
  "target inherits from a destination",
  "target is an empty record",
  "target is missing",
]);

/**
 * SPEC §9: a target that isn't a genuine destination throws the stated TypeError; any other
 * shape outside §9 throws a TypeError at the call; an accepted call keeps what the caller gave,
 * copying each `arrayParam` list (decision, 2026-12-16). The model walks the caller's edits on
 * its own copy of the caller's lists.
 */
function model(plan: Plan): Expected {
  if (targetDefects.has(plan.defect)) {
    return { error: "TypeError", message: targetMessage };
  }

  if (plan.defect !== "none") {
    const names = namedKey[plan.defect];

    return names === undefined ? { error: "TypeError" } : { error: "TypeError", names };
  }

  // The caller's lists, which the edits change; the snapshot's copies, which they don't.
  const caller = new Map<SearchKey, string[]>();

  for (const [key, value] of plan.values) {
    if (value.kind === "list") {
      caller.set(key, [...value.labels]);
    }
  }

  const snapshot = snapshotOf(plan, caller);
  const edits: string[] = [];

  for (const edit of plan.edits) {
    edits.push(applyEdit(plan, caller, edit));
  }

  return {
    snapshot,
    // Caller lists and records stay as the caller left them: frozen only if it froze them.
    callerFrozen: [...callerLists(plan).map(() => plan.callerFrozen), false, false],
    edits,
    after: snapshotOf(plan, caller),
    sourceUrl: sourceUrl(plan),
  };
}

function callerLists(plan: Plan): SearchKey[] {
  return plan.values.filter(([, value]) => value.kind === "list").map(([key]) => key);
}

function snapshotOf(plan: Plan, caller: ReadonlyMap<SearchKey, readonly string[]>): Snapshot {
  const params: Array<[string, string]> = [];
  const targetKeys = [...(plan.target.parent ? ["p" as const] : []), ...plan.target.keys];

  for (const key of targetKeys) {
    const mapped = plan.mapping?.find(([target]) => target === key);

    params.push([key, mapped ? mapped[1] : key]);
  }

  params.sort(([a], [b]) => (a < b ? -1 : 1));

  // The snapshot, its mapping, search policy, replacement record and fragment are all frozen.
  const frozen = [true, true, true, true, true];
  let search: Snapshot["search"] = { mode: plan.search };

  if (plan.search === "replace") {
    const values: Array<[string, View]> = [];

    for (const [key, value] of plan.values) {
      if (value.kind === "undefined") {
        values.push([key, { scalar: "undefined", same: true }]);
      } else if (value.kind === "text") {
        values.push([key, { scalar: "query", same: true }]);
      } else if (arrayKeys.has(key)) {
        // A copy of the list at the call: its own array, frozen, holding the caller's elements.
        values.push([key, { list: value.labels, same: false }]);
        frozen.push(true);
      } else {
        // An opaque value: the caller's own array, as the caller's edits have left it.
        values.push([key, { list: [...(caller.get(key) ?? value.labels)], same: true }]);
      }
    }

    values.sort(([a], [b]) => (a < b ? -1 : 1));
    search = { mode: "replace", values };
  }

  const fragment =
    plan.fragment === "replace" ? { mode: "replace", value: "summary" } : { mode: plan.fragment };

  return { to: "target", params, search, fragment, frozen };
}

/**
 * One caller edit after the call. A list the caller froze refuses changes; a record edit always
 * applies, and only the caller's own objects change.
 */
function applyEdit(
  plan: Plan,
  caller: Map<SearchKey, string[]>,
  edit: { readonly op: EditOp; readonly key: SearchKey },
): string {
  const list = caller.get(edit.key);

  switch (edit.op) {
    case "push":
    case "clear":
    case "reverse":
    case "replace first": {
      if (list === undefined) {
        return "skipped";
      }

      if (plan.callerFrozen) {
        return "refused";
      }

      if (edit.op === "push") {
        list.push(edit.key === "entry" ? "fresh" : "plus");
      } else if (edit.op === "clear") {
        list.length = 0;
      } else if (edit.op === "reverse") {
        list.reverse();
      } else if (list.length > 0) {
        list[0] = edit.key === "entry" ? "fresh" : "plus";
      }

      return "applied";
    }
    case "reassign":
    case "delete":
      // The caller's record changes; the caller still holds its old list and may edit it.
      return plan.search === "replace" ? "applied" : "skipped";
    default:
      return "applied";
  }
}

function sourceUrl(plan: Plan): string {
  const parts = plan.source.parent ? ["team", "7"] : [];

  parts.push("old");

  for (const key of plan.source.keys) {
    parts.push(...sourceValues[key].split("/"));
  }

  return `/${parts.join("/")}`;
}

// The source's own inputs, as its codecs write them: distinct texts, so a URL built from a
// mapped target value shows.
const sourceValues: Record<PathKey, string> = { p: "7", x: "1", y: "2", z: "3/4" };

// ---------------------------------------------------------------------------------------------
// The driver.

/** Codec calls by owner and method: `source parse`, `target stringify` and so on. */
type Calls = Record<string, number>;

function codec(calls: Calls, owner: "source" | "target", parse: (raw: string) => unknown) {
  const count = (method: string): void => {
    calls[`${owner} ${method}`] = (calls[`${owner} ${method}`] ?? 0) + 1;
  };

  return {
    parse(raw: string) {
      count("parse");

      return parse(raw);
    },
    stringify(value: unknown) {
      count("stringify");

      if (Array.isArray(value)) {
        return value.join("-");
      }

      if (typeof value === "object" && value !== null) {
        return String((value as { label?: unknown }).label);
      }

      return String(value);
    },
  };
}

const total = (calls: Calls): number => Object.values(calls).reduce((sum, count) => sum + count, 0);

interface Built {
  readonly stage: { redirect(value: unknown): unknown };
  readonly target: object;
  // The caller's own redirect value and the lists inside it, edited after the call.
  readonly record: Record<PropertyKey, unknown>;
  readonly lists: ReadonlyMap<SearchKey, unknown[]>;
  readonly values: Record<string, unknown> | undefined;
  // What the caller supplied at the call, which later reassignments don't change.
  readonly supplied: Readonly<Record<string, unknown>> | undefined;
  readonly fresh: object;
  readonly labels: ReadonlyMap<unknown, string>;
}

function build(plan: Plan, calls: Calls): Built {
  const sourceText = codec(calls, "source", (raw) => raw);
  const targetText = codec(calls, "target", (raw) => raw);
  const labels = new Map<unknown, string>();
  const pathOf = (head: string, keys: readonly PathKey[]): string =>
    [head, ...keys.map((key) => (key === "z" ? "$z[]" : `$${key}`))].join("/");

  // The source: an authored route or a route copy, below team/$p or at the root.
  const sourcePath = pathOf("old", plan.source.keys);
  // A static path takes no params record at all.
  const sourceFacts: Record<string, unknown> = {};

  if (plan.source.keys.length > 0) {
    sourceFacts.params = Object.fromEntries(plan.source.keys.map((key) => [key, sourceText]));
  }

  let stage: { redirect(value: unknown): unknown };

  if (plan.source.form === "route") {
    if (plan.source.parent) {
      sourceFacts.parent = defineRoute("team/$p", { params: { p: sourceText } });
    }

    stage = defineRoute(sourcePath as never, sourceFacts as never) as never;
  } else {
    const team = defineDestination("team/$p", { params: { p: sourceText } }, "team");

    if (plan.source.parent) {
      sourceFacts.parent = team;
    }

    const destination = defineDestination(sourcePath as never, sourceFacts as never, "old");

    if (plan.source.parent) {
      stage = routeOf(defineRoute, destination as never, routeOf(defineRoute, team)) as never;
    } else {
      stage = routeOf(defineRoute, destination as never) as never;
    }
  }

  // The target: a genuine destination, below org/$p or at the root.
  const search: Record<string, unknown> = {};

  for (const key of plan.target.search) {
    if (key === "tag") {
      search.tag = arrayParam(codec(calls, "target", (raw) => raw));
    } else if (key === "entry") {
      search.entry = arrayParam(codec(calls, "target", (raw) => ({ label: raw })));
    } else if (key === "q") {
      search.q = codec(calls, "target", (raw) => raw);
    } else {
      search.packed = codec(calls, "target", (raw) => raw.split("-"));
    }
  }

  const targetFacts: Record<string, unknown> = { search };

  if (plan.target.keys.length > 0) {
    targetFacts.params = Object.fromEntries(plan.target.keys.map((key) => [key, targetText]));
  }

  if (plan.target.parent) {
    targetFacts.parent = defineDestination("org/$p", { params: { p: targetText } }, "org");
  }

  if (plan.target.fragments) {
    targetFacts.fragments = ["summary", "top"];
  }

  const target = defineDestination(
    pathOf("new", plan.target.keys) as never,
    targetFacts as never,
    "new",
  );

  labels.set(target, "target");

  // The caller's replacement: its lists and objects, each labelled by identity.
  const objects = { e1: { label: "e1" }, e2: { label: "e2" } };
  const fresh = { label: "fresh" };

  labels.set(objects.e1, "e1");
  labels.set(objects.e2, "e2");
  labels.set(fresh, "fresh");

  const lists = new Map<SearchKey, unknown[]>();
  let values: Record<string, unknown> | undefined;

  if (plan.search === "replace") {
    values = {};

    for (const [key, value] of plan.values) {
      if (value.kind === "undefined") {
        values[key] = undefined;
      } else if (value.kind === "text") {
        values[key] = "query";
      } else {
        const list: unknown[] = value.labels.map((label) =>
          label === "e1" || label === "e2" ? objects[label] : label,
        );

        if (plan.callerFrozen) {
          Object.freeze(list);
        }

        lists.set(key, list);
        values[key] = list;
      }
    }
  }

  const record: Record<PropertyKey, unknown> = {
    to: target,
    search: values ? { mode: "replace", values } : { mode: plan.search },
    fragment:
      plan.fragment === "replace" ? { mode: "replace", value: "summary" } : { mode: plan.fragment },
  };

  if (plan.mapping) {
    record.params = Object.fromEntries(plan.mapping);
  }

  return { stage, target, record, lists, values, supplied: values && { ...values }, fresh, labels };
}

/**
 * The redirect value with the plan's one defect applied. A valid value is the caller's own
 * record, so the edits after the call change the object `.redirect` was given.
 */
function withDefect(plan: Plan, built: Built): unknown {
  const record = { ...built.record };
  const search = record.search as Record<string, unknown>;
  const fragment = record.fragment as Record<string, unknown>;
  const params = record.params as Record<string, unknown> | undefined;

  switch (plan.defect) {
    case "none":
    case "forwarding misses a target key":
    case "fragment replace on a target without fragments":
      return built.record;
    case "target is a route":
      return { ...record, to: defineRoute("new", {}) };
    case "target is a spread copy":
      return { ...record, to: { ...built.target } };
    case "target inherits from a destination":
      return { ...record, to: Object.create(built.target) };
    case "target is an empty record":
      return { ...record, to: {} };
    case "target is missing":
      return { ...record, to: undefined };
    case "redirect is null":
      return null;
    case "redirect is an array":
      return [record];
    case "redirect inherits its fields":
      return Object.create(record);
    case "redirect has a symbol key":
      return { ...record, [Symbol("extra")]: true };
    case "redirect has a non-enumerable key":
      return Object.defineProperty(record, "params", {
        value: params ?? {},
        enumerable: false,
      });
    case "unknown redirect key":
      return { ...record, extra: true };
    case "params is a string":
      return { ...record, params: "x" };
    case "mapping misses a target key": {
      const { x: _x, ...rest } = params ?? {};

      return { ...record, params: rest };
    }
    case "mapping names an unknown source key":
      return { ...record, params: { ...params, x: "unknown" } };
    case "mapping value is a number":
      return { ...record, params: { ...params, x: 1 } };
    case "mapping value is a list naming a source key":
      return { ...record, params: { ...params, x: [params?.x] } };
    case "unknown params key":
      return { ...record, params: { ...params, extra: "x" } };
    case "search is missing": {
      const { search: _search, ...rest } = record;

      return rest;
    }
    case "search mode is unknown":
      return { ...record, search: { mode: "keep" } };
    case "drop carries values":
    case "preserve carries values":
      return { ...record, search: { ...search, values: {} } };
    case "replace has no values":
      return { ...record, search: { mode: "replace" } };
    case "replacement is an array":
      return { ...record, search: { mode: "replace", values: [] } };
    case "unknown replacement key":
      return { ...record, search: { mode: "replace", values: { ...built.values, extra: "x" } } };
    case "array key given a string":
      return { ...record, search: { mode: "replace", values: { ...built.values, tag: "a" } } };
    case "array key given an object":
      return {
        ...record,
        search: { mode: "replace", values: { ...built.values, tag: { 0: "a" } } },
      };
    case "unknown search key":
      return { ...record, search: { ...search, extra: true } };
    case "fragment is missing": {
      const { fragment: _fragment, ...rest } = record;

      return rest;
    }
    case "fragment mode is unknown":
      return { ...record, fragment: { mode: "keep" } };
    case "fragment names an undeclared fragment":
      return { ...record, fragment: { mode: "replace", value: "unknown" } };
    case "fragment value is a number":
      return { ...record, fragment: { mode: "replace", value: 1 } };
    case "unknown fragment key":
      return { ...record, fragment: { ...fragment, extra: true } };
  }
}

/**
 * The snapshot as the model describes it: lists by element labels, values by identity. A
 * snapshot missing one of its records reads as the parts it lacks.
 */
function view(snapshot: unknown, built: Built): Snapshot | { readonly unreadable: string[] } {
  const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null;

  if (!isRecord(snapshot)) {
    return { unreadable: ["snapshot"] };
  }

  const missing = (["params", "search", "fragment"] as const).filter(
    (part) => !isRecord(snapshot[part]),
  );

  if (missing.length > 0) {
    return { unreadable: missing };
  }

  const redirect = snapshot as {
    to: unknown;
    params: Record<string, string>;
    search: { mode: string; values?: Record<string, unknown> };
    fragment: { mode: string; value?: string };
  };
  const label = (value: unknown): string => {
    if (typeof value === "string") {
      return value;
    }

    if (value === undefined) {
      return "undefined";
    }

    return built.labels.get(value) ?? "another object";
  };
  const values = redirect.search.values;
  const frozen = [
    Object.isFrozen(redirect),
    Object.isFrozen(redirect.params),
    Object.isFrozen(redirect.search),
    values === undefined || Object.isFrozen(values),
    Object.isFrozen(redirect.fragment),
  ];
  let search: Snapshot["search"] = { mode: redirect.search.mode };

  if (values !== undefined) {
    const entries: Array<[string, View]> = [];

    for (const [key, value] of Object.entries(values)) {
      const original = built.supplied?.[key];

      if (Array.isArray(value)) {
        entries.push([key, { list: value.map(label), same: value === original }]);

        if (arrayKeys.has(key as SearchKey)) {
          frozen.push(Object.isFrozen(value));
        }
      } else {
        entries.push([key, { scalar: label(value), same: value === original }]);
      }
    }

    entries.sort(([a], [b]) => (a < b ? -1 : 1));
    search = { mode: redirect.search.mode, values: entries };
  }

  return {
    to: redirect.to === built.target ? "target" : "other",
    params: Object.entries(redirect.params).sort(([a], [b]) => (a < b ? -1 : 1)),
    search,
    fragment: { ...redirect.fragment },
    frozen,
  };
}

/** One caller edit after the call, on the caller's own objects. */
function edit(built: Built, change: { readonly op: EditOp; readonly key: SearchKey }): string {
  const list = built.lists.get(change.key);
  const record = built.record;

  try {
    switch (change.op) {
      case "push":
      case "clear":
      case "reverse":
      case "replace first": {
        if (!list) {
          return "skipped";
        }

        const entry = change.key === "entry" ? built.fresh : "plus";

        if (change.op === "push") {
          list.push(entry);
        } else if (change.op === "clear") {
          list.length = 0;
        } else if (change.op === "reverse") {
          list.reverse();
        } else if (list.length > 0) {
          list[0] = entry;
        }

        return "applied";
      }
      case "reassign":
      case "delete":
        if (!built.values) {
          return "skipped";
        }

        if (change.op === "reassign") {
          built.values[change.key] = ["reassigned"];
        } else {
          delete built.values[change.key];
        }

        return "applied";
      case "search mode":
        (record.search as Record<string, unknown>).mode = "drop";

        return "applied";
      case "fragment value":
        (record.fragment as Record<string, unknown>).value = "top";

        return "applied";
      case "target":
        record.to = undefined;

        return "applied";
      case "mapping":
        if (record.params) {
          (record.params as Record<string, unknown>).x = "y";
        } else {
          record.params = { x: "y" };
        }

        return "applied";
    }
  } catch (error) {
    return errorClass(error) === "TypeError" ? "refused" : `threw ${errorClass(error)}`;
  }
}

oracleProperty({
  id: "redirect declaration and capture",
  law: {
    statement:
      "For every redirect value and every edit the caller makes after the call, .redirect accepts exactly the runtime shapes SPEC §9 admits: it keeps the genuine destination itself, the mapping (supplied, or forwarded by the same names), the policies and a frozen snapshot of the replacement record and fragment; each supplied arrayParam list is a frozen copy of that list as it was at the call, holding the caller's own elements, every other value is the caller's own, the caller's objects stay unfrozen, and no codec runs. A target that isn't a genuine destination throws TypeError('Redirect target must be a genuine destination'); any other refused shape throws a TypeError at the call that names the key at fault, when one is. The source's own URL comes from its own inputs.",
    authority:
      'SPEC §9 "Runtime declaration" and "to"; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: copy the outer list of each supplied arrayParam at declaration, its order, duplicates and emptiness, keep element and scalar identities, scalar arrays included, leave caller arrays mutable, no deep copy and no codec call; his decision of 2026-12-16 that a declaration error identifies the key it is about while its wording stays free.',
    limits:
      "Whether Angular sends the captured list belongs to the execution oracles and the application suites; static typing, generation preflight and step order keep their own tests. One defect per history, so which of two faults a call reports first isn't judged. A refusal's other words aren't judged. Lists hold up to four entries drawn from three strings or two objects; the source and target hold at most two scalars, a catchall and a parent's scalar.",
  },
  owns: ["_core/src/route.ts#snapshotRedirect"],
  histories: {
    arbitrary: historyDraw,
    runs: 150,
    fixedSeeds: [1],
    states: [
      "captured list edited",
      "captured list cleared",
      "empty list",
      "duplicates",
      "object elements",
      "scalar array",
      "undefined value",
      "caller froze its list",
      "forwarded mapping",
      "route copy below a parent",
      "refused target",
      "refused key",
      "refused shape",
    ],
    constructed: [
      {
        name: "a list pushed after the call",
        enters: ["captured list edited", "duplicates"],
        build: (h: History): History => ({
          ...h,
          defect: "none",
          search: "replace",
          targetSearch: { ...h.targetSearch, tag: true },
          replacement: { ...h.replacement, tag: { supplied: "value", list: ["a", "b", "a"] } },
          callerFrozen: false,
          edits: [{ op: "push", key: "tag" }],
        }),
      },
      {
        name: "a list cleared, then its record reassigned",
        enters: ["captured list cleared", "captured list edited"],
        build: (h: History): History => ({
          ...h,
          defect: "none",
          search: "replace",
          targetSearch: { ...h.targetSearch, tag: true },
          replacement: { ...h.replacement, tag: { supplied: "value", list: ["c", "a"] } },
          callerFrozen: false,
          edits: [
            { op: "clear", key: "tag" },
            { op: "reassign", key: "tag" },
          ],
        }),
      },
      {
        name: "object elements reordered and replaced beside a scalar array",
        enters: ["object elements", "scalar array", "captured list edited", "duplicates"],
        build: (h: History): History => ({
          ...h,
          defect: "none",
          search: "replace",
          targetSearch: { ...h.targetSearch, entry: true, packed: true },
          replacement: {
            ...h.replacement,
            entry: { supplied: "value", list: ["a", "b", "a"] },
            packed: { supplied: "value", list: ["b", "c"] },
          },
          callerFrozen: false,
          edits: [
            { op: "reverse", key: "entry" },
            { op: "replace first", key: "entry" },
            { op: "push", key: "packed" },
          ],
        }),
      },
      {
        name: "an empty list and an undefined value",
        enters: ["empty list", "undefined value", "captured list edited"],
        build: (h: History): History => ({
          ...h,
          defect: "none",
          search: "replace",
          targetSearch: { ...h.targetSearch, tag: true, q: true },
          replacement: {
            ...h.replacement,
            tag: { supplied: "value", list: [] },
            q: { supplied: "undefined", list: [] },
          },
          callerFrozen: false,
          edits: [{ op: "push", key: "tag" }],
        }),
      },
      {
        name: "a frozen caller list",
        enters: ["caller froze its list"],
        build: (h: History): History => ({
          ...h,
          defect: "none",
          search: "replace",
          targetSearch: { ...h.targetSearch, tag: true },
          replacement: { ...h.replacement, tag: { supplied: "value", list: ["b"] } },
          callerFrozen: true,
          edits: [{ op: "push", key: "tag" }],
        }),
      },
      {
        name: "a copy below a parent forwarding by name",
        enters: ["forwarded mapping", "route copy below a parent"],
        build: (h: History): History => ({
          ...h,
          defect: "none",
          sourceForm: "copy",
          sourceParent: true,
          targetParent: true,
          targetKeys: { x: true, y: false, z: true },
          mapping: "forward",
        }),
      },
      {
        name: "a spread target",
        enters: ["refused target"],
        build: (h: History): History => ({ ...h, defect: "target is a spread copy" }),
      },
      {
        name: "forwarding without the target's key",
        enters: ["refused key"],
        build: (h: History): History => ({ ...h, defect: "forwarding misses a target key" }),
      },
      {
        name: "an array target key given a string",
        enters: ["refused key"],
        build: (h: History): History => ({ ...h, defect: "array key given a string" }),
      },
      {
        name: "a list naming a source key as a mapping",
        enters: ["refused key"],
        build: (h: History): History => ({
          ...h,
          defect: "mapping value is a list naming a source key",
        }),
      },
      {
        name: "an unknown key beside replacement values",
        enters: ["refused key"],
        build: (h: History): History => ({ ...h, defect: "unknown search key", search: "replace" }),
      },
      {
        name: "an unknown key beside a fragment replacement",
        enters: ["refused key"],
        build: (h: History): History => ({
          ...h,
          defect: "unknown fragment key",
          fragment: "replace",
        }),
      },
      {
        name: "a redirect with inherited fields",
        enters: ["refused shape"],
        build: (h: History): History => ({ ...h, defect: "redirect inherits its fields" }),
      },
    ],
  },
  resolve,
  model,
  reached: (plan) => {
    const states: string[] = [];
    const lists = plan.values.filter(([key, value]) => value.kind === "list" && arrayKeys.has(key));
    const listEdits = plan.edits.filter(
      (edit) =>
        lists.some(([key]) => key === edit.key) &&
        ["push", "clear", "reverse", "replace first"].includes(edit.op),
    );

    if (plan.defect === "none") {
      if (!plan.callerFrozen && listEdits.length > 0) {
        states.push("captured list edited");
      }

      if (!plan.callerFrozen && listEdits.some((edit) => edit.op === "clear")) {
        states.push("captured list cleared");
      }

      for (const [key, value] of plan.values) {
        if (value.kind === "list" && value.labels.length === 0 && arrayKeys.has(key)) {
          states.push("empty list");
        }

        if (value.kind === "list" && new Set(value.labels).size < value.labels.length) {
          states.push("duplicates");
        }

        if (key === "entry" && value.kind === "list" && value.labels.length > 0) {
          states.push("object elements");
        }

        if (key === "packed" && value.kind === "list") {
          states.push("scalar array");
        }

        if (value.kind === "undefined") {
          states.push("undefined value");
        }
      }

      if (plan.callerFrozen && lists.length > 0) {
        states.push("caller froze its list");
      }

      if (plan.mapping === null) {
        states.push("forwarded mapping");
      }

      if (plan.source.form === "copy" && plan.source.parent) {
        states.push("route copy below a parent");
      }
    } else if (targetDefects.has(plan.defect)) {
      states.push("refused target");
    } else if (namedKey[plan.defect] !== undefined) {
      states.push("refused key");
    } else {
      states.push("refused shape");
    }

    return states;
  },
  driver: (plan, observe) => {
    const calls: Calls = {};
    const built = build(plan, calls);
    const before = total(calls);
    let route: unknown;

    try {
      route = built.stage.redirect(withDefect(plan, built));
    } catch (error) {
      observe("declared", {
        error: errorClass(error),
        message: isError(error) ? error.message : String(error),
      });
      observe("codec calls", total(calls) - before);

      return;
    }

    observe("declared", "accepted");
    observe("codec calls", total(calls) - before);
    observe("snapshot", view(routeMetadata(route).config.redirect, built));
    observe("caller frozen", [
      ...[...built.lists.values()].map((list) => Object.isFrozen(list)),
      Object.isFrozen(built.values ?? {}),
      Object.isFrozen(built.record),
    ]);
    observe(
      "edits",
      plan.edits.map((change) => edit(built, change)),
    );
    observe("after edits", view(routeMetadata(route).config.redirect, built));

    // The source's own URL: its own values, through its own codecs, never the redirect's.
    const params: Record<string, unknown> = {};

    for (const key of [...(plan.source.parent ? ["p" as const] : []), ...plan.source.keys]) {
      params[key] = key === "z" ? sourceValues.z.split("/") : sourceValues[key];
    }

    const urlCalls = { ...calls };
    let url: string;

    try {
      // A source without path params takes no `params` key: createUrl refuses one there.
      url = createUrl(route as never, (Object.keys(params).length > 0 ? { params } : {}) as never);
    } catch (error) {
      url = `threw ${errorClass(error)}: ${isError(error) ? error.message : String(error)}`;
    }

    observe("source url", url);
    observe("source url calls", {
      "source parse": (calls["source parse"] ?? 0) - (urlCalls["source parse"] ?? 0),
      target:
        (calls["target parse"] ?? 0) +
        (calls["target stringify"] ?? 0) -
        (urlCalls["target parse"] ?? 0) -
        (urlCalls["target stringify"] ?? 0),
    });
  },
  check: (_plan, trace, expected) => {
    const declared = at(trace, "declared");
    const codecCalls = at(trace, "codec calls");

    if (codecCalls !== 0) {
      return violation("codec calls", `${String(codecCalls)} codec calls at declaration`, law);
    }

    if ("error" in expected) {
      if (declared === "accepted" || declared === undefined) {
        return violation("declared", "the declaration was accepted", law);
      }

      const observed = declared as { error: string; message: string };
      const comparable: Record<string, unknown> = { error: observed.error };

      if (expected.message !== undefined) {
        comparable.message = observed.message;
      }

      if (expected.names !== undefined) {
        comparable.names = identifies(observed.message, expected.names) ? expected.names : null;
      }

      return differs("declared", law, comparable, expected, observed.message) ?? pass;
    }

    return (
      differs("declared", law, declared, "accepted") ??
      differs("snapshot", law, at(trace, "snapshot"), expected.snapshot) ??
      differs("caller frozen", law, at(trace, "caller frozen"), expected.callerFrozen) ??
      differs("edits", law, at(trace, "edits"), expected.edits) ??
      differs("after edits", law, at(trace, "after edits"), expected.after) ??
      differs("source url", law, at(trace, "source url"), expected.sourceUrl) ??
      differs("source url calls", law, at(trace, "source url calls"), {
        "source parse": 0,
        target: 0,
      }) ??
      pass
    );
  },
  calibrations: [
    {
      name: "a live list: the push shows through",
      law,
      history: { constructed: "a list pushed after the call" },
      corrupt: (trace) =>
        trace.map((observation) => {
          if (observation.checkpoint !== "after edits") {
            return observation;
          }

          const value = observation.value as Snapshot;
          const values = value.search.values!.map(([key, entry]): [string, View] =>
            key === "tag" && "list" in entry
              ? [key, { list: [...entry.list, "plus"], same: true }]
              : [key, entry],
          );

          return { ...observation, value: { ...value, search: { ...value.search, values } } };
        }),
    },
    {
      name: "a cloned element",
      law,
      history: { constructed: "object elements reordered and replaced beside a scalar array" },
      corrupt: (trace) =>
        trace.map((observation) => {
          if (observation.checkpoint !== "snapshot") {
            return observation;
          }

          const value = observation.value as Snapshot;
          const values = value.search.values!.map(([key, entry]): [string, View] =>
            key === "entry" && "list" in entry
              ? [key, { list: entry.list.map(() => "another object"), same: false }]
              : [key, entry],
          );

          return { ...observation, value: { ...value, search: { ...value.search, values } } };
        }),
    },
    {
      name: "a frozen caller list",
      law,
      history: { constructed: "a list pushed after the call" },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === "caller frozen"
            ? { ...observation, value: (observation.value as boolean[]).map(() => true) }
            : observation,
        ),
    },
    {
      name: "a refusal that doesn't name its key",
      law,
      history: { constructed: "an array target key given a string" },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === "declared"
            ? {
                ...observation,
                value: { error: "TypeError", message: "Invalid redirect search values" },
              }
            : observation,
        ),
    },
    {
      name: "a codec run at declaration",
      law,
      history: { constructed: "a spread target" },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === "codec calls" ? { ...observation, value: 1 } : observation,
        ),
    },
  ],
});

/** Whether a refusal names `key`: as a whole word, not inside another name. */
function identifies(message: string, key: string): boolean {
  return new RegExp(`(?:^|[^\\w$])${key}(?:[^\\w$]|$)`).test(message);
}
