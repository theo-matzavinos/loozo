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
 * createUrl(item, { params: { sku: 7 } }) // → "/items/sku%2F7", when sku's stringify writes "sku/7"
 * ```
 *
 * Angular reads `/products/%40` and `/products/@` as the same id, so a URL that stopped escaping
 * `@` still reads back; and an application whose stringifier throws `failure` has to catch
 * `failure` itself, not an `Error` with its name and message.
 *
 * Three parts decide the URL: the chain (the declarations from the root to the destination,
 * whose segments and search keys a destination inherits), the codec texts (each value's
 * `stringify` output: a string as is, a number's JavaScript string, `"true"`/`"false"`, an
 * enum member, an application codec's own text), and the spelling (each component's UTF-8 bytes, `%HH` in uppercase hex, but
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
 * array order, no `?` without a pair. Rejections: every misuse SPEC §5 lists throws exactly the
 * built-in TypeError, by its prototype, not a subclass, and ill-formed Unicode in a param, catchall
 * element, search key or value, or fragment exactly a URIError; every target, record, key,
 * fragment and array-shape check comes before any application stringifier runs, path or search;
 * and a stringifier's own throw reaches the caller as the very value it threw, an Error, a
 * subclass or not, from any path or search position. Diagnostic facts: an empty outlet group's
 * error names its outlet and its whole target (the generated id, or an authored route's local
 * path) and says the group is empty or needs a segment, and a search or fragment on a
 * named-outlet destination names the outlet and its params-only rule; the wording is free within
 * the phrases the check recognizes, and a message that also states the opposite fails.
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
 * `Object.is`, and how many times application stringifiers ran, path and search. The
 * application codec writes a planned prefix before each value and reads it back by dropping it,
 * so its text is known ahead of time and never `String(value)`; a plan scripts which values it
 * throws for or answers with a non-string. The facts check finds the target, then the outlet
 * outside it, then the reason in what's left. The grammar draws text from strings of up to 6
 * well-formed code points, up to 8 of the characters Angular's parser splits on, and up to 128
 * ASCII characters (fast-check's default size draws at most 10); keys also from a list whose
 * rival orders differ; numbers from -1000 to 1000, every finite double and `-0`; up to 3 segments, 3 search keys, 3 array or catchall elements and 2
 * fragments per declaration; and every built-in codec and the application codec under
 * `withFallback`, `arrayParam`, `retained` and `remembered`. Constructed histories add every
 * ASCII character and composition neighbors in each component, keys in rival orders, the
 * application codec at each position, and each misuse kind.
 *
 * Limits: which error a call with two misuses throws. Wording beyond the facts, which SPEC
 * "Stability" calls illustrative. Codec aliases `createUrl` never writes (`numberParam` reading
 * `0x32`), the codecs' own promise. Search keys `""` and `__proto__`, which no declaration
 * accepts (`search-keys.oracle.test.ts`); a declared key with a lone surrogate is judged only by
 * the URIError it throws when written. An own `fragment: undefined` or `search: undefined` on a
 * primary destination, which `createUrl` rejects today and a planned change will read as omitted
 * where the destination declares that field. Call counts for output checks, ill-formed Unicode and
 * the empty group, which are found while writing, after some stringifiers ran. `localeUrls`, which spells by the same rules over a locale table, and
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
  // A decomposed accent beside the precomposed one: the same letter, other bytes.
  "e\u0301",
  "\u0301",
  "\u0800",
  "\uFFEE",
];
// Every ASCII code point, controls and DEL included: each is either literal or one escape.
const ascii = Array.from({ length: 0x80 }, (_, codePoint) => String.fromCharCode(codePoint));
const text = fc.oneof(
  fc.string({ unit: "binary", maxLength: 6 }),
  fc.string({ unit: fc.constantFrom(...special), maxLength: 8 }),
  // Up to all 128, so one component can hold every ASCII character; random draws hold at most 10.
  fc.string({ unit: fc.constantFrom(...ascii), maxLength: 128 }),
);
// Keys whose UTF-16 order differs from a case-folded, numeric (object), code-point or spelled
// order, so a query sorted any of those ways comes out in another order.
const rivalKeys = ["10", "2", "B", "a", "Z", "sortBy", "sort_by", "é", "\uFFEE", "😀"];
const number = fc.oneof(
  fc.integer({ min: -1000, max: 1000 }),
  fc.double({ noNaN: true, noDefaultInfinity: true }),
  fc.constant(-0),
);
const material = fc.record({ s: text, n: number, b: fc.boolean(), e: fc.nat(7) });
// The built-in codecs, and an application codec whose text is its own (see `applicationCodec`).
const kind: fc.Arbitrary<Kind> = fc.constantFrom("string", "number", "boolean", "enum", "app");
const codecDraw = fc.record({ kind, members: fc.array(text, { minLength: 1, maxLength: 3 }) });
const searchDraw = fc.record({
  key: fc.oneof(text, fc.constantFrom(...rivalKeys)),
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

// "app" is an application codec: its first member is the prefix it writes before the value.
type Kind = "string" | "number" | "boolean" | "enum" | "app";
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
  /** Values the application codec doesn't write: only the rejections law scripts any. */
  readonly script?: Readonly<Record<string, Scripted>>;
}

/** What the application codec does with a scripted value: return a non-string, or throw. */
type Scripted = { readonly returns: "nonstring" } | { readonly throws: number };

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
    case "app":
      // Any text: a path prefix is never "", "." or "..", so neither is the codec's text.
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

/**
 * A value's codec text. The built-ins write "a string as is, a number's JavaScript string,
 * true/false" (codecs.ts); the application codec writes its prefix, then the value: the plan
 * decides that text, so the model never asks a stringifier for it.
 */
function codecText(spec: CodecSpec, value: Value): string {
  if (spec.kind === "app") {
    return `${spec.members[0]}${String(value)}`;
  }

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
      texts.push(codecText(decl.params[segment.name], params![segment.name] as Value));
    } else {
      const spec = decl.params[segment.name];

      texts.push(...(params![segment.name] as Value[]).map((value) => codecText(spec, value)));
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
  const codecs = new Map(chainSearch(plan).map((entry) => [entry.key, entry.codec]));

  for (const key of Object.keys(search)) {
    const value = search[key];
    const spec = codecs.get(key)!;

    if (value === undefined) {
      continue;
    }

    const texts = Array.isArray(value)
      ? value.map((element) => codecText(spec, element))
      : [codecText(spec, value)];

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
 * What the application's codecs do and did during the current createUrl call: the plan's
 * script, how many times their stringify ran, and every value they threw. The driver sets the
 * script and resets the rest before each call.
 */
const application = {
  script: new Map<unknown, Scripted>(),
  calls: 0,
  thrown: [] as unknown[],
};

/**
 * An application codec. It writes `prefix + String(value)`, its own text, not the value's, and
 * reads that text back by dropping the prefix. For a value the plan scripts it returns a number
 * or throws a fresh `throwables` value instead. It stringifies anything, `undefined` included,
 * so only createUrl's own check rejects a missing value, and it counts every call.
 */
function applicationCodec(prefix: string): ParamCodec<any> {
  return {
    parse: (raw) => raw.slice(prefix.length),
    stringify: (value) => {
      const scripted = application.script.get(value);

      application.calls += 1;

      if (scripted === undefined) {
        return `${prefix}${String(value)}`;
      }

      if ("returns" in scripted) {
        return 42 as never;
      }

      const thrown = throwables[scripted.throws]();

      application.thrown.push(thrown);

      throw thrown;
    },
  };
}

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
    case "app":
      return applicationCodec(spec.members[0]);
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

  application.script = new Map(Object.entries(plan.script ?? {}));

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

  // An application codec's text isn't String(value), so only its own parse reads the value back.
  if (applicationTexts(plan).some(({ path, written }) => path && written)) {
    states.push("application text in the path");
  }

  if (applicationTexts(plan).some(({ path, written }) => !path && written)) {
    states.push("application text in the query");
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
  codec: CodecDraw = { kind: "string", members: ["m"] },
): SearchDraw {
  return {
    key,
    codec,
    wrap,
    fallback: { s: "fb", n: 0, b: false, e: 0 },
    retained: false,
    remembered: false,
    presence,
    values,
  };
}

const m = (s: string, n = 1): Material => ({ s, n, b: true, e: 0 });

const allAscii = ascii.join("");
const stringCodec: CodecDraw = { kind: "string", members: ["m"] };
// An application codec writing a slash and a word before each value: 7 becomes sku/7, so its
// text is never the value's and the slash must come out as %2F.
const skuCodec: CodecDraw = { kind: "app", members: ["sku/"] };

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

function applicationHistory(h: History): History {
  return {
    ...h,
    outlet: false,
    child: {
      ...h.child,
      segments: [{ kind: "scalar", name: 0, text: "" }],
      params: [{ codec: skuCodec, value: m("7") }, h.child.params[1], h.child.params[2]],
      catchall: true,
      catchallCodec: skuCodec,
      catchallValues: [m("7"), m("9")],
      search: [
        searchEntry("sort", "plain", "present", [m("9")], skuCodec),
        searchEntry("tags", "array", "present", [m("7"), m("7")], skuCodec),
      ],
    },
  };
}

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
  "application text in the path",
  "application text in the query",
] as const;

const readBackConstructed = [
  {
    name: "application codecs in every position",
    enters: [
      "application text in the path",
      "application text in the query",
      "catchall",
      "array key",
    ],
    build: (h: History): History => applicationHistory(h),
  },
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
  // Where an application codec's output or failure lands (see `applicationSites`). For a misuse
  // checked before any stringifier, an odd site makes the counted codecs throw if they run.
  site: fc.nat(3),
});
type MisuseHistory = typeof misuseDraw extends fc.Arbitrary<infer H> ? H : never;
interface MisusePlan extends Plan {
  readonly misuse: Misuse;
  /** Which variant of the misuse the plan holds, for reach: a site, a fragment or thrown kind. */
  readonly at: readonly string[];
  /** For a search or fragment on a named outlet, which form the option has, for the facts' reach. */
  readonly form?: string;
}

const stringSlot: Decl["params"][number] = {
  codec: { kind: "string", members: ["m"] },
  value: m("v"),
};
// The application codec the rejections law declares: it writes "n/" before each value.
const appCodec: CodecDraw = { kind: "app", members: ["n/"] };
const appSlot: Decl["params"][number] = { codec: appCodec, value: m("v") };
// The value the counted codecs get, which the plan may script to throw.
const countedValue = "counted";
const countedSlot: Decl["params"][number] = { codec: appCodec, value: m(countedValue) };
// The value an application codec returns a non-string for, or throws on, at one site.
const scriptedValue = "scripted";
const writtenValue = m("written");

// Where an application codec's output or failure lands. A catchall or list element comes after
// one the codec wrote, so a check that only looked at the first element misses it.
const applicationSites = [
  "path param",
  "catchall element",
  "search value",
  "search list element",
] as const;

// Values no fragment may be: SPEC §5, "wrong fragment types". `undefined` isn't one of them here
// (the limits say why).
const wrongFragments: readonly unknown[] = [42, 0, true, null, {}, ["f"], Number.NaN, 1n];
const fragmentKinds = ["number", "zero", "boolean", "null", "object", "array", "NaN", "bigint"];
// The forms a search or fragment option takes on a named outlet, any of which the outlet refuses
// for taking params only: a declared-looking text, empty text, an own undefined, and every wrong
// kind, so no form's own check can stand in for the outlet's.
const outletFragments: ReadonlyArray<readonly [string, unknown]> = [
  ["text", "f"],
  ["empty text", ""],
  ["undefined", undefined],
  ...wrongFragments.map((value, index) => [fragmentKinds[index], value] as const),
];
const outletSearches: ReadonlyArray<readonly [string, unknown]> = [
  ["empty record", {}],
  ["undefined", undefined],
  ["record", { q: "x" }],
  ["null", null],
  ["array", []],
  ["text", "q=x"],
  ["number", 7],
  ["boolean", true],
];
const throwKinds = [
  "an Error subclass",
  "a TypeError",
  "a plain object",
  "a symbol",
  "NaN",
  "-0",
  "undefined",
  "a string",
];
// Values that aren't an own record, for each of the three records.
const malformedRecords: readonly unknown[] = [[], "text", 7, null, true, () => ({}), 1n, false];
// Where createUrl meets ill-formed Unicode it has to write. A declared key with a lone surrogate
// is accepted; only writing it fails, so its omitted and empty-list neighbors don't.
const illFormedSites = [
  "path param",
  "catchall element",
  "search value",
  "search list element",
  "present search key",
  "fragment",
] as const;
// The array-shape checks and the record check whose constructed history adds a codec that throws
// if it runs, so a stringifier called before the check shows as its thrown value.
const throwingBefore: ReadonlySet<Misuse> = new Set<Misuse>([
  "non-array catchall",
  "non-array array key",
  "missing record",
]);
const loneSurrogates = ["a\uD800", "\uDC00b", "\uDC00\uD800"];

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

function withScalar(d: Decl, slot = stringSlot): Decl {
  return {
    ...d,
    segments: [...d.segments, { kind: "scalar", name: 0, text: "" }],
    params: [slot, d.params[1], d.params[2]],
  };
}

/**
 * Counted application codecs in a second param, `c1`, and in a search key, so a stringifier that
 * runs before the misuse is found, path or search, shows in the call count.
 */
function withCounted(d: Decl): Decl {
  return {
    ...d,
    segments: [...d.segments, { kind: "scalar", name: 1, text: "" }],
    params: [d.params[0], countedSlot, d.params[2]],
    search: [...d.search, searchEntry("cq", "plain", "present", [m(countedValue)], appCodec)],
  };
}

/** A primary plan with the application codec's scripted value at one of `applicationSites`. */
function withApplicationAt(h: History, site: number): Plan {
  const child = h.child;

  switch (applicationSites[site]) {
    case "path param":
      return resolve({
        ...h,
        child: withScalar(child, { codec: appCodec, value: m(scriptedValue) }),
      });
    case "catchall element":
      return resolve({
        ...h,
        child: {
          ...child,
          catchall: true,
          catchallCodec: appCodec,
          catchallValues: [writtenValue, m(scriptedValue)],
        },
      });
    case "search value":
      return resolve({
        ...h,
        child: {
          ...child,
          search: [
            ...child.search,
            searchEntry("q", "plain", "present", [m(scriptedValue)], appCodec),
          ],
        },
      });
    case "search list element":
      return resolve({
        ...h,
        child: {
          ...child,
          search: [
            ...child.search,
            searchEntry("q", "array", "present", [writtenValue, m(scriptedValue)], appCodec),
          ],
        },
      });
  }
}

/** A primary plan that has createUrl write `lone` at one of `illFormedSites`. */
function withIllFormedAt(h: History, site: number, lone: string): Plan {
  switch (illFormedSites[site]) {
    case "path param": {
      const plan = resolve({ ...h, child: withScalar(h.child) });

      return { ...plan, values: { ...plan.values, params: { ...plan.values.params, c0: lone } } };
    }
    case "catchall element": {
      const plan = resolve({
        ...h,
        child: { ...h.child, catchall: true, catchallCodec: stringSlot.codec },
      });
      const params = { ...plan.values.params, crest: ["ok", lone] };

      return { ...plan, values: { ...plan.values, params } };
    }
    case "search value":
    case "search list element": {
      const isList = illFormedSites[site] === "search list element";
      const plan = resolve({
        ...h,
        child: {
          ...h.child,
          search: [...h.child.search, searchEntry("q", isList ? "array" : "plain", "omitted", [])],
        },
      });
      const key = plan.child.search.at(-1)!.key;
      const search = { ...plan.values.search, [key]: isList ? ["ok", lone] : lone };

      return { ...plan, values: { ...plan.values, search } };
    }
    case "present search key":
      // Beside a well-formed pair, and two ill-formed keys createUrl doesn't write: one left
      // out and one given [].
      return resolve({
        ...h,
        child: {
          ...h.child,
          search: [
            ...h.child.search,
            searchEntry(`k${lone}`, "plain", "present", [m("v")]),
            searchEntry("😀", "plain", "present", [m("v")]),
            searchEntry(`o${lone}`, "plain", "omitted", []),
            searchEntry(`l${lone}`, "array", "present", []),
          ],
        },
      });
    case "fragment": {
      const plan = resolve(h);

      return {
        ...plan,
        child: { ...plan.child, fragments: [...plan.child.fragments, lone] },
        values: { ...plan.values, fragment: lone },
      };
    }
  }
}

function resolveMisuse(history: MisuseHistory): MisusePlan {
  const placed = placeMisuse(history);
  const misuse = history.misuse as Misuse;
  const at = [...placed.at];
  let script = placed.script;

  // The counted codecs throw if they run: a check that ran after them would let their value
  // through instead of its TypeError, and the call would show in the count.
  if (checkedBeforeStringify.has(misuse) && history.site % 2 === 1) {
    script = { ...script, [countedValue]: { throws: history.variant % throwables.length } };
    at.push("throwing codec before the check");
  }

  return { ...placed, script, misuse, at };
}

function placeMisuse(history: MisuseHistory): Plan & { at: readonly string[]; form?: string } {
  const h = history.base;
  const misuse = history.misuse as Misuse;
  const primary = { ...h, outlet: false };
  // A route with params and search, so a misuse can reach either record.
  const counted = { ...primary, child: withCounted(primary.child) };

  switch (misuse) {
    case "missing param": {
      const plan = resolve({ ...counted, child: withScalar(counted.child, appSlot) });
      const { c0: _dropped, ...params } = plan.values.params!;

      return { ...plan, values: { ...plan.values, params }, at: [] };
    }
    case "unknown param": {
      const plan = resolve(counted);

      return {
        ...plan,
        values: { ...plan.values, params: { ...plan.values.params, zz: "x" } },
        at: [],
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
        at: [],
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
        at: [],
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
        at: [],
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
        at: [],
      };
    }
    case "undeclared fragment": {
      const plan = resolve(counted);
      let fragment = "f";

      while (plan.child.fragments.includes(fragment)) {
        fragment = `${fragment}f`;
      }

      return { ...plan, values: { ...plan.values, fragment }, at: [] };
    }
    case "wrong fragment type": {
      // With or without declared names: a nonstring is never one of them.
      const plan = resolve(counted);
      const fragment = variantOf(wrongFragments, history.variant);

      return {
        ...plan,
        values: { ...plan.values, fragment },
        at: [`wrong fragment: ${variantOf(fragmentKinds, history.variant)}`],
      };
    }
    case "search in an outlet": {
      // Each form is an own `search` key, `undefined` included: the outlet takes params only.
      const plan = resolve({ ...h, outlet: true, child: withCounted(h.child) });
      const [form, search] = variantOf(outletSearches, history.variant);

      return {
        ...plan,
        values: { ...plan.values, search: search as Values["search"] },
        at: [],
        form: `search as ${form}`,
      };
    }
    case "fragment in an outlet": {
      const plan = resolve({ ...h, outlet: true, child: withCounted(h.child) });
      // `pick` widens `variant`'s eight to every form.
      const [form, fragment] = variantOf(outletFragments, history.variant + 8 * history.pick);

      return {
        ...plan,
        values: { ...plan.values, fragment: fragment as Values["fragment"] },
        at: [],
        form: `fragment as ${form}`,
      };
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
        at: [],
      };
    }
    case "unknown option": {
      const plan = resolve(counted);

      return { ...plan, values: { ...plan.values, query: {} }, at: [] };
    }
    case "missing record": {
      // No options record, or no params record on a route with params.
      const plan = resolve(counted);
      const at = history.pick === 0 ? [] : ["counted search beside the params record"];

      if (history.pick === 0) {
        return { ...plan, passed: { value: undefined }, at };
      }

      const { params: _params, ...values } = plan.values;

      return {
        ...plan,
        values: history.pick === 1 ? values : { ...values, params: undefined },
        at,
      };
    }
    case "malformed record": {
      const plan = resolve(counted);
      const value = variantOf(malformedRecords, history.variant);

      return { ...changeRecord(plan, history.pick, () => value), at: recordSite(history) };
    }
    case "inherited record": {
      // Own entries as before, but a prototype with an entry of its own.
      const plan = resolve(counted);
      const prototype = { inherited: "x" };

      return {
        ...changeRecord(plan, history.pick, (record) => Object.setPrototypeOf(record, prototype)),
        at: recordSite(history),
      };
    }
    case "unsupported key": {
      // A non-enumerable own entry, or a symbol key.
      const plan = resolve(counted);
      const key = history.variant % 2 === 0 ? "hidden" : Symbol("key");

      return {
        ...changeRecord(plan, history.pick, (record) =>
          Object.defineProperty(record, key, { value: "x", enumerable: history.variant % 2 === 1 }),
        ),
        at: recordSite(history),
      };
    }
    case "ill-formed Unicode": {
      const site = history.variant % illFormedSites.length;
      const plan = withIllFormedAt(primary, site, variantOf(loneSurrogates, history.pick));

      return { ...plan, at: [`ill-formed ${illFormedSites[site]}`] };
    }
    case "nonstring codec output": {
      const plan = withApplicationAt(primary, history.site);

      return {
        ...plan,
        script: { [scriptedValue]: { returns: "nonstring" } },
        at: [`non-string in ${applicationSites[history.site]}`],
      };
    }
    case "application stringify failure": {
      const plan = withApplicationAt(primary, history.site);
      const throws = history.variant % throwables.length;

      return {
        ...plan,
        script: { [scriptedValue]: { throws } },
        at: [`failure in ${applicationSites[history.site]}`, `throws ${throwKinds[throws]}`],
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
        at: [],
      };
    }
    case "search without declarations": {
      const plan = resolve({
        ...counted,
        parent: counted.parent && { ...counted.parent, search: [] },
        child: { ...counted.child, search: [] },
      });

      return { ...plan, values: { ...plan.values, search: {} }, at: [] };
    }
    case "params without declarations": {
      // No param anywhere in the chain; the counted search codec stands in for the param one.
      const paramless = (d: Decl): Decl => ({
        ...d,
        segments: d.segments.filter((segment) => segment.kind === "static"),
        catchall: false,
      });
      const plan = resolve({
        ...primary,
        parent: primary.parent && paramless(primary.parent),
        child: withCountedSearch(paramless(primary.child)),
      });

      return { ...plan, values: { ...plan.values, params: {} }, at: [] };
    }
    case "nongenuine target": {
      const target = (["spread", "null", "text"] as const)[history.pick];

      return { ...resolve(counted), target, at: [] };
    }
  }
}

function withCountedSearch(d: Decl): Decl {
  return {
    ...d,
    search: [...d.search, searchEntry("n", "plain", "present", [m(countedValue)], appCodec)],
  };
}

function recordSite(history: MisuseHistory): string[] {
  return history.pick === 1 ? ["counted search beside the params record"] : [];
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

function rejectionStates(plan: MisusePlan): string[] {
  const states: string[] = [plan.misuse, ...plan.at];
  const scripted = plan.script?.[scriptedValue];

  if (
    plan.misuse === "application stringify failure" &&
    scripted !== undefined &&
    "throws" in scripted &&
    !(throwables[scripted.throws]() instanceof Error)
  ) {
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
}

const variantStates = [
  ...fragmentKinds.map((kind) => `wrong fragment: ${kind}`),
  ...throwKinds.map((kind) => `throws ${kind}`),
  ...applicationSites.map((site) => `failure in ${site}`),
  ...applicationSites.map((site) => `non-string in ${site}`),
  ...illFormedSites.map((site) => `ill-formed ${site}`),
  "throwing codec before the check",
  "counted search beside the params record",
];

// ---------------------------------------------------------------------------------------------
// Law 3: read back. The properties register in the order read back, diagnostic facts, raw
// spelling, rejections, query order: the first three catch their changes early in their own
// histories, so a gap check copy reaches the rejections' many histories only for a change none of
// them caught, and stays inside the check's work budget (10 times the heaviest test's work).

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
// Law 2: diagnostic facts. The three errors a developer acts on name what to fix; their wording
// is free. The check finds each fact in its role: the target, then the outlet outside the
// target, then the reason in what's left.

const factMisuses = ["empty outlet group", "search in an outlet", "fragment in an outlet"] as const;
const factDraw = fc.record({
  base: historyDraw,
  misuse: fc.constantFrom(...factMisuses),
  pick: fc.nat(2),
  variant: fc.nat(7),
  site: fc.nat(3),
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

/**
 * A test-local reading of each reason: the phrases that state it, and the ones that state its
 * opposite. A message must state the reason and not its opposite. The vocabulary is small on
 * purpose; a new way to state a reason may need a phrase here, and that is the upkeep the
 * decision accepted.
 */
const reasons: Record<Facts["reason"], { states: RegExp; contradicts: RegExp }> = {
  "empty group": {
    states:
      /\b(?:empty|no (?:path|segments?)|zero (?:path )?segments?|at least one (?:path )?segment)\b/i,
    contradicts: /\b(?:too many|enough|more than|non-?empty|not empty)\b/i,
  },
  "params only": {
    states:
      /\b(?:params (?:only|alone)|only (?:its |the |their )?params|just (?:its |the )?params|params and nothing else)\b/i,
    contradicts:
      /(?:\bmore than|\bother than|\bbesides|\bnot|\bnever|n't)\s+(?:take |takes |accept |accepts )?(?:just |only )?params\b/i,
  },
};

// Characters a file path or a route path holds: next to a target, they make it another target.
const pathCharacter = /[\w$./~@%[\]-]/;

/**
 * Whether `message` names `target` whole: not as part of a longer path, before or after it. A
 * sentence's closing period after it is punctuation, not a longer path.
 */
function namesTarget(message: string, target: string): boolean {
  for (
    let index = message.indexOf(target);
    index !== -1;
    index = message.indexOf(target, index + 1)
  ) {
    const before = message[index - 1] ?? "";
    const after = message.slice(index + target.length);
    const startsWhole = before === "" || !pathCharacter.test(before);
    const endsWhole = after === "" || !pathCharacter.test(after[0]) || /^\.(?:\s|$)/.test(after);

    if (startsWhole && endsWhole) {
      return true;
    }
  }

  return false;
}

/** Which facts the message carries, each in its own role. */
function factsFound(message: string, facts: Facts): Record<string, boolean> {
  const found: Record<string, boolean> = {};
  let rest = message;

  if (facts.target !== null) {
    found.target = namesTarget(rest, facts.target);
    rest = rest.split(facts.target).join(" ");
  }

  const name = facts.outlet.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&");

  found.outlet = new RegExp(`(^|[^A-Za-z0-9_-])${name}($|[^A-Za-z0-9_-])`).test(rest);
  rest = rest.split(facts.outlet).join(" ");

  const reason = reasons[facts.reason];

  found.reason = reason.states.test(rest) && !reason.contradicts.test(rest);

  return found;
}

function factStates(plan: MisusePlan): string[] {
  const states: string[] = [plan.misuse, `${plan.target} target`];

  if (plan.form !== undefined) {
    states.push(plan.form);
  }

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

const outletForms = [
  ...outletFragments.map(([form]) => `fragment as ${form}`),
  ...outletSearches.map(([form]) => `search as ${form}`),
];

const anchorDecl: Decl = { ...plainDecl, segments: [{ kind: "static", text: "shop", name: 0 }] };

oracleProperty({
  id: "createUrl diagnostic facts",
  law: {
    statement:
      "For every named-outlet destination, route or route copy whose call createUrl rejects because its outlet group would hold no segment, the error names the outlet and the whole target, the generated id for a destination or a route copy and the local path for an authored route, and says the group is empty or needs a segment; and for every search or fragment option on one, whatever its value, text, undefined or a wrong kind, the error names the outlet and says it takes params only. The wording is free within the phrases the check recognizes, and a message that also states the opposite reason fails.",
    authority:
      "Decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: the oracles check which outlet and target produced an empty group and which outlet takes params only; wording may change, and the public error types stay as they are.",
    limits:
      "Facts, not sentences: the check finds the target whole, not inside a longer path, then the outlet as a whole name outside the target, then the reason in what's left by a short list of phrases (empty, no path or segment, zero segments, at least one segment; params only or alone, only its params, just params, params and nothing else) and their opposites (too many, enough, more than, not empty; more than, other than, besides, not, never before params). A new way to state a reason may need a phrase added to that list. Search-key errors are search-keys.oracle.test.ts's. Other errors' messages are illustrative.",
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
      ...outletForms,
    ],
    constructed: [
      // Every other form; the text form is "a fragment alone in an outlet at the root" below.
      ...outletFragments.slice(1).map(([form], at) => ({
        name: `a fragment as ${form} in an outlet`,
        enters: ["fragment in an outlet", `fragment as ${form}`],
        build: (h: FactHistory): FactHistory => ({
          ...h,
          misuse: "fragment in an outlet",
          variant: (at + 1) % 8,
          pick: Math.floor((at + 1) / 8),
        }),
      })),
      ...outletSearches.map(([form], index) => ({
        name: `a search as ${form} in an outlet`,
        enters: ["search in an outlet", `search as ${form}`],
        build: (h: FactHistory): FactHistory => ({
          ...h,
          misuse: "search in an outlet",
          variant: index,
        }),
      })),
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
        enters: ["fragment in an outlet", "root branch", "fragment as text"],
        build: (h: FactHistory): FactHistory => ({
          ...h,
          misuse: "fragment in an outlet",
          variant: 0,
          pick: 0,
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
    {
      name: "another file named by a longer path",
      law: "diagnostic facts",
      history: { constructed: "an empty group of a destination at the root" },
      corrupt: (trace, plan) =>
        rewriteMessage(trace, (message) => message.replaceAll(plan.id, `${plan.id}.generated`)),
    },
    {
      name: "an empty group said to have too many segments",
      law: "diagnostic facts",
      history: { constructed: "an empty group of a route copy below an anchor" },
      corrupt: (trace, plan) =>
        rewriteMessage(
          trace,
          () => `A destination in outlet ${plan.child.outlet} has too many segments: ${plan.id}`,
        ),
    },
    {
      name: "an empty group said to have enough segments",
      law: "diagnostic facts",
      history: { constructed: "an empty group of an authored route" },
      corrupt: (trace, plan) =>
        rewriteMessage(
          trace,
          () =>
            `A destination in outlet ${plan.child.outlet} has enough path segments: ${JSON.stringify(plan.child.path)}`,
        ),
    },
    {
      name: "an outlet said to take more than just params",
      law: "diagnostic facts",
      history: { constructed: "a search in an outlet below an anchor" },
      corrupt: (trace, plan) =>
        rewriteMessage(
          trace,
          () => `A destination in outlet ${plan.child.outlet} takes more than just params`,
        ),
    },
    {
      name: "an outlet said to take search and fragment, never params",
      law: "diagnostic facts",
      history: { constructed: "a fragment alone in an outlet at the root" },
      corrupt: (trace, plan) =>
        rewriteMessage(
          trace,
          () =>
            `A destination in outlet ${plan.child.outlet} takes search and fragment only, never params`,
        ),
    },
    {
      name: "an outlet said not to take params only",
      law: "diagnostic facts",
      history: { constructed: "a search in an outlet below an anchor" },
      corrupt: (trace, plan) =>
        rewriteMessage(
          trace,
          () => `A destination in outlet ${plan.child.outlet} doesn't take params only`,
        ),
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

/** Every value an application codec writes, where, and whether its text isn't the value's. */
function applicationTexts(plan: Plan): { path: boolean; written: boolean }[] {
  const found: { path: boolean; written: boolean }[] = [];
  const params = plan.values.params ?? {};

  for (const decl of [plan.parent, plan.child]) {
    for (const [name, spec] of Object.entries(decl?.params ?? {})) {
      if (spec.kind === "app" && params[name] !== undefined) {
        for (const value of [params[name]].flat()) {
          found.push({ path: true, written: codecText(spec, value) !== String(value) });
        }
      }
    }
  }

  const search = plan.values.search ?? {};

  for (const entry of chainSearch(plan)) {
    if (entry.codec.kind === "app" && search[entry.key] !== undefined) {
      for (const value of [search[entry.key]!].flat()) {
        found.push({ path: false, written: codecText(entry.codec, value) !== String(value) });
      }
    }
  }

  return found;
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
      ...rivalOrders.map(([state]) => state),
      "repeated pair",
      "empty fragment",
      "named outlet",
      "every ASCII character",
      "decomposed text",
      "application text in the path",
      "application text in the query",
      "application text as given",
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

// ---------------------------------------------------------------------------------------------
// Law 5: query order.

// Law 1's property, registered after laws 3, 2 and 4 (see law 3).
oracleProperty({
  id: "createUrl rejections",
  law: {
    statement:
      "For every call that breaks one of createUrl's documented rules (a nongenuine target: a spread copy, null or a string; a missing, malformed or inherited options, params or search record, or one with a non-enumerable or symbol key; a params record for a route with no params, a missing or unknown param key, an unknown search key or a search record for a route with no search declarations, a non-array for a catchall or arrayParam key, empty, . or .. path text in a param or catchall element, nonstring codec output, an undeclared or nonstring fragment, search or fragment on a named-outlet destination, an empty outlet group, an unknown option), createUrl throws a TypeError, and for ill-formed Unicode it has to write, in a param, a catchall element, a search key or value or the fragment, a URIError: exactly that built-in class, by its prototype, not a subclass or an error renamed to match; the target, record, key, fragment and array-shape checks throw before any application stringifier runs, path or search; and an application codec's stringify failure, at any path or search position, reaches the caller as the very value it threw, an Error or not.",
    authority:
      'SPEC §5 "Input typing and runtime boundary" and "Serialization"; SPEC "Stability" (failure timing and the specified error classes are public); createUrl JSDoc @throws (_core/src/url.ts): "Application stringifier failures propagate unchanged."',
    limits:
      "One misuse per history, on an otherwise legal plan; which error a call with two misuses throws is open. Output checks (nonstring output, empty or dot path text), ill-formed Unicode and an empty outlet group are found while writing, after some stringifiers ran, so their call counts aren't judged. The error's message, beyond what the diagnostic facts law judges. An own fragment: undefined or search: undefined on a primary destination isn't drawn: createUrl rejects them today, as an undeclared fragment and as a search record that isn't one, and a planned change will read both as omitted where the destination declares that field.",
  },
  owns: ["_core/src/url.ts#createUrl"],
  histories: {
    arbitrary: misuseDraw,
    runs: 100,
    fixedSeeds: [1],
    states: [...misuses, "non-Error throw", "named outlet with undefined", ...variantStates],
    constructed: [
      // A codec that throws if it runs sits before each array-shape check and the record check.
      ...misuses.map((misuse) =>
        throwingBefore.has(misuse)
          ? {
              name: misuse,
              enters: [misuse, "throwing codec before the check"],
              build: (h: MisuseHistory): MisuseHistory => ({ ...h, misuse, site: 1 }),
            }
          : {
              name: misuse,
              enters: [misuse],
              build: (h: MisuseHistory): MisuseHistory => ({ ...h, misuse }),
            },
      ),
      // Each thrown kind, at each site in turn: kind i fails at site i mod 4.
      ...throwKinds.map((kind, variant) => ({
        name:
          variant === 3
            ? "a codec that throws a symbol"
            : variant === 6
              ? "a codec that throws undefined"
              : `an application failure throwing ${kind}`,
        enters: [
          "application stringify failure",
          `throws ${kind}`,
          `failure in ${applicationSites[variant % applicationSites.length]}`,
          // Every kind from the plain object on is not an Error.
          ...(variant >= 2 ? ["non-Error throw"] : []),
        ],
        build: (h: MisuseHistory): MisuseHistory => ({
          ...h,
          misuse: "application stringify failure",
          variant,
          site: variant % applicationSites.length,
        }),
      })),
      {
        name: "an own fragment: undefined in an outlet",
        enters: ["fragment in an outlet", "named outlet with undefined"],
        build: (h: MisuseHistory): MisuseHistory => ({
          ...h,
          misuse: "fragment in an outlet",
          // `outletFragments[2]`: `variant + 8 * pick` picks the form.
          variant: 2,
          pick: 0,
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
      // Each wrong fragment and each thrown kind, so none depends on a draw.
      ...fragmentKinds.map((kind, variant) => ({
        name: `a fragment of kind ${kind}`,
        enters: ["wrong fragment type", `wrong fragment: ${kind}`],
        build: (h: MisuseHistory): MisuseHistory => ({
          ...h,
          misuse: "wrong fragment type",
          variant,
        }),
      })),
      // Each site of an application codec's non-string output.
      ...applicationSites.map((site, index) => ({
        name: `non-string output in a ${site}`,
        enters: ["nonstring codec output", `non-string in ${site}`],
        build: (h: MisuseHistory): MisuseHistory => ({
          ...h,
          misuse: "nonstring codec output",
          site: index,
        }),
      })),
      ...illFormedSites.map((site, variant) => ({
        name: `ill-formed Unicode in a ${site}`,
        enters: ["ill-formed Unicode", `ill-formed ${site}`],
        build: (h: MisuseHistory): MisuseHistory => ({
          ...h,
          misuse: "ill-formed Unicode",
          variant,
        }),
      })),
      {
        name: "a malformed params record beside a counted search value",
        enters: ["malformed record", "counted search beside the params record"],
        build: (h: MisuseHistory): MisuseHistory => ({ ...h, misuse: "malformed record", pick: 1 }),
      },
      {
        name: "a missing params record beside a throwing search codec",
        enters: [
          "missing record",
          "counted search beside the params record",
          "throwing codec before the check",
        ],
        build: (h: MisuseHistory): MisuseHistory => ({
          ...h,
          misuse: "missing record",
          pick: 1,
          site: 3,
        }),
      },
    ],
  },
  // A rejection costs no more than today's checks: a primitive target skips the registry lookups.
  work: { ratio: 1 },
  resolve: resolveMisuse,
  model: (plan) => expectedRejection(plan.misuse),
  reached: (plan) => rejectionStates(plan),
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
      name: "a TypeError subclass",
      law: "rejections",
      history: { constructed: "a fragment of kind null" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "createUrl"
            ? { ...o, value: { ...(o.value as object), error: "an Error subclass" } }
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
      name: "a search failure replaced by a TypeError",
      law: "rejections",
      history: { constructed: "an application failure throwing a string" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "createUrl"
            ? {
                ...o,
                value: { error: "TypeError", message: "Invalid search value", identical: false },
              }
            : o,
        ),
    },
    {
      name: "a non-string search output written",
      law: "rejections",
      history: { constructed: "non-string output in a search value" },
      corrupt: (trace) =>
        trace.map((o) => (o.checkpoint === "createUrl" ? { ...o, value: { url: "/?q=42" } } : o)),
    },
    {
      name: "a stringifier run before the array check",
      law: "rejections",
      history: { constructed: "non-array array key" },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === "calls" ? { ...o, value: 1 } : o)),
    },
    {
      name: "a search stringifier run before the params record's check",
      law: "rejections",
      history: { constructed: "a malformed params record beside a counted search value" },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === "calls" ? { ...o, value: 1 } : o)),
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
