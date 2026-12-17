/**
 * This oracle owns `createUrl`'s promise for the URL it builds and the errors it throws: the
 * URL's exact text, what Angular reads back from it, its query order, and each rejection's class,
 * timing and facts, checked on what `createUrl(target, values)` returns or throws. It owns
 * `_core/src/url.ts#createUrl`.
 *
 * ```ts
 * createUrl(product, { params: { productId: 42 }, fragment: "summary" }) // → "/products/42#summary", read back as 42 and "summary"
 * createUrl(docs, { params: { rest: ["a/b", "c@d é"] } }) // → "/docs/a%2Fb/c%40d%20%C3%A9", read back as ["a/b", "c@d é"]
 * createUrl(list, { search: { tag: ["y", "x"], page: 2, q: undefined } }) // → "/list?page=2&tag=y&tag=x"
 * createUrl(chat, { params: { id: 7 }, fragment: "top" }) // → TypeError naming outlet chat, which takes params only
 * createUrl(product, { params: { productId: 42 } }) // → throws the very value it threw, when productId's stringify throws
 * ```
 *
 * Angular reads `/products/%40` and `/products/@` as the same id, so a URL that stopped escaping
 * `@` still reads back; and an application whose stringifier throws `failure` has to catch
 * `failure` itself, not an `Error` with its name and message.
 *
 * Three parts decide the URL: the chain (the declarations from the root to the destination,
 * whose segments and search keys a destination inherits), the codec texts (each value's
 * `stringify` output: a string as is, a number's JavaScript string, `"true"`/`"false"`, an
 * enum member), and the spelling (each component's UTF-8 bytes, `%HH` in uppercase hex, but
 * ASCII letters, digits and `-_.!~*'` as they are). The target doesn't: a destination, a route
 * declared with the same facts and the destination's route copy create the same URL.
 *
 * The laws. Read back: for every chain of static, `$param` and terminal `$rest[]` segments, in
 * the primary outlet or a named-outlet branch, every values record its codecs accept, and each
 * kind of target, the URL starts with exactly one `/` and names one URL on the app's origin, a
 * named-outlet branch sits at its anchor's level with no other branch, and Angular's
 * `UrlSerializer` and the router's readers read it as the same params, search and fragment,
 * `-0` as `0` and an omitted, `undefined` or `[]` key as absent, its fallback or `[]` (JSDoc,
 * README "Search params"). Raw spelling: the URL is exactly the chain's spelled segments joined
 * by `/`, a branch as `(outlet:group)` below its anchor, then `?` and the spelled pairs, then
 * `#` and the spelled fragment (SPEC §5 "Serialization"). Query order: one pair per present
 * value, keys sorted across the chain by UTF-16 code units, an array key's pairs together in
 * array order, no `?` without a pair. Rejections: every misuse SPEC §5 lists throws a genuine
 * TypeError, ill-formed Unicode a URIError; every target, record, key, fragment and cardinality
 * check comes before any application stringifier runs; and a stringifier's own throw reaches the
 * caller as the very value it threw, an Error or not. Diagnostic facts: an empty outlet group's
 * error names its outlet and its target (the generated id, or an authored route's local path),
 * and a search or fragment on a named-outlet destination names the outlet and its params-only
 * rule, in any wording.
 *
 * How the oracle knows: the model predicts from the plan alone, with the documented codec texts,
 * an independent UTF-8 byte table for the spelling (never `encodeURIComponent`), the decoded
 * segments and query pairs Angular's parser yields, and the values the router's readers
 * (`pathJobs`, `parseSearch`) return. The driver declares the chain with `defineDestination`, as
 * generated `destination.generated.ts` files do, and, for the other targets, with `defineRoute`
 * or `routeOf`; records the raw string before anything parses it; resolves it against a page of
 * the app with the WHATWG `URL`; and parses it with Angular 22.3's `DefaultUrlSerializer`, the
 * one `Router.parseUrl` uses, as a separate observation. For an error it records the brand
 * (`Error.isError` and the prototype, not the name), whether it is the codec's own throw by
 * `Object.is`, and how many times application stringifiers ran. The facts check finds the
 * target, then the outlet outside it, then the reason in what's left. The grammar draws text
 * from every well-formed string plus the characters Angular's parser splits on, numbers from
 * every finite double, and every built-in codec under `withFallback`, `arrayParam`, `retained`
 * and `remembered`.
 *
 * Limits: which error a call with two misuses throws. Wording beyond the facts, which SPEC
 * "Stability" calls illustrative. Codec aliases `createUrl` never writes (`numberParam` reading
 * `0x32`), the codecs' own promise. Search keys `""` and `__proto__`, which no declaration
 * accepts (`search-keys.oracle.test.ts`), and keys with a lone surrogate. An own
 * `fragment: undefined` on a primary destination, which `createUrl` rejects today as a fragment
 * it doesn't declare. `localeUrls`, which spells by the same rules over a locale table, and
 * `withSearch`'s retained keys, neither of which this oracle owns.
 */
import "@angular/compiler";
import { DefaultUrlSerializer, PRIMARY_OUTLET, type UrlSegmentGroup } from "@angular/router";
import { differs, oracleProperty, pass, violation, type Observation } from "@tanstack/oracles";
import fc from "fast-check";
import {
  arrayParam,
  booleanParam,
  createUrl,
  defineDestination,
  defineRoute,
  enumParam,
  numberParam,
  remembered,
  retained,
  routeOf,
  stringParam,
  withFallback,
  type ParamCodec,
} from "../_core/src/index.js";
import { parseSearch, pathJobs, runPathJobs } from "../_generated/src/inputs.js";

// ---------------------------------------------------------------------------------------------
// The history grammar. Text mixes every well-formed string with the characters Angular's URL
// parser splits on or decodes specially, so both kinds reach every position.

const special = [
  "/",
  "?",
  "#",
  "&",
  "=",
  "+",
  "%",
  "(",
  ")",
  ";",
  ":",
  "@",
  ",",
  "$",
  " ",
  ".",
  "~",
  "-",
  "_",
  "!",
  "*",
  "'",
  "a",
  "Z",
  "b",
  "é",
  "€",
  "😀",
  "%2F",
  "%25",
  "\t",
];
const text = fc.oneof(
  fc.string({ unit: "binary", maxLength: 6 }),
  fc.string({ unit: fc.constantFrom(...special), maxLength: 8 }),
);
const number = fc.oneof(
  fc.integer({ min: -1000, max: 1000 }),
  fc.double({ noNaN: true, noDefaultInfinity: true }),
  fc.constant(-0),
);
const material = fc.record({ s: text, n: number, b: fc.boolean(), e: fc.nat(7) });
// The grammar draws the built-in codecs; the rejections law adds the application ones.
const kind: fc.Arbitrary<Kind> = fc.constantFrom("string", "number", "boolean", "enum");
const codecDraw = fc.record({ kind, members: fc.array(text, { minLength: 1, maxLength: 3 }) });
const searchDraw = fc.record({
  key: text,
  codec: codecDraw,
  wrap: fc.constantFrom("plain", "fallback", "array"),
  fallback: material,
  retained: fc.boolean(),
  remembered: fc.boolean(),
  presence: fc.constantFrom("present", "omitted", "undefined"),
  values: fc.array(material, { maxLength: 3 }),
});
const declDraw = fc.record({
  // A segment's `name` picks one of three param slots, so a name can repeat in one path.
  segments: fc.array(
    fc.record({ kind: fc.constantFrom("static", "scalar"), name: fc.nat(2), text }),
    { maxLength: 3 },
  ),
  params: fc.array(fc.record({ codec: codecDraw, value: material }), {
    minLength: 3,
    maxLength: 3,
  }),
  catchall: fc.boolean(),
  catchallCodec: codecDraw,
  catchallValues: fc.array(material, { maxLength: 3 }),
  search: fc.array(searchDraw, { maxLength: 3 }),
  fragments: fc.array(text, { maxLength: 2 }),
  fragment: fc.option(fc.nat(3)),
});
// Generated ids are source paths. Some name an outlet the grammar draws, so an error that names
// the outlet only inside the id can't pass for one that names the outlet.
const outletNames = ["detail", "chat", "side_panel"] as const;
const destinationIds = [
  "src/routes/gallery/index/route.ts",
  "src/routes/catalog/panel/route.ts",
  "src/routes/detail/route.ts",
  "src/routes/chat/$parts[]/route.ts",
  "src/routes/side_panel/x/route.ts",
] as const;
const anchorId = "src/routes/anchor/route.ts";
// The target createUrl takes: the destination, a route declared with the same facts, or a route
// copy of the destination, as a generated `route.generated.ts` makes one.
const historyDraw = fc.record({
  parent: fc.option(declDraw),
  child: declDraw,
  outlet: fc.boolean(),
  outletName: fc.constantFrom(...outletNames),
  id: fc.constantFrom(...destinationIds),
  target: fc.constantFrom("destination", "route", "copy"),
});

type History = typeof historyDraw extends fc.Arbitrary<infer H> ? H : never;
type Decl = History["child"];
type Material = Decl["params"][number]["value"];
type CodecDraw = Decl["params"][number]["codec"];

// ---------------------------------------------------------------------------------------------
// The plan: legal declarations and values, resolved from a history. Legality lives here: a
// static word or path text the path grammar forbids gets a letter added, search keys are unique
// across the chain, and a named-outlet branch has a nonempty group and takes params only.

// "lenient", "nonstring" and "failing" are application codecs only the rejections law declares.
type Kind = "string" | "number" | "boolean" | "enum" | "lenient" | "nonstring" | "failing";
// The genuine targets, and the lookalikes only the rejections law passes.
type Target = "destination" | "route" | "copy" | "spread" | "null" | "text";
type Value = string | number | boolean;
interface CodecSpec {
  readonly kind: Kind;
  readonly members: readonly string[];
}
type SegmentPlan =
  | { readonly kind: "static"; readonly text: string }
  | { readonly kind: "scalar" | "catchall"; readonly name: string };
interface SearchPlan {
  readonly key: string;
  readonly codec: CodecSpec;
  readonly wrap: "plain" | "fallback" | "array";
  readonly fallback: Value;
  readonly retained: boolean;
  readonly remembered: string | undefined;
}
interface DeclPlan {
  readonly path: string;
  readonly segments: readonly SegmentPlan[];
  readonly params: Readonly<Record<string, CodecSpec>>;
  readonly search: readonly SearchPlan[];
  readonly fragments: readonly string[];
  readonly outlet: string | undefined;
}
interface Values {
  params?: Record<string, Value | Value[]>;
  search?: Record<string, Value | Value[] | undefined>;
  // A string on every legal plan; the rejections law passes others.
  fragment?: unknown;
  [misused: string]: unknown;
}
interface Plan {
  readonly parent: DeclPlan | undefined;
  readonly child: DeclPlan;
  readonly values: Values;
  /** What createUrl takes instead of `values`: a non-record only the rejections law passes. */
  readonly passed?: { readonly value: unknown };
  readonly target: Target;
  /** The destination's generated id. */
  readonly id: string;
  /** Which of `throwables` a "failing" codec throws; only the rejections law declares one. */
  readonly throws?: number;
}

const forbiddenStatic = new Set(["", ".", "..", "*", "**"]);

function staticWord(raw: string): string {
  const word = raw.replaceAll("/", "");

  return forbiddenStatic.has(word) || word.startsWith(":") || word.startsWith("$")
    ? `w${word}`
    : word;
}

function pathText(raw: string): string {
  return raw === "" || raw === "." || raw === ".." ? `${raw}x` : raw;
}

function codecSpec(draw: CodecDraw, path: boolean): CodecSpec {
  const members = path ? draw.members.map(pathText) : [...draw.members];

  return { kind: draw.kind as Kind, members };
}

function valueOf(spec: CodecSpec, m: Material, path: boolean): Value {
  switch (spec.kind) {
    case "string":
      return path ? pathText(m.s) : m.s;
    case "number":
      return m.n;
    case "boolean":
      return m.b;
    case "enum":
      return spec.members[m.e % spec.members.length];
    case "lenient":
    case "nonstring":
    case "failing":
      return m.s;
  }
}

function resolveDecl(
  draw: Decl,
  prefix: string,
  catchall: boolean,
  taken: Set<string>,
  ids: { next: number },
): { decl: DeclPlan; params: Record<string, Value | Value[]>; search: SearchValues } {
  const segments: SegmentPlan[] = [];
  const params: Record<string, CodecSpec> = {};
  const values: Record<string, Value | Value[]> = {};

  for (const segment of draw.segments) {
    if (segment.kind === "static") {
      segments.push({ kind: "static", text: staticWord(segment.text) });

      continue;
    }

    const name = `${prefix}${segment.name}`;
    const slot = draw.params[segment.name];

    params[name] ??= codecSpec(slot.codec, true);
    values[name] ??= valueOf(params[name], slot.value, true);
    segments.push({ kind: "scalar", name });
  }

  if (catchall) {
    const name = `${prefix}rest`;

    params[name] = codecSpec(draw.catchallCodec, true);
    values[name] = draw.catchallValues.map((m) => valueOf(params[name], m, true));
    segments.push({ kind: "catchall", name });
  }

  const search: SearchPlan[] = [];
  const searchValues: SearchValues = [];

  for (const entry of draw.search) {
    // No declaration accepts "" or "__proto__" (search-keys.oracle.test.ts).
    let key = entry.key === "" || entry.key === "__proto__" ? `k${entry.key}` : entry.key;

    while (taken.has(key)) {
      key = `${key}~`;
    }

    taken.add(key);

    const codec = codecSpec(entry.codec, false);
    const plan: SearchPlan = {
      key,
      codec,
      wrap: entry.wrap as SearchPlan["wrap"],
      fallback: valueOf(codec, entry.fallback, false),
      retained: entry.retained,
      remembered: entry.remembered ? `id${ids.next++}` : undefined,
    };

    search.push(plan);

    if (entry.presence === "omitted") {
      continue;
    }

    if (entry.presence === "undefined") {
      searchValues.push([key, undefined]);
    } else if (plan.wrap === "array") {
      searchValues.push([key, entry.values.map((m) => valueOf(codec, m, false))]);
    } else {
      searchValues.push([key, valueOf(codec, entry.values[0] ?? entry.fallback, false)]);
    }
  }

  const path = segments
    .map((s) =>
      s.kind === "static" ? s.text : s.kind === "scalar" ? `$${s.name}` : `$${s.name}[]`,
    )
    .join("/");

  return {
    decl: { path, segments, params, search, fragments: [...draw.fragments], outlet: undefined },
    params: values,
    search: searchValues,
  };
}

type SearchValues = [string, Value | Value[] | undefined][];

function resolve(history: History): Plan {
  const taken = new Set<string>();
  const ids = { next: 0 };
  const parent = history.parent ? resolveDecl(history.parent, "a", false, taken, ids) : undefined;
  const child = resolveDecl(history.child, "c", history.child.catchall, taken, ids);
  let childDecl = child.decl;
  const values: Values = {};
  const params = { ...parent?.params, ...child.params };
  let search: SearchValues = [...(parent?.search ?? []), ...child.search];

  if (history.outlet) {
    // A branch root needs a nonempty group and declares no search or fragments; its URL
    // takes params only.
    let segments = childDecl.segments;

    if (segments.length === 0) {
      segments = [{ kind: "static", text: "o" }];
    }

    const rest = segments.at(-1);

    if (
      segments.length === 1 &&
      rest?.kind === "catchall" &&
      (params[rest.name] as Value[]).length === 0
    ) {
      params[rest.name] = [
        valueOf(childDecl.params[rest.name], history.child.params[0].value, true),
      ];
    }

    childDecl = {
      ...childDecl,
      segments,
      path: segments
        .map((s) =>
          s.kind === "static" ? s.text : s.kind === "scalar" ? `$${s.name}` : `$${s.name}[]`,
        )
        .join("/"),
      search: [],
      fragments: [],
      outlet: history.outletName,
    };
    search = [];
  } else {
    const fragment = history.child.fragment;

    if (fragment !== null && childDecl.fragments.length > 0) {
      values.fragment = childDecl.fragments[fragment % childDecl.fragments.length];
    }
  }

  if (Object.keys(params).length > 0) {
    values.params = params;
  }

  if (!history.outlet && [...(parent?.decl.search ?? []), ...childDecl.search].length > 0) {
    values.search = Object.fromEntries(search);
  }

  return { parent: parent?.decl, child: childDecl, values, target: history.target, id: history.id };
}

// ---------------------------------------------------------------------------------------------
// The model. Each rule is a sentence of a law; it reads only the plan.

/** A value's codec text: "a string as is, a number's JavaScript string, true/false" (codecs.ts). */
function codecText(value: Value): string {
  return String(value);
}

/** What a codec parses its own text back to: the value, with `-0` as `0` (numberParam's JSDoc). */
function readValue(value: Value): Value {
  return value === 0 ? 0 : value;
}

function segmentTexts(decl: DeclPlan, params: Values["params"]): string[] {
  const texts: string[] = [];

  for (const segment of decl.segments) {
    if (segment.kind === "static") {
      texts.push(segment.text);
    } else if (segment.kind === "scalar") {
      texts.push(codecText(params![segment.name] as Value));
    } else {
      texts.push(...(params![segment.name] as Value[]).map(codecText));
    }
  }

  return texts;
}

function chainSearch(plan: Plan): SearchPlan[] {
  return [...(plan.parent?.search ?? []), ...plan.child.search];
}

/** The present values of each key, as their codec texts: one per element for an array key. */
function presentTexts(plan: Plan): [string, string[]][] {
  const pairs: [string, string[]][] = [];
  const search = plan.values.search ?? {};

  for (const key of Object.keys(search)) {
    const value = search[key];

    if (value === undefined) {
      continue;
    }

    const texts = Array.isArray(value) ? value.map(codecText) : [codecText(value)];

    if (texts.length > 0) {
      pairs.push([key, texts]);
    }
  }

  return pairs;
}

interface Read {
  primary: string[];
  outlet: string[] | null;
  /** Every named outlet anywhere in the parsed tree: the branch's alone, "with no other branch". */
  outlets: string[];
  query: [string, string[]][];
  fragment: string | null;
  params: [string, Value | Value[]][];
  search: [string, Value | Value[]][];
}

function byKey<T>(entries: [string, T][]): [string, T][] {
  return entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

function expectedRead(plan: Plan): Read {
  const { parent, child, values } = plan;
  const parentTexts = parent ? segmentTexts(parent, values.params) : [];
  const childTexts = segmentTexts(child, values.params);
  const given = values.search ?? {};
  const search: [string, Value | Value[]][] = [];

  for (const entry of chainSearch(plan)) {
    const value = Object.hasOwn(given, entry.key) ? given[entry.key] : undefined;

    if (entry.wrap === "array") {
      // "[] and undefined leave the key out, so an empty list and a missing key share one URL."
      search.push([entry.key, ((value as Value[] | undefined) ?? []).map(readValue)]);
    } else if (value !== undefined) {
      search.push([entry.key, readValue(value as Value)]);
    } else if (entry.wrap === "fallback") {
      // "The fallback is returned as is."
      search.push([entry.key, entry.fallback]);
    }
  }

  return {
    primary: child.outlet ? parentTexts : [...parentTexts, ...childTexts],
    outlet: child.outlet ? childTexts : null,
    // SPEC §5: a named-outlet destination's URL has its branch "with no other branch".
    outlets: child.outlet ? [child.outlet] : [],
    query: byKey(presentTexts(plan)),
    fragment: (values.fragment as string | undefined) ?? null,
    params: byKey(
      Object.entries(values.params ?? {}).map(([k, v]): [string, Value | Value[]] => [
        k,
        Array.isArray(v) ? v.map(readValue) : readValue(v),
      ]),
    ),
    search: byKey(search),
  };
}

/** The query's keys in URL order: each present key, sorted, once per value. */
function expectedOrder(plan: Plan): string[] {
  const pairs = presentTexts(plan);
  const keys = pairs.map(([key]) => key).sort();

  return keys.flatMap((key) => pairs.find(([k]) => k === key)![1].map(() => key));
}

/** A code point's UTF-8 bytes (RFC 3629 §3). */
function utf8(codePoint: number): number[] {
  if (codePoint < 0x80) {
    return [codePoint];
  }

  if (codePoint < 0x800) {
    return [0xc0 | (codePoint >> 6), 0x80 | (codePoint & 0x3f)];
  }

  if (codePoint < 0x10000) {
    return [0xe0 | (codePoint >> 12), 0x80 | ((codePoint >> 6) & 0x3f), 0x80 | (codePoint & 0x3f)];
  }

  return [
    0xf0 | (codePoint >> 18),
    0x80 | ((codePoint >> 12) & 0x3f),
    0x80 | ((codePoint >> 6) & 0x3f),
    0x80 | (codePoint & 0x3f),
  ];
}

// SPEC §5 "Serialization": these stay as they are; every other byte is `%HH` in uppercase hex.
const literalMarks = new Set(["-", "_", ".", "!", "~", "*", "'"]);

function isLiteral(character: string): boolean {
  return /^[A-Za-z0-9]$/.test(character) || literalMarks.has(character);
}

/** A component's spelling: its text's UTF-8 bytes, with no normalization. */
function spell(text: string): string {
  let spelled = "";

  for (const character of text) {
    const codePoint = character.codePointAt(0)!;

    if (codePoint >= 0xd800 && codePoint <= 0xdfff) {
      // Ill-formed text is the rejections law's; no legal plan carries it.
      throw new Error(`a legal plan holds a lone surrogate: ${JSON.stringify(text)}`);
    }

    if (isLiteral(character)) {
      spelled += character;

      continue;
    }

    for (const byte of utf8(codePoint)) {
      spelled += `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
    }
  }

  return spelled;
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

// ---------------------------------------------------------------------------------------------
// The driver: the real declarations, createUrl, Angular's real parser and the router's readers.

const serializer = new DefaultUrlSerializer();
const appOrigin = "https://app.test";

/** An application's own stringify failure, which createUrl lets through unchanged. */
class StringifyFailure extends Error {
  override name = "StringifyFailure";
}

// What an application stringifier may throw: "Application stringifier failures propagate
// unchanged", whatever they are. Each call makes a fresh value, so only the value itself matches.
const throwables: ReadonlyArray<() => unknown> = [
  () => new StringifyFailure("stringify failed"),
  () => new TypeError("stringify failed"),
  () => ({ reason: "stringify failed" }),
  () => Symbol("stringify failed"),
  () => Number.NaN,
  () => -0,
  () => undefined,
  () => "stringify failed",
];

/**
 * What the application's codecs did during the current createUrl call: how many times their
 * stringify ran, and the value the failing one threw. The driver resets it before each call.
 */
const application = { calls: 0, throws: 0, thrown: [] as unknown[] };

// Stringifies anything, `undefined` included, so only createUrl's own check rejects a missing value.
const lenientCodec: ParamCodec<any> = {
  parse: (raw) => raw,
  stringify: (value) => {
    application.calls += 1;

    return String(value);
  },
};
const nonstringCodec: ParamCodec<any> = {
  parse: (raw) => raw,
  stringify: () => {
    application.calls += 1;

    return 42 as never;
  },
};
const failingCodec: ParamCodec<any> = {
  parse: (raw) => raw,
  stringify: () => {
    const value = throwables[application.throws]();

    application.calls += 1;
    application.thrown.push(value);

    throw value;
  },
};

function codecOf(spec: CodecSpec): ParamCodec<any> {
  switch (spec.kind) {
    case "string":
      return stringParam;
    case "number":
      return numberParam;
    case "boolean":
      return booleanParam;
    case "enum":
      return enumParam(spec.members);
    case "lenient":
      return lenientCodec;
    case "nonstring":
      return nonstringCodec;
    case "failing":
      return failingCodec;
  }
}

function searchCodec(entry: SearchPlan): ParamCodec<any> {
  let codec: ParamCodec<any> = codecOf(entry.codec);

  if (entry.wrap === "fallback") {
    codec = withFallback(codec as never, entry.fallback as never);
  } else if (entry.wrap === "array") {
    codec = arrayParam(codec as never);
  }

  if (entry.retained) {
    codec = retained(codec as never);
  }

  if (entry.remembered !== undefined) {
    codec = remembered(codec as never, entry.remembered);
  }

  return codec;
}

function facts(decl: DeclPlan): Record<string, unknown> {
  const facts: Record<string, unknown> = {};

  if (Object.keys(decl.params).length > 0) {
    facts.params = Object.fromEntries(Object.entries(decl.params).map(([k, s]) => [k, codecOf(s)]));
  }

  if (decl.search.length > 0) {
    facts.search = Object.fromEntries(decl.search.map((e) => [e.key, searchCodec(e)]));
  }

  if (decl.fragments.length > 0) {
    facts.fragments = decl.fragments;
  }

  if (decl.outlet !== undefined) {
    facts.outlet = decl.outlet;
  }

  return facts;
}

const errorClasses = [TypeError, URIError, RangeError, SyntaxError, Error];

/**
 * `Error.isError` (ES2026) reads the internal error slot, so neither a renamed object nor one
 * with a borrowed `Error` prototype passes. The ES2024 lib this package compiles with doesn't
 * declare it yet.
 */
const isError = (Error as unknown as { isError(this: void, value: unknown): value is Error })
  .isError;

/**
 * What a caller caught, as data: its class by brand and prototype, so an Error renamed
 * "TypeError" is still an Error; its message; and whether it is the value an application
 * stringifier threw during this call.
 */
function caught(error: unknown): { error: string; message: string; identical: boolean } {
  let kind = typeof error === "object" && error !== null ? "a non-Error object" : typeof error;
  let message = "";

  if (isError(error)) {
    const prototype: unknown = Object.getPrototypeOf(error);

    kind = errorClasses.find((kind) => kind.prototype === prototype)?.name ?? "an Error subclass";
    message = error.message;
  }

  const identical = application.thrown.some((value) => Object.is(value, error));

  return { error: kind, message, identical };
}

function plainEntries(record: Readonly<Record<string, unknown>>): [string, Value | Value[]][] {
  return byKey(
    Object.keys(record).map((key): [string, Value | Value[]] => {
      const value = record[key];

      return [key, Array.isArray(value) ? [...value] : (value as Value)];
    }),
  );
}

/** What createUrl takes for the plan's target; the readers always take the destinations. */
function targetOf(plan: Plan, parent: object | undefined, child: object): unknown {
  switch (plan.target) {
    case "destination":
      return child;
    case "route": {
      const parentRoute =
        plan.parent && defineRoute(plan.parent.path as never, facts(plan.parent) as never);

      return defineRoute(
        plan.child.path as never,
        { ...facts(plan.child), ...(parentRoute ? { parent: parentRoute } : {}) } as never,
      );
    }
    case "copy": {
      const parentCopy = parent && routeOf(defineRoute, parent as never);

      return routeOf(defineRoute, child as never, parentCopy as never);
    }
    case "spread":
      return { ...child };
    case "null":
      return null;
    case "text":
      return plan.child.path;
  }
}

function driver(plan: Plan, observe: (checkpoint: string, value: unknown) => void): void {
  let parent: object | undefined;
  let child: object;
  let target: unknown;

  application.throws = plan.throws ?? 0;

  try {
    parent =
      plan.parent &&
      defineDestination(plan.parent.path as never, facts(plan.parent) as never, anchorId);
    child = defineDestination(
      plan.child.path as never,
      { ...facts(plan.child), ...(parent ? { parent } : {}) } as never,
      plan.id,
    );
    target = targetOf(plan, parent, child);
  } catch (error) {
    observe("declare", caught(error));

    return;
  }

  let url: string;

  application.calls = 0;
  application.thrown = [];

  try {
    url = createUrl(target as never, (plan.passed ? plan.passed.value : plan.values) as never);
  } catch (error) {
    observe("createUrl", caught(error));
    observe("calls", application.calls);

    return;
  }

  observe("createUrl", { url });
  observe("calls", application.calls);

  // A root-relative URL names one URL on the app's origin from any of its pages: `//x` is a
  // network-path reference, even one that names the app's own host, and a page-relative `x`
  // resolves to a different URL from each page. The URL Standard's "path-absolute-URL string" is
  // a `/` not followed by another.
  try {
    const fromDeepPage = new URL(url, `${appOrigin}/deep/page?q=1#f`);
    const fromRoot = new URL(url, `${appOrigin}/`);
    const isPathAbsolute = url.startsWith("/") && !url.startsWith("//");
    // Values escape "(" and "/" (SPEC §5 "Serialization", step 2) and no segment is empty, so in
    // the path a bare "(" only opens an outlet group and a "//" only separates two outlets, which
    // Angular's parser would fold into one when they repeat a name.
    const path = url.split(/[?#]/)[0];
    const outletGroups = path.split("(").length - 1;
    const outletSeparators = path.slice(1).split("//").length - 1;

    observe("origin", {
      origin: fromDeepPage.origin,
      pageIndependent: fromDeepPage.href === fromRoot.href,
      pathAbsolute: isPathAbsolute,
      outletGroups,
      outletSeparators,
    });
  } catch (error) {
    observe("origin", caught(error));
  }

  // Query order, read off the URL text: each pair's decoded key, in order.
  const beforeHash = url.split("#")[0];
  const mark = beforeHash.indexOf("?");
  observe("order", {
    question: mark !== -1,
    keys:
      mark === -1
        ? []
        : beforeHash
            .slice(mark + 1)
            .split("&")
            .map((pair) => decodeURIComponent(pair.slice(0, pair.indexOf("=")))),
  });

  try {
    const tree = serializer.parse(url);
    const primary: UrlSegmentGroup | undefined = tree.root.children[PRIMARY_OUTLET];
    const outletName = plan.child.outlet;
    const parentCount = plan.parent?.segments.length ?? 0;
    // A branch sits in its anchor's group, `/products/(detail:…)`, or at the root, `/(chat:…)`;
    // read it only there, so a branch at the wrong level reads as missing.
    let outletGroup: UrlSegmentGroup | undefined;

    if (outletName && parentCount === 0) {
      outletGroup = tree.root.children[outletName];
    } else if (outletName) {
      outletGroup = primary?.children[outletName];
    }

    const primarySegments = primary?.segments ?? [];
    const parentSegments = outletName ? primarySegments : primarySegments.slice(0, parentCount);
    const childSegments = outletName
      ? (outletGroup?.segments ?? [])
      : primarySegments.slice(parentCount);
    const params = {
      ...(parent ? runPathJobs(pathJobs(parent as never, parentSegments)) : {}),
      ...runPathJobs(pathJobs(child as never, childSegments)),
    };
    const search = parseSearch(child as never, { queryParamMap: tree.queryParamMap });

    observe("read", {
      primary: primarySegments.map((s) => s.path),
      outlet: outletName ? (outletGroup?.segments.map((s) => s.path) ?? []) : null,
      outlets: namedOutlets(tree.root),
      query: byKey(
        Object.keys(tree.queryParams).map((k): [string, string[]] => [
          k,
          tree.queryParamMap.getAll(k),
        ]),
      ),
      fragment: tree.fragment,
      params: plainEntries(params),
      search: plainEntries(search),
    } satisfies Read);
  } catch (error) {
    observe("read", caught(error));
  }
}

/** The names of every named outlet below `group`, at any level, in tree order. */
function namedOutlets(group: UrlSegmentGroup): string[] {
  const names: string[] = [];

  for (const [name, child] of Object.entries(group.children)) {
    if (name !== PRIMARY_OUTLET) {
      names.push(name);
    }

    names.push(...namedOutlets(child));
  }

  return names;
}

function at(trace: ReadonlyArray<Observation>, checkpoint: string): unknown {
  return trace.find((o) => o.checkpoint === checkpoint)?.value;
}

// ---------------------------------------------------------------------------------------------
// Reach: what a plan enters, from the plan alone.

function reachedStates(plan: Plan): string[] {
  const states: string[] = [];
  const chain = [...(plan.parent?.segments ?? []), ...plan.child.segments];
  const params = plan.values.params ?? {};
  const allValues = [
    ...Object.values(params).flat(),
    ...Object.values(plan.values.search ?? {}).flat(),
  ];

  if (chain.some((s) => s.kind === "catchall" && (params[s.name] as Value[]).length >= 2)) {
    states.push("catchall");
  }

  if (plan.child.outlet) {
    states.push("named outlet");
  }

  if (plan.child.outlet && (plan.parent?.segments.length ?? 0) === 0) {
    states.push("root outlet");
  }

  if (plan.target === "route") {
    states.push("route target");
  }

  if (plan.target === "copy" && plan.parent) {
    states.push("route copy target");
  }

  if (chain.length === 0) {
    states.push("empty path");
  }

  const given = plan.values.search ?? {};
  const search = chainSearch(plan);

  if (
    search.some(
      (e) => e.wrap === "array" && ((given[e.key] as Value[] | undefined)?.length ?? 0) >= 2,
    )
  ) {
    states.push("array key");
  }

  if (search.some((e) => e.wrap === "fallback" && given[e.key] === undefined)) {
    states.push("fallback read");
  }

  if ((plan.parent?.search ?? []).some((e) => given[e.key] !== undefined)) {
    states.push("inherited search");
  }

  if (allValues.some((v) => typeof v === "string" && /[/?#&=+%()]/.test(v))) {
    states.push("reserved text");
  }

  if (allValues.some((v) => Object.is(v, -0))) {
    states.push("negative zero");
  }

  if (
    Object.values(given)
      .flat()
      .some((v) => v === "")
  ) {
    states.push("empty search text");
  }

  const names = plan.child.segments.flatMap((s) => (s.kind === "scalar" ? [s.name] : []));

  if (new Set(names).size < names.length) {
    states.push("repeated param");
  }

  return states;
}

// ---------------------------------------------------------------------------------------------
// Constructed histories. Each takes a generated history and changes only what its state needs.

const plainDecl: Decl = {
  segments: [],
  params: [
    { codec: { kind: "string", members: ["m"] }, value: { s: "v", n: 1, b: true, e: 0 } },
    { codec: { kind: "string", members: ["m"] }, value: { s: "v", n: 1, b: true, e: 0 } },
    { codec: { kind: "string", members: ["m"] }, value: { s: "v", n: 1, b: true, e: 0 } },
  ],
  catchall: false,
  catchallCodec: { kind: "string", members: ["m"] },
  catchallValues: [],
  search: [],
  fragments: [],
  fragment: null,
};

type SearchDraw = Decl["search"][number];

function searchEntry(
  key: string,
  wrap: SearchDraw["wrap"],
  presence: SearchDraw["presence"],
  values: Material[],
): SearchDraw {
  return {
    key,
    codec: { kind: "string", members: ["m"] },
    wrap,
    fallback: { s: "fb", n: 0, b: false, e: 0 },
    retained: false,
    remembered: false,
    presence,
    values,
  };
}

const m = (s: string, n = 1): Material => ({ s, n, b: true, e: 0 });

const readBackStates = [
  "catchall",
  "named outlet",
  "empty path",
  "array key",
  "fallback read",
  "inherited search",
  "reserved text",
  "negative zero",
  "repeated param",
  "root outlet",
  "route target",
  "route copy target",
  "empty search text",
] as const;

const readBackConstructed = [
  {
    name: "a catchall of two elements",
    enters: ["catchall"],
    build: (h: History): History => ({
      ...h,
      outlet: false,
      child: {
        ...h.child,
        catchall: true,
        catchallCodec: { kind: "string", members: ["m"] },
        catchallValues: [m("a/b"), m("c")],
      },
    }),
  },
  {
    name: "a named-outlet branch below an anchor",
    enters: ["named outlet"],
    build: (h: History): History => ({
      ...h,
      outlet: true,
      parent: { ...plainDecl, segments: [{ kind: "static", text: "prod", name: 0 }] },
    }),
  },
  {
    name: "a named-outlet branch at the root",
    enters: ["named outlet", "root outlet"],
    build: (h: History): History => ({ ...h, outlet: true, parent: null }),
  },
  {
    name: "a route declared with the same facts",
    enters: ["route target"],
    build: (h: History): History => ({ ...h, target: "route" }),
  },
  {
    name: "a route copy below its parent's copy",
    enters: ["route copy target"],
    build: (h: History): History => ({ ...h, target: "copy", parent: h.parent ?? plainDecl }),
  },
  {
    // "Present empty strings produce key=, including an empty-string array element" (SPEC §5 "Serialization").
    name: "an empty search text",
    enters: ["empty search text"],
    build: (h: History): History => ({
      ...h,
      outlet: false,
      parent: null,
      child: {
        ...h.child,
        search: [
          searchEntry("q", "plain", "present", [m("")]),
          searchEntry("tag", "array", "present", [m(""), m("x")]),
        ],
      },
    }),
  },
  {
    name: "the empty path",
    enters: ["empty path"],
    build: (h: History): History => ({
      ...h,
      outlet: false,
      parent: null,
      child: { ...h.child, segments: [], catchall: false },
    }),
  },
  {
    name: "an array key with two values",
    enters: ["array key"],
    build: (h: History): History => ({
      ...h,
      outlet: false,
      parent: null,
      child: { ...h.child, search: [searchEntry("tag", "array", "present", [m("y"), m("x")])] },
    }),
  },
  {
    name: "an omitted key with a fallback",
    enters: ["fallback read"],
    build: (h: History): History => ({
      ...h,
      outlet: false,
      parent: null,
      child: { ...h.child, search: [searchEntry("page", "fallback", "omitted", [])] },
    }),
  },
  {
    name: "a value for a key the parent owns",
    enters: ["inherited search"],
    build: (h: History): History => ({
      ...h,
      outlet: false,
      parent: { ...plainDecl, search: [searchEntry("b", "plain", "present", [m("1")])] },
    }),
  },
  {
    name: "a param holding every reserved character",
    enters: ["reserved text"],
    build: (h: History): History => ({
      ...h,
      child: {
        ...h.child,
        segments: [{ kind: "scalar", name: 0, text: "" }],
        params: [
          { codec: { kind: "string", members: ["m"] }, value: m("(/?#&=%+") },
          h.child.params[1],
          h.child.params[2],
        ],
      },
    }),
  },
  {
    name: "a number param of -0",
    enters: ["negative zero"],
    build: (h: History): History => ({
      ...h,
      child: {
        ...h.child,
        segments: [{ kind: "scalar", name: 0, text: "" }],
        params: [
          { codec: { kind: "number", members: ["m"] }, value: m("", -0) },
          h.child.params[1],
          h.child.params[2],
        ],
      },
    }),
  },
  {
    name: "one param in two positions",
    enters: ["repeated param"],
    build: (h: History): History => ({
      ...h,
      child: {
        ...h.child,
        segments: [
          { kind: "scalar", name: 0, text: "" },
          { kind: "static", name: 0, text: "cmp" },
          { kind: "scalar", name: 0, text: "" },
        ],
      },
    }),
  },
];

// The laws register in this order: the error laws first. Their histories stop at the first
// check, so they cost little, and the gap check charges a mutant's copy for every test it runs
// in file order: a law registered after the costly success-path laws could see a mutant only
// after its budget had run out.

// ---------------------------------------------------------------------------------------------
// Law 1: rejections. A misuse is applied to a legal plan; resolve first makes it applicable.

const misuses = [
  "missing param",
  "unknown param",
  "unknown search key",
  "non-array catchall",
  "non-array array key",
  "empty path text",
  "undeclared fragment",
  "wrong fragment type",
  "search in an outlet",
  "fragment in an outlet",
  "empty outlet group",
  "unknown option",
  "missing record",
  "malformed record",
  "inherited record",
  "unsupported key",
  "ill-formed Unicode",
  "nonstring codec output",
  "application stringify failure",
  "empty catchall element",
  "search without declarations",
  "params without declarations",
  "nongenuine target",
] as const;
type Misuse = (typeof misuses)[number];

/**
 * The misuses a check finds in the target, the records, their keys, the fragment or a
 * cardinality: SPEC §5 has every one of them throw before any stringifier runs. The others are
 * found in a stringifier's output, or after it, so they come after some calls.
 */
const checkedBeforeStringify: ReadonlySet<Misuse> = new Set<Misuse>([
  "missing param",
  "unknown param",
  "unknown search key",
  "non-array catchall",
  "non-array array key",
  "undeclared fragment",
  "wrong fragment type",
  "search in an outlet",
  "fragment in an outlet",
  "unknown option",
  "missing record",
  "malformed record",
  "inherited record",
  "unsupported key",
  "search without declarations",
  "params without declarations",
  "nongenuine target",
]);

const misuseDraw = fc.record({
  base: historyDraw,
  misuse: fc.constantFrom(...misuses),
  // Where the misuse goes: the URL options, the params or the search record, or a position.
  pick: fc.nat(2),
  // Which wrong value it uses, from the misuse's own list.
  variant: fc.nat(7),
});
type MisuseHistory = typeof misuseDraw extends fc.Arbitrary<infer H> ? H : never;
interface MisusePlan extends Plan {
  readonly misuse: Misuse;
}

const stringSlot: Decl["params"][number] = {
  codec: { kind: "string", members: ["m"] },
  value: m("v"),
};
const lenientSlot: Decl["params"][number] = {
  codec: { kind: "lenient", members: ["m"] },
  value: m("v"),
};
const nonstringSlot: Decl["params"][number] = {
  codec: { kind: "nonstring", members: ["m"] },
  value: m("v"),
};
const failingSlot: Decl["params"][number] = {
  codec: { kind: "failing", members: ["m"] },
  value: m("v"),
};

// Values no fragment may be: SPEC §5, "wrong fragment types". `undefined` isn't one of them here
// (the limits say why).
const wrongFragments: readonly unknown[] = [42, 0, true, null, {}, ["f"], Number.NaN, 1n];
// Values that aren't an own record, for each of the three records.
const malformedRecords: readonly unknown[] = [[], "text", 7, null, true, () => ({}), 1n, false];

function variantOf<T>(list: readonly T[], variant: number): T {
  return list[variant % list.length];
}

/** The record at `pick` (options, params or search), rebuilt by `change`; the others as they were. */
function changeRecord(
  plan: Plan,
  pick: number,
  change: (record: Record<string, unknown>) => unknown,
): Plan {
  const values = plan.values as Record<string, unknown>;

  if (pick === 0) {
    return { ...plan, passed: { value: change({ ...values }) } };
  }

  const key = pick === 1 ? "params" : "search";

  return {
    ...plan,
    values: { ...values, [key]: change({ ...(values[key] as Record<string, unknown>) }) },
  };
}

function resolveMisuse(history: MisuseHistory): MisusePlan {
  const h = history.base;
  const misuse = history.misuse as Misuse;
  const primary = { ...h, outlet: false };
  const withScalar = (d: Decl, slot = stringSlot): Decl => ({
    ...d,
    segments: [...d.segments, { kind: "scalar", name: 0, text: "" }],
    params: [slot, d.params[1], d.params[2]],
  });
  // A counted application codec in a second param, `c1`, so a stringifier that runs before the
  // misuse is found shows in the call count.
  const withCounted = (d: Decl): Decl => ({
    ...d,
    segments: [...d.segments, { kind: "scalar", name: 1, text: "" }],
    params: [d.params[0], lenientSlot, d.params[2]],
  });
  // A route with params and search, so a misuse can reach either record.
  const withRecords = (d: Decl): Decl => ({
    ...withCounted(d),
    search: [...d.search, searchEntry("q", "plain", "present", [m("v")])],
  });
  const counted = { ...primary, child: withCounted(primary.child) };

  switch (misuse) {
    case "missing param": {
      const plan = resolve({ ...counted, child: withScalar(counted.child, lenientSlot) });
      const { c0: _dropped, ...params } = plan.values.params!;

      return { ...plan, values: { ...plan.values, params }, misuse };
    }
    case "unknown param": {
      const plan = resolve(counted);

      return {
        ...plan,
        values: { ...plan.values, params: { ...plan.values.params, zz: "x" } },
        misuse,
      };
    }
    case "unknown search key": {
      const plan = resolve(counted);
      const keys = new Set(chainSearch(plan).map((e) => e.key));
      let key = "zz";

      while (keys.has(key)) {
        key = `${key}z`;
      }

      return {
        ...plan,
        values: { ...plan.values, search: { ...plan.values.search, [key]: "x" } },
        misuse,
      };
    }
    case "non-array catchall": {
      const plan = resolve({
        ...counted,
        child: { ...counted.child, catchall: true, catchallCodec: stringSlot.codec },
      });

      return {
        ...plan,
        values: { ...plan.values, params: { ...plan.values.params, crest: "x" } },
        misuse,
      };
    }
    case "non-array array key": {
      const plan = resolve({
        ...counted,
        child: {
          ...counted.child,
          search: [...counted.child.search, searchEntry("arr", "array", "present", [])],
        },
      });
      const key = plan.child.search.at(-1)!.key;

      return {
        ...plan,
        values: { ...plan.values, search: { ...plan.values.search, [key]: "x" } },
        misuse,
      };
    }
    case "empty path text": {
      const plan = resolve({ ...primary, child: withScalar(primary.child) });

      return {
        ...plan,
        values: {
          ...plan.values,
          params: { ...plan.values.params, c0: ["", ".", ".."][history.pick] },
        },
        misuse,
      };
    }
    case "undeclared fragment": {
      const plan = resolve(counted);
      let fragment = "f";

      while (plan.child.fragments.includes(fragment)) {
        fragment = `${fragment}f`;
      }

      return { ...plan, values: { ...plan.values, fragment }, misuse };
    }
    case "wrong fragment type": {
      // With or without declared names: a nonstring is never one of them.
      const plan = resolve(counted);

      return {
        ...plan,
        values: { ...plan.values, fragment: variantOf(wrongFragments, history.variant) },
        misuse,
      };
    }
    case "search in an outlet": {
      // Each form is an own `search` key, `undefined` included: the outlet takes params only.
      const plan = resolve({ ...h, outlet: true, child: withCounted(h.child) });
      const search: unknown = variantOf([{}, undefined, { q: "x" }, null], history.variant);

      return { ...plan, values: { ...plan.values, search: search as Values["search"] }, misuse };
    }
    case "fragment in an outlet": {
      const plan = resolve({ ...h, outlet: true, child: withCounted(h.child) });
      const fragment = variantOf(["f", "", undefined, 42, null], history.variant);

      return { ...plan, values: { ...plan.values, fragment }, misuse };
    }
    case "empty outlet group": {
      const plan = resolve({
        ...h,
        outlet: true,
        child: {
          ...h.child,
          segments: [],
          catchall: true,
          catchallCodec: stringSlot.codec,
          catchallValues: [m("a")],
        },
      });

      return {
        ...plan,
        values: { ...plan.values, params: { ...plan.values.params, crest: [] } },
        misuse,
      };
    }
    case "unknown option": {
      const plan = resolve(counted);

      return { ...plan, values: { ...plan.values, query: {} }, misuse };
    }
    case "missing record": {
      // No options record, or no params record on a route with params.
      const plan = resolve({ ...primary, child: withRecords(primary.child) });

      if (history.pick === 0) {
        return { ...plan, passed: { value: undefined }, misuse };
      }

      const { params: _params, ...values } = plan.values;

      return {
        ...plan,
        values: history.pick === 1 ? values : { ...values, params: undefined },
        misuse,
      };
    }
    case "malformed record": {
      const plan = resolve({ ...primary, child: withRecords(primary.child) });
      const value = variantOf(malformedRecords, history.variant);

      return { ...changeRecord(plan, history.pick, () => value), misuse };
    }
    case "inherited record": {
      // Own entries as before, but a prototype with an entry of its own.
      const plan = resolve({ ...primary, child: withRecords(primary.child) });
      const prototype = { inherited: "x" };

      return {
        ...changeRecord(plan, history.pick, (record) => Object.setPrototypeOf(record, prototype)),
        misuse,
      };
    }
    case "unsupported key": {
      // A non-enumerable own entry, or a symbol key.
      const plan = resolve({ ...primary, child: withRecords(primary.child) });
      const key = history.variant % 2 === 0 ? "hidden" : Symbol("key");

      return {
        ...changeRecord(plan, history.pick, (record) =>
          Object.defineProperty(record, key, { value: "x", enumerable: history.variant % 2 === 1 }),
        ),
        misuse,
      };
    }
    case "ill-formed Unicode": {
      // A lone surrogate in a param, a search value, or a fragment declared with one.
      const lone = "a\uD800";

      if (history.pick === 0) {
        const plan = resolve({ ...primary, child: withScalar(primary.child) });
        const params = { ...plan.values.params, c0: lone };

        return { ...plan, values: { ...plan.values, params }, misuse };
      }

      if (history.pick === 1) {
        const plan = resolve({
          ...primary,
          child: {
            ...primary.child,
            search: [...primary.child.search, searchEntry("q", "plain", "omitted", [])],
          },
        });
        const search = { ...plan.values.search, [plan.child.search.at(-1)!.key]: lone };

        return { ...plan, values: { ...plan.values, search }, misuse };
      }

      const plan = resolve(primary);

      return {
        ...plan,
        child: { ...plan.child, fragments: [...plan.child.fragments, lone] },
        values: { ...plan.values, fragment: lone },
        misuse,
      };
    }
    case "nonstring codec output": {
      return {
        ...resolve({ ...primary, child: withScalar(primary.child, nonstringSlot) }),
        misuse,
      };
    }
    case "application stringify failure": {
      return {
        ...resolve({ ...primary, child: withScalar(primary.child, failingSlot) }),
        throws: history.variant % throwables.length,
        misuse,
      };
    }
    case "empty catchall element": {
      const plan = resolve({
        ...primary,
        child: { ...primary.child, catchall: true, catchallCodec: stringSlot.codec },
      });
      const crest = [[""], ["a", "."], ["..", "b"]][history.pick];

      return {
        ...plan,
        values: { ...plan.values, params: { ...plan.values.params, crest } },
        misuse,
      };
    }
    case "search without declarations": {
      const plan = resolve({
        ...counted,
        parent: counted.parent && { ...counted.parent, search: [] },
        child: { ...counted.child, search: [] },
      });

      return { ...plan, values: { ...plan.values, search: {} }, misuse };
    }
    case "params without declarations": {
      // No param anywhere in the chain; a counted search codec stands in for the param one.
      const paramless = (d: Decl): Decl => ({
        ...d,
        segments: d.segments.filter((segment) => segment.kind === "static"),
        catchall: false,
      });
      const countedSearch: SearchDraw = {
        ...searchEntry("n", "plain", "present", [m("v")]),
        codec: lenientSlot.codec,
      };
      const plan = resolve({
        ...primary,
        parent: primary.parent && paramless(primary.parent),
        child: { ...paramless(primary.child), search: [...primary.child.search, countedSearch] },
      });

      return { ...plan, values: { ...plan.values, params: {} }, misuse };
    }
    case "nongenuine target": {
      const target = (["spread", "null", "text"] as const)[history.pick];

      return { ...resolve(counted), target, misuse };
    }
  }
}

/** What the caller catches: its class, or the codec's own value; and the calls made before it. */
interface Rejection {
  error?: string;
  identical?: true;
  calls?: 0;
}

function expectedRejection(misuse: Misuse): Rejection {
  if (misuse === "application stringify failure") {
    // "Application stringifier failures propagate unchanged": the value itself, Error or not.
    return { identical: true };
  }

  const error = misuse === "ill-formed Unicode" ? "URIError" : "TypeError";

  if (checkedBeforeStringify.has(misuse)) {
    return { error, calls: 0 };
  }

  return { error };
}

/** The trace's rejection, with only the facts the model speaks about. */
function observedRejection(
  trace: ReadonlyArray<Observation>,
  expected: Rejection,
): Rejection | string {
  const created = at(trace, "createUrl") as ReturnType<typeof caught> | { url: string } | undefined;

  if (!created) {
    return `the declaration threw: ${JSON.stringify(at(trace, "declare"))}`;
  }

  if ("url" in created) {
    return `createUrl returned ${created.url}`;
  }

  const observed: Record<string, unknown> = {};

  if (expected.error !== undefined) {
    observed.error = created.error;
  }

  if (expected.identical !== undefined) {
    observed.identical = created.identical;
  }

  if (expected.calls !== undefined) {
    observed.calls = at(trace, "calls");
  }

  return observed as Rejection;
}

oracleProperty({
  id: "createUrl rejections",
  law: {
    statement:
      "For every call that breaks one of createUrl's documented rules (a nongenuine target: a spread copy, null or a string; a missing, malformed or inherited options, params or search record, or one with a non-enumerable or symbol key; a params record for a route with no params, a missing or unknown param key, an unknown search key or a search record for a route with no search declarations, a non-array for a catchall or arrayParam key, empty, . or .. path text in a param or catchall element, nonstring codec output, an undeclared or nonstring fragment, search or fragment on a named-outlet destination, an empty outlet group, an unknown option), createUrl throws a genuine TypeError, and for ill-formed Unicode in a param, search value or fragment, a genuine URIError; every target, record, key, fragment and cardinality check throws before any application stringifier runs; and an application codec's stringify failure reaches the caller as the very value it threw, an Error or not.",
    authority:
      'SPEC §5 "Input typing and runtime boundary" and "Serialization"; createUrl JSDoc @throws (_core/src/url.ts): "Application stringifier failures propagate unchanged."',
    limits:
      "One misuse per history, on an otherwise legal plan; which error a call with two misuses throws is open. The error's message, beyond what the diagnostic facts law judges. An own fragment: undefined on a primary destination isn't drawn: createUrl rejects it today as an undeclared fragment.",
  },
  owns: ["_core/src/url.ts#createUrl"],
  histories: {
    arbitrary: misuseDraw,
    runs: 100,
    fixedSeeds: [1],
    states: [...misuses, "non-Error throw", "named outlet with undefined"],
    constructed: [
      ...misuses.map((misuse) => ({
        name: misuse,
        enters: [misuse],
        build: (h: MisuseHistory): MisuseHistory => ({ ...h, misuse }),
      })),
      {
        name: "a codec that throws a symbol",
        enters: ["application stringify failure", "non-Error throw"],
        build: (h: MisuseHistory): MisuseHistory => ({
          ...h,
          misuse: "application stringify failure",
          variant: 3,
        }),
      },
      {
        name: "a codec that throws undefined",
        enters: ["application stringify failure", "non-Error throw"],
        build: (h: MisuseHistory): MisuseHistory => ({
          ...h,
          misuse: "application stringify failure",
          variant: 6,
        }),
      },
      {
        name: "an own fragment: undefined in an outlet",
        enters: ["fragment in an outlet", "named outlet with undefined"],
        build: (h: MisuseHistory): MisuseHistory => ({
          ...h,
          misuse: "fragment in an outlet",
          variant: 2,
        }),
      },
      {
        name: "an own search: undefined in an outlet",
        enters: ["search in an outlet", "named outlet with undefined"],
        build: (h: MisuseHistory): MisuseHistory => ({
          ...h,
          misuse: "search in an outlet",
          variant: 1,
        }),
      },
    ],
  },
  // A rejection costs no more than today's checks: a primitive target skips the registry lookups.
  work: { ratio: 1 },
  resolve: resolveMisuse,
  model: (plan) => expectedRejection(plan.misuse),
  reached: (plan) => {
    const states: string[] = [plan.misuse];
    const thrown = plan.throws === undefined ? undefined : throwables[plan.throws]();

    if (plan.throws !== undefined && !(thrown instanceof Error)) {
      states.push("non-Error throw");
    }

    const values = plan.values as Record<string, unknown>;
    const key = plan.misuse === "search in an outlet" ? "search" : "fragment";
    const isOutletMisuse =
      plan.misuse === "search in an outlet" || plan.misuse === "fragment in an outlet";

    if (isOutletMisuse && Object.hasOwn(values, key) && values[key] === undefined) {
      states.push("named outlet with undefined");
    }

    return states;
  },
  driver,
  check: (_plan, trace, expected) => {
    const observed = observedRejection(trace, expected);

    if (typeof observed === "string") {
      return violation("createUrl", observed, "rejections");
    }

    return differs("createUrl", "rejections", observed, expected) ?? pass;
  },
  calibrations: [
    {
      name: "a missing param that returns a URL",
      law: "rejections",
      history: { constructed: "missing param" },
      corrupt: (trace) =>
        trace.map((o) => (o.checkpoint === "createUrl" ? { ...o, value: { url: "/" } } : o)),
    },
    {
      name: "an Error renamed TypeError",
      law: "rejections",
      history: { constructed: "empty path text" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "createUrl"
            ? { ...o, value: { ...(o.value as object), error: "Error" } }
            : o,
        ),
    },
    {
      name: "a copy of the codec's error",
      law: "rejections",
      history: { constructed: "application stringify failure" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "createUrl"
            ? { ...o, value: { ...(o.value as object), identical: false } }
            : o,
        ),
    },
    {
      name: "a stringifier run before the array check",
      law: "rejections",
      history: { constructed: "non-array array key" },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === "calls" ? { ...o, value: 1 } : o)),
    },
  ],
});

// ---------------------------------------------------------------------------------------------
// Law 2: diagnostic facts. The three errors a developer acts on name what to fix; their wording
// is free. The check finds each fact in its role: the target, then the outlet outside the
// target, then the reason in what's left.

const factMisuses = ["empty outlet group", "search in an outlet", "fragment in an outlet"] as const;
const factDraw = fc.record({
  base: historyDraw,
  misuse: fc.constantFrom(...factMisuses),
  pick: fc.nat(2),
  variant: fc.nat(7),
});
type FactHistory = typeof factDraw extends fc.Arbitrary<infer H> ? H : never;

interface Facts {
  readonly outlet: string;
  /** The target the error names: an authored route's local path, otherwise the generated id. */
  readonly target: string | null;
  readonly reason: "empty group" | "params only";
}

function expectedFacts(plan: MisusePlan): Facts {
  if (plan.misuse !== "empty outlet group") {
    return { outlet: plan.child.outlet!, target: null, reason: "params only" };
  }

  return {
    outlet: plan.child.outlet!,
    target: plan.target === "route" ? plan.child.path : plan.id,
    reason: "empty group",
  };
}

// A test-local reading of the reason, in any wording that keeps it.
const reasons: Record<Facts["reason"], (text: string) => boolean> = {
  "empty group": (text) => /\b(empty|segments?)\b/i.test(text),
  "params only": (text) => /\bparams\b/i.test(text) && /\b(only|alone|just)\b/i.test(text),
};

/** Which facts the message carries, each in its own role. */
function factsFound(message: string, facts: Facts): Record<string, boolean> {
  const found: Record<string, boolean> = {};
  let rest = message;

  if (facts.target !== null) {
    found.target = rest.includes(facts.target);
    rest = rest.split(facts.target).join(" ");
  }

  const name = facts.outlet.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&");

  found.outlet = new RegExp(`(^|[^A-Za-z0-9_-])${name}($|[^A-Za-z0-9_-])`).test(rest);
  rest = rest.split(facts.outlet).join(" ");
  found.reason = reasons[facts.reason](rest);

  return found;
}

function factStates(plan: MisusePlan): string[] {
  const states: string[] = [plan.misuse, `${plan.target} target`];

  if (plan.id.split("/").includes(plan.child.outlet!)) {
    states.push("id names the outlet");
  }

  if ((plan.parent?.segments.length ?? 0) === 0) {
    states.push("root branch");
  } else {
    states.push("branch below an anchor");
  }

  return states;
}

const anchorDecl: Decl = { ...plainDecl, segments: [{ kind: "static", text: "shop", name: 0 }] };

oracleProperty({
  id: "createUrl diagnostic facts",
  law: {
    statement:
      "For every named-outlet destination, route or route copy whose call createUrl rejects because its outlet group would hold no segment, the error names the outlet and the target, the generated id for a destination or a route copy and the local path for an authored route; and for every search or fragment option on one, the error names the outlet and says it takes params only. Any wording that carries those facts passes.",
    authority:
      "Decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: the oracles check which outlet and target produced an empty group and which outlet takes params only; wording may change, and the public error types stay as they are.",
    limits:
      "Facts, not sentences: the check finds the target as given, the outlet as a whole name outside the target, and the reason by a word or two. Search-key errors are search-keys.oracle.test.ts's. Other errors' messages are illustrative.",
  },
  owns: ["_core/src/url.ts#createUrl"],
  histories: {
    arbitrary: factDraw,
    runs: 50,
    fixedSeeds: [1],
    states: [
      ...factMisuses,
      "destination target",
      "route target",
      "copy target",
      "id names the outlet",
      "root branch",
      "branch below an anchor",
    ],
    constructed: [
      {
        name: "an empty group of a destination at the root",
        enters: ["empty outlet group", "destination target", "root branch"],
        build: (h: FactHistory): FactHistory => ({
          ...h,
          misuse: "empty outlet group",
          base: { ...h.base, target: "destination", parent: null },
        }),
      },
      {
        name: "an empty group of an authored route",
        enters: ["empty outlet group", "route target"],
        build: (h: FactHistory): FactHistory => ({
          ...h,
          misuse: "empty outlet group",
          base: { ...h.base, target: "route" },
        }),
      },
      {
        name: "an empty group of a route copy below an anchor",
        enters: ["empty outlet group", "copy target", "branch below an anchor"],
        build: (h: FactHistory): FactHistory => ({
          ...h,
          misuse: "empty outlet group",
          base: { ...h.base, target: "copy", parent: anchorDecl },
        }),
      },
      {
        name: "an empty group whose id names its outlet",
        enters: ["empty outlet group", "destination target", "id names the outlet"],
        build: (h: FactHistory): FactHistory => ({
          ...h,
          misuse: "empty outlet group",
          base: {
            ...h.base,
            target: "destination",
            outletName: "detail",
            id: "src/routes/detail/route.ts",
          },
        }),
      },
      {
        name: "a search in an outlet below an anchor",
        enters: ["search in an outlet", "branch below an anchor"],
        build: (h: FactHistory): FactHistory => ({
          ...h,
          misuse: "search in an outlet",
          base: { ...h.base, parent: anchorDecl },
        }),
      },
      {
        name: "a fragment alone in an outlet at the root",
        enters: ["fragment in an outlet", "root branch"],
        build: (h: FactHistory): FactHistory => ({
          ...h,
          misuse: "fragment in an outlet",
          variant: 0,
          base: { ...h.base, parent: null },
        }),
      },
    ],
  },
  resolve: resolveMisuse,
  model: (plan) => expectedFacts(plan),
  reached: (plan) => factStates(plan),
  driver,
  check: (_plan, trace, expected) => {
    const created = at(trace, "createUrl") as
      | ReturnType<typeof caught>
      | { url: string }
      | undefined;

    if (!created || "url" in created) {
      return violation(
        "createUrl",
        `createUrl didn't reject: ${JSON.stringify(created ?? at(trace, "declare"))}`,
        "diagnostic facts",
      );
    }

    const owed: Record<string, boolean> = { outlet: true, reason: true };

    if (expected.target !== null) {
      owed.target = true;
    }

    const found = factsFound(created.message, expected);

    return differs("createUrl", "diagnostic facts", found, owed, created.message) ?? pass;
  },
  calibrations: [
    {
      name: "an empty group's error without its id",
      law: "diagnostic facts",
      history: { constructed: "an empty group of a destination at the root" },
      corrupt: (trace, plan) =>
        rewriteMessage(trace, (message) => message.replaceAll(plan.id, "undefined")),
    },
    {
      name: "an authored route's error without its path",
      law: "diagnostic facts",
      history: { constructed: "an empty group of an authored route" },
      corrupt: (trace, plan) =>
        rewriteMessage(trace, (message) => message.replaceAll(plan.child.path, "undefined")),
    },
    {
      name: "the outlet only inside the id",
      law: "diagnostic facts",
      history: { constructed: "an empty group whose id names its outlet" },
      corrupt: (trace, plan) =>
        rewriteMessage(trace, (message) =>
          message
            .split(plan.id)
            .map((part) => part.replaceAll(plan.child.outlet!, ""))
            .join(plan.id),
        ),
    },
    {
      name: "a generic outlet error",
      law: "diagnostic facts",
      history: { constructed: "a fragment alone in an outlet at the root" },
      corrupt: (trace, plan) => rewriteMessage(trace, () => `Error in outlet ${plan.child.outlet}`),
    },
  ],
});

/** A calibration's wrong error: the clean trace's message, rewritten. */
function rewriteMessage(
  trace: ReadonlyArray<Observation>,
  rewrite: (message: string) => string,
): Observation[] {
  return trace.map((o) =>
    o.checkpoint === "createUrl"
      ? {
          ...o,
          value: {
            ...(o.value as object),
            message: rewrite((o.value as { message: string }).message),
          },
        }
      : o,
  );
}
// ---------------------------------------------------------------------------------------------
// Law 3: read back.

oracleProperty({
  id: "createUrl read back",
  law: {
    statement:
      "For every chain of static, $param and terminal $rest[] segments, primary or in a named-outlet branch, every values record its codecs accept, and its destination, a route with the same facts or the destination's route copy, createUrl's URL is root-relative, so it starts with exactly one / and names one URL on the app's origin from any of its pages, a named-outlet branch sits at its anchor's level with no other branch, and Angular's UrlSerializer and the router's readers read it as the same params, search and fragment: -0 reads as 0, and an omitted, undefined or [] key reads as absent, its fallback or [].",
    authority:
      'createUrl JSDoc (_core/src/url.ts): "@returns A root-relative URL string", "A route copy and its destination create the same URL", component-encoded values, a dynamic slash becomes %2F, omitted and undefined values left out, one pair per arrayParam element; numberParam JSDoc (-0 becomes "0"); README "Search params".',
    limits:
      'Not the exact text, which the raw spelling law judges; not codec aliases createUrl never writes; not search keys "" and "__proto__", which no declaration accepts, or keys with a lone surrogate; not withSearch\'s retained keys.',
  },
  owns: ["_core/src/url.ts#createUrl"],
  histories: {
    arbitrary: historyDraw,
    runs: 100,
    fixedSeeds: [1],
    states: [...readBackStates],
    constructed: readBackConstructed,
  },
  resolve,
  model: (plan) => ({
    // SPEC §5: a named-outlet destination's URL is one branch, "with no other branch".
    origin: {
      origin: appOrigin,
      pageIndependent: true,
      pathAbsolute: true,
      outletGroups: plan.child.outlet ? 1 : 0,
      outletSeparators: 0,
    },
    read: expectedRead(plan),
  }),
  reached: (plan) => reachedStates(plan),
  driver,
  check: (_plan, trace, expected) => {
    const created = at(trace, "createUrl") as { url?: string; error?: string } | undefined;

    if (!created || created.url === undefined) {
      return violation(
        "createUrl",
        `createUrl did not return a URL: ${JSON.stringify(at(trace, "declare") ?? created)}`,
        "read back",
      );
    }

    return (
      differs(
        "origin",
        "read back",
        at(trace, "origin"),
        expected.origin,
        `${created.url} isn't root-relative`,
      ) ??
      differs(
        "read",
        "read back",
        at(trace, "read"),
        expected.read,
        `${created.url} reads back differently`,
      ) ??
      pass
    );
  },
  calibrations: [
    {
      name: "a param read back as different text",
      law: "read back",
      history: { constructed: "a param holding every reserved character" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "read"
            ? {
                ...o,
                value: {
                  ...(o.value as Read),
                  primary: (o.value as Read).primary.map((t) => t.replaceAll("/", "%2F")),
                },
              }
            : o,
        ),
    },
    {
      name: "a network-path URL on the app's own host",
      law: "read back",
      history: { constructed: "the empty path" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "origin"
            ? { ...o, value: { ...(o.value as object), pathAbsolute: false } }
            : o,
        ),
    },
    {
      name: "a root outlet URL that leaves the origin",
      law: "read back",
      history: { constructed: "a named-outlet branch at the root" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "origin"
            ? {
                ...o,
                value: { ...(o.value as object), origin: "https://detail" },
              }
            : o,
        ),
    },
  ],
});

// ---------------------------------------------------------------------------------------------
// Law 4: raw spelling. The string createUrl returns, before Angular or any URL parser reads it.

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

function rawStates(plan: Plan): string[] {
  const states: string[] = [];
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

  // Sorting the spelled keys instead of the keys gives another order: "Z" < "é", "%C3%A9" < "Z".
  const keys = presentTexts(plan).map(([key]) => key);
  const byText = [...keys].sort();
  const bySpelling = [...keys].sort((a, b) =>
    spell(a) < spell(b) ? -1 : spell(a) > spell(b) ? 1 : 0,
  );

  if (byText.some((key, index) => key !== bySpelling[index])) {
    states.push("spelled keys sort differently");
  }

  if (presentTexts(plan).some(([, texts]) => new Set(texts).size < texts.length)) {
    states.push("repeated pair");
  }

  if (plan.values.fragment === "") {
    states.push("empty fragment");
  }

  if (plan.child.outlet !== undefined) {
    states.push("named outlet");
  }

  return states;
}

const rawConstructed = [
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
      "For every chain, values record and target the read back law takes, createUrl returns exactly the chain's segments joined by /, a named-outlet branch as (outlet:group) below its anchor or at the root, then ? and one key=value pair per present value in query order, then # and the fragment when one is given, where each static word, codec text, key, value and fragment is spelled as its UTF-8 bytes, each %HH in uppercase hex except ASCII letters, digits and - _ . ! ~ * ', with no normalization; the delimiters and the outlet name are written as they are.",
    authority:
      'SPEC §5 "Serialization"; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: createUrl\'s exact component spelling is public from 1.0, and Angular stays free to spell the same tree its own way.',
    limits:
      "Not localeUrls, which spells by the same rules over a locale table; not ill-formed Unicode, which the rejections law judges; not how Angular, RouterLink or the address bar spell the same tree.",
  },
  owns: ["_core/src/url.ts#createUrl"],
  histories: {
    arbitrary: historyDraw,
    runs: 50,
    fixedSeeds: [1],
    states: [
      "two-byte text",
      "three-byte text",
      "four-byte text",
      "literal mark",
      "escaped ASCII",
      "spelled keys sort differently",
      "repeated pair",
      "empty fragment",
      "named outlet",
    ],
    constructed: rawConstructed,
  },
  resolve,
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
  ],
});

// ---------------------------------------------------------------------------------------------
// Law 5: query order.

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
    states: ["sorted across the chain", "no query"],
    constructed: [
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
  ],
});
