/**
 * This oracle owns the exact text of the URL `createUrl(target, values)` builds and its query
 * order, checked on the string before Angular or any URL parser reads it. It owns
 * `_core/src/url.ts#createUrl`; the grammar, plan and driver are in `create-url-oracle.ts`.
 *
 * ```ts
 * createUrl(docs, { params: { rest: ["a/b", "c@d é"] } }) // → "/docs/a%2Fb/c%40d%20%C3%A9"
 * createUrl(list, { search: { tag: ["y", "x"], page: 2, q: undefined } }) // → "/list?page=2&tag=y&tag=x"
 * createUrl(item, { params: { sku: 7 } }) // → "/items/sku%2F7", when sku's stringify writes "sku/7"
 * ```
 *
 * Angular reads `/products/%40` and `/products/@` as the same id, so a URL that stopped escaping
 * `@` still reads back: only the raw string shows it.
 *
 * The laws. Raw spelling: the URL is exactly the chain's spelled segments joined by `/`, a branch
 * as `(outlet:group)` below its anchor, then `?` and the spelled pairs, then `#` and the spelled
 * fragment (SPEC §5 "Serialization"); a declared search record or fragment passed as an own
 * `undefined` writes nothing, like one left out. Query order: one pair per present value, keys sorted
 * across the chain by UTF-16 code units, an array key's pairs together in array order, no `?`
 * without a pair.
 *
 * How the oracle knows: the model spells each component with an independent UTF-8 byte table
 * (never `encodeURIComponent`) and sorts keys by code units, from the plan alone. Constructed
 * histories add every ASCII character and composition neighbors in each component, keys whose
 * case-folded, object, code-point and spelled orders differ, and the application codec at each
 * position. A malformed search key only needs encoding when it contributes a pair: the raw
 * spelling histories leave it out, give it an undefined value or give it an empty list, beside a
 * well-formed pair, and `create-url-rejections` supplies a value and requires a URIError.
 *
 * Limits: `localeUrls`, which spells by the same rules over a locale table. Ill-formed text that
 * must be written, which `create-url-rejections` judges. How Angular, `RouterLink` or the
 * address bar spell the same tree.
 */
import fc from "fast-check";
import { differs, oracleProperty, pass, violation, type Observation } from "@tanstack/oracles";
import {
  applicationHistory,
  applicationTexts,
  ascii,
  at,
  byKey,
  type CodecDraw,
  declFields,
  driver,
  type History,
  historyDraw,
  historyFields,
  m,
  material,
  plainDecl,
  type Plan,
  presentTexts,
  resolve,
  searchDraw,
  type SearchDraw,
  searchEntry,
  searchFields,
  segmentTexts,
  givenSlots,
  type Slots,
  slotsDraw,
  spell,
  isLiteral,
  literalMarks,
  withSlots,
} from "./create-url-oracle.js";

/** The query's keys in URL order: each present key, sorted, once per value. */
function expectedOrder(plan: Plan): string[] {
  const pairs = presentTexts(plan);
  const keys = pairs.map(([key]) => key).sort();

  return keys.flatMap((key) => pairs.find(([k]) => k === key)![1].map(() => key));
}

/**
 * The exact URL: the chain's spelled segments, a named-outlet branch as `(outlet:group)` below
 * its anchor or at the root, then the spelled pairs in query order, then the spelled fragment.
 * The delimiters and the outlet name are the grammar's, not data, so they stay as they are.
 */
function expectedUrl(plan: Plan): string {
  const { parent, child, values } = plan;
  const anchor = (parent ? segmentTexts(parent, values.params) : []).map(spell);
  const group = segmentTexts(child, values.params).map(spell);
  let url = `/${[...anchor, ...group].join("/")}`;

  if (child.outlet !== undefined) {
    const branch = `(${child.outlet}:${group.join("/")})`;

    url = anchor.length === 0 ? `/${branch}` : `/${anchor.join("/")}/${branch}`;
  }

  const pairs: string[] = [];

  for (const [key, texts] of byKey(presentTexts(plan))) {
    for (const text of texts) {
      pairs.push(`${spell(key)}=${spell(text)}`);
    }
  }

  if (pairs.length > 0) {
    url = `${url}?${pairs.join("&")}`;
  }

  if (values.fragment !== undefined) {
    url = `${url}#${spell(values.fragment as string)}`;
  }

  return url;
}

const allAscii = ascii.join("");

const stringCodec: CodecDraw = { kind: "string", members: ["m"] };

function rivalKeysHistory(h: History): History {
  const present = (key: string): SearchDraw => searchEntry(key, "plain", "present", [m(key)]);

  return {
    ...h,
    outlet: false,
    // "Z" < "a" but not case-folded; "10" < "2" but not as object keys; U+1F600 < U+FFEE by
    // code unit but not by code point; "Z" < U+FFEE but not spelled, "%EF%BF%AE" < "Z".
    parent: { ...plainDecl, search: ["10", "Z", "\uFFEE"].map(present) },
    child: { ...h.child, search: ["2", "a", "😀"].map(present) },
  };
}

/** Every component's text: static words, param and catchall texts, keys, values and fragment. */
function componentTexts(plan: Plan): string[] {
  const { parent, child, values } = plan;
  const texts = [
    ...(parent ? segmentTexts(parent, values.params) : []),
    ...segmentTexts(child, values.params),
  ];

  for (const [key, values_] of presentTexts(plan)) {
    texts.push(key, ...values_);
  }

  if (typeof values.fragment === "string") {
    texts.push(values.fragment);
  }

  return texts;
}

/** A rival order: how a wrong implementation might sort the query's keys. */
type KeyOrder = (a: string, b: string) => number;

const byCodeUnits: KeyOrder = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// Each differs from UTF-16 code-unit order on some keys: "Z" < "a" but "a" < "Z" case-folded;
// "10" < "2" but an object lists integer keys first, 2 before 10; U+FFEE < U+1F600 by code
// point but not by code unit; "Z" < "é" but "%C3%A9" < "Z".
const rivalOrders: ReadonlyArray<readonly [string, KeyOrder]> = [
  ["case-folded order differs", (a, b) => byCodeUnits(a.toLowerCase(), b.toLowerCase())],
  [
    "object order differs",
    (a, b) => {
      const isIndex = (key: string): boolean => /^(?:0|[1-9]\d*)$/.test(key);

      if (isIndex(a) && isIndex(b)) {
        return Number(a) - Number(b);
      }

      return isIndex(a) ? -1 : isIndex(b) ? 1 : byCodeUnits(a, b);
    },
  ],
  [
    "code-point order differs",
    (a, b) => {
      const x = Array.from(a, (c) => c.codePointAt(0)!);
      const y = Array.from(b, (c) => c.codePointAt(0)!);

      for (let index = 0; index < Math.min(x.length, y.length); index += 1) {
        if (x[index] !== y[index]) {
          return x[index] - y[index];
        }
      }

      return x.length - y.length;
    },
  ],
  ["spelled keys sort differently", (a, b) => byCodeUnits(spell(a), spell(b))],
];

function differsFromKeyOrder(keys: readonly string[], order: KeyOrder): boolean {
  const byText = [...keys].sort(byCodeUnits);
  const byRival = [...keys].sort(order);

  return byText.some((key, index) => key !== byRival[index]);
}

// No malformed name can occur in a pair on this path. A missing value or an empty list
// contributes no pair, so even these names must leave the rest of the URL intact.
const malformedName = fc.constantFrom("high\ud800", "low\udfff", "list\ud800");

const rawSearch = fc.oneof(
  { weight: 8, arbitrary: searchDraw },
  fc.record({
    ...searchFields,
    key: malformedName,
    presence: fc.constantFrom("omitted", "undefined"),
  }),
  fc.record({
    ...searchFields,
    key: malformedName,
    presence: fc.constant("present"),
    wrap: fc.constant("array"),
    values: fc.array(material, { maxLength: 0 }),
  }),
);

// A declared search record or fragment may also be left out or passed as an own undefined.
const rawHistory = fc.record({
  ...historyFields,
  child: fc.record({ ...declFields, search: fc.array(rawSearch, { maxLength: 3 }) }),
  slots: slotsDraw,
});

type RawHistory = History & { readonly slots: Slots };

function rawStates(plan: Plan): string[] {
  const states: string[] = [];
  const search = plan.values.search ?? {};

  // Unicode mode treats a valid pair as one code point outside the surrogate range.
  const unpairedSurrogate = /[\uD800-\uDFFF]/u;

  for (const { key } of plan.child.search) {
    if (!unpairedSurrogate.test(key)) {
      continue;
    }

    const value = search[key];

    if (!Object.hasOwn(search, key)) {
      states.push("malformed key omitted");
    } else if (value === undefined) {
      states.push("malformed key given undefined");
    } else if (Array.isArray(value) && value.length === 0) {
      states.push("malformed key given an empty list");
    }
  }

  // Code points, not code units: a pair is one four-byte character.
  const characters = componentTexts(plan).flatMap((text) => Array.from(text));
  const codePoints = characters.map((character) => character.codePointAt(0)!);

  if (codePoints.some((codePoint) => codePoint >= 0x80 && codePoint < 0x800)) {
    states.push("two-byte text");
  }

  if (codePoints.some((codePoint) => codePoint >= 0x800 && codePoint < 0x10000)) {
    states.push("three-byte text");
  }

  if (codePoints.some((codePoint) => codePoint >= 0x10000)) {
    states.push("four-byte text");
  }

  if (characters.some((character) => literalMarks.has(character))) {
    states.push("literal mark");
  }

  if (characters.some((character) => character < "\x80" && !isLiteral(character))) {
    states.push("escaped ASCII");
  }

  if (ascii.every((character) => characters.includes(character))) {
    states.push("every ASCII character");
  }

  // The same letter twice, precomposed and decomposed: normalizing would merge them.
  const texts = componentTexts(plan);

  if (texts.some((text) => text !== text.normalize("NFC"))) {
    states.push("decomposed text");
  }

  // Sorting the spelled keys instead of the keys gives another order: "Z" < "é", "%C3%A9" < "Z".
  const keys = presentTexts(plan).map(([key]) => key);

  for (const [state, order] of rivalOrders) {
    if (differsFromKeyOrder(keys, order)) {
      states.push(state);
    }
  }

  if (applicationTexts(plan).some(({ path, written }) => path && written)) {
    states.push("application text in the path");
  }

  if (applicationTexts(plan).some(({ path, written }) => !path && written)) {
    states.push("application text in the query");
  }

  if (applicationTexts(plan).some(({ written }) => !written)) {
    states.push("application text as given");
  }

  if (presentTexts(plan).some(([, texts]) => new Set(texts).size < texts.length)) {
    states.push("repeated pair");
  }

  if (plan.values.fragment === "") {
    states.push("empty fragment");
  }

  for (const option of ["search", "fragment"] as const) {
    if (Object.hasOwn(plan.values, option) && plan.values[option] === undefined) {
      states.push(`own undefined ${option}`);
    }
  }

  if (plan.child.outlet !== undefined) {
    states.push("named outlet");
  }

  return states;
}

const rawConstructed = [
  {
    name: "unwritten malformed keys beside a present pair",
    enters: [
      "malformed key omitted",
      "malformed key given undefined",
      "malformed key given an empty list",
    ],
    build: (h: History): History => ({
      ...h,
      outlet: false,
      parent: { ...plainDecl, search: [searchEntry("q", "plain", "present", [m("ok")])] },
      child: {
        ...h.child,
        search: [
          searchEntry("high\ud800", "plain", "omitted", []),
          searchEntry("low\udfff", "plain", "undefined", []),
          searchEntry("list\ud800", "array", "present", []),
        ],
      },
    }),
  },
  {
    name: "a param of one, two, three and four bytes",
    enters: ["two-byte text", "three-byte text", "four-byte text"],
    build: (h: History): History => ({
      ...h,
      child: {
        ...h.child,
        segments: [{ kind: "scalar", name: 0, text: "" }],
        params: [
          { codec: { kind: "string", members: ["m"] }, value: m("aé€😀") },
          h.child.params[1],
          h.child.params[2],
        ],
      },
    }),
  },
  {
    name: "literal marks beside escaped ASCII",
    enters: ["literal mark", "escaped ASCII"],
    build: (h: History): History => ({
      ...h,
      outlet: false,
      parent: null,
      child: {
        ...h.child,
        segments: [{ kind: "scalar", name: 0, text: "" }],
        params: [
          { codec: { kind: "string", members: ["m"] }, value: m("-_.!~*'@") },
          h.child.params[1],
          h.child.params[2],
        ],
        search: [searchEntry("q", "plain", "present", [m(" :+()")])],
      },
    }),
  },
  {
    name: "keys whose spellings sort differently",
    enters: ["spelled keys sort differently", "two-byte text"],
    build: (h: History): History => ({
      ...h,
      outlet: false,
      parent: null,
      child: {
        ...h.child,
        search: [
          searchEntry("Z", "plain", "present", [m("z")]),
          searchEntry("é", "plain", "present", [m("e")]),
        ],
      },
    }),
  },
  {
    name: "an array key with a repeated value",
    enters: ["repeated pair"],
    build: (h: History): History => ({
      ...h,
      outlet: false,
      parent: null,
      child: {
        ...h.child,
        search: [searchEntry("tag", "array", "present", [m("x"), m("y"), m("x")])],
      },
    }),
  },
  {
    name: "an empty fragment",
    enters: ["empty fragment"],
    build: (h: History): History => ({
      ...h,
      outlet: false,
      child: { ...h.child, fragments: [""], fragment: 0 },
    }),
  },
  {
    name: "a named-outlet branch below an anchor",
    enters: ["named outlet"],
    build: (h: History): History => ({
      ...h,
      outlet: true,
      parent: { ...plainDecl, segments: [{ kind: "static", text: "pr@d", name: 0 }] },
    }),
  },
  {
    // A static word, a param, a catchall element, a key, a value, a list element and the
    // fragment, each holding all 128 ASCII code points: every byte meets the table once per role.
    name: "every ASCII character in every component",
    enters: ["every ASCII character", "literal mark", "escaped ASCII"],
    build: (h: History): History => ({
      ...h,
      outlet: false,
      parent: null,
      child: {
        ...h.child,
        segments: [
          { kind: "static", name: 0, text: allAscii },
          { kind: "scalar", name: 0, text: "" },
        ],
        params: [{ codec: stringCodec, value: m(allAscii) }, h.child.params[1], h.child.params[2]],
        catchall: true,
        catchallCodec: stringCodec,
        catchallValues: [m(allAscii), m("x")],
        search: [
          searchEntry(allAscii, "plain", "present", [m(allAscii)]),
          searchEntry("list", "array", "present", [m(allAscii), m("$*")]),
        ],
        fragments: [allAscii],
        fragment: 0,
      },
    }),
  },
  {
    name: "a decomposed accent beside the precomposed one in every component",
    enters: ["decomposed text", "two-byte text"],
    build: (h: History): History => ({
      ...h,
      outlet: false,
      parent: null,
      child: {
        ...h.child,
        segments: [
          { kind: "static", name: 0, text: "e\u0301" },
          { kind: "scalar", name: 0, text: "" },
        ],
        params: [{ codec: stringCodec, value: m("e\u0301") }, h.child.params[1], h.child.params[2]],
        catchall: true,
        catchallCodec: stringCodec,
        catchallValues: [m("é"), m("e\u0301")],
        search: [
          searchEntry("e\u0301", "plain", "present", [m("é")]),
          searchEntry("é", "array", "present", [m("e\u0301"), m("é")]),
        ],
        fragments: ["e\u0301"],
        fragment: 0,
      },
    }),
  },
  {
    // Parent and child keys whose code-unit order no rival order matches.
    name: "rival key orders across the chain",
    enters: rivalOrders.map(([state]) => state),
    build: (h: History): History => rivalKeysHistory(h),
  },
  {
    name: "application codecs in every position",
    enters: ["application text in the path", "application text in the query"],
    build: (h: History): History => applicationHistory(h),
  },
  {
    // The neighbor: an application codec whose text is the value as given passes as well.
    name: "an application codec writing the value as given",
    enters: ["application text as given"],
    build: (h: History): History => ({
      ...h,
      outlet: false,
      child: {
        ...h.child,
        search: [searchEntry("n", "plain", "present", [m("1")], { kind: "app", members: [""] })],
      },
    }),
  },
];

/** A calibration's wrong URL: the clean trace's URL, rewritten. */
function rewriteUrl(rewrite: (url: string) => string) {
  return (trace: ReadonlyArray<Observation>): Observation[] =>
    trace.map((o) =>
      o.checkpoint === "createUrl"
        ? { ...o, value: { url: rewrite((o.value as { url: string }).url) } }
        : o,
    );
}

/** The URL with its query pairs reordered or filtered by `pick`. */
function rewriteQuery(pick: (pairs: string[]) => string[]) {
  return rewriteUrl((url) => {
    const [beforeHash, ...hash] = url.split("#");
    const [path, query] = beforeHash.split("?");
    const fragment = hash.length > 0 ? `#${hash.join("#")}` : "";

    return `${path}?${pick(query.split("&")).join("&")}${fragment}`;
  });
}

oracleProperty({
  id: "createUrl raw spelling",
  law: {
    statement:
      "For every chain, values record and target the read back law takes, createUrl returns exactly the chain's segments joined by /, a named-outlet branch as (outlet:group) below its anchor or at the root, then ? and one key=value pair per present value in query order, then # and the fragment when one is given (an own undefined search record or fragment the destination declares is none given), where each static word, codec text, key, value and fragment is spelled as its UTF-8 bytes, each %HH in uppercase hex except ASCII letters, digits and - _ . ! ~ * ', with no normalization; the delimiters and the outlet name are written as they are.",
    authority:
      'SPEC §5 "Serialization"; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: createUrl\'s exact component spelling is public from 1.0, and Angular stays free to spell the same tree its own way; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: an explicitly undefined search object or fragment counts as omitted where the destination declares that slot.',
    limits:
      "Not localeUrls, which spells by the same rules over a locale table; not ill-formed text that must be written, which the rejections law judges; not how Angular, RouterLink or the address bar spell the same tree.",
  },
  owns: ["_core/src/url.ts#createUrl"],
  histories: {
    arbitrary: rawHistory,
    runs: 50,
    fixedSeeds: [1],
    states: [
      "malformed key omitted",
      "malformed key given undefined",
      "malformed key given an empty list",
      "two-byte text",
      "three-byte text",
      "four-byte text",
      "literal mark",
      "escaped ASCII",
      ...rivalOrders.map(([state]) => state),
      "repeated pair",
      "empty fragment",
      "named outlet",
      "every ASCII character",
      "decomposed text",
      "application text in the path",
      "application text in the query",
      "application text as given",
      "own undefined search",
      "own undefined fragment",
    ],
    constructed: [
      // Each keeps the options its state needs; the last one passes both as an own undefined.
      ...rawConstructed.map((entry) => ({
        ...entry,
        build: (h: RawHistory): RawHistory => ({ ...entry.build(h), slots: givenSlots }),
      })),
      {
        // "Omit search keys that are absent", and an absent fragment writes no `#`: an own
        // undefined record or fragment the destination declares is one left out.
        name: "an own undefined search record and fragment",
        enters: ["own undefined search", "own undefined fragment"],
        build: (h: RawHistory): RawHistory => ({
          ...h,
          slots: { search: "undefined", fragment: "undefined" },
          outlet: false,
          parent: { ...plainDecl, search: [searchEntry("b", "plain", "present", [m("1")])] },
          child: {
            ...h.child,
            search: [searchEntry("a", "array", "present", [m("2")])],
            fragments: ["f"],
            fragment: 0,
          },
        }),
      },
    ],
  },
  resolve: (history: RawHistory) => withSlots(resolve(history), history.slots),
  model: (plan) => ({ url: expectedUrl(plan) }),
  reached: (plan) => rawStates(plan),
  driver,
  check: (_plan, trace, expected) => {
    const created = at(trace, "createUrl") as { url?: string } | undefined;

    if (!created || created.url === undefined) {
      return violation(
        "createUrl",
        `createUrl did not return a URL: ${JSON.stringify(at(trace, "declare") ?? created)}`,
        "raw spelling",
      );
    }

    return differs("createUrl", "raw spelling", { url: created.url }, expected) ?? pass;
  },
  calibrations: [
    {
      name: "an own undefined fragment written as text",
      law: "raw spelling",
      history: { constructed: "an own undefined search record and fragment" },
      corrupt: rewriteUrl((url) => `${url}#undefined`),
    },
    {
      name: "escapes in lowercase hex",
      law: "raw spelling",
      history: { constructed: "a param of one, two, three and four bytes" },
      corrupt: rewriteUrl((url) => url.replace(/%[0-9A-F]{2}/g, (escape) => escape.toLowerCase())),
    },
    {
      name: "escapes encoded twice",
      law: "raw spelling",
      history: { constructed: "a param of one, two, three and four bytes" },
      corrupt: rewriteUrl((url) => url.replaceAll("%", "%25")),
    },
    {
      name: "a space written as +",
      law: "raw spelling",
      history: { constructed: "literal marks beside escaped ASCII" },
      corrupt: rewriteUrl((url) => url.replaceAll("%20", "+")),
    },
    {
      name: "a colon left as it is",
      law: "raw spelling",
      history: { constructed: "literal marks beside escaped ASCII" },
      corrupt: rewriteUrl((url) => url.replaceAll("%3A", ":")),
    },
    {
      name: "an @ left as it is",
      law: "raw spelling",
      history: { constructed: "literal marks beside escaped ASCII" },
      corrupt: rewriteUrl((url) => url.replaceAll("%40", "@")),
    },
    {
      name: "a literal mark escaped",
      law: "raw spelling",
      history: { constructed: "literal marks beside escaped ASCII" },
      corrupt: rewriteUrl((url) => url.replace("!", "%21")),
    },
    {
      name: "pairs sorted by their spelled keys",
      law: "raw spelling",
      history: { constructed: "keys whose spellings sort differently" },
      corrupt: rewriteQuery((pairs) => [...pairs].sort()),
    },
    {
      name: "a repeated pair written once",
      law: "raw spelling",
      history: { constructed: "an array key with a repeated value" },
      corrupt: rewriteQuery((pairs) => [...new Set(pairs)]),
    },
    {
      name: "an empty fragment dropped",
      law: "raw spelling",
      history: { constructed: "an empty fragment" },
      corrupt: rewriteUrl((url) => url.replace(/#$/, "")),
    },
    {
      name: "an outlet group with escaped delimiters",
      law: "raw spelling",
      history: { constructed: "a named-outlet branch below an anchor" },
      corrupt: rewriteUrl((url) => url.replace("(", "%28")),
    },
    {
      name: "a DEL left as it is",
      law: "raw spelling",
      history: { constructed: "every ASCII character in every component" },
      corrupt: rewriteUrl((url) => url.replaceAll("%7F", "\x7F")),
    },
    {
      name: "a decomposed accent composed",
      law: "raw spelling",
      history: { constructed: "a decomposed accent beside the precomposed one in every component" },
      corrupt: rewriteUrl((url) => url.replaceAll("e%CC%81", "%C3%A9")),
    },
    {
      name: "pairs sorted case-insensitively",
      law: "raw spelling",
      history: { constructed: "rival key orders across the chain" },
      corrupt: rewriteQuery((pairs) =>
        [...pairs].sort((a, b) =>
          byCodeUnits(
            decodeURIComponent(a.split("=")[0]).toLowerCase(),
            decodeURIComponent(b.split("=")[0]).toLowerCase(),
          ),
        ),
      ),
    },
    {
      name: "the value written instead of the application's text",
      law: "raw spelling",
      history: { constructed: "application codecs in every position" },
      corrupt: rewriteUrl((url) => url.replaceAll("sku%2F", "")),
    },
  ],
});

oracleProperty({
  id: "createUrl query order",
  law: {
    statement:
      "For every URL createUrl returns, the query holds one key=value pair per present value, keys in global sorted order across the chain, an array key's pairs together in array order, and no ? when no value is present.",
    authority:
      'createUrl JSDoc (_core/src/url.ts): "Search keys are globally sorted; omitted and undefined values are left out. An arrayParam key writes one pair per element in array order, and nothing for []."',
    limits:
      'Sorting is JavaScript\'s default string order (UTF-16 code units), which is what "globally sorted" means here.',
  },
  owns: ["_core/src/url.ts#createUrl"],
  histories: {
    arbitrary: historyDraw,
    runs: 100,
    fixedSeeds: [1],
    states: ["sorted across the chain", "no query", ...rivalOrders.map(([state]) => state)],
    constructed: [
      {
        // Parent and child keys whose code-unit order no rival order matches.
        name: "rival key orders across the chain",
        enters: ["sorted across the chain", ...rivalOrders.map(([state]) => state)],
        build: (h: History): History => rivalKeysHistory(h),
      },
      {
        name: "a child key sorting before its parent's",
        enters: ["sorted across the chain"],
        build: (h: History): History => ({
          ...h,
          outlet: false,
          parent: { ...plainDecl, search: [searchEntry("b", "plain", "present", [m("1")])] },
          child: { ...h.child, search: [searchEntry("a", "array", "present", [m("2"), m("3")])] },
        }),
      },
      {
        name: "no value present",
        enters: ["no query"],
        build: (h: History): History => ({ ...h, parent: null, child: { ...h.child, search: [] } }),
      },
    ],
  },
  resolve,
  model: (plan) => {
    const keys = expectedOrder(plan);

    return { question: keys.length > 0, keys };
  },
  reached: (plan) => {
    const keys = expectedOrder(plan);
    const parentKeys = new Set((plan.parent?.search ?? []).map((e) => e.key));
    const present = {
      parent: keys.filter((k) => parentKeys.has(k)),
      child: keys.filter((k) => !parentKeys.has(k)),
    };
    const states: string[] = [];

    if (keys.length === 0) {
      states.push("no query");
    }

    // A child key that sorts before a parent key: declaration order and sorted order differ.
    if (present.child.some((c) => present.parent.some((p) => c < p))) {
      states.push("sorted across the chain");
    }

    for (const [state, order] of rivalOrders) {
      if (differsFromKeyOrder(keys, order)) {
        states.push(state);
      }
    }

    return states;
  },
  driver,
  check: (_plan, trace, expected) => {
    const order = at(trace, "order");

    if (order === undefined) {
      return violation(
        "order",
        `createUrl did not return a URL: ${JSON.stringify(at(trace, "createUrl") ?? at(trace, "declare"))}`,
        "query order",
      );
    }

    return differs("order", "query order", order, expected) ?? pass;
  },
  calibrations: [
    {
      name: "the pairs in declaration order",
      law: "query order",
      history: { constructed: "a child key sorting before its parent's" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "order"
            ? {
                ...o,
                value: {
                  ...(o.value as { keys: string[] }),
                  keys: [...(o.value as { keys: string[] }).keys].reverse(),
                },
              }
            : o,
        ),
    },
    {
      name: "the keys in an object's order",
      law: "query order",
      history: { constructed: "rival key orders across the chain" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "order"
            ? {
                ...o,
                value: {
                  ...(o.value as { keys: string[] }),
                  keys: [...(o.value as { keys: string[] }).keys].sort(rivalOrders[1][1]),
                },
              }
            : o,
        ),
    },
  ],
});
