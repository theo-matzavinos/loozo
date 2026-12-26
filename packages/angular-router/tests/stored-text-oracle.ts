/**
 * The shared parts of the three stored-text oracles: two independent history grammars, the models
 * that predict each helper's answer from the plan, and the drivers that call the helpers.
 *
 * The two directions are planned apart. A write plan is a remembered codec and the decoded URL
 * values of one key; a scripted codec's raw values are tokens that name what its parse returns
 * (a shared or a fresh object, NaN, either zero, false, null, an empty string, undefined) or does
 * (throw, return a thenable), and each value token has a scripted stringify spelling: text, a value
 * that isn't a string, or a throw. A read plan is stored text built from known fragments, each
 * paired with what it decodes to (lowercase escapes, plus signs, raw and escaped Unicode, escaped
 * delimiters) or marked damaged, joined into parts by literal `&`. Neither model calls a codec, a
 * URI function or either helper: built-in codecs answer from tables written from SPEC §4, the
 * expected escapes come from UTF-8 bytes and the literal set, and decoding is the fragments'
 * known values.
 */
import fc from "fast-check";
import {
  arrayParam,
  numberParam,
  remembered,
  stringParam,
  withFallback,
  type ParamCodec,
} from "../_core/src/index.js";
import { storedText, storedValues } from "../_generated/src/remembered.js";
import { errorClass, type Observe, type Subject } from "./native-oracle.js";

// =============================================================================================
// What both directions share.

/** Which codec reads the key: a scripted one, or `numberParam` or `stringParam`. */
export type CodecKind = "scripted" | "number" | "string";
/** How a key reads (SPEC §4 "Search params"): a plain codec, `withFallback` or `arrayParam`. */
export type Shape = "plain" | "fallback" | "array";

/** A stray thenable a scripted parse returned, and whether a rejection handler reached it. */
interface Stray {
  subscribed: boolean;
}

/** An object thenable that records whether production handed `then` a rejection handler. */
function strayThenable(strays: Stray[]): PromiseLike<never> {
  const stray: Stray = { subscribed: false };

  strays.push(stray);

  const then = (_resolve: unknown, reject: unknown) => {
    stray.subscribed ||= typeof reject === "function";
  };

  return { then } as unknown as PromiseLike<never>;
}

/** Wraps a codec in the shape's wrapper, then in `remembered`, as a route declares it. */
function declared(codec: ParamCodec<any>, shape: Shape, fallback: unknown): ParamCodec<any> {
  if (shape === "array") {
    return remembered(arrayParam(codec), "oracle.key");
  }

  if (shape === "fallback") {
    return remembered(withFallback(codec, fallback), "oracle.key");
  }

  return remembered(codec, "oracle.key");
}

// =============================================================================================
// The write plan.

/**
 * What a scripted parse returns for a raw token, or does: `A` a shared object, `fresh` a new
 * object at every call (both with the same fields as the distinct fallback `F`), `nan`, `zero`, `negzero` (negative zero), `false`, `null`, `empty` (the
 * empty string), `undef` (undefined), `throw` (throws an Error), `throwundef` (throws undefined)
 * and `thenable` (returns a thenable).
 */
export const valueTokens = [
  "A",
  "fresh",
  "nan",
  "zero",
  "negzero",
  "false",
  "null",
  "empty",
  "undef",
] as const;
export type ValueToken = (typeof valueTokens)[number];
export type RawToken = ValueToken | "throw" | "throwundef" | "thenable";

/** A scripted fallback: the shared object `A`, a distinct object `F` or a primitive token. */
export type FallbackToken = "A" | "F" | "nan" | "zero" | "negzero" | "false" | "null" | "empty";

/** What a scripted stringify does for a value token. */
export type Spelling =
  | { readonly kind: "text"; readonly fragments: readonly string[] }
  | { readonly kind: "non-string"; readonly value: "number" | "null" | "undefined" | "object" }
  | { readonly kind: "throws"; readonly thrown: "Error" | "undefined" };

/**
 * One write history. A scripted key's raw values are tokens; a `numberParam` key's are the
 * example texts below; a `stringParam` key's are text joined from the write fragments. A
 * fallback key's fallback is a token, a number (`20` or `0`) or a string (`""` or `x`).
 */
export type WriteHistory =
  | {
      readonly codec: "scripted";
      readonly shape: Shape;
      readonly fallback: FallbackToken;
      readonly raws: readonly RawToken[];
      readonly spellings: Readonly<Record<ValueToken, Spelling>>;
    }
  | {
      readonly codec: "number";
      readonly shape: Shape;
      readonly fallback: "20" | "0";
      readonly raws: readonly string[];
    }
  | {
      readonly codec: "string";
      readonly shape: Shape;
      readonly fallback: "" | "x";
      readonly raws: readonly (readonly string[])[];
    };

/**
 * `numberParam`'s answers for the example texts, written from SPEC §4 ("JavaScript `Number`
 * coercion followed by finite-result validation; stringify finite numbers as JavaScript string
 * values"; blank and nonnumeric text fails), never by calling the codec: the parsed number,
 * spelled as JavaScript writes it with negative zero kept as `-0`, and its canonical text.
 */
export const numberWrites: Readonly<
  Record<string, { value: string; canonical: string } | "invalid">
> = {
  "50": { value: "50", canonical: "50" },
  "20": { value: "20", canonical: "20" },
  "60": { value: "60", canonical: "60" },
  "0x32": { value: "50", canonical: "50" },
  " 5e1 ": { value: "50", canonical: "50" },
  "0x14": { value: "20", canonical: "20" },
  "0x10": { value: "16", canonical: "16" },
  "1e1": { value: "10", canonical: "10" },
  "0": { value: "0", canonical: "0" },
  "-0": { value: "-0", canonical: "0" },
  abc: "invalid",
  "1e400": "invalid",
  "": "invalid",
  " ": "invalid",
};

/**
 * Text pieces for written values: reserved and unreserved punctuation, the literal set's edge
 * characters, raw Unicode of one, two and three UTF-8 bytes and four (an astral pair), and lone
 * surrogates, which no UTF-8 can carry.
 */
export const writeFragments = [
  "x",
  "Ab9",
  "QUIET",
  "news",
  "guides",
  "a&b",
  "50%",
  "x y",
  "a&b=c; d",
  "",
  "(",
  ")",
  "'",
  "!",
  "~",
  "*",
  "-_.",
  "+",
  "=",
  ";",
  "/",
  "?",
  "#",
  "%26",
  " ",
  "é",
  "λ",
  "⌘",
  "😄",
  "\uD800",
  "\uDC00",
] as const;

const shapes = fc.constantFrom<Shape>("plain", "fallback", "array");

const spelling: fc.Arbitrary<Spelling> = fc.oneof(
  {
    weight: 6,
    arbitrary: fc.record({
      kind: fc.constant("text" as const),
      fragments: fc.array(fc.constantFrom(...writeFragments), { maxLength: 3 }),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("non-string" as const),
      value: fc.constantFrom(
        "number" as const,
        "null" as const,
        "undefined" as const,
        "object" as const,
      ),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("throws" as const),
      thrown: fc.constantFrom("Error" as const, "undefined" as const),
    }),
  },
);

/** Options that narrow the write grammar to a law's domain. */
export interface WriteOptions {
  /** Scripted parses that return thenables are drawn. */
  readonly thenables: boolean;
  /** Spellings that fail (a throw, a value that isn't a string, a lone surrogate) are drawn. */
  readonly failures: boolean;
}

export function writeArbitrary(options: WriteOptions): fc.Arbitrary<WriteHistory> {
  const tokens: RawToken[] = [...valueTokens, "throw", "throwundef"];

  if (options.thenables) {
    tokens.push("thenable");
  }

  const textFragments = options.failures
    ? writeFragments
    : writeFragments.filter((fragment) => fragment !== "\uD800" && fragment !== "\uDC00");
  const textSpelling: fc.Arbitrary<Spelling> = fc.record({
    kind: fc.constant("text" as const),
    fragments: fc.array(fc.constantFrom(...textFragments), { maxLength: 3 }),
  });
  const spellingOf = options.failures ? spelling : textSpelling;
  const spellings = fc.record(
    Object.fromEntries(valueTokens.map((token) => [token, spellingOf])) as Record<
      ValueToken,
      fc.Arbitrary<Spelling>
    >,
  );

  return fc.oneof(
    {
      weight: 4,
      arbitrary: fc.record({
        codec: fc.constant("scripted" as const),
        shape: shapes,
        fallback: fc.constantFrom<FallbackToken>(
          "A",
          "F",
          "nan",
          "zero",
          "negzero",
          "false",
          "null",
          "empty",
        ),
        raws: fc.array(fc.constantFrom(...tokens), { maxLength: 3 }),
        spellings,
      }),
    },
    {
      weight: 1,
      arbitrary: fc.record({
        codec: fc.constant("number" as const),
        shape: shapes,
        fallback: fc.constantFrom("20" as const, "0" as const),
        raws: fc.array(fc.constantFrom(...Object.keys(numberWrites)), { maxLength: 3 }),
      }),
    },
    {
      weight: 2,
      arbitrary: fc.record({
        codec: fc.constant("string" as const),
        shape: shapes,
        fallback: fc.constantFrom("" as const, "x" as const),
        raws: fc.array(fc.array(fc.constantFrom(...textFragments), { maxLength: 3 }), {
          maxLength: 3,
        }),
      }),
    },
  );
}

/** A spelling of plain text, for histories built by hand. */
export function text(...fragments: string[]): Spelling {
  return { kind: "text", fragments };
}

/** Every value token spelled `Ab9`, so a constructed history changes only what it names. */
export function plainSpellings(
  changes: Partial<Record<ValueToken, Spelling>> = {},
): Readonly<Record<ValueToken, Spelling>> {
  const spellings = Object.fromEntries(valueTokens.map((token) => [token, text("Ab9")])) as Record<
    ValueToken,
    Spelling
  >;

  return { ...spellings, ...changes };
}

// =============================================================================================
// The write model.

/** One raw value's parse as the model predicts it: a value token, invalid, or a thenable. */
type WriteParse =
  | { readonly value: string }
  | { readonly invalid: true }
  | { readonly thenable: true };

function parseWrite(plan: WriteHistory, raw: WriteHistory["raws"][number]): WriteParse {
  if (plan.codec === "scripted") {
    const token = raw as RawToken;

    if (token === "throw" || token === "throwundef") {
      return { invalid: true };
    }

    if (token === "thenable") {
      return { thenable: true };
    }

    return { value: token };
  }

  if (plan.codec === "number") {
    const answer = numberWrites[raw as string];

    return answer === "invalid" || answer === undefined
      ? { invalid: true }
      : { value: answer.value };
  }

  // stringParam keeps every string as it is.
  return { value: (raw as readonly string[]).join("") };
}

/**
 * The key's present value, by SPEC §4 and §6 ("a present valid value"): a scalar needs exactly one
 * raw value whose parse succeeds with something other than undefined; a list needs one or more,
 * each parsed in order until one fails, undefined elements kept. A thenable stops the parse.
 */
export type Presence =
  | { readonly kind: "absent"; readonly parsed: number }
  | { readonly kind: "thenable"; readonly parsed: number }
  | { readonly kind: "present"; readonly elements: readonly string[]; readonly parsed: number };

export function presence(plan: WriteHistory): Presence {
  const raws = plan.raws;

  if (plan.shape === "array") {
    if (raws.length === 0) {
      return { kind: "absent", parsed: 0 };
    }

    const elements: string[] = [];

    for (const [index, raw] of raws.entries()) {
      const parsed = parseWrite(plan, raw);

      if ("thenable" in parsed) {
        return { kind: "thenable", parsed: index + 1 };
      }

      if ("invalid" in parsed) {
        return { kind: "absent", parsed: index + 1 };
      }

      elements.push(parsed.value);
    }

    return { kind: "present", elements, parsed: raws.length };
  }

  if (raws.length !== 1) {
    return { kind: "absent", parsed: 0 };
  }

  const parsed = parseWrite(plan, raws[0]!);

  if ("thenable" in parsed) {
    return { kind: "thenable", parsed: 1 };
  }

  if ("invalid" in parsed || parsed.value === "undef") {
    return { kind: "absent", parsed: 1 };
  }

  return { kind: "present", elements: [parsed.value], parsed: 1 };
}

/**
 * Whether a present scalar is its fallback by `Object.is`, from the tokens alone: `A` is the very
 * object the fallback holds, a fresh object is never the distinct `F` though their fields match,
 * NaN is NaN, and negative
 * zero isn't zero. A number or a string compares by its exact spelling, `-0` apart from `0`.
 */
function isFallback(plan: WriteHistory, value: string): boolean {
  if (plan.shape !== "fallback") {
    return false;
  }

  if (plan.codec === "scripted") {
    const isSharedObject = value === "A" && plan.fallback === "A";
    const isSamePrimitive = value !== "A" && value !== "fresh" && value === plan.fallback;

    return isSharedObject || isSamePrimitive;
  }

  return value === plan.fallback;
}

/** What `storedText` must give: text, omission, or a failure, and the calls on the way. */
export interface ExpectedWrite {
  /** The key is selected for serialization: present, valid and not its fallback. */
  readonly selected: boolean;
  readonly outcome:
    | { readonly text: string }
    | { readonly omitted: true }
    | { readonly threw: string; readonly original: boolean };
  /** The scripted parse's calls, as raw tokens, in order. */
  readonly parses: readonly string[];
  /** The scripted stringify's calls, as value tokens, in order. */
  readonly stringifies: readonly string[];
}

const literal = /^[A-Za-z0-9\-_.!~*'()]$/;

/**
 * Text encoded as a UTF-8 URI component, or undefined when it holds an unpaired surrogate: each
 * code point outside the literal set `A–Z a–z 0–9 - _ . ! ~ * ' ( )` becomes its UTF-8 bytes as
 * `%XX` with uppercase hex. Written from the bytes, not with `encodeURIComponent`.
 */
export function encodeComponent(value: string): string | undefined {
  let encoded = "";

  for (let index = 0; index < value.length; index += 1) {
    const unit = value.charCodeAt(index);
    let point = unit;
    const isHigh = unit >= 0xd800 && unit <= 0xdbff;
    const isLow = unit >= 0xdc00 && unit <= 0xdfff;

    if (isLow) {
      return undefined;
    }

    if (isHigh) {
      const next = value.charCodeAt(index + 1);
      const isPaired = next >= 0xdc00 && next <= 0xdfff;

      if (!isPaired) {
        return undefined;
      }

      point = 0x10000 + ((unit - 0xd800) << 10) + (next - 0xdc00);
      index += 1;
    }

    const character = String.fromCodePoint(point);

    if (literal.test(character)) {
      encoded += character;

      continue;
    }

    for (const byte of utf8(point)) {
      encoded += `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
    }
  }

  return encoded;
}

function utf8(point: number): number[] {
  if (point < 0x80) {
    return [point];
  }

  if (point < 0x800) {
    return [0xc0 | (point >> 6), 0x80 | (point & 0x3f)];
  }

  if (point < 0x10000) {
    return [0xe0 | (point >> 12), 0x80 | ((point >> 6) & 0x3f), 0x80 | (point & 0x3f)];
  }

  return [
    0xf0 | (point >> 18),
    0x80 | ((point >> 12) & 0x3f),
    0x80 | ((point >> 6) & 0x3f),
    0x80 | (point & 0x3f),
  ];
}

/** The canonical text of one present element, or what its stringify does instead. */
function canonical(plan: WriteHistory, element: string): Spelling {
  if (plan.codec === "scripted") {
    return plan.spellings[element as ValueToken];
  }

  if (plan.codec === "number") {
    const raw = Object.keys(numberWrites).find((key) => {
      const answer = numberWrites[key];

      return answer !== "invalid" && answer?.value === element;
    })!;
    const answer = numberWrites[raw] as { canonical: string };

    return text(answer.canonical);
  }

  return text(element);
}

/**
 * The write model. Law 1: select exactly a present value that isn't its fallback. Law 2: each
 * element's canonical string in order, encoded from UTF-8 and joined with `&`; the first failing
 * stringify ends the write with its own error (the original throw, a TypeError for a value that
 * isn't a string, a URIError for text that UTF-8 can't carry), and nothing after it is called.
 */
export function expectWrite(plan: WriteHistory): ExpectedWrite {
  const present = presence(plan);
  const parses = plan.codec === "scripted" ? plan.raws.slice(0, present.parsed) : [];

  if (present.kind === "thenable") {
    return {
      selected: false,
      outcome: { threw: "TypeError", original: false },
      parses,
      stringifies: [],
    };
  }

  const omitted = { selected: false, outcome: { omitted: true as const }, parses, stringifies: [] };

  if (present.kind === "absent") {
    return omitted;
  }

  const isScalar = plan.shape !== "array";

  if (isScalar && isFallback(plan, present.elements[0]!)) {
    return omitted;
  }

  const parts: string[] = [];
  const stringifies: string[] = [];

  for (const element of present.elements) {
    if (plan.codec === "scripted") {
      stringifies.push(element);
    }

    const spelled = canonical(plan, element);

    if (spelled.kind === "throws") {
      // The very value thrown, an Error or not, never a copy or a wrapper.
      const threw = spelled.thrown === "Error" ? "Error" : "not an Error";

      return { selected: true, outcome: { threw, original: true }, parses, stringifies };
    }

    if (spelled.kind === "non-string") {
      return {
        selected: true,
        outcome: { threw: "TypeError", original: false },
        parses,
        stringifies,
      };
    }

    const encoded = encodeComponent(spelled.fragments.join(""));

    if (encoded === undefined) {
      return {
        selected: true,
        outcome: { threw: "URIError", original: false },
        parses,
        stringifies,
      };
    }

    parts.push(encoded);
  }

  return { selected: true, outcome: { text: parts.join("&") }, parses, stringifies };
}

// =============================================================================================
// The write driver.

/**
 * Builds the key's codec and calls `storedText` once with the planned URL values. It records the
 * outcome (the text, omission, or what was thrown: its class and whether it is the very value the
 * scripted stringify threw), the scripted parse and stringify calls as tokens, and how many stray
 * thenables never got a rejection handler.
 */
export async function driveWrite(
  plan: WriteHistory,
  observe: Observe,
  subject: Subject,
): Promise<void> {
  const parses: string[] = [];
  const stringifies: string[] = [];
  const thrown = new Set<unknown>();
  const strays: Stray[] = [];
  let codec: ParamCodec<any>;
  let raws: string[];

  if (plan.codec === "scripted") {
    // The three kinds of object have identical fields, so only identity tells a value from its
    // fallback: a structural comparison would call them equal.
    const shared = { kind: "object" };
    const distinct = { kind: "object" };
    const fresh = new WeakSet<object>();
    const primitives: readonly [ValueToken, unknown][] = [
      ["nan", Number.NaN],
      ["zero", 0],
      ["negzero", -0],
      ["false", false],
      ["null", null],
      ["empty", ""],
      ["undef", undefined],
    ];
    const fallbacks: Record<FallbackToken, unknown> = {
      A: shared,
      F: distinct,
      nan: Number.NaN,
      zero: 0,
      negzero: -0,
      false: false,
      null: null,
      empty: "",
    };
    const tokenOf = (value: unknown): ValueToken | "unknown" => {
      if (value === shared) {
        return "A";
      }

      if (typeof value === "object" && value !== null && fresh.has(value)) {
        return "fresh";
      }

      return primitives.find(([, primitive]) => Object.is(primitive, value))?.[0] ?? "unknown";
    };
    const parse = subject.fixture((raw: string): unknown => {
      parses.push(raw);

      const token = raw as RawToken;

      if (token === "throw") {
        throw subject.scripted(new Error("refused"));
      }

      if (token === "throwundef") {
        throw subject.scripted(undefined);
      }

      if (token === "thenable") {
        return strayThenable(strays);
      }

      if (token === "A") {
        return shared;
      }

      if (token === "fresh") {
        const object = { kind: "object" };

        fresh.add(object);

        return object;
      }

      return primitives.find(([name]) => name === token)![1];
    });
    const stringify = subject.fixture((value: unknown): string => {
      const token = tokenOf(value);

      stringifies.push(token);

      const spelled = token === "unknown" ? text("unknown") : plan.spellings[token];

      if (spelled.kind === "throws") {
        const error = spelled.thrown === "Error" ? new Error("stringify refused") : undefined;

        thrown.add(error);

        throw subject.scripted(error);
      }

      if (spelled.kind === "non-string") {
        const values = { number: 5, null: null, undefined, object: {} };

        return values[spelled.value] as unknown as string;
      }

      return spelled.fragments.join("");
    });

    codec = declared({ parse, stringify }, plan.shape, fallbacks[plan.fallback]);
    raws = [...plan.raws];
  } else if (plan.codec === "number") {
    codec = declared(numberParam, plan.shape, Number(plan.fallback));
    raws = [...plan.raws];
  } else {
    codec = declared(stringParam, plan.shape, plan.fallback);
    raws = plan.raws.map((fragments) => fragments.join(""));
  }

  const result = subject.attempt(() => storedText(codec, raws));

  // A thenable's handler is attached in a later job: let it run before counting strays.
  await new Promise((resolve) => setTimeout(resolve, 0));

  if ("threw" in result) {
    observe("outcome", { threw: errorClass(result.threw), original: thrown.has(result.threw) });
  } else if (result.value === undefined) {
    observe("outcome", { omitted: true });
  } else if (typeof result.value === "string") {
    observe("outcome", { text: result.value });
  } else {
    observe("outcome", { notText: typeof result.value });
  }

  observe("parses", parses);
  observe("stringifies", stringifies);
  observe("unsubscribed thenables", strays.filter((stray) => !stray.subscribed).length);
}

// =============================================================================================
// The read plan.

/**
 * Fragments of stored text and what each decodes to, or `damaged` when its percent-encoding is
 * malformed: a bare or non-hex escape, a truncated sequence, an overlong form or an escaped
 * surrogate, none of which decodes. Raw lone surrogates decode to themselves; whether they pair up
 * is the decoded part's business. `!`, `?` and `~` lead the scripted codec's refusals.
 *
 * Every fragment decodes the same beside any neighbour, so a part decodes to its fragments'
 * values joined, except the cut-off escapes (`cutOffFragments`): `%` and `%E2%8C` are damaged only
 * while nothing completes them, and `%` followed by `50` spells `%50`, the letter P. The grammar
 * draws them only as a part's last fragment, where nothing can follow. What a neighbour could make
 * of them is spelled as whole fragments instead: `%50` completes a bare `%`, `%E2%8C%80` (⌀,
 * U+2300) completes the cut-off three-byte sequence, and `%E2%8C%21` interrupts it with a valid
 * escape, which no neighbour can repair. Every damaged fragment but the two cut-off ones is damaged
 * beside any neighbour and is drawn anywhere.
 */
export const readFragments: Readonly<Record<string, string | { readonly damaged: true }>> = {
  x: "x",
  y: "y",
  ok: "ok",
  news: "news",
  guides: "guides",
  a: "a",
  b: "b",
  c: "c",
  d: "d",
  "50": "50",
  "+": "+",
  " ": " ",
  "!": "!",
  "?": "?",
  "~": "~",
  "%50": "P",
  "%21": "!",
  "%3F": "?",
  "%26": "&",
  "%25": "%",
  "%2526": "%26",
  "%2B": "+",
  "%20": " ",
  "%3D": "=",
  "%3B": ";",
  λ: "λ",
  "%CE%BB": "λ",
  "%ce%bb": "λ",
  "😄": "😄",
  "%F0%9F%98%84": "😄",
  "\uD800": "\uD800",
  "\uDC00": "\uDC00",
  "%": { damaged: true },
  "%zz": { damaged: true },
  "%E2%8C": { damaged: true },
  "%E2%8C%21": { damaged: true },
  "%E2%8C%80": "⌀",
  "%C0%80": { damaged: true },
  "%ED%A0%80": { damaged: true },
};

/** The damaged fragments that a following fragment could complete: drawn only last in a part. */
export const cutOffFragments: ReadonlySet<string> = new Set(["%", "%E2%8C"]);

/** Whether a part's fragments keep every cut-off escape last, as the read grammar draws them. */
export function cutOffLast(fragments: readonly string[]): boolean {
  return fragments.every(
    (fragment, index) => index === fragments.length - 1 || !cutOffFragments.has(fragment),
  );
}

/**
 * `numberParam`'s answers for whole stored parts, written from SPEC §4 as `numberWrites` is: valid
 * or invalid by the decoded text. A number part is one of these fragments, or a damaged one.
 */
export const numberReads: Readonly<
  Record<string, { decoded: string; valid: boolean } | { damaged: true }>
> = {
  "50": { decoded: "50", valid: true },
  "60": { decoded: "60", valid: true },
  "20": { decoded: "20", valid: true },
  "0x32": { decoded: "0x32", valid: true },
  "0x14": { decoded: "0x14", valid: true },
  "%200x32%20": { decoded: " 0x32 ", valid: true },
  "-0": { decoded: "-0", valid: true },
  abc: { decoded: "abc", valid: false },
  "1e400": { decoded: "1e400", valid: false },
  "": { decoded: "", valid: false },
  "%20": { decoded: " ", valid: false },
  "bad%zz": { damaged: true },
  "%ED%A0%80": { damaged: true },
  "\uD800": { decoded: "\uD800", valid: false },
  "5\uDC00": { decoded: "5\uDC00", valid: false },
};

/**
 * One read history: the key's codec and shape, and its stored text as parts, each a list of
 * fragments, joined by literal `&`. A scripted key's fallback is `x`, a number key's `20` and a
 * string key's `x`, so a stored fallback-equal value can be drawn.
 */
export interface ReadHistory {
  readonly codec: CodecKind;
  readonly shape: Shape;
  readonly parts: readonly (readonly string[])[];
}

export function readArbitrary(options: { readonly thenables: boolean }): fc.Arbitrary<ReadHistory> {
  const fragments = Object.keys(readFragments).filter(
    (fragment) => options.thenables || (fragment !== "?" && fragment !== "%3F"),
  );
  // A cut-off escape anywhere but last could be completed by its neighbour (`%` then `50` is P),
  // and the table can't judge the joined text, so such parts aren't drawn.
  const part = fc.array(fc.constantFrom(...fragments), { maxLength: 8 }).filter(cutOffLast);

  return fc.oneof(
    {
      weight: 3,
      arbitrary: fc.record({
        codec: fc.constantFrom<CodecKind>("scripted", "string"),
        shape: shapes,
        parts: fc.array(part, { minLength: 1, maxLength: 3 }),
      }),
    },
    {
      weight: 1,
      arbitrary: fc.record({
        codec: fc.constant<CodecKind>("number"),
        shape: shapes,
        parts: fc.array(fc.tuple(fc.constantFrom(...Object.keys(numberReads))), {
          minLength: 1,
          maxLength: 3,
        }),
      }),
    },
  );
}

/** The stored text a read plan spells: its parts' fragments, the parts joined by `&`. */
export function storedOf(plan: ReadHistory): string {
  return plan.parts.map((fragments) => fragments.join("")).join("&");
}

// =============================================================================================
// The read model.

/**
 * Whether decoded text is well-formed UTF-16: every high surrogate is followed by a low one, and
 * no low surrogate stands alone. A scan of code units, not `isWellFormed`.
 */
export function isWellFormedText(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const unit = value.charCodeAt(index);

    if (unit >= 0xdc00 && unit <= 0xdfff) {
      return false;
    }

    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(index + 1);

      if (!(next >= 0xdc00 && next <= 0xdfff)) {
        return false;
      }

      index += 1;
    }
  }

  return true;
}

/** One stored part as the model reads it: its decoded text, or damaged percent-encoding. */
export function decodedPart(plan: ReadHistory, fragments: readonly string[]): string | undefined {
  let decoded = "";

  for (const fragment of fragments) {
    const known = plan.codec === "number" ? numberReads[fragment] : readFragments[fragment];

    if (known === undefined || (typeof known === "object" && "damaged" in known)) {
      return undefined;
    }

    decoded += typeof known === "string" ? known : known.decoded;
  }

  return decoded;
}

/** What `storedValues` must give: the decoded strings, nothing, or a TypeError, and the parses. */
export interface ExpectedRead {
  readonly outcome:
    | { readonly values: readonly string[] }
    | { readonly invalid: true }
    | { readonly threw: string };
  /** The scripted parse's calls, as decoded texts, in order. */
  readonly parses: readonly string[];
  /** Why the key is invalid, for reach: damaged escaping, an unpaired surrogate, or the codec. */
  readonly reason:
    | "valid"
    | "damaged"
    | "unpaired surrogate"
    | "cardinality"
    | "codec"
    | "thenable";
}

type ReadParse = "valid" | "invalid" | "undefined" | "thenable";

/**
 * The scripted read codec, by its decoded text: a leading `!` throws, `?` returns a thenable and
 * `~` returns undefined; anything else parses. `numberParam` answers from its table and
 * `stringParam` keeps every string.
 */
function parseRead(plan: ReadHistory, decoded: string, fragments: readonly string[]): ReadParse {
  if (plan.codec === "number") {
    const known = numberReads[fragments[0] ?? ""] as { valid: boolean };

    return known.valid ? "valid" : "invalid";
  }

  if (plan.codec === "string") {
    return "valid";
  }

  if (decoded.startsWith("!")) {
    return "invalid";
  }

  if (decoded.startsWith("?")) {
    return "thenable";
  }

  if (decoded.startsWith("~")) {
    return "undefined";
  }

  return "valid";
}

/**
 * The read model, law 3. Split on literal `&`, decode each part once; damaged escaping or an
 * unpaired surrogate in any part invalidates the key before any parse. Then §4's presence: a
 * scalar needs exactly one part whose parse succeeds with something other than undefined, a list
 * parses its parts in order until one fails. A valid key restores its decoded parts unchanged.
 */
export function expectRead(plan: ReadHistory): ExpectedRead {
  const decoded: string[] = [];

  for (const fragments of plan.parts) {
    const part = decodedPart(plan, fragments);

    if (part === undefined) {
      return { outcome: { invalid: true }, parses: [], reason: "damaged" };
    }

    decoded.push(part);
  }

  if (!decoded.every((part) => isWellFormedText(part))) {
    return { outcome: { invalid: true }, parses: [], reason: "unpaired surrogate" };
  }

  const isScripted = plan.codec === "scripted";
  const isScalar = plan.shape !== "array";

  if (isScalar && decoded.length !== 1) {
    return { outcome: { invalid: true }, parses: [], reason: "cardinality" };
  }

  const parses: string[] = [];

  for (const [index, part] of decoded.entries()) {
    if (isScripted) {
      parses.push(part);
    }

    const parsed = parseRead(plan, part, plan.parts[index]!);

    if (parsed === "thenable") {
      return { outcome: { threw: "TypeError" }, parses, reason: "thenable" };
    }

    const isRefused = parsed === "invalid" || (isScalar && parsed === "undefined");

    if (isRefused) {
      return { outcome: { invalid: true }, parses, reason: "codec" };
    }
  }

  return { outcome: { values: decoded }, parses, reason: "valid" };
}

// =============================================================================================
// The read driver.

/**
 * Builds the key's codec and calls `storedValues` once with the planned text. It records the
 * outcome (the decoded strings, nothing, or the class of what was thrown), the scripted parse's
 * calls as decoded texts, how many times any stringify ran (a read never stringifies), and the
 * stray thenables without a rejection handler.
 */
export async function driveRead(
  plan: ReadHistory,
  observe: Observe,
  subject: Subject,
): Promise<void> {
  const parses: string[] = [];
  const strays: Stray[] = [];
  let stringifies = 0;
  let base: ParamCodec<any>;
  let fallback: unknown;

  if (plan.codec === "scripted") {
    base = {
      parse: subject.fixture((raw: string): unknown => {
        parses.push(raw);

        if (raw.startsWith("!")) {
          throw subject.scripted(new Error("refused"));
        }

        if (raw.startsWith("?")) {
          return strayThenable(strays);
        }

        if (raw.startsWith("~")) {
          return undefined;
        }

        return raw;
      }),
      stringify: subject.fixture((value: unknown): string => {
        stringifies += 1;

        return String(value);
      }),
    };
    fallback = "x";
  } else if (plan.codec === "number") {
    base = {
      parse: (raw: string) => numberParam.parse(raw),
      stringify: subject.fixture((value: number) => {
        stringifies += 1;

        return numberParam.stringify(value);
      }),
    };
    fallback = 20;
  } else {
    base = {
      parse: (raw: string) => stringParam.parse(raw),
      stringify: subject.fixture((value: string) => {
        stringifies += 1;

        return stringParam.stringify(value);
      }),
    };
    fallback = "x";
  }

  const codec = declared(base, plan.shape, fallback);
  const result = subject.attempt(() => storedValues(codec, storedOf(plan)));

  await new Promise((resolve) => setTimeout(resolve, 0));

  if ("threw" in result) {
    observe("outcome", { threw: errorClass(result.threw) });
  } else if (result.value === undefined) {
    observe("outcome", { invalid: true });
  } else if (Array.isArray(result.value)) {
    observe("outcome", { values: [...(result.value as readonly unknown[])] });
  } else {
    observe("outcome", { notList: typeof result.value });
  }

  observe("parses", parses);
  observe("stringifies", stringifies);
  observe("unsubscribed thenables", strays.filter((stray) => !stray.subscribed).length);
}

// =============================================================================================
// Fixed inputs.

/**
 * root.test.mjs's commit assertions, kept as regressions in this grammar's words and named by
 * what they wrote: `size` is `withFallback(numberParam, 20)`, `tags` an `arrayParam(stringParam)`,
 * `name` a `stringParam`, `sizes` an `arrayParam(numberParam)`; `loud` and `broken` are scripted
 * codecs whose stringify spells QUIET and returns a number. The model gives their answers.
 */
export function rootWrites(): { name: string; history: WriteHistory }[] {
  const size = (raws: string[]): WriteHistory => ({
    codec: "number",
    shape: "fallback",
    fallback: "20",
    raws,
  });
  const strings = (shape: "plain" | "array", raws: string[][]): WriteHistory => ({
    codec: "string",
    shape,
    fallback: "",
    raws,
  });

  return [
    { name: "size 50", history: size(["50"]) },
    { name: "size at its fallback 20", history: size(["20"]) },
    { name: "size missing", history: size([]) },
    { name: "size abc", history: size(["abc"]) },
    { name: "size repeated 50 and 60", history: size(["50", "60"]) },
    { name: "tags news and guides", history: strings("array", [["news"], ["guides"]]) },
    { name: "tags a&b, 50% and x y", history: strings("array", [["a&b"], ["50%"], ["x y"]]) },
    { name: "tags missing", history: strings("array", []) },
    { name: "name empty", history: strings("plain", [[""]]) },
    { name: "name a&b=c; d", history: strings("plain", [["a&b=c; d"]]) },
    { name: "size alias 0x32", history: size(["0x32"]) },
    { name: "size alias 5e1 with spaces", history: size([" 5e1 "]) },
    {
      name: "sizes 0x10 and 1e1",
      history: { codec: "number", shape: "array", fallback: "20", raws: ["0x10", "1e1"] },
    },
    {
      name: "loud quiet",
      history: {
        codec: "scripted",
        shape: "plain",
        fallback: "A",
        raws: ["A"],
        spellings: plainSpellings({ A: text("QUIET") }),
      },
    },
    {
      name: "broken stringify returns a number",
      history: {
        codec: "scripted",
        shape: "plain",
        fallback: "A",
        raws: ["A"],
        spellings: plainSpellings({ A: { kind: "non-string", value: "number" } }),
      },
    },
  ];
}
