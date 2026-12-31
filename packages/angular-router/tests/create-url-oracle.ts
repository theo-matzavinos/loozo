/**
 * The grammar, plan, codec texts and driver that the `createUrl` oracles share. Their laws are
 * in the oracle files: `create-url-read-back` (what Angular reads back), `create-url-spelling`
 * (the exact text and its query order), `create-url-rejections` (each misuse's class, timing and
 * thrown value) and `create-url-diagnostics` (the facts an outlet error names). This module
 * registers no tests.
 *
 * The gap check charges a generated mutant for the tests from its first hit in each owning
 * file until a failure or the end of the file. Once the total exceeds its budget the runner
 * discards that copy's verdicts and reports `bounded work`. Grouping by law keeps each file
 * below ten times its heaviest test, so even a change that no law catches can finish.
 *
 * Three parts decide the URL: the chain (the declarations from the root to the destination,
 * whose segments and search keys a destination inherits), the codec texts (each value's
 * `stringify` output: a string as is, a number's JavaScript string, `"true"`/`"false"`, an enum
 * member, an application codec's own text), and the spelling (each component's UTF-8 bytes,
 * `%HH` in uppercase hex, but ASCII letters, digits and `-_.!~*'` as they are). The target
 * doesn't: a destination, a route declared with the same facts and the destination's route copy
 * create the same URL.
 *
 * The driver declares the chain with `defineDestination`, as generated `destination.generated.ts`
 * files do, and, for the other targets, with `defineRoute` or `routeOf`; records the raw string
 * before anything parses it; resolves it against a page of the app with the WHATWG `URL`; and
 * parses it with Angular 22.3's `DefaultUrlSerializer`, the one `Router.parseUrl` uses, and the
 * router's readers (`pathJobs`, `parseSearch`). For an error it records the brand
 * (`Error.isError` and the prototype, not the name), whether it is the codec's own throw by
 * `Object.is`, and how many times application stringifiers ran, path and search. The application
 * codec writes a planned prefix before each value and reads it back by dropping it, so its text
 * is known ahead of time and never `String(value)`; a plan scripts which values it throws for or
 * answers with a non-string.
 *
 * The grammar draws text from strings of up to 6 well-formed code points, up to 8 of the
 * characters Angular's parser splits on, and up to 128 ASCII characters (fast-check's default
 * size draws at most 10); keys also from a list whose rival orders differ; numbers from -1000 to
 * 1000, every finite double and `-0`; up to 3 segments, 3 search keys, 3 array or catchall
 * elements and 2 fragments per declaration; and every built-in codec and the application codec
 * under `withFallback`, `arrayParam`, `retained` and `remembered`. A misuse goes on an otherwise
 * legal plan: in the options, params or search record, or at one codec position.
 */
import "@angular/compiler";
import fc from "fast-check";
import { DefaultUrlSerializer, PRIMARY_OUTLET, type UrlSegmentGroup } from "@angular/router";
import type { Observation } from "@tanstack/oracles";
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
export const ascii = Array.from({ length: 0x80 }, (_, codePoint) => String.fromCharCode(codePoint));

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

export const material = fc.record({ s: text, n: number, b: fc.boolean(), e: fc.nat(7) });

// The built-in codecs, and an application codec whose text is its own (see `applicationCodec`).
const kind: fc.Arbitrary<Kind> = fc.constantFrom("string", "number", "boolean", "enum", "app");

const codecDraw = fc.record({ kind, members: fc.array(text, { minLength: 1, maxLength: 3 }) });

export const searchFields = {
  key: fc.oneof(text, fc.constantFrom(...rivalKeys)),
  codec: codecDraw,
  wrap: fc.constantFrom("plain", "fallback", "array"),
  fallback: material,
  retained: fc.boolean(),
  remembered: fc.boolean(),
  presence: fc.constantFrom("present", "omitted", "undefined"),
  values: fc.array(material, { maxLength: 3 }),
};

export const searchDraw = fc.record(searchFields);

export const declFields = {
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
};

const declDraw = fc.record(declFields);

// Generated ids are source paths. Some name an outlet the grammar draws, so an error that names
// the outlet only inside the id can't pass for one that names the outlet.
// Some valid outlet names also occur in the reason for rejecting a URL.
const outletNames = ["detail", "chat", "side_panel", "params", "needs"] as const;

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
export const historyFields = {
  parent: fc.option(declDraw),
  child: declDraw,
  outlet: fc.boolean(),
  outletName: fc.constantFrom(...outletNames),
  id: fc.constantFrom(...destinationIds),
  target: fc.constantFrom("destination", "route", "copy"),
};

export const historyDraw = fc.record(historyFields);

// The optional top-level search and fragment options: as the plan gives them, left out, or an
// own `undefined`. An own undefined reads as omitted where the primary destination declares that
// option (decision by Theophilos Matzavinos, 2026-12-16), so the laws that take legal plans draw
// it only there; where the option is forbidden it's a misuse (`misuses`).
const slot = fc.oneof(
  { arbitrary: fc.constant("given" as const), weight: 3 },
  { arbitrary: fc.constant("omitted" as const), weight: 1 },
  { arbitrary: fc.constant("undefined" as const), weight: 1 },
);

export const slotsDraw = fc.record({ search: slot, fragment: slot });

export type Slots = typeof slotsDraw extends fc.Arbitrary<infer S> ? S : never;

/** The plan's own options, for the histories whose state needs them. */
export const givenSlots: Slots = { search: "given", fragment: "given" };

export type History = typeof historyDraw extends fc.Arbitrary<infer H> ? H : never;

export type Decl = History["child"];

type Material = Decl["params"][number]["value"];

export type CodecDraw = Decl["params"][number]["codec"];

// ---------------------------------------------------------------------------------------------
// The plan: legal declarations and values, resolved from a history. Legality lives here: a
// static word or path text the path grammar forbids gets a letter added, search keys are unique
// across the chain, and a named-outlet branch has a nonempty group and takes params only.

// "app" is an application codec: its first member is the prefix it writes before the value.
type Kind = "string" | "number" | "boolean" | "enum" | "app";

// The genuine targets, and the lookalikes only the rejections law passes.
type Target = "destination" | "route" | "copy" | "spread" | "null" | "text";

export type Value = string | number | boolean;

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

export interface Plan {
  readonly parent: DeclPlan | undefined;
  readonly child: DeclPlan;
  readonly values: Values;
  /** The actual options when read back varies the record shape or a misuse replaces it. */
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

export function resolve(history: History): Plan {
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

/**
 * The plan with its search record and fragment left out or passed as an own `undefined`, as
 * `slots` asks, where the primary destination declares that option. A named-outlet branch takes
 * params only and an undeclared option is forbidden, so those keep the plan's options.
 */
export function withSlots(plan: Plan, slots: Slots): Plan {
  if (plan.child.outlet) {
    return plan;
  }

  const values: Values = { ...plan.values };
  const declared = {
    search: chainSearch(plan).length > 0,
    fragment: plan.child.fragments.length > 0,
  };

  for (const option of ["search", "fragment"] as const) {
    if (!declared[option] || slots[option] === "given") {
      continue;
    }

    if (slots[option] === "omitted") {
      delete values[option];
    } else {
      values[option] = undefined;
    }
  }

  return { ...plan, values };
}

// ---------------------------------------------------------------------------------------------
// The model's shared parts. Each rule is a sentence of a law; it reads only the plan.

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

export function segmentTexts(decl: DeclPlan, params: Values["params"]): string[] {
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

export function chainSearch(plan: Plan): SearchPlan[] {
  return [...(plan.parent?.search ?? []), ...plan.child.search];
}

/** The present values of each key, as their codec texts: one per element for an array key. */
export function presentTexts(plan: Plan): [string, string[]][] {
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

export interface Read {
  primary: string[];
  outlet: string[] | null;
  /** Every named outlet anywhere in the parsed tree: the branch's alone, "with no other branch". */
  outlets: string[];
  query: [string, string[]][];
  fragment: string | null;
  params: [string, Value | Value[]][];
  search: [string, Value | Value[]][];
}

export function byKey<T>(entries: [string, T][]): [string, T][] {
  return entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

// ---------------------------------------------------------------------------------------------
// The driver: the real declarations, createUrl, Angular's real parser and the router's readers.

const serializer = new DefaultUrlSerializer();

export const appOrigin = "https://app.test";

/** An application's own stringify failure, which createUrl lets through unchanged. */
class StringifyFailure extends Error {
  override name = "StringifyFailure";
}

// What an application stringifier may throw: "Application stringifier failures propagate
// unchanged", whatever they are. Each call makes a fresh value, so only the value itself matches.
export const throwables: ReadonlyArray<() => unknown> = [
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
export function caught(error: unknown): { error: string; message: string; identical: boolean } {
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

export function driver(plan: Plan, observe: (checkpoint: string, value: unknown) => void): void {
  let parent: object | undefined;
  let child: object;
  let target: unknown;

  application.script = new Map(Object.entries(plan.script ?? {}));

  try {
    parent =
      plan.parent &&
      defineDestination(plan.parent.path as never, facts(plan.parent) as never, { id: anchorId });
    child = defineDestination(
      plan.child.path as never,
      { ...facts(plan.child), ...(parent ? { parent } : {}) } as never,
      { id: plan.id },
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
    const options = plan.passed ? plan.passed.value : plan.values;
    // Calling with one argument and passing an explicit undefined are distinct JS calls.
    url =
      options === omittedOptions
        ? Reflect.apply(createUrl, undefined, [target])
        : createUrl(target as never, options as never);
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

export function at(trace: ReadonlyArray<Observation>, checkpoint: string): unknown {
  return trace.find((o) => o.checkpoint === checkpoint)?.value;
}

// ---------------------------------------------------------------------------------------------
// Shared pieces of constructed histories. Each takes a generated history and changes only what
// its state needs.

export const plainDecl: Decl = {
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

export type SearchDraw = Decl["search"][number];

export function searchEntry(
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

export const m = (s: string, n = 1): Material => ({ s, n, b: true, e: 0 });

// An application codec writing a slash and a word before each value: 7 becomes sku/7, so its
// text is never the value's and the slash must come out as %2F.
const skuCodec: CodecDraw = { kind: "app", members: ["sku/"] };

export function applicationHistory(h: History): History {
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

// ---------------------------------------------------------------------------------------------
// Misuses, for the rejections and the diagnostic facts. A misuse is applied to a legal plan;
// resolve first makes it applicable.

export const misuses = [
  "missing param",
  "unknown param",
  "params without declarations",
  "unknown search key",
  "search without declarations",
  "non-array catchall",
  "non-array array key",
  "empty path text",
  "empty catchall element",
  "nonstring codec output",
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
  "application stringify failure",
  "nongenuine target",
] as const;

export type Misuse = (typeof misuses)[number];

/**
 * The misuses a check finds in the target, the records, their keys, the fragment or a
 * cardinality: SPEC §5 has every one of them throw before any stringifier runs. The others are
 * found in a stringifier's output, or after it, so they come after some calls.
 */
export const checkedBeforeStringify: ReadonlySet<Misuse> = new Set<Misuse>([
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

export const misuseDraw = fc.record({
  base: historyDraw,
  misuse: fc.constantFrom(...misuses),
  // Where the misuse goes: the URL options, the params or the search record, or a position.
  pick: fc.nat(2),
  // Which wrong value it uses, from the misuse's own list.
  variant: fc.nat(9),
  // Where an application codec's output or failure lands (see `applicationSites`). For a misuse
  // checked before any stringifier, an odd site makes the counted codecs throw if they run.
  // Site 2 isolates missing or malformed options and supplies every key for callable params.
  site: fc.nat(3),
});

export type MisuseHistory = typeof misuseDraw extends fc.Arbitrary<infer H> ? H : never;

export interface MisusePlan extends Plan {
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
export const scriptedValue = "scripted";

const writtenValue = m("written");

// Where an application codec's output or failure lands. A catchall or list element comes after
// one the codec wrote, so a check that only looked at the first element misses it.
export const applicationSites = [
  "path param",
  "catchall element",
  "search value",
  "search list element",
] as const;

// Values no fragment may be: SPEC §5, "wrong fragment types". `undefined` isn't one of them here
// (the limits say why).
const wrongFragments: readonly unknown[] = [42, 0, true, null, {}, ["f"], Number.NaN, 1n];

export const fragmentKinds = [
  "number",
  "zero",
  "boolean",
  "null",
  "object",
  "array",
  "NaN",
  "bigint",
];

// The forms a search or fragment option takes on a named outlet, any of which the outlet refuses
// for taking params only: a declared-looking text, empty text, an own undefined, and every wrong
// kind, so no form's own check can stand in for the outlet's.
export const outletFragments: ReadonlyArray<readonly [string, unknown]> = [
  ["text", "f"],
  ["empty text", ""],
  ["undefined", undefined],
  ...wrongFragments.map((value, index) => [fragmentKinds[index], value] as const),
];

export const outletSearches: ReadonlyArray<readonly [string, unknown]> = [
  ["empty record", {}],
  ["undefined", undefined],
  ["record", { q: "x" }],
  ["null", null],
  ["array", []],
  ["text", "q=x"],
  ["number", 7],
  ["boolean", true],
];

export const throwKinds = [
  "an Error subclass",
  "a TypeError",
  "a plain object",
  "a symbol",
  "NaN",
  "-0",
  "undefined",
  "a string",
];

// Keep exactly the supplied own keys. A check of keys and prototype alone mistakes
// this function for a prototype-free record.
function callableRecord(fields: Record<string, unknown>) {
  const callable = (): void => undefined;

  Reflect.deleteProperty(callable, "length");
  Reflect.deleteProperty(callable, "name");
  Object.setPrototypeOf(callable, null);

  return Object.assign(callable, fields);
}

const keylessCallable = callableRecord({});

export const omittedOptions = Symbol("omitted options");

// Draw each value at any record site. The labels also name the constructed histories.
export const malformedRecords = [
  ["array", []],
  ["string", "text"],
  ["number", 7],
  ["null", null],
  ["true", true],
  ["function", () => ({})],
  ["bigint", 1n],
  ["false", false],
  ["keyless function", keylessCallable],
  ["empty string", ""],
] as const;

// Where createUrl meets ill-formed Unicode it has to write. A declared key with a lone surrogate
// is accepted; only writing it fails, so its omitted and empty-list neighbors don't.
export const illFormedSites = [
  "path param",
  "catchall element",
  "search value",
  "search list element",
  "present search key",
  "fragment",
] as const;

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

export function resolveMisuse(history: MisuseHistory): MisusePlan {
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
      // An own undefined reads as no fragment only where the declaration names some (SPEC §5):
      // where it names none, the option itself is forbidden.
      if (history.variant % 2 === 1) {
        const plan = resolve({ ...counted, child: { ...counted.child, fragments: [] } });

        return {
          ...plan,
          values: { ...plan.values, fragment: undefined },
          at: ["undefined fragment without declarations"],
        };
      }

      if (history.variant === 2) {
        const plan = resolve({ ...counted, child: { ...counted.child, fragments: ["top"] } });

        return { ...plan, values: { ...plan.values, fragment: "" }, at: [] };
      }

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
      // The outlet diagnostics use groups of eight. The ninth draw overlaps the next group.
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
    case "missing record":
    case "malformed record": {
      if (history.pick === 0) {
        const value =
          misuse === "malformed record"
            ? variantOf(malformedRecords, history.variant)[1]
            : history.variant % 2 === 0
              ? undefined
              : omittedOptions;
        // A missing path value would throw the same TypeError even if the options check
        // were removed. Site 2 has no required fields, so {} would always succeed.
        const segments = primary.child.segments.filter((segment) => segment.kind === "static");
        const plan = resolve(
          history.site === 2
            ? { ...primary, parent: null, child: { ...plainDecl, segments } }
            : counted,
        );

        return { ...plan, passed: { value }, at: [] };
      }

      if (misuse === "missing record") {
        const plan = resolve(counted);
        const { params: _params, ...values } = plan.values;

        return {
          ...plan,
          values: history.pick === 1 ? values : { ...values, params: undefined },
          at: ["counted search beside the params record"],
        };
      }

      const value = variantOf(malformedRecords, history.variant)[1];
      const at = recordSite(history);
      const plan = resolve(counted);

      if (history.site === 2 && history.pick === 1 && value === keylessCallable) {
        return { ...changeRecord(plan, history.pick, callableRecord), at };
      }

      return {
        ...changeRecord(plan, history.pick, () => value),
        at,
      };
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

      // An own undefined is still a search option, which a searchless route forbids.
      if (history.variant % 2 === 1) {
        return {
          ...plan,
          values: { ...plan.values, search: undefined },
          at: ["undefined search without declarations"],
        };
      }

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

      // An own undefined is still a params option, which a paramless route forbids.
      if (history.variant % 2 === 1) {
        return {
          ...plan,
          values: { ...plan.values, params: undefined },
          at: ["undefined params without declarations"],
        };
      }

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

/** Every value an application codec writes, where, and whether its text isn't the value's. */
export function applicationTexts(plan: Plan): { path: boolean; written: boolean }[] {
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
export const literalMarks = new Set(["-", "_", ".", "!", "~", "*", "'"]);

export function isLiteral(character: string): boolean {
  return /^[A-Za-z0-9]$/.test(character) || literalMarks.has(character);
}

/** A component's spelling: its text's UTF-8 bytes, with no normalization. */
export function spell(text: string): string {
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
