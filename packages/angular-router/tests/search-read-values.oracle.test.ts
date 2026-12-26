/**
 * This oracle owns which keys a route's search map holds and what each one reads, as every
 * generated adapter hands the map to an authored callback. It owns
 * `_generated/src/inputs.ts#parseSearch`, the built-in and wrapping codecs' `parse` in
 * `_core/src/codecs.ts`, and the fallback and list marks parsing reads there.
 *
 * ```ts
 * search: { plain: maybe, backup: withFallback(maybe, 20), empty: withFallback(maybe, undefined) }
 * // ?plain=none&backup=none → plain and backup own undefined: maybe.parse("none") returned it
 * // no query             → plain absent; backup 20; empty an own undefined
 * // ?backup=2&backup=3  → backup 20, parser never called; a list keeps 2, 2, 3 in URL order
 * // ?toString=bad        → toString absent: no own key, and a lookup gives undefined
 * ```
 *
 * Why does `withFallback(maybe, 20)` read undefined for `?backup=none`? Because the fallback
 * replaces a value only when there is none to read: a missing, repeated or invalid scalar. A codec
 * that returns undefined for a raw text has read that text successfully, so the key holds the
 * codec's answer as its own property. Reading `search.backup` can't tell an own undefined from an
 * absent key; `Object.keys`, `Object.hasOwn` and `in` can, and so can the next link.
 *
 * Three parts decide. The raw values: Angular's query map gives every value of a key in URL order,
 * and only a string is a raw value at all. The parse: a scalar parses only when it has exactly one
 * string; a list parses each string in order until one fails. The fallback: a fallback key reads
 * its fallback exactly as given when its scalar had nothing to parse or the parse threw.
 *
 * The law. Presence and value: for every effective search declaration and decoded query, after the
 * path values parse, each adapter's map holds exactly the declared keys the §4 table gives a
 * value, each as an enumerable own property (what `Object.keys` lists), ignoring undeclared query keys and reading inherited keys like the declaration's own: a
 * plain key needs one string whose parse succeeds, undefined included; a fallback key is always an
 * own key, its successful parse's value or its fallback unchanged; a list key is always an own key,
 * every value in URL order with duplicates, or `[]` when it is missing or any value isn't a string
 * or fails to parse. The marking wrappers read as the codec they wrap, and a built-in codec reads
 * as SPEC §4's table says. No ordinary invalid input throws. A broken law shows as a key the
 * caller expected missing, present or hidden from `Object.keys`, a fallback where a value was given, or a list cut short.
 * (SPEC §4 "Search params" table and codec table, §7 "Input ownership and errors"; decision by
 * Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: the approved search-reading laws and
 * the clarification that a fallback key is always own, its value from a successful parse or its
 * fallback unchanged.)
 *
 * How the oracle knows: a scripted codec does what its raw text names (a fresh object, undefined,
 * null, negative zero, a throw), and a built-in codec's answer comes from a table of examples
 * written from §4, aliases and signed zero included; the model reads the plan only and never calls
 * a codec. The driver declares a parent destination and a child below it, sometimes with a native
 * record between their records or an extension factory's copy, and reads through the generated
 * adapters: authored `canMatch`, `canActivate`, resolver and title callbacks, the parent's
 * `canActivateChild` and the route's seeded view (the map a page handle reads), on Angular's parser over a URL or on `convertToParamMap` holding raw values
 * that aren't strings. It records, for each declared key, whether the map owns it and what a lookup
 * by its name gives, the map's own keys, and apart from them the keys `Object.keys` gives, so a key
 * kept own but hidden from enumeration, a spread and `JSON.stringify` still shows; a JSON dump
 * would lose the own undefined. A search value that isn't an object is judged as one.
 *
 * Limits: the map's prototype isn't prescribed; a missing key named for an `Object.prototype`
 * member is checked by lookup and ownership. Freezing, identity and sharing are the identity
 * oracle's, thenables and parse order the errors oracle's. Raw text with lone surrogates is the
 * stored-text work's. Up to four keys over two declarations, three raw values each.
 */
import { differs, oracleProperty, pass, violation, type Observation } from "@tanstack/oracles";
import { angularDevMode, judged, restoreAngularDevMode } from "./native-oracle.js";
import {
  construct,
  drive,
  expectTrace,
  historyArbitrary,
  keyOf,
  observed,
  shownKeys,
  texts,
  valueOnly,
  type EntryView,
  type ExpectedRead,
  type History,
  type MapView,
  type ReadView,
} from "./search-read-oracle.js";

restoreAngularDevMode();

const law = "presence and value";

// Law 1's domain: the path values parse and no codec returns a thenable (the errors oracle's).
const arbitrary = historyArbitrary({
  thenables: false,
  pathFailures: false,
  reads: 3,
  snapshots: false,
});

const prototypeNames = new Set([
  "toString",
  "constructor",
  "hasOwnProperty",
  "valueOf",
  "isPrototypeOf",
]);
const aliases = new Set(["-0", " 42 ", "\t7\n", "1e3", "0x10", "0b11", "0o7", "+5", ".5"]);

/** The states this law depends on, each from the model's readings of the plan. */
function reached(plan: History): string[] {
  const states = new Set<string>();

  for (const { read, key, reading } of shownKeys(plan)) {
    const one = key.raws.length === 1 ? key.raws[0] : undefined;
    const text = one !== undefined && "text" in one ? one.text : undefined;

    if (key.shape === "plain" && reading.present && reading.value === "undefined") {
      states.add("a plain key's parse returns undefined");
    }

    if (key.shape === "fallback" && text?.startsWith("u") && key.codec === "scripted") {
      states.add("a fallback key's parse returns undefined");
    }

    if (key.shape === "fallback" && key.fallback === "undefined" && key.raws.length === 0) {
      states.add("an undefined fallback for a missing key");
    }

    if (key.shape === "fallback" && key.raws.length === 0 && key.fallback !== "undefined") {
      states.add(
        `${key.fallback === "object" ? "an" : "a"} ${key.fallback} fallback for a missing key`,
      );
    }

    if (key.shape === "plain" && key.raws.length === 0 && prototypeNames.has(key.name)) {
      states.add("a missing plain key named for an Object.prototype member");
    }

    if (key.shape !== "array" && key.raws.length >= 2) {
      states.add("a repeated scalar");
    }

    if (key.shape !== "array" && key.codec === "scripted" && text?.startsWith("x")) {
      states.add("a scalar whose parse throws undefined");
    }

    if (key.shape !== "array" && one !== undefined && !("text" in one)) {
      states.add("a scalar value that isn't a string");
    }

    const listed = key.raws.flatMap((raw) => ("text" in raw ? [raw.text] : []));
    const isList =
      key.shape === "array" && typeof reading.value !== "string" && "list" in reading.value;

    if (isList && reading.value.list.length >= 2 && new Set(listed).size < listed.length) {
      states.add("a list keeps duplicates in URL order");
    }

    if (isList && reading.value.list.length === 0 && reading.calls.length >= 2) {
      states.add("a list emptied by an invalid value after a valid one");
    }

    if (key.shape === "array" && key.raws.some((raw) => !("text" in raw))) {
      states.add("a list holding a value that isn't a string");
    }

    if (key.owner === "parent" && read.declaration === "child") {
      states.add("an inherited key read by the child");
    }

    if (key.owner === "parent" && read.declaration === "parent") {
      states.add("the parent's own keys read by its child guard");
    }

    if (key.shape === "fallback" && key.marks !== "none" && key.raws.length === 0) {
      states.add("a marked fallback key reads its fallback");
    }

    if (isList && key.marks !== "none" && reading.value.list.length > 0) {
      states.add("a marked list key reads its values");
    }

    if (key.codec === "number" && text !== undefined && aliases.has(text)) {
      states.add("a built-in number alias or signed zero");
    }

    if (
      key.codec !== "scripted" &&
      key.shape !== "array" &&
      text !== undefined &&
      reading.calls.length === 1 &&
      !reading.present
    ) {
      states.add("a built-in codec refuses a value");
    }
  }

  if (plan.noise.length > 0 && shownKeys(plan).length > 0) {
    states.add("undeclared query keys");
  }

  if (new Set(plan.noise).size < plan.noise.length && shownKeys(plan).length > 0) {
    states.add("a repeated undeclared query key");
  }

  states.add(plan.query === "url" ? "a URL Angular parses" : "a query map handed over directly");

  if (plan.wrapper) {
    states.add("a native record between the declarations");
  }

  if (plan.extension) {
    states.add("an extension factory's copy");
  }

  return [...states];
}

/** A read view as this law compares it: key presence and values, no labels or freezing. */
function presence(view: unknown): unknown {
  const read = view as ReadView | undefined;

  if (read === undefined || !("search" in read)) {
    return read;
  }

  const map: MapView = read.search;
  const entries: Record<string, unknown> = {};

  for (const [name, entry] of Object.entries(map.entries) as [string, EntryView][]) {
    entries[name] = { own: entry.own, value: valueOnly(entry.value) };
  }

  return { search: { ownKeys: map.ownKeys, keys: map.keys, entries } };
}

/**
 * Compares, read by read, what each authored callback's map holds; the generated matching guard
 * must let the path through without throwing. Labels and freezing belong to the identity law.
 */
function check(plan: History, trace: ReadonlyArray<Observation>, expected: ExpectedRead[]) {
  const completed = observed(trace, "completed");

  if (completed !== true) {
    return violation("completed", `the history didn't complete: ${String(completed)}`, law);
  }

  for (const [index, read] of expected.entries()) {
    const checkpoint = `read ${index}`;
    const verdict = differs(
      checkpoint,
      law,
      presence(observed(trace, checkpoint)),
      presence(read.view),
      `${plan.reads[index]!.reader} read other keys or values`,
    );

    if (verdict) {
      return verdict;
    }
  }

  return pass;
}

oracleProperty({
  id: "search reading presence and value",
  law: {
    statement:
      "For every effective search declaration and decoded query, after the path values parse, each generated adapter's search map holds exactly the declared keys the §4 table gives a value, each as an enumerable own property, ignoring undeclared query keys and reading inherited keys like its own: a plain key needs exactly one string whose parse succeeds, undefined included; a fallback key is always own, holding its successful parse's value or its fallback unchanged; a list key is always own, holding every value in URL order with duplicates, or [] when it is missing or any value isn't a string or fails to parse. Marking wrappers read as the codec they wrap; built-in codecs read as §4's codec table says; no ordinary invalid input throws.",
    authority:
      'SPEC §4 "Search params" table and the codec table, §7 "Input ownership and errors"; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: the approved search-reading laws, and the §4 clarification that a fallback key is always an own property whose value comes from a successful parse or is the fallback unchanged.',
    limits:
      "The map's prototype isn't prescribed: a missing key named for an Object.prototype member is checked by ownership and lookup. Freezing, identity and sharing are the identity law's; thenables, parse calls and path failures the errors law's. Raw text with lone surrogates isn't drawn. Up to four keys over a parent and a child declaration, three raw values each, three reads of one snapshot; built-in codecs answer only for the listed example texts.",
  },
  owns: [
    "_generated/src/inputs.ts#parseSearch",
    "_core/src/codecs.ts#parse",
    "_core/src/codecs.ts#codecFallback",
    "_core/src/codecs.ts#isArrayCodec",
  ],
  histories: {
    arbitrary,
    runs: 100,
    fixedSeeds: [1],
    states: [
      "a plain key's parse returns undefined",
      "a fallback key's parse returns undefined",
      "an undefined fallback for a missing key",
      "a null fallback for a missing key",
      "a negative zero fallback for a missing key",
      "an object fallback for a missing key",
      "a missing plain key named for an Object.prototype member",
      "a repeated scalar",
      "a scalar whose parse throws undefined",
      "a scalar value that isn't a string",
      "a list keeps duplicates in URL order",
      "a list emptied by an invalid value after a valid one",
      "a list holding a value that isn't a string",
      "an inherited key read by the child",
      "the parent's own keys read by its child guard",
      "a marked fallback key reads its fallback",
      "a marked list key reads its values",
      "a built-in number alias or signed zero",
      "a built-in codec refuses a value",
      "undeclared query keys",
      "a repeated undeclared query key",
    ],
    measured: [
      "a URL Angular parses",
      "a query map handed over directly",
      "a native record between the declarations",
      "an extension factory's copy",
    ],
    constructed: [
      {
        name: "a plain key whose parse returns undefined, beside its absent neighbour",
        enters: [
          "a plain key's parse returns undefined",
          "a missing plain key named for an Object.prototype member",
        ],
        build: (h: History): History =>
          construct(
            h,
            [keyOf("q", { raws: texts("u1") }), keyOf("toString", {})],
            [{ reader: "activate guard", snapshot: 0 }],
          ),
      },
      {
        name: "a fallback key whose parse returns undefined",
        enters: ["a fallback key's parse returns undefined"],
        build: (h: History): History =>
          construct(
            h,
            [keyOf("page", { shape: "fallback", fallback: "object", raws: texts("u1") })],
            [{ reader: "resolver", snapshot: 0 }],
          ),
      },
      {
        name: "fallbacks read for missing keys: undefined, null, negative zero and an object",
        enters: [
          "an undefined fallback for a missing key",
          "a null fallback for a missing key",
          "a negative zero fallback for a missing key",
          "an object fallback for a missing key",
        ],
        build: (h: History): History =>
          construct(
            h,
            [
              keyOf("q", { shape: "fallback", fallback: "undefined" }),
              keyOf("page", { shape: "fallback", fallback: "null", codec: "number" }),
              keyOf("1", { shape: "fallback", fallback: "negative zero", codec: "boolean" }),
              keyOf("valueOf", { shape: "fallback", fallback: "object", codec: "string" }),
            ],
            [{ reader: "title", snapshot: 0 }],
          ),
      },
      {
        name: "a repeated scalar beside one whose parse throws undefined",
        enters: ["a repeated scalar", "a scalar whose parse throws undefined"],
        build: (h: History): History =>
          construct(
            h,
            [
              keyOf("constructor", {
                shape: "fallback",
                fallback: "object",
                raws: texts("v1", "v2"),
              }),
              keyOf("q", { raws: texts("x1") }),
            ],
            [{ reader: "match callback", snapshot: 0 }],
          ),
      },
      {
        name: "scalar and list values that aren't strings",
        enters: [
          "a scalar value that isn't a string",
          "a list holding a value that isn't a string",
        ],
        build: (h: History): History =>
          construct(
            h,
            [
              keyOf("page", {
                shape: "fallback",
                fallback: "null",
                raws: [{ nonString: "number" }],
              }),
              keyOf("a.b", { shape: "array", raws: [{ text: "v1" }, { nonString: "object" }] }),
            ],
            [{ reader: "second activate guard", snapshot: 0 }],
            { query: "map" },
          ),
      },
      {
        name: "a list keeps duplicates and another is emptied by an invalid value",
        enters: [
          "a list keeps duplicates in URL order",
          "a list emptied by an invalid value after a valid one",
        ],
        build: (h: History): History =>
          construct(
            h,
            [
              keyOf("hasOwnProperty", { shape: "array", raws: texts("v1", "u1", "v1") }),
              keyOf("07", { shape: "array", codec: "number", raws: texts("0x10", "4cats") }),
            ],
            [{ reader: "second match callback", snapshot: 0 }],
          ),
      },
      {
        name: "an inherited key read by the child and by the parent's child guard",
        enters: [
          "an inherited key read by the child",
          "the parent's own keys read by its child guard",
        ],
        build: (h: History): History =>
          construct(
            h,
            [
              keyOf("isPrototypeOf", {
                owner: "parent",
                shape: "fallback",
                fallback: "undefined",
                raws: texts("z1"),
              }),
            ],
            [
              { reader: "activate guard", snapshot: 0 },
              { reader: "parent's child guard", snapshot: 0 },
            ],
          ),
      },
      {
        name: "marked fallback and list keys",
        enters: ["a marked fallback key reads its fallback", "a marked list key reads its values"],
        build: (h: History): History =>
          construct(
            h,
            [
              keyOf("q", {
                shape: "fallback",
                fallback: "object",
                marks: "retained around remembered",
              }),
              keyOf("page", {
                shape: "array",
                marks: "remembered around retained",
                raws: texts("h1", "n1"),
              }),
            ],
            [{ reader: "resolver", snapshot: 0 }],
          ),
      },
      {
        name: "built-in aliases and refusals beside undeclared keys",
        enters: [
          "a built-in number alias or signed zero",
          "a built-in codec refuses a value",
          "undeclared query keys",
          "a repeated undeclared query key",
        ],
        build: (h: History): History =>
          construct(
            h,
            [
              keyOf("page", { codec: "number", raws: texts("-0") }),
              keyOf("1", { codec: "boolean", raws: texts("TRUE") }),
              keyOf("07", { codec: "number", shape: "array", raws: texts("0x10", "1e3", "\t7\n") }),
            ],
            [{ reader: "activate guard", snapshot: 0 }],
            { noise: ["zz", "toLocaleString", "zz"] },
          ),
      },
    ],
    fixed: lifecycleRows(),
  },
  model: (plan: History) => expectTrace(plan),
  reached: (plan: History) => reached(plan),
  driver: judged(drive, [angularDevMode]),
  check,
  calibrations: [
    {
      name: "a successful undefined read as a failed parse",
      law,
      history: { constructed: "a fallback key whose parse returns undefined" },
      corrupt: (trace) =>
        replaceEntry(trace, "page", (entry) => ({
          ...entry,
          value: { ref: "fallback:page", frozen: false },
        })),
    },
    {
      name: "an undefined fallback dropped",
      law,
      history: {
        constructed:
          "fallbacks read for missing keys: undefined, null, negative zero and an object",
      },
      corrupt: (trace) =>
        replaceEntry(trace, "q", () => ({ own: false, value: "undefined" }), "dropped"),
    },
    {
      name: "an absent prototype-named key reading Object.prototype",
      law,
      history: {
        constructed: "a plain key whose parse returns undefined, beside its absent neighbour",
      },
      corrupt: (trace) =>
        replaceEntry(trace, "toString", () => ({ own: false, value: "function" })),
    },
    {
      name: "a list's duplicates removed",
      law,
      history: {
        constructed: "a list keeps duplicates and another is emptied by an invalid value",
      },
      corrupt: (trace) =>
        replaceEntry(trace, "hasOwnProperty", (entry) => {
          const value = entry.value as { list: unknown[]; frozen: boolean };

          return { ...entry, value: { ...value, list: value.list.slice(0, 2) } } as EntryView;
        }),
    },
    {
      name: "a successful undefined kept own but hidden from Object.keys",
      law,
      history: {
        constructed: "a plain key whose parse returns undefined, beside its absent neighbour",
      },
      corrupt: (trace) => replaceEntry(trace, "q", (entry) => entry, "hidden"),
    },
    {
      name: "a search value that isn't an object",
      law,
      history: { constructed: "a fallback key whose parse returns undefined" },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === "read 0"
            ? { ...observation, value: { notMap: "undefined" } }
            : observation,
        ),
    },
  ],
});

/**
 * A trace whose first map read changes one key's entry, and if asked drops the key from the map
 * (`dropped`: neither own nor enumerable) or only from `Object.keys` (`hidden`: still own).
 */
function replaceEntry(
  trace: ReadonlyArray<Observation>,
  name: string,
  change: (entry: EntryView) => EntryView,
  drop: "kept" | "dropped" | "hidden" = "kept",
): ReadonlyArray<Observation> {
  let done = false;

  return trace.map((observation) => {
    const view = observation.value as ReadView;

    if (done || !observation.checkpoint.startsWith("read ") || !("search" in view)) {
      return observation;
    }

    done = true;

    const ownKeys =
      drop === "dropped" ? view.search.ownKeys.filter((key) => key !== name) : view.search.ownKeys;
    const keys =
      drop === "kept" ? view.search.keys : view.search.keys.filter((key) => key !== name);
    const entries = { ...view.search.entries, [name]: change(view.search.entries[name]!) };

    return { ...observation, value: { search: { ...view.search, ownKeys, keys, entries } } };
  });
}

/**
 * The lifecycle suite's search recovery rows, kept as regressions in this grammar's words: an
 * enum key for its sort (`Open` and `toString` valid, `open` not), a number key with a null
 * fallback for its page, an enum list for its tags (`Open`, `toString` and `""` valid,
 * `constructor` and `open` not). The model gives their answers.
 */
function lifecycleRows(): { name: string; history: History }[] {
  const rows: [string, string[], string[], string[], string[]][] = [
    ["invalid sort and page", ["open"], ["4cats"], [], []],
    ["repeated sort and page", ["Open", "toString"], ["+5", "0x10"], [], []],
    ["nothing", [], [], [], []],
    ["valid sort and page", ["toString"], ["0b11"], [], []],
    ["a list beside a repeated scalar", ["Open", "toString"], [], ["Open", "toString"], []],
    ["a one-value list", [], [], [""], []],
    ["a list with duplicates", [], [], ["toString", "toString", "Open"], []],
    ["a list with an invalid value", [], [], ["Open", "constructor"], []],
    ["a list whose only value is invalid", [], [], ["open"], []],
    ["a list, a page and a repeated undeclared key", [], ["0o7"], ["", "Open"], ["zz", "zz"]],
  ];

  return rows.map(([name, sort, page, tags, noise]) => ({
    name: `lifecycle search recovery: ${name}`,
    history: {
      keys: [
        keyOf("q", { codec: "enum", raws: texts(...sort) }),
        keyOf("page", {
          codec: "number",
          shape: "fallback",
          fallback: "null",
          raws: texts(...page),
        }),
        keyOf("valueOf", { codec: "enum", shape: "array", raws: texts(...tags) }),
      ],
      query: "url",
      order: "grouped",
      noise,
      path: "v1",
      wrapper: false,
      extension: false,
      phaseObject: "separate",
      reads: [
        { reader: "resolver", snapshot: 0 },
        { reader: "activate guard", snapshot: 0 },
      ],
    },
  }));
}
