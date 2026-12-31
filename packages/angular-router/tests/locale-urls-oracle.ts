/**
 * The grammar, plan, model and driver that the two `localeUrls` oracles share:
 * `locale-urls.oracle.test.ts`, whose package instance reads the fixed table that
 * `locale-urls-oracle-table.ts` installs, and `locale-urls-untabled.oracle.test.ts`, whose
 * instance reads none. Vitest runs each file in its own module graph, and `_core` reads the table
 * once, when it evaluates, so a file that wants it imports that module first, and nothing sets it
 * later. This module registers no tests.
 *
 * Three parts decide a document link. The *chain*: the destinations from the root to the target,
 * each with its authored path, the build's text for its static words (or none), its params,
 * search keys and fragments, and at most one named outlet, whose ancestors' segments are the
 * branch's anchor. The *table*: each locale's code, base href and route words. The *values*: the
 * params, search and fragment the caller passes, and the codec texts they stringify to.
 *
 * The model reads only the plan and the table. Each static word is its locale's text for the
 * authored word, never the build's text; each component is spelled as its UTF-8 bytes with an
 * independent table (SPEC §5 "Serialization"); the base is kept as written, with a final `/`
 * added.
 *
 * How the stringifier calls are observed. The application codec numbers its calls over the whole
 * `localeUrls` call and writes `app:<n>:<value>`, so a URL's text shows which call wrote each
 * value, and it records each value it was given, in order. The model walks the same document
 * order with its own counter: each locale's pass in table order (one pass without a table), and
 * in a pass the path's param occurrences and catchall elements, then each present search value
 * and array element by key in code-unit order. So the owed values tell a pass that checks
 * `"wrong"` in place of the caller's value, and passes run backwards and reordered, from the
 * real thing, even where the call count agrees. A plan may script the n-th call to throw a fresh
 * value or to return a non-string: the values are then owed up to and including that call, and
 * none after it. The model's counter is local to each `expected` call and the driver's lives in
 * `application`, reset before each call: they share no state.
 */
import fc from "fast-check";
import { differs, pass, violation, type Observation, type Verdict } from "@tanstack/oracles";
import {
  arrayParam,
  createUrl,
  defineDestination,
  defineRoute,
  localeUrls,
  stringParam,
  type ParamCodec,
} from "../_core/src/index.js";
// Type-only, so it's erased: importing the module would install its table.
import type { Table } from "./locale-urls-oracle-table.js";

// ---------------------------------------------------------------------------------------------
// The history grammar.

// Authored static words: translated in some locales, prototype-named, non-ASCII, needing escapes.
const words = ["items", "products", "__proto__", "constructor", "toString", "über", "plain", "a b"];
// The build's text for a word: the word itself, its German text or an unrelated word.
const buildTexts = ["produkte", "ueber", "einstellungen", "items"];
// Values: escaped and literal ASCII, a slash, parentheses, two- and four-byte characters.
const valueTexts = ["x", "@", "a/b", "a b", "(x)", "é", "😀", "-_.!~*'", "1+1=2"];
const keys = ["q", "tag", "Z", "a", "é", "10", "2"];
const fragments = ["top", "a b", "@", ""];
const outletNames = ["detail", "chat"] as const;

const codecDraw = fc.constantFrom("string", "app");

const segmentDraw = fc.record({
  kind: fc.constantFrom("static", "scalar"),
  word: fc.constantFrom(...words),
  // Two param slots per destination, so a placeholder can repeat.
  slot: fc.nat(1),
  build: fc.constantFrom("same", ...buildTexts),
});

const searchDraw = fc.record({
  key: fc.constantFrom(...keys),
  codec: codecDraw,
  array: fc.boolean(),
  presence: fc.constantFrom("present", "omitted", "undefined"),
  values: fc.array(fc.constantFrom(...valueTexts), { maxLength: 3 }),
});

const declFields = {
  segments: fc.array(segmentDraw, { maxLength: 3 }),
  translated: fc.boolean(),
  codecs: fc.tuple(codecDraw, codecDraw),
  values: fc.tuple(fc.constantFrom(...valueTexts), fc.constantFrom(...valueTexts)),
  search: fc.array(searchDraw, { maxLength: 2 }),
  // One destination in four declares an outlet, so most chains keep their search.
  outlet: fc.oneof(
    { arbitrary: fc.constant(false), weight: 3 },
    { arbitrary: fc.constant(true), weight: 1 },
  ),
};

export const misuses = [
  "none",
  "missing param",
  "extra param",
  "params without path params",
  "catchall not an array",
  "search array not an array",
  "search on a branch",
  "fragment on a branch",
  "undeclared fragment",
  "undeclared empty fragment",
  "unknown option",
  // A forbidden option is forbidden even when it's undefined (SPEC §5 "Input typing").
  "params undefined without path params",
  "search undefined without search",
  "search undefined on a branch",
  "fragment undefined on a branch",
  "fragment undefined without fragments",
] as const;

export const targets = ["destination", "route", "spread", "null", "text"] as const;

// Mostly genuine destinations called correctly, so most histories write URLs: about a third
// draw a misuse and a fifth another target.
const misuseDraw = fc.oneof(
  { arbitrary: fc.constant("none" as const), weight: 2 },
  { arbitrary: fc.constantFrom(...misuses), weight: 1 },
);
const slotDraw = fc.oneof(
  { arbitrary: fc.constant("given" as const), weight: 3 },
  { arbitrary: fc.constant("omitted" as const), weight: 1 },
  { arbitrary: fc.constant("undefined" as const), weight: 1 },
);
const targetDraw = fc.oneof(
  { arbitrary: fc.constant("destination" as const), weight: 3 },
  { arbitrary: fc.constantFrom(...targets), weight: 1 },
);

export const historyDraw = fc.record({
  ancestors: fc.array(fc.record(declFields), { maxLength: 2 }),
  child: fc.record({
    ...declFields,
    catchall: fc.boolean(),
    catchallCodec: codecDraw,
    catchallValues: fc.array(fc.constantFrom(...valueTexts), { maxLength: 3 }),
    fragments: fc.array(fc.constantFrom(...fragments), { maxLength: 2 }),
    fragment: fc.option(fc.nat(1)),
  }),
  outletName: fc.constantFrom(...outletNames),
  misuse: misuseDraw,
  target: targetDraw,
  // The application codec's n-th call over every pass: 0 scripts nothing.
  script: fc.record({ call: fc.nat(30), kind: fc.constantFrom("throws", "returns a number") }),
  // A search record or fragment the primary destination declares, as the plan gives it, left
  // out or an own undefined, which reads as omitted there (decision by Theophilos Matzavinos,
  // 2026-12-16).
  slots: fc.record({ search: slotDraw, fragment: slotDraw }),
});

export type History = typeof historyDraw extends fc.Arbitrary<infer H> ? H : never;

export type DeclDraw = History["ancestors"][number];

// ---------------------------------------------------------------------------------------------
// The plan: legal declarations, the values the caller passes and the misuse it adds. A branch
// root and its descendants declare no search or fragments, and its group holds a segment; param
// names are unique across the chain; a path text is never "", "." or "..".

type Codec = "string" | "app";

export type SegmentPlan =
  | { readonly kind: "static"; readonly word: string; readonly build: string }
  | { readonly kind: "scalar"; readonly name: string }
  | { readonly kind: "catchall"; readonly name: string };

export interface SearchPlan {
  readonly key: string;
  readonly codec: Codec;
  readonly array: boolean;
}

export interface DeclPlan {
  readonly path: string;
  readonly segments: readonly SegmentPlan[];
  /** The build's text for each static word, when this build translates segments. */
  readonly translated: boolean;
  readonly params: Readonly<Record<string, Codec>>;
  readonly search: readonly SearchPlan[];
  readonly fragments: readonly string[];
  readonly outlet: string | undefined;
}

export type Value = string | string[] | undefined;

export interface Plan {
  readonly chain: readonly DeclPlan[];
  /** The index in `chain` of the destination that declares the named outlet, if any. */
  readonly branch: number | undefined;
  readonly values: {
    params?: Record<string, Value>;
    search?: Record<string, Value> | undefined;
    fragment?: string | undefined;
    [misused: string]: unknown;
  };
  readonly misuse: (typeof misuses)[number];
  readonly target: (typeof targets)[number];
  readonly script: History["script"];
}

function pathOf(segments: readonly SegmentPlan[]): string {
  return segments
    .map((segment) => {
      if (segment.kind === "static") {
        return segment.word;
      }

      return segment.kind === "scalar" ? `$${segment.name}` : `$${segment.name}[]`;
    })
    .join("/");
}

function resolveDecl(
  draw: DeclDraw,
  prefix: string,
  inBranch: boolean,
  taken: Set<string>,
  values: { params: Record<string, Value>; search: Record<string, Value> },
): { segments: SegmentPlan[]; params: Record<string, Codec>; search: SearchPlan[] } {
  const segments: SegmentPlan[] = [];
  const params: Record<string, Codec> = {};

  for (const segment of draw.segments) {
    if (segment.kind === "static") {
      segments.push({
        kind: "static",
        word: segment.word,
        build: segment.build === "same" ? segment.word : segment.build,
      });

      continue;
    }

    const name = `${prefix}${segment.slot}`;

    params[name] = draw.codecs[segment.slot] as Codec;
    values.params[name] = draw.values[segment.slot];
    segments.push({ kind: "scalar", name });
  }

  const search: SearchPlan[] = [];

  for (const entry of inBranch ? [] : draw.search) {
    if (taken.has(entry.key)) {
      continue;
    }

    taken.add(entry.key);
    search.push({ key: entry.key, codec: entry.codec as Codec, array: entry.array });

    if (entry.presence === "undefined") {
      values.search[entry.key] = undefined;
    } else if (entry.presence === "present" && entry.array) {
      values.search[entry.key] = [...entry.values];
    } else if (entry.presence === "present") {
      values.search[entry.key] = entry.values[0] ?? "x";
    }
  }

  return { segments, params, search };
}

export function resolve(history: History): Plan {
  const draws: DeclDraw[] = [...history.ancestors, history.child];
  const branch = draws.findIndex((draw) => draw.outlet);
  const taken = new Set<string>();
  const values = { params: {} as Record<string, Value>, search: {} as Record<string, Value> };
  const chain: DeclPlan[] = [];

  for (const [index, draw] of draws.entries()) {
    const inBranch = branch !== -1 && index >= branch;
    const isChild = index === draws.length - 1;
    const { segments, params, search } = resolveDecl(draw, `p${index}_`, inBranch, taken, values);

    if (isChild && history.child.catchall) {
      const name = `p${index}_rest`;

      params[name] = history.child.catchallCodec as Codec;
      values.params[name] = [...history.child.catchallValues];
      segments.push({ kind: "catchall", name });
    }

    chain.push({
      path: pathOf(segments),
      segments,
      translated: draw.translated,
      params,
      search,
      fragments: isChild && !inBranch ? [...new Set(history.child.fragments)] : [],
      outlet: index === branch ? history.outletName : undefined,
    });
  }

  // A branch root needs a path of its own, and its group a segment: the root's and its
  // descendants' segments.
  if (branch !== -1) {
    const root = chain[branch];

    if (root.segments.length === 0) {
      chain[branch] = {
        ...root,
        segments: [{ kind: "static", word: "plain", build: "plain" }],
        path: "plain",
      };
    }

    const group = chain.slice(branch).flatMap((decl) => decl.segments);
    const last = group.at(-1);

    if (group.length === 1 && last?.kind === "catchall") {
      const list = values.params[last.name] as string[];

      if (list.length === 0) {
        list.push("x");
      }
    }
  }

  const child = chain.at(-1)!;
  const plan: Plan["values"] = {};

  if (Object.keys(values.params).length > 0) {
    plan.params = values.params;
  }

  // A branch destination takes no search, even where its anchor declares some.
  if (branch === -1 && chain.some((decl) => decl.search.length > 0)) {
    plan.search = values.search;
  }

  if (history.child.fragment !== null && child.fragments.length > 0) {
    plan.fragment = child.fragments[history.child.fragment % child.fragments.length];
  }

  const declared = {
    search: Object.hasOwn(plan, "search"),
    fragment: branch === -1 && child.fragments.length > 0,
  };

  for (const option of ["search", "fragment"] as const) {
    if (!declared[option] || history.slots[option] === "given") {
      continue;
    }

    if (history.slots[option] === "omitted") {
      delete plan[option];
    } else {
      plan[option] = undefined;
    }
  }

  return {
    chain,
    branch: branch === -1 ? undefined : branch,
    values: misused(plan, history.misuse, chain, branch !== -1),
    misuse: history.misuse,
    target: history.target,
    script: history.script,
  };
}

/** The values with the plan's misuse; a misuse that can't apply to this chain leaves them. */
function misused(
  values: Plan["values"],
  misuse: Plan["misuse"],
  chain: readonly DeclPlan[],
  isBranch: boolean,
): Plan["values"] {
  const params = Object.keys(values.params ?? {});
  const catchall = chain.at(-1)!.segments.find((segment) => segment.kind === "catchall");
  const arrayKey = chain.flatMap((decl) => decl.search).find((entry) => entry.array);

  switch (misuse) {
    case "missing param":
      if (params.length > 0) {
        const { [params[0]]: _dropped, ...rest } = values.params!;

        return { ...values, params: rest };
      }

      return values;
    case "extra param":
      return { ...values, params: { ...values.params, zz: "x" } };
    case "params without path params":
      return params.length === 0 ? { ...values, params: {} } : values;
    case "catchall not an array":
      return catchall ? { ...values, params: { ...values.params, [catchall.name]: "x" } } : values;
    case "search array not an array":
      return arrayKey ? { ...values, search: { ...values.search, [arrayKey.key]: "x" } } : values;
    case "search on a branch":
      return isBranch ? { ...values, search: {} } : values;
    case "fragment on a branch":
      return isBranch ? { ...values, fragment: "top" } : values;
    case "undeclared fragment":
      return isBranch ? values : { ...values, fragment: "undeclared" };
    case "undeclared empty fragment":
      if (isBranch || chain.at(-1)!.fragments.includes("")) {
        return values;
      }

      return { ...values, fragment: "" };
    case "unknown option":
      return { ...values, unknown: true };
    case "params undefined without path params":
      return params.length === 0 ? { ...values, params: undefined } : values;
    case "search undefined without search":
      return !isBranch && !chain.some((decl) => decl.search.length > 0)
        ? { ...values, search: undefined }
        : values;
    case "search undefined on a branch":
      return isBranch ? { ...values, search: undefined } : values;
    case "fragment undefined on a branch":
      return isBranch ? { ...values, fragment: undefined } : values;
    case "fragment undefined without fragments":
      return !isBranch && chain.at(-1)!.fragments.length === 0
        ? { ...values, fragment: undefined }
        : values;
    case "none":
      return values;
  }
}

// ---------------------------------------------------------------------------------------------
// The model. Each rule is a sentence of the law; it reads only the plan and the table.

/** Whether the plan's misuse applied: the values then break a rule SPEC §5 states. */
export function isMisused(plan: Plan): boolean {
  const params = plan.values.params ?? {};
  const declared = plan.chain.flatMap((decl) => Object.keys(decl.params));

  switch (plan.misuse) {
    case "missing param":
      return declared.some((name) => !Object.hasOwn(params, name));
    case "extra param":
      return true;
    case "params without path params":
    case "params undefined without path params":
      return declared.length === 0;
    case "search undefined without search":
      return plan.branch === undefined && !plan.chain.some((decl) => decl.search.length > 0);
    case "search undefined on a branch":
    case "fragment undefined on a branch":
      return plan.branch !== undefined;
    case "fragment undefined without fragments":
      return plan.branch === undefined && plan.chain.at(-1)!.fragments.length === 0;
    case "catchall not an array":
      return plan.chain.at(-1)!.segments.some((segment) => segment.kind === "catchall");
    case "search array not an array":
      return plan.chain.some((decl) => decl.search.some((entry) => entry.array));
    case "search on a branch":
    case "fragment on a branch":
      return plan.branch !== undefined;
    case "undeclared fragment":
      return plan.branch === undefined;
    case "undeclared empty fragment":
      return (
        plan.branch === undefined &&
        plan.values.fragment === "" &&
        !plan.chain.at(-1)!.fragments.includes("")
      );
    case "unknown option":
      return true;
    case "none":
      return false;
  }
}

/**
 * A codec's text: a string as is; for the application codec, its call number in this call and
 * the value, recorded in `inputs` in call order.
 */
function codecText(codec: Codec, value: string, inputs: string[]): string {
  if (codec !== "app") {
    return value;
  }

  inputs.push(value);

  return `app:${inputs.length}:${value}`;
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

export function spell(text: string): string {
  let spelled = "";

  for (const character of text) {
    if (/^[A-Za-z0-9]$/.test(character) || literalMarks.has(character)) {
      spelled += character;

      continue;
    }

    for (const byte of utf8(character.codePointAt(0)!)) {
      spelled += `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
    }
  }

  return spelled;
}

/** One locale's spelled segments of `decls`: its text for each authored word, values as given. */
function segmentTexts(
  plan: Plan,
  decls: readonly DeclPlan[],
  localeWords: ReadonlyMap<string, string>,
  inputs: string[],
): string[] {
  const texts: string[] = [];
  const params = plan.values.params ?? {};

  for (const decl of decls) {
    for (const segment of decl.segments) {
      if (segment.kind === "static") {
        texts.push(spell(localeWords.get(segment.word) ?? segment.word));
      } else if (segment.kind === "scalar") {
        texts.push(
          spell(codecText(decl.params[segment.name], params[segment.name] as string, inputs)),
        );
      } else {
        for (const value of params[segment.name] as string[]) {
          texts.push(spell(codecText(decl.params[segment.name], value, inputs)));
        }
      }
    }
  }

  return texts;
}

/** The query: keys across the chain in code-unit order, one pair per present value. */
function queryPairs(plan: Plan, inputs: string[]): string[] {
  const search = plan.values.search ?? {};
  const entries = plan.chain.flatMap((decl) => decl.search);
  const pairs: string[] = [];

  for (const entry of [...entries].sort((a, b) => (a.key < b.key ? -1 : 1))) {
    const value = search[entry.key];

    if (value === undefined) {
      continue;
    }

    for (const element of Array.isArray(value) ? value : [value]) {
      pairs.push(`${spell(entry.key)}=${spell(codecText(entry.codec, element, inputs))}`);
    }
  }

  return pairs;
}

/** SPEC §5: the route portion, `/` and the segments, a branch below its anchor or at the root. */
export function routePortion(
  plan: Plan,
  localeWords: ReadonlyMap<string, string>,
  inputs: string[],
): string {
  const split = plan.branch ?? plan.chain.length;
  const anchor = segmentTexts(plan, plan.chain.slice(0, split), localeWords, inputs);
  const group = segmentTexts(plan, plan.chain.slice(split), localeWords, inputs);
  let url = `/${anchor.join("/")}`;

  if (plan.branch !== undefined) {
    const outlet = `(${plan.chain[plan.branch].outlet}:${group.join("/")})`;

    url = anchor.length === 0 ? `/${outlet}` : `/${anchor.join("/")}/${outlet}`;
  }

  const pairs = queryPairs(plan, inputs);

  if (pairs.length > 0) {
    url = `${url}?${pairs.join("&")}`;
  }

  if (plan.values.fragment !== undefined) {
    url = `${url}#${spell(plan.values.fragment)}`;
  }

  return url;
}

/**
 * How many times one serialization pass calls the application codec: once per occurrence of a
 * param, so a repeated placeholder twice, once per catchall element and once per present search
 * value or array element (SPEC §5 "URLs in every locale": a stringifier runs once per locale).
 */
export function callsPerPass(plan: Plan): number {
  const params = plan.values.params ?? {};
  const search = plan.values.search ?? {};
  let calls = 0;

  for (const decl of plan.chain) {
    for (const segment of decl.segments) {
      if (segment.kind === "static" || decl.params[segment.name] !== "app") {
        continue;
      }

      calls += segment.kind === "scalar" ? 1 : (params[segment.name] as string[]).length;
    }

    for (const entry of decl.search) {
      const value = search[entry.key];

      if (entry.codec === "app" && value !== undefined) {
        calls += Array.isArray(value) ? value.length : 1;
      }
    }
  }

  return calls;
}

export type Expected = { readonly inputs: readonly string[] } & (
  | {
      readonly urls: readonly { readonly locale: string; readonly url: string }[];
      readonly calls: number;
    }
  | { readonly rejects: "TypeError"; readonly calls: number; readonly genuine: boolean }
  | { readonly throws: "the codec's own value"; readonly calls: number }
);

/**
 * The law. A nongenuine target, then a misuse, is a TypeError before any codec runs. Otherwise
 * one pass per locale in table order (one pass without a table) gives the codec its values in
 * document order; a scripted call inside those passes ends the call there, with the codec's own
 * value or, for a non-string, a TypeError, and the values given so far. Else each locale gets its
 * base, a `/` added when missing, and its route portion.
 */
export function expected(plan: Plan, table: Table | undefined): Expected {
  if (plan.target !== "destination") {
    return { rejects: "TypeError", inputs: [], calls: 0, genuine: false };
  }

  if (isMisused(plan)) {
    return { rejects: "TypeError", inputs: [], calls: 0, genuine: true };
  }

  const inputs: string[] = [];

  // Without a table the pass checks the values and writes nothing.
  if (!table) {
    routePortion(plan, new Map(), inputs);
  }

  const urls = (table?.locales ?? []).map(({ code, baseHref, words }) => {
    const base = baseHref.endsWith("/") ? baseHref : `${baseHref}/`;

    return { locale: code, url: `${base}${routePortion(plan, new Map(words), inputs).slice(1)}` };
  });
  const { call, kind } = plan.script;

  if (call === 0 || call > inputs.length) {
    return { urls, calls: inputs.length, inputs };
  }

  const throughFailure = { calls: call, inputs: inputs.slice(0, call) };

  if (kind === "throws") {
    return { throws: "the codec's own value", ...throughFailure };
  }

  return { rejects: "TypeError", genuine: true, ...throughFailure };
}

// ---------------------------------------------------------------------------------------------
// The driver: the real declarations, `localeUrls` and, for a misuse, `createUrl` on the same call.

/**
 * What the application's codecs did during the current call: the value each stringify call was
 * given, in order over every pass, how many calls ran, what the plan scripts, and every value they
 * threw. The driver resets it before each call; the model never reads it.
 */
const application = {
  inputs: [] as string[],
  calls: 0,
  script: { call: 0, kind: "throws" },
  thrown: [] as unknown[],
};

const applicationCodec: ParamCodec<string> = {
  parse: (raw) => raw.slice("app:".length),
  stringify: (value) => {
    application.calls += 1;
    application.inputs.push(value);

    if (application.calls !== application.script.call) {
      return `app:${application.calls}:${value}`;
    }

    if (application.script.kind === "returns a number") {
      return 42 as never;
    }

    const thrown = { reason: "stringify failed", call: application.calls };

    application.thrown.push(thrown);

    throw thrown;
  },
};

function codecOf(codec: Codec): ParamCodec<string> {
  return codec === "app" ? applicationCodec : stringParam;
}

function facts(decl: DeclPlan, parent: object | undefined): Record<string, unknown> {
  const facts: Record<string, unknown> = {};

  if (parent) {
    facts.parent = parent;
  }

  if (Object.keys(decl.params).length > 0) {
    facts.params = Object.fromEntries(
      Object.entries(decl.params).map(([name, codec]) => [name, codecOf(codec)]),
    );
  }

  if (decl.search.length > 0) {
    facts.search = Object.fromEntries(
      decl.search.map((entry) => {
        const codec = codecOf(entry.codec);

        return [entry.key, entry.array ? arrayParam(codec) : codec];
      }),
    );
  }

  if (decl.fragments.length > 0) {
    facts.fragments = decl.fragments;
  }

  if (decl.outlet !== undefined) {
    facts.outlet = decl.outlet;
  }

  return facts;
}

/** What a caller caught: its class by prototype, its message, and whether a codec threw it. */
function caught(error: unknown): { error: string; message: string; identical: boolean } {
  let kind = typeof error === "object" && error !== null ? "a non-Error object" : typeof error;
  let message = "";

  if (error instanceof Error) {
    kind = Object.getPrototypeOf(error) === TypeError.prototype ? "TypeError" : "another Error";
    message = error.message;
  }

  return { error: kind, message, identical: application.thrown.includes(error) };
}

function targetOf(plan: Plan, destination: object): unknown {
  switch (plan.target) {
    case "destination":
      return destination;
    case "route":
      return defineRoute("plain", {});
    case "spread":
      return { ...destination };
    case "null":
      return null;
    case "text":
      return plan.chain.at(-1)!.path;
  }
}

export function driver(plan: Plan, observe: (checkpoint: string, value: unknown) => void): void {
  let destination: object | undefined;

  for (const [index, decl] of plan.chain.entries()) {
    const translated = decl.segments.flatMap((segment) =>
      segment.kind === "static" ? [segment.build] : [],
    );

    destination = defineDestination(decl.path as never, facts(decl, destination) as never, {
      id: `src/routes/d${index}/route.ts`,
      segments: decl.translated ? translated : undefined,
    }) as object;
  }

  const target = targetOf(plan, destination!);

  application.calls = 0;
  application.inputs = [];
  application.thrown = [];
  application.script = plan.script;

  try {
    const result = localeUrls(target as never, plan.values as never);

    observe("localeUrls", {
      urls: result.map(({ locale, url }) => ({ locale, url })),
      frozen: Object.isFrozen(result) && result.every((entry) => Object.isFrozen(entry)),
    });
  } catch (error) {
    observe("localeUrls", caught(error));
  }

  // Every call the passes made, the failing one included and any after it.
  observe("calls", application.calls);
  observe("inputs", [...application.inputs]);

  // createUrl's own answer to the same call, unscripted: a misuse's message is its message.
  if (plan.target === "destination") {
    application.script = { call: 0, kind: "throws" };

    try {
      createUrl(destination as never, plan.values as never);
      observe("createUrl", null);
    } catch (error) {
      observe("createUrl", caught(error).message);
    }
  }
}

export function at(trace: ReadonlyArray<Observation>, checkpoint: string): unknown {
  return trace.find((o) => o.checkpoint === checkpoint)?.value;
}

// ---------------------------------------------------------------------------------------------
// The check and the states both files share.

/**
 * The URLs, frozen, or the rejection's class, or the codec's own value; then the codec's calls and
 * the values it was given, in order, through a failing call and none after it. A
 * nongenuine target's message is SPEC §5's; a misuse's is the one `createUrl` gives the same call
 * (SPEC §5: "validation, encoding, errors and application stringifier failures are createUrl's").
 */
export function judge(law: string, trace: ReadonlyArray<Observation>, owed: Expected): Verdict {
  const result = at(trace, "localeUrls") as {
    urls?: unknown;
    frozen?: boolean;
    error?: string;
    message?: string;
    identical?: boolean;
  };
  let verdict: Verdict | undefined;

  if ("urls" in owed) {
    verdict = differs("localeUrls", law, result, { urls: owed.urls, frozen: true });
  } else if ("rejects" in owed) {
    verdict = differs(
      "localeUrls",
      law,
      { error: result.error, identical: result.identical },
      { error: owed.rejects, identical: false },
    );

    // SPEC §5: anything but a genuine destination, a route included, gets this message.
    if (!verdict && !owed.genuine && result.message !== "Expected a genuine destination") {
      verdict = violation("localeUrls", "a nongenuine target's message", law, {
        actual: result.message,
        expected: "Expected a genuine destination",
      });
    }

    if (!verdict && owed.genuine && owed.calls === 0 && result.message !== at(trace, "createUrl")) {
      verdict = violation("localeUrls", "the misuse's message isn't createUrl's", law, {
        actual: result.message,
        expected: at(trace, "createUrl"),
      });
    }
  } else {
    verdict = differs("localeUrls", law, { identical: result.identical }, { identical: true });
  }

  return (
    verdict ??
    differs("calls", law, at(trace, "calls"), owed.calls) ??
    differs("inputs", law, at(trace, "inputs"), owed.inputs) ??
    pass
  );
}

const prototypeNames = new Set(["__proto__", "constructor", "toString"]);

const undefinedOptions = new Set<string>([
  "params undefined without path params",
  "search undefined without search",
  "search undefined on a branch",
  "fragment undefined on a branch",
  "fragment undefined without fragments",
]);

function hasRepeatedPlaceholder(decl: DeclPlan): boolean {
  const names = decl.segments.flatMap((segment) =>
    segment.kind === "scalar" ? [segment.name] : [],
  );

  return new Set(names).size < names.length;
}

/** The states a plan reaches; `table` names the written outcome for each file. */
export function reachedStates(plan: Plan, table: Table | undefined): string[] {
  if (plan.target !== "destination") {
    return ["nongenuine target"];
  }

  if (isMisused(plan)) {
    if (
      plan.values.fragment === "" &&
      plan.chain.at(-1)!.fragments.length > 0 &&
      !plan.chain.at(-1)!.fragments.includes("")
    ) {
      return ["misuse rejected", "undeclared empty fragment"];
    }

    // Each undefined forbidden option is a state of its own, named as its misuse.
    if (undefinedOptions.has(plan.misuse)) {
      return ["misuse rejected", plan.misuse];
    }

    return ["misuse rejected"];
  }

  const perPass = callsPerPass(plan);
  const { call, kind } = plan.script;

  if (call > 0 && call <= perPass * (table ? table.locales.length : 1)) {
    const states = [kind === "throws" ? "codec throws" : "non-string output"];

    if (call > perPass) {
      states.push("codec fails in a later locale");
    }

    return states;
  }

  const states = [table ? "urls written" : "values checked without a table"];
  const segments = plan.chain.flatMap((decl) => decl.segments);
  const statics = segments.flatMap((segment) => (segment.kind === "static" ? [segment] : []));
  const params = plan.values.params ?? {};
  const search = plan.values.search ?? {};

  if (plan.branch === 0) {
    states.push("root-level named outlet");
  } else if (plan.branch !== undefined) {
    states.push("anchored branch");
  }

  if (plan.chain.slice(0, -1).some((decl) => decl.segments.length === 0)) {
    states.push("pathless ancestor");
  }

  const buildDiffers = plan.chain.some(
    (decl) =>
      decl.translated &&
      decl.segments.some((segment) => segment.kind === "static" && segment.build !== segment.word),
  );

  if (buildDiffers) {
    states.push("build words differ from authored");
  }

  if (statics.some(({ word }) => word === "items")) {
    states.push("translation that is another authored word");
  }

  if (statics.some(({ word }) => prototypeNames.has(word))) {
    states.push("prototype-named word");
  }

  if (plan.chain.some(hasRepeatedPlaceholder)) {
    states.push("repeated placeholder");
  }

  for (const segment of segments) {
    if (segment.kind === "catchall") {
      states.push((params[segment.name] as string[]).length > 0 ? "catchall" : "empty catchall");
    }
  }

  const values = Object.values(search).filter((value) => value !== undefined);

  if (values.some((value) => Array.isArray(value) && new Set(value).size < value.length)) {
    states.push("duplicate search values");
  }

  const appInPath = plan.chain.some((decl) =>
    decl.segments.some(
      (segment) => segment.kind !== "static" && decl.params[segment.name] === "app",
    ),
  );
  const appInQuery = plan.chain.some((decl) =>
    decl.search.some(({ key, codec }) => {
      const value = search[key];

      return codec === "app" && value !== undefined && (!Array.isArray(value) || value.length > 0);
    }),
  );

  if (appInPath) {
    states.push("app codec in path");
  }

  if (appInQuery) {
    states.push("app codec in query");
  }

  if (plan.values.fragment === "") {
    states.push("empty fragment");
  } else if (plan.values.fragment !== undefined) {
    states.push("fragment");
  }

  for (const option of ["search", "fragment"] as const) {
    if (Object.hasOwn(plan.values, option) && plan.values[option] === undefined) {
      states.push(`own undefined ${option}`);
    }
  }

  if (segments.length === 0) {
    states.push("root destination");
  }

  return states;
}

// ---------------------------------------------------------------------------------------------
// Pieces for constructed histories.

type SegmentDraw = DeclDraw["segments"][number];

export function word(authored: string, build = "same"): SegmentDraw {
  return { kind: "static", word: authored, slot: 0, build };
}

export function param(slot: number): SegmentDraw {
  return { kind: "scalar", word: "items", slot, build: "same" };
}

export function decl(fields: Partial<DeclDraw> = {}): DeclDraw {
  return {
    segments: [],
    translated: false,
    codecs: ["string", "string"],
    values: ["x", "x"],
    search: [],
    outlet: false,
    ...fields,
  };
}

export function child(fields: Partial<History["child"]> = {}): History["child"] {
  return {
    ...decl(),
    catchall: false,
    catchallCodec: "string",
    catchallValues: [],
    fragments: [],
    fragment: null,
    ...fields,
  };
}

/** A history with the generated one's outlet name, no misuse, a genuine target, no script. */
export function history(h: History, fields: Partial<History>): History {
  return {
    ...h,
    ancestors: [],
    child: child(),
    misuse: "none",
    target: "destination",
    script: { call: 0, kind: "throws" },
    slots: { search: "given", fragment: "given" },
    ...fields,
  };
}
