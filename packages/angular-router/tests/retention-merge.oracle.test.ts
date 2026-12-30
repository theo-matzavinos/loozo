/**
 * This oracle owns the promise `withSearch` makes to the handle: given a URL createUrl wrote for
 * a destination and values for search keys that URL leaves out, it returns the URL createUrl
 * would write with those values added, and stringifies each added value once, without reading
 * the URL's own values again. The retention serialization law judges the same merge through a
 * handle, where every call carries at least one copy; this one judges the helper on the inputs
 * that law can't reach, such as no additions, a URL without a query and arrays on both sides.
 *
 * ```ts
 * // `h` declares 9, 10, "a b" (an array) and workspace, and the fragment f:
 * const search = destinationRecord(h).url.search;
 * withSearch(search, "/h?10=7&workspace=acme#f", { "9": 50, "a b": ["", "%41"] })
 * // → "/h?10=7&9=50&a%20b=&a%20b=%2541&workspace=acme#f"
 * withSearch(search, "/h#f", {}) // → "/h#f": no pairs, so no `?`
 * ```
 *
 * The law: for every destination and every split of its keys into the caller's, the additions
 * and neither, the result is the path, then `?` and every pair of both sides in one order of
 * keys by UTF-16 code units with each key's values in order, when there's at least one pair,
 * then the URL's fragment; each component is spelled as its UTF-8 bytes with SPEC §5's escapes;
 * each added value is stringified once by its codec, in the order its pair is written, as
 * createUrl calls its stringifiers, and the URL's values not at all (SPEC §5 "Serialization";
 * withSearch's own contract: each value "stringified as `createUrl` does and placed where
 * `createUrl` would put it", and "the caller's values are neither read nor stringified again").
 * A stringifier may count or log its calls, so their order is part of what a link writes. A wrong merge puts `9` after `10`, appends the copies or leaves a bare
 * `?`, and Angular's parser then reads a different URL than the one a link shows.
 *
 * How the oracle knows: the model reads the plan alone. It spells each pair from the plan's key
 * names and the text its codec tables give each value, sorts the keys with the default string
 * comparison, which compares UTF-16 code units, and lists the expected stringifier calls. The
 * driver declares a genuine destination with application codecs that log each stringify call,
 * calls the real createUrl for the caller's URL and the real withSearch on it, and records both
 * URLs and the calls withSearch made. A second formulation, createUrl of the union of both
 * records, must agree with the result: that relation catches a fault the model shares with
 * withSearch, and the model catches one the two production paths share.
 *
 * Limits: a key `url` already holds is outside the helper's contract, as are values its codec
 * can't stringify: the handle's laws own the failures. A thenable, a failing stringifier and
 * an undefined array element aren't drawn here.
 */
import "@angular/compiler";
import { differs, oracleProperty, pass, violation, type Observation } from "@tanstack/oracles";
import fc from "fast-check";
import {
  arrayParam,
  createUrl,
  defineDestination,
  destinationRecord,
  withSearch,
} from "../_core/src/index.js";
import { spell } from "./create-url-oracle.js";
import { callerPools, codecOf, names, stringified, type Stringified } from "./retention-oracle.js";

const authority =
  'SPEC §5 "Serialization"; _core/src/url.ts#withSearch. Decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: the three retention laws, with serialization checked directly on the helper as well as through a handle.';
const limits =
  "Keys the URL already holds, values a codec can't stringify, thenables, failing stringifiers and undefined array elements are outside this helper oracle: the handle's laws own them.";

// ---------------------------------------------------------------- grammar
// A key is the caller's, an addition or neither, a scalar or an array, of a codec kind whose
// every stringify answer the model knows. A destination declares at least one key, and
// duplicate names fold into the first: a destination declares a name once. Values come from the handle oracle's caller pools, the falsy ones
// included, so an empty string, zero, false and null are written as their codec writes them.

const mergeKinds = ["text", "number", "falsy"] as const;
type MergeKind = (typeof mergeKinds)[number];
const roles = ["neither", "caller", "addition"] as const;
type Role = (typeof roles)[number];

interface MergeKey {
  readonly name: string;
  readonly array: boolean;
  readonly kind: MergeKind;
  readonly role: Role;
  readonly values: readonly unknown[];
}

interface MergePlan {
  readonly keys: readonly MergeKey[];
  readonly fragment: boolean;
}

type MergeDraw = {
  keys: { name: number; array: boolean; kind: number; role: number; values: number[] }[];
  fragment: boolean;
};

const mergeDraw = fc.record({
  keys: fc.array(
    fc.record({
      name: fc.nat(names.length - 1),
      array: fc.boolean(),
      kind: fc.nat(mergeKinds.length - 1),
      role: fc.nat(roles.length - 1),
      // Admit the large fixed regression for replay and shrinking. Ordinary draws stay small.
      values: fc.array(fc.nat(3), { minLength: 1, maxLength: 200_000, size: "small" }),
    }),
    // A destination without search keys has nothing to add: the handle never merges for one.
    { minLength: 1, maxLength: 6 },
  ),
  fragment: fc.boolean(),
});

function resolveMerge(draw: MergeDraw): MergePlan {
  const keys: MergeKey[] = [];

  for (const key of draw.keys) {
    const name = names[key.name];

    if (keys.some((k) => k.name === name)) {
      continue;
    }

    const kind = mergeKinds[key.kind];
    const pool = callerPools[kind];
    const values = key.values.map((n) => pool[n % pool.length]);

    keys.push({
      name,
      array: key.array,
      kind,
      role: roles[key.role],
      values: key.array ? values : values.slice(0, 1),
    });
  }

  return { keys, fragment: draw.fragment };
}

type MergeSpec = {
  name: string;
  array?: boolean;
  kind?: MergeKind;
  role: Role;
  values: number[];
};

/** The draw that resolves to these keys, for a constructed history. */
function mergeHistoryOf(keys: MergeSpec[], fragment: boolean): MergeDraw {
  return {
    keys: keys.map((key) => ({
      name: names.indexOf(key.name),
      array: key.array ?? false,
      kind: mergeKinds.indexOf(key.kind ?? "text"),
      role: roles.indexOf(key.role),
      values: key.values,
    })),
    fragment,
  };
}

// ---------------------------------------------------------------- model

interface MergeExpected {
  readonly url: string;
  /** withSearch's stringifier calls, in call order: each added value once, by its key's codec. */
  readonly stringified: Stringified[];
}

function textOf(kind: MergeKind, value: unknown): string {
  const result = stringified(kind, value);

  if (!("text" in result)) {
    throw new Error(`a legal plan's ${kind} value has no text: ${String(value)}`);
  }

  return result.text;
}

function mergeModel(plan: MergePlan): MergeExpected {
  const written = plan.keys.filter((key) => key.role !== "neither");
  // The default comparison orders strings by UTF-16 code units, as SPEC §5 orders keys.
  const ordered = written.map((key) => key.name).sort();
  const pairs = ordered.flatMap((name) => {
    const key = written.find((k) => k.name === name)!;

    return key.values.map((value) => `${spell(key.name)}=${spell(textOf(key.kind, value))}`);
  });
  const query = pairs.length > 0 ? `?${pairs.join("&")}` : "";

  return {
    url: `/h${query}${plan.fragment ? "#f" : ""}`,
    // In the order the pairs are written, as createUrl calls its stringifiers: keys by code
    // units, whatever order the destination declares them in, each key's values in order.
    stringified: ordered
      .map((name) => plan.keys.find((key) => key.name === name)!)
      .filter((key) => key.role === "addition")
      .flatMap((key) =>
        key.values.map((value): Stringified => [`H.search.${key.name}`, key.kind, value]),
      ),
  };
}

// ---------------------------------------------------------------- driver

interface MergeObservation {
  readonly caller: string;
  readonly merged: string | { threw: "RangeError" };
  readonly stringified: Stringified[];
  /** createUrl of both records together: the second formulation. */
  readonly union: string;
}

let declared = 0;

function mergeDriver(plan: MergePlan, observe: (checkpoint: string, value: unknown) => void) {
  const log: Stringified[] = [];
  const search = Object.fromEntries(
    plan.keys.map((key) => {
      const codec = codecOf(`H.search.${key.name}`, key.kind, log);

      return [key.name, key.array ? arrayParam(codec as never) : codec];
    }),
  );
  const destination = defineDestination(
    "h",
    { search, fragments: ["f"] } as never,
    `H-merge-${(declared += 1)}`,
  );
  const recordOf = (role: Role) =>
    Object.fromEntries(
      plan.keys
        .filter((key) => key.role === role)
        .map((key) => [key.name, key.array ? [...key.values] : key.values[0]]),
    );
  const fragment = plan.fragment ? { fragment: "f" } : {};
  const caller = createUrl(
    destination as never,
    { search: recordOf("caller"), ...fragment } as never,
  );

  log.length = 0;

  const additions = recordOf("addition");
  let merged: MergeObservation["merged"];

  try {
    merged = withSearch(destinationRecord(destination).url.search, caller, additions);
  } catch (error) {
    if (!(error instanceof RangeError)) {
      throw error;
    }

    merged = { threw: "RangeError" };
  }

  const calls = [...log];
  const union = createUrl(
    destination as never,
    { search: { ...recordOf("caller"), ...recordOf("addition") }, ...fragment } as never,
  );

  observe("merge", { caller, merged, stringified: calls, union } satisfies MergeObservation);
}

// ---------------------------------------------------------------- reach

function mergeReach(plan: MergePlan): string[] {
  const states = new Set<string>();
  const callers = plan.keys.filter((key) => key.role === "caller").map((key) => key.name);
  const additions = plan.keys.filter((key) => key.role === "addition").map((key) => key.name);

  if (additions.length === 0) {
    states.add(callers.length === 0 ? "no pairs at all" : "no additions");
  }

  if (callers.length === 0 && additions.length > 0) {
    states.add("additions to a URL without a query");
  }

  if (plan.keys.some((key) => key.role === "addition" && key.array && key.values.length > 1)) {
    states.add("array addition");
  }

  if (plan.keys.some((key) => key.role === "caller" && key.array && key.values.length > 1)) {
    states.add("array caller");
  }

  if (additions.some((a) => callers.some((c) => c < a) && callers.some((c) => a < c))) {
    states.add("an addition between caller keys");
  }

  if (
    [...callers, ...additions].includes("10") &&
    [...callers, ...additions].includes("9") &&
    additions.some((name) => name === "10" || name === "9")
  ) {
    states.add("integer-like keys");
  }

  if (additions.some((name) => spell(name) !== name)) {
    states.add("encoded addition key");
  }

  if (plan.fragment && additions.length > 0) {
    states.add("fragment kept");
  }

  if (additions.some((name, at) => additions.slice(at + 1).some((later) => later < name))) {
    states.add("additions stringified out of declaration order");
  }

  return [...states];
}

// ---------------------------------------------------------------- histories

const states = [
  "no additions",
  "no pairs at all",
  "additions to a URL without a query",
  "array addition",
  "array caller",
  "an addition between caller keys",
  "integer-like keys",
  "encoded addition key",
  "fragment kept",
  "additions stringified out of declaration order",
];

const constructed: ReadonlyArray<{ name: string; enters: string[]; draw: MergeDraw }> = [
  {
    name: "the module example: integer-like keys, an array and a fragment",
    enters: [
      "an addition between caller keys",
      "integer-like keys",
      "array addition",
      "encoded addition key",
      "fragment kept",
    ],
    draw: mergeHistoryOf(
      [
        { name: "10", kind: "number", role: "caller", values: [2] },
        { name: "workspace", role: "caller", values: [0] },
        { name: "9", kind: "number", role: "addition", values: [1] },
        { name: "a b", array: true, role: "addition", values: [1, 3] },
      ],
      true,
    ),
  },
  {
    name: "no additions to a URL with a query and an array",
    enters: ["no additions", "array caller"],
    draw: mergeHistoryOf(
      [
        { name: "tags", array: true, kind: "falsy", role: "caller", values: [0, 3, 0] },
        { name: "page", kind: "number", role: "neither", values: [0] },
      ],
      false,
    ),
  },
  {
    // workspace precedes page in the declaration, yet page is written first.
    name: "additions declared out of code unit order",
    enters: ["additions stringified out of declaration order"],
    draw: mergeHistoryOf(
      [
        { name: "workspace", role: "addition", values: [0] },
        { name: "page", kind: "number", role: "addition", values: [1] },
        { name: "10", kind: "number", role: "caller", values: [2] },
      ],
      false,
    ),
  },
  {
    name: "no pairs at all",
    enters: ["no pairs at all"],
    draw: mergeHistoryOf([{ name: "workspace", role: "neither", values: [0] }], true),
  },
  {
    name: "falsy additions to a URL without a query",
    enters: ["additions to a URL without a query", "fragment kept"],
    draw: mergeHistoryOf(
      [
        { name: "page", kind: "falsy", role: "addition", values: [1] },
        { name: "constructor", kind: "falsy", role: "addition", values: [2] },
        { name: "é", kind: "falsy", role: "addition", values: [3] },
      ],
      true,
    ),
  },
];

oracleProperty({
  id: "retention merge",
  law: {
    statement:
      "For every destination and every split of its keys into a URL's, additions and neither, withSearch of createUrl's URL returns the path, then ? and every pair of both in one order of keys by UTF-16 code units with each key's values in order when there is a pair, then the URL's fragment, each component spelled as its UTF-8 bytes with SPEC §5's escapes; it stringifies each added value once by its codec, in the order its pair is written, and none of the URL's; and createUrl of both records together writes the same URL.",
    authority,
    limits,
  },
  owns: ["_core/src/url.ts#withSearch"],
  histories: {
    arbitrary: mergeDraw,
    runs: 200,
    fixedSeeds: [1],
    states,
    measured: [],
    fixed: [
      ...constructed.map(({ name, draw }) => ({ name: `original: ${name}`, history: draw })),
      {
        name: "one caller array exceeds the function argument limit",
        history: mergeHistoryOf(
          [
            {
              name: "tags",
              role: "caller",
              array: true,
              values: Array.from({ length: 150_000 }, (_, i) => i % 2),
            },
            { name: "workspace", role: "addition", values: [0] },
          ],
          false,
        ),
      },
      {
        name: "distinct text codecs for integer-like keys",
        history: mergeHistoryOf(
          [
            { name: "9", role: "caller", values: [1] },
            { name: "10", role: "addition", values: [3] },
          ],
          false,
        ),
      },
    ],
    constructed: constructed.map(({ name, enters, draw }) => ({
      name,
      enters,
      build: (base: MergeDraw): MergeDraw => {
        // Keep the roles, ordering and multiplicities that establish the premise.
        // Vary values and include other generated declarations with compatible roles.
        const allowed = new Set(draw.keys.map((key) => key.role));
        const keys = draw.keys.map((key, index) => {
          const generated = base.keys[index % base.keys.length];
          const values = key.values.map((_, at) => generated.values[at % generated.values.length]);

          return { ...key, values };
        });

        for (const key of base.keys) {
          if (keys.length < 6 && !keys.some((other) => other.name === key.name)) {
            keys.push(allowed.has(key.role) ? key : { ...key, role: roles.indexOf("neither") });
          }
        }

        return { keys, fragment: enters.includes("fragment kept") || base.fragment };
      },
    })),
  },
  resolve: resolveMerge,
  model: mergeModel,
  reached: (plan: MergePlan) => mergeReach(plan),
  driver: mergeDriver,
  check: (_plan, trace: ReadonlyArray<Observation>, expected: MergeExpected) => {
    const observed = trace.find((o) => o.checkpoint === "merge")?.value as
      | MergeObservation
      | undefined;

    if (!observed) {
      return violation("merge", "withSearch was not observed", "retention merge");
    }

    if (typeof observed.merged !== "string") {
      return violation("merge", "withSearch failed to return the merged URL", "retention merge");
    }

    return (
      differs("merge", "retention merge", observed.merged, expected.url) ??
      differs("merge", "retention merge", observed.stringified, expected.stringified) ??
      differs("merge", "retention merge", observed.union, observed.merged) ??
      pass
    );
  },
  calibrations: [
    {
      name: "the merge fails instead of returning a URL",
      law: "retention merge",
      history: { fixed: "distinct text codecs for integer-like keys" },
      corrupt: (trace) =>
        trace.map((o) => ({
          ...o,
          value: { ...(o.value as object), merged: { threw: "RangeError" } },
        })),
    },
    {
      name: "another text codec writes the same text",
      law: "retention merge",
      history: { fixed: "distinct text codecs for integer-like keys" },
      corrupt: (trace) =>
        trace.map((o) => {
          const value = o.value as MergeObservation;
          const changed = value.stringified.map(([, kind, input]) => ["H.search.9", kind, input]);

          return { ...o, value: { ...value, stringified: changed } };
        }),
    },
    {
      name: "additions appended after the URL's pairs",
      law: "retention merge",
      history: {
        fixed: "original: the module example: integer-like keys, an array and a fragment",
      },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "merge"
            ? {
                ...o,
                value: {
                  ...(o.value as object),
                  merged: "/h?10=7&workspace=acme&9=50&a%20b=&a%20b=%2541#f",
                },
              }
            : o,
        ),
    },
    {
      name: "a bare ? when there are no pairs",
      law: "retention merge",
      history: { fixed: "original: no pairs at all" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "merge"
            ? { ...o, value: { ...(o.value as object), merged: "/h?#f" } }
            : o,
        ),
    },
    {
      name: "a URL's value stringified again",
      law: "retention merge",
      history: { constructed: "no additions to a URL with a query and an array" },
      corrupt: (trace) =>
        trace.map((o) => {
          const value = o.value as MergeObservation;

          return o.checkpoint === "merge"
            ? {
                ...o,
                value: {
                  ...value,
                  stringified: [...value.stringified, ["H.search.tags", "falsy", ""]],
                },
              }
            : o;
        }),
    },
    {
      name: "additions stringified in declaration order",
      law: "retention merge",
      history: { constructed: "additions declared out of code unit order" },
      corrupt: (trace) =>
        trace.map((o) => {
          const value = o.value as MergeObservation;

          return o.checkpoint === "merge"
            ? { ...o, value: { ...value, stringified: [...value.stringified].reverse() } }
            : o;
        }),
    },
    {
      name: "the second formulation disagrees",
      law: "retention merge",
      history: { constructed: "falsy additions to a URL without a query" },
      corrupt: (trace) =>
        trace.map((o) => {
          const value = o.value as MergeObservation;

          return o.checkpoint === "merge"
            ? { ...o, value: { ...value, union: `${value.union.split("#")[0]}#top` } }
            : o;
        }),
    },
  ],
});
