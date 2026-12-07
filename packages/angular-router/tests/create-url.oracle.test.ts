/**
 * This oracle owns `createUrl`'s promise that the URL it builds is the URL Angular reads back:
 * a root-relative URL with the same params, search and fragment, in a stable query order,
 * checked on the string `createUrl(target, values)` returns. It owns `_core/src/url.ts#createUrl`.
 *
 * ```ts
 * createUrl(product, { params: { productId: 42 }, fragment: "summary" }) // → "/products/42#summary", read back as 42 and "summary"
 * createUrl(docs, { params: { rest: ["a/b", "c"] } }) // → "/docs/a%2Fb/c", read back as ["a/b", "c"]
 * createUrl(list, { search: { tag: ["y", "x"], page: 2, q: undefined } }) // → "/list?page=2&tag=y&tag=x"
 * createUrl(chat, { params: { id: 7 } }) // → "/(chat:chat/7)", a path on the app's origin, never "//(chat:…)"
 * createUrl(product, { params: {} }) // → TypeError: Missing path value
 * ```
 *
 * A URL that `createUrl` writes has to survive Angular's own parser, which splits on `/`, `(`,
 * `;`, `?`, `&`, `=` and `#` before it decodes anything, and treats `+` in a query as a space.
 * So a team named `a/b` must come back as one segment, `a/b`, not two; a search value `1+1`
 * must not come back as `1 1`. And a browser reads the same string as an `href`: a URL that
 * starts with `//` names another host, so a root outlet's branch must start with one `/`.
 *
 * Three parts decide the URL: the chain (the declarations from the root to the destination,
 * whose segments and search keys a destination inherits), the codec texts (each value's
 * `stringify` output: a string as is, a number's JavaScript string, `"true"`/`"false"`, an
 * enum member), and the query (one pair per present value). The target doesn't: a destination,
 * a route declared with the same facts and the destination's route copy create the same URL.
 *
 * The laws. Read back: for every chain of static, `$param` and terminal `$rest[]` segments, in
 * the primary outlet or a named-outlet branch, every values record its codecs accept, and each
 * kind of target, the URL is root-relative ("@returns A root-relative URL string"), so it names
 * one URL on the app's origin from any of its pages and starts with exactly one `/`, a
 * named-outlet branch sits at its anchor's level with no other branch, and Angular's `UrlSerializer` and the router's readers read it as the same params,
 * search and fragment ("Static segments and logical values
 * are component-encoded … so a dynamic slash becomes `%2F`", `createUrl`'s JSDoc);
 * `numberParam` reads `-0` back as `0` ("`-0` becoming `"0"`"), and an omitted, `undefined` or
 * `[]` key reads as absent, its fallback or `[]` (README "Search params"). Query order: the
 * query holds one pair per present value, keys globally sorted across the chain, an array
 * key's pairs together in array order, and no `?` without a pair ("Search keys are globally
 * sorted; omitted and `undefined` values are left out"). Rejections: every misuse the JSDoc's
 * `@throws` lists throws a TypeError, ill-formed Unicode a URIError, and an application codec's
 * own stringify failure propagates unchanged, each with no more work than the checks do today.
 *
 * How the oracle knows: the model predicts from the plan alone, with the documented codec
 * texts, the decoded segments Angular's parser yields, the query pairs it yields, and the
 * values the router's readers (`pathJobs`, `parseSearch`) return. The driver declares the
 * chain with `defineDestination`, as generated `destination.generated.ts` files do, and, for
 * the other targets, with `defineRoute` or `routeOf`; calls `createUrl`; resolves the result
 * against a page of the app with the WHATWG `URL`; and parses it with Angular 22.3's
 * `DefaultUrlSerializer`, the serializer `Router.parseUrl` uses. The grammar draws text from
 * every well-formed string plus the characters Angular's parser splits on, numbers from every
 * finite double, `-0` included, and every built-in codec under `withFallback`, `arrayParam`,
 * `retained` and `remembered`.
 *
 * Limits: the exact text beyond what reads back (which characters are escaped where Angular
 * would read them raw): SPEC "Serialization" doesn't require byte-identical spelling. Error
 * messages, which SPEC "Stability" calls illustrative: the laws judge the error's class.
 * Codec aliases that `createUrl` never writes (`numberParam` reading `0x32`), which are the
 * codecs' own promise. Search keys `""` and `__proto__`, which no declaration accepts
 * (`search-keys.oracle.test.ts`), and keys with a lone surrogate, which no history declares.
 * `link()` and `navigate()` add retained keys through `withSearch`, which this oracle doesn't
 * own.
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
  "a",
  "Z",
  "b",
  "é",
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
// The target createUrl takes: the destination, a route declared with the same facts, or a route
// copy of the destination, as a generated `route.generated.ts` makes one.
const historyDraw = fc.record({
  parent: fc.option(declDraw),
  child: declDraw,
  outlet: fc.boolean(),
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
  fragment?: string;
  [misused: string]: unknown;
}
interface Plan {
  readonly parent: DeclPlan | undefined;
  readonly child: DeclPlan;
  readonly values: Values;
  readonly target: Target;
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
      outlet: "detail",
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

  return { parent: parent?.decl, child: childDecl, values, target: history.target };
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
    fragment: values.fragment ?? null,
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

// ---------------------------------------------------------------------------------------------
// The driver: the real declarations, createUrl, Angular's real parser and the router's readers.

const serializer = new DefaultUrlSerializer();
const appOrigin = "https://app.test";

/** An application's own stringify failure, which createUrl lets through unchanged. */
class StringifyFailure extends Error {
  override name = "StringifyFailure";
}

// Stringifies anything, `undefined` included, so only createUrl's own check rejects a missing value.
const lenientCodec: ParamCodec<any> = { parse: (raw) => raw, stringify: (value) => String(value) };
const nonstringCodec: ParamCodec<any> = { parse: (raw) => raw, stringify: () => 42 as never };
const failingCodec: ParamCodec<any> = {
  parse: (raw) => raw,
  stringify: () => {
    throw new StringifyFailure("stringify failed");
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

function errorData(error: unknown): { error: string; message: string } {
  return error instanceof Error
    ? { error: error.name, message: error.message }
    : { error: typeof error, message: String(error) };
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

  try {
    parent =
      plan.parent &&
      defineDestination(plan.parent.path as never, facts(plan.parent) as never, "parent");
    child = defineDestination(
      plan.child.path as never,
      { ...facts(plan.child), ...(parent ? { parent } : {}) } as never,
      "child",
    );
    target = targetOf(plan, parent, child);
  } catch (error) {
    observe("declare", errorData(error));

    return;
  }

  let url: string;

  try {
    url = createUrl(target as never, plan.values as never);
  } catch (error) {
    observe("createUrl", errorData(error));

    return;
  }

  observe("createUrl", { url });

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
    observe("origin", errorData(error));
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
    observe("read", errorData(error));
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

// ---------------------------------------------------------------------------------------------
// Law 1: read back.

oracleProperty({
  id: "createUrl read back",
  law: {
    statement:
      "For every chain of static, $param and terminal $rest[] segments, primary or in a named-outlet branch, every values record its codecs accept, and its destination, a route with the same facts or the destination's route copy, createUrl's URL is root-relative, so it starts with exactly one / and names one URL on the app's origin from any of its pages, a named-outlet branch sits at its anchor's level with no other branch, and Angular's UrlSerializer and the router's readers read it as the same params, search and fragment: -0 reads as 0, and an omitted, undefined or [] key reads as absent, its fallback or [].",
    authority:
      'createUrl JSDoc (_core/src/url.ts): "@returns A root-relative URL string", "A route copy and its destination create the same URL", component-encoded values, a dynamic slash becomes %2F, omitted and undefined values left out, one pair per arrayParam element; numberParam JSDoc (-0 becomes "0"); README "Search params".',
    limits:
      'Not the exact text beyond read-back; not codec aliases createUrl never writes; not search keys "" and "__proto__", which no declaration accepts, or keys with a lone surrogate; not withSearch\'s retained keys.',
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
// Law 2: query order.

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

// ---------------------------------------------------------------------------------------------
// Law 3: rejections. A misuse is applied to a legal plan; resolve first makes it applicable.

const misuses = [
  "missing param",
  "unknown param",
  "unknown search key",
  "non-array catchall",
  "non-array array key",
  "empty path text",
  "undeclared fragment",
  "search in an outlet",
  "empty outlet group",
  "unknown option",
  "ill-formed Unicode",
  "nonstring codec output",
  "application stringify failure",
  "empty catchall element",
  "search without declarations",
  "nongenuine target",
] as const;
type Misuse = (typeof misuses)[number];

const misuseDraw = fc.record({
  base: historyDraw,
  misuse: fc.constantFrom(...misuses),
  pick: fc.nat(2),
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

function resolveMisuse(history: MisuseHistory): MisusePlan {
  const h = history.base;
  const misuse = history.misuse as Misuse;
  const primary = { ...h, outlet: false };
  const withScalar = (d: Decl, slot = stringSlot): Decl => ({
    ...d,
    segments: [...d.segments, { kind: "scalar", name: 0, text: "" }],
    params: [slot, d.params[1], d.params[2]],
  });

  switch (misuse) {
    case "missing param": {
      const plan = resolve({ ...primary, child: withScalar(primary.child, lenientSlot) });
      const { c0: _dropped, ...params } = plan.values.params!;

      return { ...plan, values: { ...plan.values, params }, misuse };
    }
    case "unknown param": {
      const plan = resolve(primary);

      return {
        ...plan,
        values: { ...plan.values, params: { ...plan.values.params, zz: "x" } },
        misuse,
      };
    }
    case "unknown search key": {
      const plan = resolve(primary);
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
        ...primary,
        child: { ...primary.child, catchall: true, catchallCodec: stringSlot.codec },
      });

      return {
        ...plan,
        values: { ...plan.values, params: { ...plan.values.params, crest: "x" } },
        misuse,
      };
    }
    case "non-array array key": {
      const plan = resolve({
        ...primary,
        child: {
          ...primary.child,
          search: [...primary.child.search, searchEntry("arr", "array", "present", [])],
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
      const plan = resolve(primary);
      let fragment = "f";

      while (plan.child.fragments.includes(fragment)) {
        fragment = `${fragment}f`;
      }

      return { ...plan, values: { ...plan.values, fragment }, misuse };
    }
    case "search in an outlet": {
      const plan = resolve({ ...h, outlet: true });

      return { ...plan, values: { ...plan.values, search: {} }, misuse };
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
      const plan = resolve(primary);

      return { ...plan, values: { ...plan.values, query: {} }, misuse };
    }
    case "ill-formed Unicode": {
      const plan = resolve({ ...primary, child: withScalar(primary.child) });

      return {
        ...plan,
        values: { ...plan.values, params: { ...plan.values.params, c0: "a\uD800" } },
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
      return { ...resolve({ ...primary, child: withScalar(primary.child, failingSlot) }), misuse };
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
        ...primary,
        parent: primary.parent && { ...primary.parent, search: [] },
        child: { ...primary.child, search: [] },
      });

      return { ...plan, values: { ...plan.values, search: {} }, misuse };
    }
    case "nongenuine target": {
      const target = (["spread", "null", "text"] as const)[history.pick];

      return { ...resolve(primary), target, misuse };
    }
  }
}

function expectedError(misuse: Misuse): string {
  if (misuse === "ill-formed Unicode") {
    return "URIError";
  }

  if (misuse === "application stringify failure") {
    // "Application stringifier failures propagate unchanged."
    return "StringifyFailure";
  }

  return "TypeError";
}

oracleProperty({
  id: "createUrl rejections",
  law: {
    statement:
      "For every call that breaks one of createUrl's documented rules (a nongenuine target: a spread copy, null or a string; a missing or unknown param key, an unknown search key or a search record for a route with no search declarations, a non-array for a catchall or arrayParam key, empty, . or .. path text in a param or catchall element, nonstring codec output, an undeclared fragment, search or fragment on a named-outlet destination, an empty outlet group, an unknown option), createUrl throws a TypeError; for ill-formed Unicode in a serialized value, a URIError; and an application codec's stringify failure propagates unchanged.",
    authority: "createUrl JSDoc @throws (_core/src/url.ts).",
    limits:
      "One misuse per history, on an otherwise legal plan. The error's class, not its message.",
  },
  owns: ["_core/src/url.ts#createUrl"],
  histories: {
    arbitrary: misuseDraw,
    runs: 100,
    fixedSeeds: [1],
    states: [...misuses],
    constructed: misuses.map((misuse) => ({
      name: misuse,
      enters: [misuse],
      build: (h: MisuseHistory): MisuseHistory => ({ ...h, misuse }),
    })),
  },
  // A rejection costs no more than today's checks: a primitive target skips the registry lookups.
  work: { ratio: 1 },
  resolve: resolveMisuse,
  model: (plan) => ({ error: expectedError(plan.misuse) }),
  reached: (plan) => [plan.misuse],
  driver,
  check: (_plan, trace, expected) => {
    const created = at(trace, "createUrl") as { url?: string; error?: string } | undefined;

    if (!created) {
      return violation(
        "declare",
        `the declaration threw: ${JSON.stringify(at(trace, "declare"))}`,
        "rejections",
      );
    }

    return (
      differs(
        "createUrl",
        "rejections",
        { error: created.error ?? `returned ${created.url}` },
        expected,
      ) ?? pass
    );
  },
  calibrations: [
    {
      name: "a missing param that returns a URL",
      law: "rejections",
      history: { constructed: "missing param" },
      corrupt: (trace) =>
        trace.map((o) => (o.checkpoint === "createUrl" ? { ...o, value: { url: "/" } } : o)),
    },
  ],
});
