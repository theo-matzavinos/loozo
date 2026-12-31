/**
 * This oracle owns a declaration's URL facts at runtime: which facts records it admits at all,
 * and three rules in detail, the first two the rules the
 * outlet names and search names decisions give the types too (`tests/compiler.mjs` judges
 * those): which `outlet` a declaration accepts and where it puts the route, which local search
 * keys a declaration below an ancestor that already reads some may add, and which remembered
 * search ids its effective search map may hold.
 *
 * ```ts
 * defineRoute("item", { outlet: "chat" })                  // createUrl → "/(chat:item)"
 * defineRoute("item", { parent: p, outlet: "Chat_2-x" })   // createUrl → "/p/(Chat_2-x:item)"
 * defineRoute("item", { outlet: "primary" })               // TypeError: Angular's own outlet
 * defineRoute("item", { outlet: "bad.name" })              // TypeError: not an outlet name
 * defineRoute("item", { outlet: undefined })               // TypeError: a present outlet names one
 * defineRoute("item", { parent: inSide, outlet: "chat" })  // TypeError: outlets don't nest
 * defineRoute("c", { parent: owner, search: { "0": stringParam } }) // TypeError when owner reads 0
 * defineRoute("c", { parent: owner, search: { "00": stringParam } }) // accepted: another key
 * defineRoute("c", { parent: owner, search: { z: remembered(stringParam, "alpha") } })
 *   // TypeError naming "alpha", z and owner's key, inherited from owner's path, when owner
 *   // already remembers a key under "alpha"
 * ```
 *
 * The laws. Admitted URL facts (SPEC §2 "Route declarations", "Parent composition" and "Named
 * outlets"; §3 for the path grammar): a declaration is accepted exactly when its facts are a
 * plain or prototype-free record with no key but parent, params, search, fragments and outlet;
 * its parent isn't a catchall; a named outlet's rules hold and a route in a branch declares no
 * search or fragments; a static path declares no params, and a path with placeholders declares
 * an own record holding a valid path codec for each placeholder and nothing else (not a
 * fallback, array, retained or remembered codec), none an ancestor's; its search is a record of
 * codecs, no key `""`, `"__proto__"`, an ancestor's key or an ancestor's remembered id; and its
 * fragments are a list of strings. An accepted route keeps exactly those local params, search
 * keys and fragments, and `createUrl` puts its path below its parent's.
 *
 * Declared outlets (SPEC §2 "Named outlets"; outlet names decision by Theophilos
 * Matzavinos, GitHub theo-matzavinos, 2026-12-17): for every `outlet` value, path and parent, a
 * declaration that names an outlet is accepted exactly when the value is a string of an ASCII
 * letter followed by ASCII letters, digits, `-` or `_`, other than `primary`, the parent isn't in
 * a named outlet and the path isn't empty; `createUrl` then puts the route's path in that outlet,
 * below the parent's path, as Angular's grammar spells it (`/(chat:item)`, `/p/(chat:item)`). A
 * present `outlet` names one, so an explicit `undefined` is refused like any other non-string. A
 * declaration without one stays where its parent is: the primary outlet, or the parent's branch.
 *
 * Inherited search keys (SPEC §2 "Parent composition"; search names decision by Theophilos
 * Matzavinos, 2026-12-17): for every chain of up to three declarations, a declaration is
 * accepted exactly when none of its local search keys is a key an ancestor declares, compared
 * as the property name the URL spells (`0` and `"0"` are one key; `"00"`, `"-0"` and `"1.0"`
 * are others, and so are `"Q"`, `" q"` and a decomposed `"é"` beside `q` and a composed one);
 * `createUrl` then writes every key of the chain, its value read back under that key.
 *
 * Remembered search ids (SPEC §2 "Parent composition" and §4; stored-text decision: duplicate-id
 * admission stays with declarations): for every chain of up to three declarations or
 * destinations, each is accepted exactly when no two keys of its effective search map, its own
 * and its ancestors', are remembered under one id; a refusal is a TypeError naming the id, both
 * keys and, when the earlier key is inherited, the effective path of the ancestor that declares
 * it.
 *
 * How the oracle knows: the models read the drawn facts alone. The outlet model checks the name
 * character by character, never with production's pattern, and builds the URL from the path
 * and parent; the search model is set arithmetic over the keys as strings. The drivers declare
 * the routes through the public `defineRoute` and read the URL `createUrl` builds; the search
 * driver reads it back with WHATWG `URLSearchParams`. The remembered-id model walks the levels
 * with a map from id to its first key; its check reads the refusal's message for the names the
 * contract promises: the id and both keys as whole words, and the owner's path as the only path
 * it attributes. A path right after "below" is context (where the child is composed), so a
 * message may also say that; any other path is read as the owner, so naming the parent's path
 * as the owner's, or no owner, is caught. The rest of the wording is free.
 *
 * Limits: outlet values are a pool of named spellings, short random strings (ASCII, and any
 * code point but a lone surrogate), five non-strings (`undefined` among them) and a sweep of
 * every ASCII character and six non-ASCII letters and digits (the Kelvin sign and long s, which
 * case-insensitive Unicode matching folds into ASCII, among them) first, after a letter and
 * after two; paths are `item`, `a/b` and the empty path; parents are none, a primary route and a
 * route in a named outlet. Search keys come from a pool of fourteen spellings over at most three
 * levels; which declaration throws is judged, not its message. Remembered ids come
 * from three names over two keys per level, each level's keys its own, so no inherited key is
 * declared again; the middle level may be pathless.
 */
import { differs, oracleProperty, pass, type Observation } from "@tanstack/oracles";
import fc from "fast-check";
import {
  arrayParam,
  createUrl,
  defineDestination,
  defineRoute,
  remembered,
  retained,
  routeMetadata,
  stringParam,
  withFallback,
} from "../_core/src/index.js";

function at(trace: ReadonlyArray<Observation>, checkpoint: string): unknown {
  return trace.find((o) => o.checkpoint === checkpoint)?.value;
}

/** An error production threw where the law owes a result, kept as data for the check. */
function thrown(error: unknown): { readonly name: string; readonly message: string } {
  return error instanceof Error
    ? { name: error.constructor.name, message: error.message }
    : { name: typeof error, message: String(error) };
}

type Factory = (path: string, facts: object) => object;
const declare = defineRoute as unknown as Factory;
const urlOf = (route: object, values: object): string =>
  (createUrl as unknown as (route: object, values: object) => string)(route, values);

// ---------------------------------------------------------------------------------------------
// Declared outlets.

// Spellings either side of each rule: case, the reserved name, each character class, and the
// characters Angular's outlet syntax would misread (`(`, `:`, `/`).
const namedSpellings = [
  "chat",
  "Chat_2-x",
  "Primary",
  "PRIMARY",
  "a",
  "Z9",
  "b-",
  "c_",
  "x".repeat(64),
  "primary",
  "",
  "1chat",
  "bad.name",
  "-x",
  "_x",
  "ch at",
  "chat!",
  "é",
  "chat/",
  "(chat)",
  "chat:x",
  "chat\n",
] as const;
// `undefined` included: a present outlet names one, and a declaration doesn't read an explicit
// undefined as leaving it out.
const nonStrings = ["undefined", "a number", "null", "a list", "a record"] as const;
type NonString = (typeof nonStrings)[number];
const outletDraw = fc.record({
  // The `outlet` fact: left out, a string, or a value of another type.
  outlet: fc.oneof(
    { weight: 2, arbitrary: fc.record({ kind: fc.constant("omitted" as const) }) },
    {
      weight: 6,
      arbitrary: fc.record({
        kind: fc.constant("string" as const),
        name: fc.constantFrom<string>(...namedSpellings),
      }),
    },
    {
      weight: 2,
      arbitrary: fc.record({
        kind: fc.constant("string" as const),
        name: fc.string({ unit: "binary-ascii", maxLength: 6 }),
      }),
    },
    {
      weight: 1,
      arbitrary: fc.record({
        kind: fc.constant("string" as const),
        name: fc.string({ unit: "binary", maxLength: 6 }),
      }),
    },
    {
      weight: 1,
      arbitrary: fc.record({
        kind: fc.constant("other" as const),
        type: fc.constantFrom(...nonStrings),
      }),
    },
    // Every ASCII character and the non-ASCII samples, first and later: one declaration each.
    { weight: 1, arbitrary: fc.record({ kind: fc.constant("sweep" as const) }) },
  ),
  path: fc.constantFrom("item", "a/b", ""),
  parent: fc.constantFrom("none", "primary", "named"),
});
type OutletHistory = typeof outletDraw extends fc.Arbitrary<infer H> ? H : never;
type Declared = { readonly url: string } | { readonly error: "TypeError" | "other" };
type OneOutlet = Exclude<OutletHistory["outlet"], { kind: "sweep" }>;

// The sweep's names: each character first, after one letter and after two. Beside ASCII, letters
// and digits outside it: an accented letter, the Kelvin sign and the long s (which a
// case-insensitive Unicode match folds to k and s), an Arabic-Indic digit, a fullwidth letter and
// a superscript digit. Then names that hold the reserved one or repeat a separator, all valid.
const ascii = Array.from({ length: 128 }, (_, code) => String.fromCharCode(code));
const swept = [...ascii, "é", "\u212A", "\u017F", "\u0661", "\uFF21", "\u00B2"];
const sweepNames = [
  ...swept.flatMap((c) => [`${c}a`, `a${c}`, `ab${c}`]),
  "primaryPanel",
  "myprimary",
  "Xprimary",
  "primary-",
  "primary_x",
  "a--b",
  "a__b",
  "a-_-b",
];

const asciiLetter = (c: string): boolean => (c >= "a" && c <= "z") || (c >= "A" && c <= "Z");
const asciiDigit = (c: string): boolean => c >= "0" && c <= "9";

/** The outlet grammar, read one character at a time. */
function outletName(name: string): boolean {
  if (name === "primary" || name.length === 0 || !asciiLetter(name[0])) {
    return false;
  }

  for (const c of name.slice(1)) {
    if (!asciiLetter(c) && !asciiDigit(c) && c !== "-" && c !== "_") {
      return false;
    }
  }

  return true;
}

// The parents the driver declares: `p` in the primary outlet, and `s` in the outlet `side`.
function outletModel(plan: OutletHistory): Declared | (readonly [string, Declared])[] {
  if (plan.outlet.kind === "sweep") {
    return sweepNames.map((name) => [name, oneOutlet({ ...plan, outlet: named(name) })] as const);
  }

  return oneOutlet({ ...plan, outlet: plan.outlet });
}

function oneOutlet(plan: Omit<OutletHistory, "outlet"> & { readonly outlet: OneOutlet }): Declared {
  const below = plan.path === "" ? "" : `/${plan.path}`;

  if (plan.outlet.kind === "omitted") {
    if (plan.parent === "named") {
      return { url: `/(side:s${below})` };
    }

    return { url: plan.parent === "primary" ? `/p${below}` : below || "/" };
  }

  if (plan.outlet.kind === "other" || !outletName(plan.outlet.name)) {
    return { error: "TypeError" };
  }

  // A named-outlet route needs a path of its own, and outlets don't nest.
  if (plan.parent === "named" || plan.path === "") {
    return { error: "TypeError" };
  }

  const branch = `(${plan.outlet.name}:${plan.path})`;

  return { url: plan.parent === "primary" ? `/p/${branch}` : `/${branch}` };
}

const otherValues: Record<NonString, unknown> = {
  undefined: undefined,
  "a number": 7,
  null: null,
  "a list": ["chat"],
  "a record": { name: "chat" },
};

function outletDriver(plan: OutletHistory, observe: (checkpoint: string, value: unknown) => void) {
  const parents = {
    none: undefined,
    primary: declare("p", {}),
    named: declare("s", { outlet: "side" }),
  };
  const facts: Record<string, unknown> = {};

  if (parents[plan.parent] !== undefined) {
    facts.parent = parents[plan.parent];
  }

  const declared = (outlet: OneOutlet): Declared => {
    const own = { ...facts };

    if (outlet.kind === "string") {
      own.outlet = outlet.name;
    } else if (outlet.kind === "other") {
      own.outlet = otherValues[outlet.type];
    }

    let route: object;

    try {
      route = declare(plan.path, own);
    } catch (error) {
      return { error: error instanceof TypeError ? "TypeError" : "other" };
    }

    return { url: urlOf(route, {}) };
  };

  observe(
    "declared",
    plan.outlet.kind === "sweep"
      ? sweepNames.map((name) => [name, declared(named(name))] as const)
      : declared(plan.outlet),
  );
}

function outletStates(plan: OutletHistory): string[] {
  const states = new Set<string>();

  if (plan.outlet.kind === "sweep") {
    return ["alphabet swept"];
  }

  const expected = oneOutlet({ ...plan, outlet: plan.outlet });

  if (plan.outlet.kind === "omitted") {
    states.add(plan.parent === "named" ? "child of a branch" : "outlet omitted");

    return [...states];
  }

  if (plan.outlet.kind === "other") {
    states.add(plan.outlet.type === "undefined" ? "explicitly undefined" : "not a string");
  } else if (!outletName(plan.outlet.name)) {
    states.add(plan.outlet.name === "primary" ? "primary refused" : "name refused");
  } else if ("url" in expected) {
    states.add(plan.parent === "primary" ? "outlet below a parent" : "top-level outlet");
  } else {
    states.add(plan.parent === "named" ? "outlet below a branch" : "outlet without a path");
  }

  return [...states];
}

const outletBase: OutletHistory = {
  outlet: { kind: "string", name: "chat" },
  path: "item",
  parent: "none",
};
const named = (name: string) => ({ kind: "string" as const, name });

oracleProperty({
  id: "declared outlets",
  law: {
    statement:
      "For every outlet value, path and parent, a declaration naming an outlet is accepted exactly when the value is a string of an ASCII letter followed by ASCII letters, digits, '-' or '_', other than primary, the parent isn't in a named outlet and the path isn't empty; createUrl then puts the path in that outlet below the parent's path, as Angular spells it. A present outlet names one: an explicit undefined is refused like any other non-string. Without one a route stays where its parent is.",
    authority:
      'SPEC §2 "Named outlets"; outlet names decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-17.',
    limits:
      "Values are a pool of spellings, random strings of up to six characters (ASCII, and any code point but a lone surrogate), five non-strings (undefined among them) and a sweep of every ASCII character and six non-ASCII letters and digits first, after a letter and after two, and of valid names that hold primary or repeat a separator; paths are item, a/b and empty; parents none, primary and named; only the error class is judged.",
  },
  owns: ["_core/src/route.ts#ownOutlet"],
  histories: {
    arbitrary: outletDraw,
    runs: 150,
    fixedSeeds: [1],
    states: [
      "outlet omitted",
      "child of a branch",
      "top-level outlet",
      "outlet below a parent",
      "primary refused",
      "name refused",
      "not a string",
      "outlet below a branch",
      "outlet without a path",
      "explicitly undefined",
      "alphabet swept",
    ],
    constructed: [
      {
        name: "a named outlet at the top",
        enters: ["top-level outlet"],
        build: (): OutletHistory => outletBase,
      },
      {
        name: "a named outlet below a primary parent",
        enters: ["outlet below a parent"],
        build: (): OutletHistory => ({
          ...outletBase,
          outlet: named("Chat_2-x"),
          parent: "primary",
        }),
      },
      {
        name: "no outlet, at the top and below a primary parent",
        enters: ["outlet omitted"],
        build: (h: OutletHistory): OutletHistory => ({
          ...outletBase,
          outlet: { kind: "omitted" },
          parent: h.path === "" ? "none" : "primary",
        }),
      },
      {
        name: "no outlet below a route in a named outlet",
        enters: ["child of a branch"],
        build: (): OutletHistory => ({
          ...outletBase,
          outlet: { kind: "omitted" },
          parent: "named",
        }),
      },
      {
        name: "Angular's own outlet name",
        enters: ["primary refused"],
        build: (): OutletHistory => ({ ...outletBase, outlet: named("primary") }),
      },
      {
        name: "a name with a character Angular's grammar misreads",
        enters: ["name refused"],
        build: (h: OutletHistory): OutletHistory => ({
          ...outletBase,
          outlet: named(
            (["bad.name", "chat:x", "(chat)", "1chat", ""] as const)[h.path.length % 5],
          ),
        }),
      },
      {
        name: "a number as the outlet",
        enters: ["not a string"],
        build: (): OutletHistory => ({
          ...outletBase,
          outlet: { kind: "other", type: "a number" },
        }),
      },
      {
        name: "an explicitly undefined outlet",
        enters: ["explicitly undefined"],
        build: (): OutletHistory => ({
          ...outletBase,
          outlet: { kind: "other", type: "undefined" },
        }),
      },
      {
        name: "every swept character first and later",
        enters: ["alphabet swept"],
        build: (h: OutletHistory): OutletHistory => ({
          ...outletBase,
          outlet: { kind: "sweep" },
          parent: h.parent === "named" ? "none" : h.parent,
        }),
      },
      {
        name: "an outlet below a route in another outlet",
        enters: ["outlet below a branch"],
        build: (): OutletHistory => ({ ...outletBase, parent: "named" }),
      },
      {
        name: "an outlet on an empty path",
        enters: ["outlet without a path"],
        build: (): OutletHistory => ({ ...outletBase, path: "" }),
      },
    ],
  },
  model: (plan) => outletModel(plan),
  reached: (plan) => outletStates(plan),
  driver: (plan, observe) => {
    try {
      outletDriver(plan, observe);
    } catch (error) {
      observe("threw", thrown(error));
    }
  },
  check: (_plan, trace, expected) =>
    differs("threw", "declared outlets", at(trace, "threw"), undefined, "production threw") ??
    differs("declared", "declared outlets", at(trace, "declared"), expected) ??
    pass,
  calibrations: [
    {
      name: "the outlet ignored",
      law: "declared outlets",
      history: { constructed: "a named outlet at the top" },
      corrupt: () => [{ checkpoint: "declared", value: { url: "/item" } }],
    },
    {
      name: "primary admitted",
      law: "declared outlets",
      history: { constructed: "Angular's own outlet name" },
      corrupt: () => [{ checkpoint: "declared", value: { url: "/(primary:item)" } }],
    },
    {
      name: "an explicit undefined read as no outlet",
      law: "declared outlets",
      history: { constructed: "an explicitly undefined outlet" },
      corrupt: () => [{ checkpoint: "declared", value: { url: "/item" } }],
    },
    {
      name: "one letter left out of the tail",
      law: "declared outlets",
      history: { constructed: "every swept character first and later" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "declared"
            ? {
                ...o,
                value: (o.value as [string, Declared][]).map(([name, declared]) =>
                  name === "aq" ? [name, { error: "TypeError" }] : [name, declared],
                ),
              }
            : o,
        ),
    },
    {
      name: "a non-ASCII letter admitted after two letters",
      law: "declared outlets",
      history: { constructed: "every swept character first and later" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "declared"
            ? {
                ...o,
                value: (o.value as [string, Declared][]).map(([name, declared]) =>
                  name === "abé" ? [name, { url: "/(abé:item)" }] : [name, declared],
                ),
              }
            : o,
        ),
    },
    {
      name: "a valid name holding primary refused",
      law: "declared outlets",
      history: { constructed: "every swept character first and later" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "declared"
            ? {
                ...o,
                value: (o.value as [string, Declared][]).map(([name, declared]) =>
                  name === "myprimary" ? [name, { error: "TypeError" }] : [name, declared],
                ),
              }
            : o,
        ),
    },
    {
      name: "a branch child put in the primary outlet",
      law: "declared outlets",
      history: { constructed: "no outlet below a route in a named outlet" },
      corrupt: () => [{ checkpoint: "declared", value: { url: "/s/item" } }],
    },
  ],
});

// ---------------------------------------------------------------------------------------------
// Inherited search keys.

// One key and its spellings as a number, a sign, a leading zero and a fraction, beside names, and
// a name in another case, with a space before or after, and composed (NFC) or decomposed (NFD).
const keyPool = [
  "0",
  "00",
  "-0",
  "01",
  "1",
  "1.0",
  "q",
  "Q",
  " q",
  "q ",
  "x",
  "constructor",
  "\u00E9",
  "e\u0301",
] as const;
const keysDraw = fc.uniqueArray(fc.constantFrom<string>(...keyPool), { maxLength: 3 });
const searchDraw = fc.record({
  // The owner, an optional middle declaration and the child, root first; each declares keys.
  owner: keysDraw,
  middle: fc.option(keysDraw, { nil: null }),
  child: keysDraw,
});
type SearchHistory = typeof searchDraw extends fc.Arbitrary<infer H> ? H : never;
type Level = "owner" | "middle" | "child";
type SearchOutcome =
  | { readonly refused: Level }
  | { readonly read: readonly (readonly [string, string])[] };

/** The levels in order, each with the keys it declares. */
function levelsOf(plan: SearchHistory): [Level, readonly string[]][] {
  return [
    ["owner", plan.owner],
    ...(plan.middle === null ? [] : [["middle", plan.middle] as [Level, readonly string[]]]),
    ["child", plan.child],
  ];
}

function searchModel(plan: SearchHistory): SearchOutcome {
  const owned = new Map<string, Level>();

  for (const [level, keys] of levelsOf(plan)) {
    if (keys.some((key) => owned.has(key))) {
      return { refused: level };
    }

    for (const key of keys) {
      owned.set(key, level);
    }
  }

  // Every key of the chain, each with its owner's value.
  return { read: [...owned].map(([key, level]) => [key, level] as const).sort(byKey) };
}

const byKey = (a: readonly [string, string], b: readonly [string, string]): number =>
  a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;

function searchDriver(plan: SearchHistory, observe: (checkpoint: string, value: unknown) => void) {
  let parent: object | undefined;
  const values: Record<string, string> = {};

  for (const [level, keys] of levelsOf(plan)) {
    const search = Object.fromEntries(keys.map((key) => [key, stringParam]));
    const facts = parent === undefined ? { search } : { parent, search };

    try {
      parent = declare(level === "owner" ? "o" : level === "middle" ? "m" : "c", facts);
    } catch (error) {
      observe("outcome", error instanceof TypeError ? { refused: level } : { other: level });

      return;
    }

    for (const key of keys) {
      values[key] = level;
    }
  }

  // A chain that declares no search key takes no search values at all: createUrl refuses them.
  const url = urlOf(parent!, Object.keys(values).length === 0 ? {} : { search: values });
  const query = new URLSearchParams(url.includes("?") ? url.slice(url.indexOf("?") + 1) : "");

  observe("outcome", { read: [...query].sort(byKey) });
}

function searchStates(plan: SearchHistory): string[] {
  const states = new Set<string>();
  const expected = searchModel(plan);

  if ("refused" in expected) {
    states.add(expected.refused === "child" ? "child refused" : "middle refused");
  } else if (levelsOf(plan).some(([, keys]) => keys.length > 0)) {
    states.add("chain written");
  }

  const ancestors = [...plan.owner, ...(plan.middle ?? [])];
  const spelled = plan.child.filter(
    (key) => !ancestors.includes(key) && ancestors.some((other) => Number(other) === Number(key)),
  );

  if (spelled.length > 0 && !("refused" in expected)) {
    states.add("another spelling of an inherited number");
  }

  // The same name in another case, with surrounding space or in another normalization form.
  const folded = (key: string) => key.trim().toLowerCase().normalize("NFC");
  const respelled = plan.child.filter(
    (key) => !ancestors.includes(key) && ancestors.some((other) => folded(other) === folded(key)),
  );

  if (respelled.length > 0 && !("refused" in expected)) {
    states.add("another spelling of an inherited name");
  }

  return [...states];
}

oracleProperty({
  id: "inherited search keys",
  law: {
    statement:
      'For every chain of up to three declarations, each is accepted exactly when none of its local search keys is one an ancestor declares, compared as the property name the URL spells (0 and "0" are one key; "00", "-0", "01" and "1.0" are others); createUrl then writes every key of the chain, each read back under that key.',
    authority:
      'SPEC §2 "Parent composition"; search names decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-17.',
    limits:
      "Keys come from a pool of fourteen spellings, up to three per level over at most three levels, each with a plain string codec; which declaration throws is judged, not its message.",
  },
  owns: ["_core/src/route.ts#checkInheritedSearch"],
  histories: {
    arbitrary: searchDraw,
    runs: 150,
    fixedSeeds: [1],
    states: [
      "child refused",
      "middle refused",
      "chain written",
      "another spelling of an inherited number",
      "another spelling of an inherited name",
    ],
    constructed: [
      {
        name: "the owner's key again below a middle route",
        enters: ["child refused"],
        build: (): SearchHistory => ({ owner: ["0", "q"], middle: [], child: ["0"] }),
      },
      {
        name: "the middle route repeats the owner's key",
        enters: ["middle refused"],
        build: (): SearchHistory => ({ owner: ["q"], middle: ["q"], child: [] }),
      },
      {
        name: "other spellings of an inherited number",
        enters: ["chain written", "another spelling of an inherited number"],
        build: (h: SearchHistory): SearchHistory => ({
          owner: ["0", "1"],
          middle: h.middle === null ? null : ["x"],
          child: (["00", "-0", "01", "1.0"] as const).slice(h.child.length % 2, 3),
        }),
      },
      {
        name: "other spellings of an inherited name",
        enters: ["chain written", "another spelling of an inherited name"],
        build: (h: SearchHistory): SearchHistory => ({
          owner: ["q", "\u00E9"],
          middle: h.middle === null ? null : ["x"],
          child: h.child.length % 2 === 0 ? ["Q", " q", "e\u0301"] : ["q ", "e\u0301"],
        }),
      },
    ],
  },
  model: (plan) => searchModel(plan),
  reached: (plan) => searchStates(plan),
  driver: (plan, observe) => {
    try {
      searchDriver(plan, observe);
    } catch (error) {
      observe("threw", thrown(error));
    }
  },
  check: (_plan, trace, expected) =>
    differs("threw", "inherited search keys", at(trace, "threw"), undefined, "production threw") ??
    differs("outcome", "inherited search keys", at(trace, "outcome"), expected) ??
    pass,
  calibrations: [
    {
      name: "an inherited key declared again",
      law: "inherited search keys",
      history: { constructed: "the owner's key again below a middle route" },
      corrupt: () => [
        {
          checkpoint: "outcome",
          value: {
            read: [
              ["0", "child"],
              ["q", "owner"],
            ],
          },
        },
      ],
    },
    {
      name: "keys compared as numbers",
      law: "inherited search keys",
      history: { constructed: "other spellings of an inherited number" },
      corrupt: () => [{ checkpoint: "outcome", value: { refused: "child" } }],
    },
    {
      name: "names compared after folding case, space and normalization",
      law: "inherited search keys",
      history: { constructed: "other spellings of an inherited name" },
      corrupt: () => [{ checkpoint: "outcome", value: { refused: "child" } }],
    },
  ],
});

// ---------------------------------------------------------------------------------------------
// Remembered search ids.

// Each level's own keys, so no key is inherited twice: the inherited-key rule stays out of it.
const levelKeys = { owner: ["q1", "q2"], middle: ["m1", "m2"], child: ["c1", "c2"] } as const;
// "Alpha" is another id than "alpha": ids compare exactly.
const ids = ["alpha", "beta", "gamma", "Alpha"] as const;
// The owner's path as authored, with its placeholder: static text and a placeholder in either
// case, a quoted segment beside a non-ASCII one, and a backslash.
const ownerPaths = [
  { path: "orders/$order", param: "order" },
  { path: "Orders/$Order", param: "Order" },
  { path: 'a "quoted" b/é/$id', param: "id" },
  { path: "back\\slash/$id", param: "id" },
] as const;
const rememberedKeys = (keys: readonly string[]) =>
  fc.record(
    Object.fromEntries(keys.map((key) => [key, fc.constantFrom(null, "plain", ...ids)])),
  ) as fc.Arbitrary<Record<string, null | "plain" | (typeof ids)[number]>>;
const rememberedDraw = fc.record({
  via: fc.constantFrom("route", "destination"),
  ownerPath: fc.constantFrom(...ownerPaths),
  owner: rememberedKeys(levelKeys.owner),
  // The middle level is left out, has a path of its own, or is pathless.
  middle: fc.option(
    fc.record({ path: fc.constantFrom("lines", ""), keys: rememberedKeys(levelKeys.middle) }),
    { nil: null },
  ),
  child: rememberedKeys(levelKeys.child),
});
type RememberedHistory = typeof rememberedDraw extends fc.Arbitrary<infer H> ? H : never;
type RememberedOutcome =
  | { readonly accepted: true }
  | {
      readonly refused: Level;
      // The id and both keys the message must name, and the owner path it must attribute.
      readonly names: readonly string[];
      readonly owners: readonly string[];
    };

/** The levels in order: each one's authored path, effective path and keys (null: not a key). */
function rememberedLevels(
  plan: RememberedHistory,
): { level: Level; path: string; effective: string; keys: RememberedHistory["child"] }[] {
  const authored = plan.ownerPath.path;
  const owner = { level: "owner" as Level, path: authored, effective: `/${authored}` };
  const middle =
    plan.middle === null
      ? []
      : [
          {
            level: "middle" as Level,
            path: plan.middle.path,
            effective: plan.middle.path === "" ? `/${authored}` : `/${authored}/lines`,
            keys: plan.middle.keys,
          },
        ];
  const above = middle.length > 0 ? middle[0].effective : owner.effective;

  return [
    { ...owner, keys: plan.owner },
    ...middle,
    { level: "child", path: "detail", effective: `${above}/detail`, keys: plan.child },
  ];
}

function rememberedModel(plan: RememberedHistory): RememberedOutcome {
  // Each id's first key and the level that declares it.
  const users = new Map<string, { key: string; level: Level; effective: string }>();
  const levels = rememberedLevels(plan);

  for (const { level, effective, keys } of levels) {
    for (const [key, id] of Object.entries(keys)) {
      if (id === null || id === "plain") {
        continue;
      }

      const other = users.get(id);

      if (other === undefined) {
        users.set(id, { key, level, effective });

        continue;
      }

      return {
        refused: level,
        names: [id, key, other.key],
        owners: other.level === level ? [] : [other.effective],
      };
    }
  }

  return { accepted: true };
}

function rememberedDriver(
  plan: RememberedHistory,
  observe: (checkpoint: string, value: unknown) => void,
) {
  let parent: object | undefined;

  for (const { level, path, keys } of rememberedLevels(plan)) {
    const search: Record<string, unknown> = {};

    for (const [key, id] of Object.entries(keys)) {
      if (id !== null) {
        search[key] = id === "plain" ? stringParam : remembered(stringParam as never, id);
      }
    }

    const facts: Record<string, unknown> = { search };

    if (level === "owner") {
      facts.params = { [plan.ownerPath.param]: stringParam };
    }

    if (parent !== undefined) {
      facts.parent = parent;
    }

    try {
      parent =
        plan.via === "route"
          ? declare(path, facts)
          : (
              defineDestination as unknown as (
                p: string,
                f: object,
                generated: { id: string },
              ) => object
            )(path, facts, { id: level });
    } catch (error) {
      observe("outcome", {
        refused: level,
        error: error instanceof TypeError ? "TypeError" : "other",
        message: error instanceof Error ? error.message : String(error),
      });

      return;
    }
  }

  observe("outcome", { accepted: true });
}

function rememberedStates(plan: RememberedHistory): string[] {
  const expected = rememberedModel(plan);
  const states = new Set<string>();

  if (!("refused" in expected)) {
    const used = rememberedLevels(plan).flatMap(({ keys }) =>
      Object.values(keys).filter((id) => id !== null && id !== "plain"),
    );

    states.add(used.length >= 2 ? "distinct ids admitted" : "chain accepted");

    if (used.includes("alpha") && used.includes("Alpha")) {
      states.add("ids differing only in case admitted");
    }
  } else if (expected.owners.length === 0) {
    states.add("one level repeats an id");
  } else {
    states.add(
      plan.middle?.path === "" && expected.owners[0] === `/${plan.ownerPath.path}`
        ? "inherited through a pathless level"
        : "inherited id repeated",
    );

    if (plan.ownerPath.path !== "orders/$order") {
      states.add("an owner path with capitals, quotes or other characters");
    }
  }

  if (plan.via === "destination") {
    states.add("destinations");
  }

  return [...states];
}

/**
 * The history's paths the message gives, in order, each the longest one at its place and in a
 * legible spelling: quoted and escaped as JSON, or bare when nothing in it needs escaping and no
 * path character continues it. Read an explicit attribution at the words that introduce it.
 * Otherwise exclude paths giving the context below or the root of the chain.
 */
function pathsGiven(message: string, candidates: readonly string[]): string[] {
  const found: { at: number; end: number; path: string }[] = [];

  for (const path of [...new Set(candidates)].sort((a, b) => b.length - a.length)) {
    const spellings = [JSON.stringify(path), ...(/["\\]/.test(path) ? [] : [path])];

    for (const spelling of spellings) {
      for (let at = message.indexOf(spelling); at >= 0; at = message.indexOf(spelling, at + 1)) {
        const end = at + spelling.length;
        const continued = spelling === path && /[\w$/-]/.test(message[end] ?? "");

        if (!continued && !found.some((other) => at < other.end && end > other.at)) {
          found.push({ at, end, path });
        }
      }
    }
  }

  const attributions = [...message.matchAll(/\b(?:inherited from|owned by|declared at)\s+/gi)];

  if (attributions.length > 0) {
    return attributions.map((cue) => {
      const start = cue.index + cue[0].length;

      return found.find(({ at }) => at === start)?.path ?? "<unrecognized owner>";
    });
  }

  return found
    .filter(({ at }) => !/\b(?:below|rooted at)\s*$/i.test(message.slice(0, at)))
    .sort((a, b) => a.at - b.at)
    .map(({ path }) => path);
}

const unused = { q1: null, q2: null } as const;
const inheritedRepeat = "a child repeats its grandparent's id below a middle level with a path";
const repeatBelow = (h: RememberedHistory, at: number): RememberedHistory => ({
  ...h,
  ownerPath: ownerPaths[at],
  owner: { q1: "plain", q2: "beta" },
  middle: { path: "lines", keys: { m1: "alpha", m2: null } },
  child: { c1: "gamma", c2: "beta" },
});
/** A calibration's refusal of the right level with `message` in place of production's. */
const refusedWith =
  (message: string) =>
  (trace: ReadonlyArray<Observation>): Observation[] =>
    trace.map((o) =>
      o.checkpoint === "outcome" ? { ...o, value: { ...(o.value as object), message } } : o,
    );

oracleProperty({
  id: "remembered search ids",
  law: {
    statement:
      "For every chain of up to three declarations or destinations, each is accepted exactly when no two keys of its effective search map, its own and its ancestors', are remembered under one id; a refusal is a TypeError naming the id, both keys and, when the earlier key is inherited, the effective path of the ancestor that declares it.",
    authority:
      'SPEC §2 "Parent composition" and §4 "remembered"; stored-text decision by Theophilos Matzavinos (GitHub theo-matzavinos): duplicate-id admission stays with declarations.',
    limits:
      "Four ids, alpha and Alpha among them, over two keys per level, each level's keys its own; the middle level may be pathless; the owner's path is one of four authored spellings: lowercase, capitalized static text and placeholder, a quoted segment beside a non-ASCII one, and a backslash. The message is read for the id and keys as whole words and for the history's paths it gives, each quoted and escaped as JSON, or bare when it needs no escaping and no path character follows: the path after inherited from, owned by or declared at must identify the owner. For other wording, paths after below or rooted at give context and the remaining paths identify owners. Other spellings of a path, and the message's other wording, aren't judged.",
  },
  owns: ["_core/src/route.ts#checkRememberedIds", "_core/src/route.ts#ownerPath"],
  histories: {
    arbitrary: rememberedDraw,
    runs: 150,
    fixedSeeds: [1],
    states: [
      "chain accepted",
      "distinct ids admitted",
      "one level repeats an id",
      "inherited id repeated",
      "inherited through a pathless level",
      "destinations",
      "ids differing only in case admitted",
      "an owner path with capitals, quotes or other characters",
    ],
    constructed: [
      {
        name: "one declaration remembers two keys under one id",
        enters: ["one level repeats an id"],
        build: (h: RememberedHistory): RememberedHistory => ({
          ...h,
          middle: null,
          owner: unused,
          child: { c1: "alpha", c2: "alpha" },
        }),
      },
      {
        name: inheritedRepeat,
        enters: ["inherited id repeated"],
        build: (h: RememberedHistory): RememberedHistory => repeatBelow(h, 0),
      },
      {
        name: "an inherited repeat below an owner path with capitals",
        enters: [
          "inherited id repeated",
          "an owner path with capitals, quotes or other characters",
        ],
        build: (h: RememberedHistory): RememberedHistory => repeatBelow(h, 1),
      },
      {
        name: "an inherited repeat below an owner path with quotes",
        enters: [
          "inherited id repeated",
          "an owner path with capitals, quotes or other characters",
        ],
        build: (h: RememberedHistory): RememberedHistory => repeatBelow(h, 2),
      },
      {
        name: "ids differing only in case",
        enters: ["distinct ids admitted", "ids differing only in case admitted"],
        build: (h: RememberedHistory): RememberedHistory => ({
          ...h,
          owner: { q1: "alpha", q2: null },
          middle: null,
          child: { c1: "Alpha", c2: null },
        }),
      },
      {
        name: "a child repeats a pathless level's id",
        enters: ["inherited through a pathless level"],
        build: (h: RememberedHistory): RememberedHistory => ({
          ...h,
          ownerPath: ownerPaths[0],
          owner: { q1: "beta", q2: null },
          middle: { path: "", keys: { m1: null, m2: "alpha" } },
          child: { c1: "alpha", c2: null },
        }),
      },
      {
        name: "destinations remember distinct ids",
        enters: ["distinct ids admitted", "destinations"],
        build: (): RememberedHistory => ({
          via: "destination",
          ownerPath: ownerPaths[3],
          owner: { q1: "alpha", q2: "plain" },
          middle: { path: "lines", keys: { m1: "beta", m2: null } },
          child: { c1: "gamma", c2: null },
        }),
      },
      {
        name: "plain keys only",
        enters: ["chain accepted"],
        build: (h: RememberedHistory): RememberedHistory => ({
          ...h,
          owner: { q1: "plain", q2: null },
          middle: null,
          child: { c1: "plain", c2: "plain" },
        }),
      },
    ],
  },
  model: (plan) => rememberedModel(plan),
  reached: (plan) => rememberedStates(plan),
  driver: (plan, observe) => {
    try {
      rememberedDriver(plan, observe);
    } catch (error) {
      observe("threw", thrown(error));
    }
  },
  check: (plan, trace, expected) => {
    const observed = at(trace, "outcome") as
      | { accepted: true }
      | { refused: Level; error: string; message: string }
      | undefined;
    const law = "remembered search ids";

    if ("accepted" in expected || observed === undefined || "accepted" in observed) {
      return (
        differs("threw", law, at(trace, "threw"), undefined, "production threw") ??
        differs("outcome", law, observed, expected) ??
        pass
      );
    }

    // Match whole words so "beta" is absent from "betamax". Check which path the message
    // attributes to the inherited key, even when it also gives the chain's root.
    const words: readonly string[] = observed.message.match(/[\w$-]+/g) ?? [];
    const owners = pathsGiven(
      observed.message,
      rememberedLevels(plan).map(({ effective }) => effective),
    );

    return (
      differs(
        "outcome",
        law,
        [observed.refused, observed.error],
        [expected.refused, "TypeError"],
      ) ??
      differs(
        "outcome",
        law,
        expected.names.filter((name) => !words.includes(name)),
        [],
        "the refusal doesn't name these",
      ) ??
      differs("outcome", law, owners, expected.owners, "the refusal attributes these paths") ??
      pass
    );
  },
  calibrations: [
    {
      name: "a repeated id admitted",
      law: "remembered search ids",
      history: { constructed: "one declaration remembers two keys under one id" },
      corrupt: () => [{ checkpoint: "outcome", value: { accepted: true } }],
    },
    {
      name: "the owner's path left out",
      law: "remembered search ids",
      history: { constructed: inheritedRepeat },
      corrupt: refusedWith("Remembered search id beta is used by c2 and by q2"),
    },
    {
      name: "the parent's path given in place of the owner's",
      law: "remembered search ids",
      history: { constructed: inheritedRepeat },
      corrupt: refusedWith(
        'Remembered search id beta is used by c2 and by q2, inherited from "/orders/$order/lines"',
      ),
    },
    {
      name: "an unknown owner beside the correct chain root",
      law: "remembered search ids",
      history: { constructed: inheritedRepeat },
      corrupt: refusedWith(
        'Remembered search id "beta" is used by c2 and by q2, inherited from "/incorrect-owner", while composing the chain rooted at "/orders/$order"',
      ),
    },
    {
      name: "the id inside a longer word",
      law: "remembered search ids",
      history: { constructed: inheritedRepeat },
      corrupt: refusedWith(
        'Remembered search id betamax is used by c2 and by q2, inherited from "/orders/$order"',
      ),
    },
    {
      name: "the owner's path lowercased",
      law: "remembered search ids",
      history: { constructed: "an inherited repeat below an owner path with capitals" },
      corrupt: refusedWith(
        'Remembered search id "beta" is used by c2 and by q2, inherited from "/orders/$order"',
      ),
    },
    {
      name: "the owner's quotes left unescaped",
      law: "remembered search ids",
      history: { constructed: "an inherited repeat below an owner path with quotes" },
      corrupt: refusedWith(
        'Remembered search id "beta" is used by c2 and by q2, inherited from "/a "quoted" b/é/$id"',
      ),
    },
    {
      name: "ids compared without case",
      law: "remembered search ids",
      history: { constructed: "ids differing only in case" },
      corrupt: () => [
        {
          checkpoint: "outcome",
          value: {
            refused: "child",
            error: "TypeError",
            message:
              'Remembered search id "Alpha" is used by c1 and by q1, inherited from "/orders/$order"',
          },
        },
      ],
    },
  ],
});

// ---------------------------------------------------------------------------------------------
// Admitted URL facts.

// Each dimension's admitted value first; the draw favours it so a history can still be
// accepted with several dimensions in play.
const admissionValues = {
  record: ["plain", "prototype-free", "array", "class instance"],
  unknownKey: ["absent", "present"],
  path: ["item/$id", "item", "docs/$rest[]", ""],
  params: [
    "codecs",
    "omitted",
    "empty",
    "extra",
    "fallback",
    "array",
    "retained",
    "remembered",
    "not a codec",
    "not a record",
  ],
  parent: ["static", "none", "param", "catchall", "branch"],
  search: [
    "plain",
    "omitted",
    "inherited key",
    "inherited remembered id",
    "empty key",
    "__proto__ key",
    "not a codec",
    "not a record",
  ],
  fragments: ["list", "omitted", "empty list", "not a list", "not strings"],
  outlet: ["omitted", "chat"],
} as const;
type AdmissionShape = {
  -readonly [K in keyof typeof admissionValues]: (typeof admissionValues)[K][number];
};
const favour = <V extends string>(values: readonly V[]): fc.Arbitrary<V> =>
  fc.oneof(
    { weight: 3, arbitrary: fc.constant(values[0]) },
    { weight: 2, arbitrary: fc.constantFrom(...values) },
  );
type Admission = AdmissionShape & { names: string[] };
const admissionDraw: fc.Arbitrary<Admission> = fc.record({
  ...(Object.fromEntries(
    Object.entries(admissionValues).map(([key, values]) => [key, favour(values)]),
  ) as { [K in keyof AdmissionShape]: fc.Arbitrary<AdmissionShape[K]> }),
  names: fc.array(
    fc.oneof(
      fc.constantFrom("\ud800", "\udfff", "x".repeat(33), "é".repeat(256)),
      fc.constantFrom("a+b", "a\tb", "a%2fb", "a%2Fb", "a/b", "a b", "z".repeat(513)),
      fc.string({ unit: "binary", maxLength: 24 }),
    ),
    { minLength: 1, maxLength: 16 },
  ),
});
type AdmissionOutcome =
  | { readonly refused: readonly string[] }
  | {
      readonly url: string;
      readonly params: readonly string[];
      readonly search: readonly string[];
      readonly fragments: readonly string[];
    };

// The parents: each primary one reads `q`, remembers `pr` under the id "rid" and names the
// fragment `parent`, which a child doesn't inherit.
const parentPath = { static: "/p", param: "/p/v" } as const;
const localNames = (path: Admission["path"]): string[] =>
  path === "item/$id" ? ["id"] : path === "docs/$rest[]" ? ["rest"] : [];

/** Every rule the facts break, by name; none means accepted. */
function admissionRules(plan: Admission): string[] {
  const broken: string[] = [];
  const names = localNames(plan.path);
  const branch = plan.outlet === "chat" || plan.parent === "branch";

  if (plan.record === "array" || plan.record === "class instance") {
    broken.push("not a plain record");
  }

  if (plan.unknownKey === "present") {
    broken.push("unknown key");
  }

  if (plan.parent === "catchall") {
    broken.push("catchall parent");
  }

  if (plan.outlet === "chat" && (plan.parent === "branch" || plan.path === "")) {
    broken.push("outlet rule");
  }

  if (branch && (plan.search !== "omitted" || plan.fragments !== "omitted")) {
    broken.push("search or fragments in a branch");
  }

  if (names.length === 0 && plan.params !== "omitted") {
    broken.push("params on a static path");
  }

  if (names.length > 0) {
    if (plan.params !== "codecs") {
      broken.push(`params ${plan.params}`);
    } else if (plan.parent === "param" && names.includes("id")) {
      broken.push("inherited param");
    }
  }

  const inheritsSearch = plan.parent === "static" || plan.parent === "param";

  if (
    ["empty key", "__proto__ key", "not a codec", "not a record"].includes(plan.search) ||
    (inheritsSearch && plan.search.startsWith("inherited"))
  ) {
    broken.push(`search ${plan.search}`);
  }

  if (plan.fragments === "not a list" || plan.fragments === "not strings") {
    broken.push(`fragments ${plan.fragments}`);
  }

  return broken;
}

function admissionModel(plan: Admission): AdmissionOutcome {
  const broken = admissionRules(plan);

  if (broken.length > 0) {
    return { refused: broken };
  }

  const local =
    plan.path === "item/$id" ? "item/w" : plan.path === "docs/$rest[]" ? "docs/x/y" : plan.path;
  let url: string;

  if (plan.parent === "branch") {
    url = `/(side:s${local === "" ? "" : `/${local}`})`;
  } else {
    const prefix = plan.parent === "none" ? "" : parentPath[plan.parent as "static" | "param"];

    url =
      plan.outlet === "chat"
        ? `${prefix}/(chat:${local})`
        : `${prefix}${local === "" ? "" : `/${local}`}` || "/";
  }

  return {
    url,
    params: localNames(plan.path),
    search:
      plan.search === "plain"
        ? ["z"]
        : plan.search === "inherited key"
          ? ["q"]
          : plan.search === "inherited remembered id"
            ? ["r"]
            : [],
    fragments: plan.fragments === "list" ? [...plan.names] : [],
  };
}

// Declared inside each run, so a mutant that breaks declaring them is observed by the law.
const admissionParents: Record<Exclude<Admission["parent"], "none">, () => object> = {
  static: () =>
    declare("p", {
      search: { q: stringParam, pr: remembered(stringParam as never, "rid") },
      fragments: ["parent"],
    }),
  param: () =>
    declare("p/$id", {
      params: { id: stringParam },
      search: { q: stringParam, pr: remembered(stringParam as never, "rid") },
      fragments: ["parent"],
    }),
  catchall: () => declare("docs/$rest[]", { params: { rest: stringParam } }),
  branch: () => declare("s", { outlet: "side" }),
};

function admissionFacts(plan: Admission): unknown {
  const facts: Record<string, unknown> = {};
  const name = localNames(plan.path)[0] ?? "id";

  if (plan.parent !== "none") {
    facts.parent = admissionParents[plan.parent]();
  }

  if (plan.unknownKey === "present") {
    facts.bogus = 1;
  }

  const params: Record<string, unknown> = {
    codecs: { [name]: stringParam },
    empty: {},
    extra: { [name]: stringParam, other: stringParam },
    fallback: { [name]: withFallback(stringParam, "f") },
    array: { [name]: arrayParam(stringParam) },
    retained: { [name]: retained(stringParam) },
    remembered: { [name]: remembered(stringParam as never, "pid") },
    "not a codec": { [name]: { parse: 1 } },
    "not a record": [stringParam],
  };

  if (plan.params !== "omitted") {
    facts.params = params[plan.params];
  }

  const search: Record<string, unknown> = {
    plain: { z: stringParam },
    "inherited key": { q: stringParam },
    "inherited remembered id": { r: remembered(stringParam as never, "rid") },
    "empty key": { "": stringParam },
    "not a codec": { z: "text" },
    "not a record": "z",
  };

  if (plan.search === "__proto__ key") {
    const own = {};

    Object.defineProperty(own, "__proto__", { value: stringParam, enumerable: true });
    facts.search = own;
  } else if (plan.search !== "omitted") {
    facts.search = search[plan.search];
  }

  const fragments: Record<string, unknown> = {
    // Give the declaration a fresh list so that it cannot change the model input.
    list: [...plan.names],
    "empty list": [],
    "not a list": "a",
    "not strings": [1],
  };

  if (plan.fragments !== "omitted") {
    facts.fragments = fragments[plan.fragments];
  }

  if (plan.outlet === "chat") {
    facts.outlet = "chat";
  }

  switch (plan.record) {
    case "prototype-free":
      return Object.assign(Object.create(null), facts);
    case "array":
      return Object.assign([], facts);
    case "class instance":
      return Object.assign(Object.create({ inherited: true }), facts);
    default:
      return facts;
  }
}

function admissionDriver(plan: Admission, observe: (checkpoint: string, value: unknown) => void) {
  let route: object;

  try {
    route = declare(plan.path, admissionFacts(plan) as object);
  } catch (error) {
    observe("outcome", error instanceof TypeError ? "TypeError" : { other: thrown(error) });

    return;
  }

  const metadata = routeMetadata(route as never);
  const values: Record<string, unknown> = {};

  if (plan.parent === "param") {
    values.id = "v";
  }

  if (plan.path === "item/$id") {
    values.id = "w";
  } else if (plan.path === "docs/$rest[]") {
    values.rest = ["x", "y"];
  }

  observe("outcome", {
    url: urlOf(route, Object.keys(values).length === 0 ? {} : { params: values }),
    params: Object.keys(metadata.localParams).sort(),
    search: Object.keys(metadata.localSearch).sort(),
    fragments: [...metadata.fragments],
  });
}

const admitted: Admission = {
  names: ["a", " B ", "", "e\u0301", "é", "x".repeat(33), "\ud800", "\udfff"],
  record: "plain",
  unknownKey: "absent",
  path: "item/$id",
  params: "codecs",
  parent: "static",
  search: "plain",
  fragments: "list",
  outlet: "omitted",
};

// One constructed history per rule, the rest admitted, and the accepted shapes.
const admissionCases: [string, Partial<Admission>][] = [
  ["accepted", {}],
  ["accepted", { record: "prototype-free", parent: "none", path: "docs/$rest[]" }],
  [
    "accepted",
    { parent: "branch", search: "omitted", fragments: "omitted", path: "item", params: "omitted" },
  ],
  [
    "accepted",
    {
      outlet: "chat",
      parent: "param",
      search: "omitted",
      fragments: "omitted",
      path: "item",
      params: "omitted",
    },
  ],
  [
    "accepted",
    {
      parent: "none",
      search: "inherited remembered id",
      fragments: "empty list",
      path: "",
      params: "omitted",
    },
  ],
  ["not a plain record", { record: "array" }],
  ["not a plain record", { record: "class instance" }],
  ["unknown key", { unknownKey: "present" }],
  ["catchall parent", { parent: "catchall" }],
  [
    "outlet rule",
    { outlet: "chat", path: "", params: "omitted", search: "omitted", fragments: "omitted" },
  ],
  ["search or fragments in a branch", { parent: "branch", search: "omitted" }],
  ["search or fragments in a branch", { outlet: "chat", fragments: "omitted" }],
  ["params on a static path", { path: "item", params: "empty" }],
  ["inherited param", { parent: "param" }],
  ...admissionValues.params
    .filter((value) => value !== "codecs")
    .map((value): [string, Partial<Admission>] => [`params ${value}`, { params: value }]),
  ...(
    [
      "inherited key",
      "inherited remembered id",
      "empty key",
      "__proto__ key",
      "not a codec",
      "not a record",
    ] as const
  ).map((value): [string, Partial<Admission>] => [`search ${value}`, { search: value }]),
  ["fragments not a list", { fragments: "not a list" }],
  ["fragments not strings", { fragments: "not strings" }],
  ["accepted", { names: ["#part", "a  b", "a%20b", "é".repeat(256)] }],
  [
    "accepted",
    {
      names: [
        "a+b",
        "a b",
        "a\tb",
        "a/b",
        "a%2fb",
        "a%2Fb",
        "a%252fb",
        "z".repeat(513),
        "a+b",
        "last",
      ],
    },
  ],
];
const admissionStates = [...new Set(admissionCases.map(([state]) => state))];

oracleProperty({
  id: "admitted URL facts",
  law: {
    statement:
      "For every facts record, path and parent, a declaration is accepted exactly when the record is plain or prototype-free with no key but parent, params, search, fragments and outlet; the parent isn't a catchall; the outlet rules hold and a branch declares no search or fragments; a static path declares no params and a path with placeholders declares exactly one valid path codec per placeholder, none an ancestor's; its search is a record of codecs with no key \"\", \"__proto__\", an ancestor's key or an ancestor's remembered id; and its fragments are a list of strings. An accepted route keeps exactly those local params, search keys and fragments, and createUrl puts its path below its parent's.",
    authority:
      'SPEC §2 "Route declarations", "Parent composition", "Named outlets" and "Immutability and public route type"; §3 path grammar; §4 codec kinds.',
    limits:
      "Shapes drawn from a fixed catalogue, each dimension's admitted value favoured; params use stringParam and the parents are fixed declarations, the primary ones with a fragment of their own; fragment names include strings of up to 24 code points and explicit punctuation, whitespace, percent escapes, long names, equivalent Unicode spellings and unpaired surrogates. Which rule a refusal names is not judged, only that a TypeError is thrown; the detailed outlet, inherited-key and remembered-id rules have their own laws.",
  },
  owns: [
    "_core/src/route.ts#facts",
    "_core/src/route.ts#placement",
    "_core/src/route.ts#copyCodecs",
  ],
  histories: {
    arbitrary: admissionDraw,
    runs: 200,
    fixedSeeds: [1],
    states: admissionStates,
    constructed: admissionCases.map(([state, patch], index) => ({
      name: `${state} ${index}`,
      enters: [state],
      build: (): Admission => ({ ...admitted, ...patch }),
    })),
  },
  model: (plan) => admissionModel(plan),
  reached: (plan) => {
    const broken = admissionRules(plan);

    return broken.length === 0
      ? ["accepted"]
      : broken.filter((rule) => admissionStates.includes(rule));
  },
  driver: (plan, observe) => {
    try {
      admissionDriver(plan, observe);
    } catch (error) {
      observe("threw", thrown(error));
    }
  },
  check: (_plan, trace, expected) =>
    differs("threw", "admitted URL facts", at(trace, "threw"), undefined, "production threw") ??
    differs(
      "outcome",
      "admitted URL facts",
      at(trace, "outcome"),
      "refused" in expected ? "TypeError" : expected,
    ) ??
    pass,
  calibrations: [
    {
      name: "an unknown facts key admitted",
      law: "admitted URL facts",
      history: { constructed: "unknown key 7" },
      corrupt: () => [
        {
          checkpoint: "outcome",
          value: { url: "/p/item/w", params: ["id"], search: ["z"], fragments: ["a", "b"] },
        },
      ],
    },
    {
      name: "the parent's path dropped",
      law: "admitted URL facts",
      history: { constructed: "accepted 0" },
      corrupt: () => [
        {
          checkpoint: "outcome",
          value: {
            url: "/item/w",
            params: ["id"],
            search: ["z"],
            fragments: ["a", " B ", "", "e\u0301", "é", "x".repeat(33), "\ud800", "\udfff"],
          },
        },
      ],
    },
    {
      name: "a fragment dropped",
      law: "admitted URL facts",
      history: { constructed: "accepted 0" },
      corrupt: () => [
        {
          checkpoint: "outcome",
          value: { url: "/p/item/w", params: ["id"], search: ["z"], fragments: ["a"] },
        },
      ],
    },
  ],
});
