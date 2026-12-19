/**
 * Shared pieces of the native-record oracles (`native-records`, `native-ownership` and
 * `native-guards`): the claim language a sibling pathless group owns, the reading of search values,
 * and the small tokens and labels their drivers record. It registers no test.
 *
 * Everything here that predicts an answer is pure and reads only a plan: none of it imports
 * production code.
 */

/** A claim: static words, `":"` for one word, and a final `"**"` for zero or more words. */
export type Claim = readonly string[];

/**
 * Whether `claim` describes exactly `words`, whole sequence against whole sequence (SPEC §8
 * "Matching", §11): a static word matches the same text, compared as the decoded strings they
 * are; `":"` matches any one word; a final `"**"` matches whatever is left, nothing included.
 */
export function claimFits(claim: Claim, words: readonly string[]): boolean {
  if (claim.length === 0) {
    return words.length === 0;
  }

  const [head, ...tail] = claim;

  if (head === "**" && tail.length === 0) {
    return true;
  }

  if (words.length === 0) {
    return false;
  }

  return (head === ":" || head === words[0]) && claimFits(tail, words.slice(1));
}

/** A group owns the remaining words when any whole claim describes them; no claim owns nothing. */
export function groupOwns(claims: readonly Claim[], words: readonly string[]): boolean {
  return claims.some((claim) => claimFits(claim, words));
}

/**
 * Words a URL segment may decode to. Case variants, a decoded slash beside the literal escape,
 * composed and decomposed `ä`, spaces, punctuation, Unicode, and the empty, `:` and `**` texts
 * that no static claim word can be.
 */
export const segmentWords: readonly string[] = [
  "home",
  "Home",
  "HOME",
  "team",
  "docs",
  "item",
  "a b",
  "a/b",
  "%2F",
  "雪",
  "ä",
  "ä",
  ".foo",
  "x",
  "",
  ":",
  "**",
  ":x",
  "*",
];

/**
 * Static words an authored path can hold, so the only ones a claim can: never empty, `:`-led,
 * exactly `*` or `**`, and without a slash (SPEC §3). The decoded slash stays a segment word.
 */
export const staticWords = segmentWords.filter(
  (word) =>
    word !== "" && !word.startsWith(":") && word !== "*" && word !== "**" && !word.includes("/"),
);

/** One search key's raw values, as Angular's query map hands them over (§4, §7). */
export type RawValues = readonly unknown[];

/** What a scripted codec does with one raw text: the plan decides, never the codec's code. */
export type Behaviour = "value" | "undefined" | "throw" | "thenable";

/**
 * The behaviour scripted for a raw text. Raw texts name their behaviour, so the plan alone
 * predicts every parse: `"v…"` returns a fresh value, `"u…"` returns undefined, `"t…"` throws a
 * fresh object, `"p…"` returns a thenable. Any other text is a value.
 */
export function behaviourOf(raw: string): Behaviour {
  switch (raw[0]) {
    case "u":
      return "undefined";
    case "t":
      return "throw";
    case "p":
      return "thenable";
    default:
      return "value";
  }
}

/** How a declared search key reads (SPEC §4 table, approved search-reading presence rules). */
export type SearchKind = "plain" | "fallback" | "array";

/** The predicted reading of one declared search key, before identities are attached. */
export type SearchReading =
  | { readonly kind: "absent" }
  | { readonly kind: "fallback" }
  | { readonly kind: "parsed"; readonly raw: string }
  | { readonly kind: "list"; readonly raws: readonly string[] };

/**
 * One key's reading from its raw values (approved search-reading law 1, SPEC §4): a plain key
 * needs exactly one string that parses; a fallback key reads its fallback otherwise; an array key
 * reads every value in order when each is a string that parses, else `[]`. A parse that returns
 * undefined is a successful parse. The raw texts that parse are the ones the codec is called with,
 * in order; a thenable is not a reading at all (`readSearchKey` stops there, see `searchParses`).
 */
export function readSearchKey(kind: SearchKind, raws: RawValues): SearchReading {
  if (kind === "array") {
    const strings: string[] = [];

    for (const raw of raws) {
      if (typeof raw !== "string" || behaviourOf(raw) === "throw") {
        return { kind: "list", raws: [] };
      }

      strings.push(raw);
    }

    return { kind: "list", raws: strings };
  }

  const single = raws.length === 1 && typeof raws[0] === "string" ? raws[0] : undefined;

  if (single !== undefined && behaviourOf(single) !== "throw") {
    return { kind: "parsed", raw: single };
  }

  return kind === "fallback" ? { kind: "fallback" } : { kind: "absent" };
}

/**
 * The raw texts the codec of one search key is called with, in order: none for a missing or
 * repeated scalar or a non-string one; for an array, each string up to and including the first
 * that throws, none at all when a non-string comes before it.
 */
export function searchParses(kind: SearchKind, raws: RawValues): readonly string[] {
  if (kind !== "array") {
    return raws.length === 1 && typeof raws[0] === "string" ? [raws[0]] : [];
  }

  const called: string[] = [];

  for (const raw of raws) {
    if (typeof raw !== "string") {
      return called;
    }

    called.push(raw);

    if (behaviourOf(raw) !== "value" && behaviourOf(raw) !== "undefined") {
      return called;
    }
  }

  return called;
}

/** The first thrown or returned value of `run`, as data the driver can record. */
export type Outcome = { readonly returned: string } | { readonly threw: string };

/**
 * Labels for values a driver hands to production or receives from it, so a trace records
 * identities as data: a known value gets its name, a fresh one `"<kind>#n"` in order of first
 * sight.
 */
export class Labels {
  readonly #names = new Map<unknown, string>();
  readonly #counts = new Map<string, number>();

  name(value: unknown, name: string): void {
    this.#names.set(value, name);
  }

  /** A known value's name, a primitive spelled out, or a new label for a fresh object. */
  of(value: unknown, kind = "object"): string {
    const known = this.#names.get(value);

    if (known !== undefined) {
      return known;
    }

    if (value === undefined) {
      return "undefined";
    }

    if (value === null || (typeof value !== "object" && typeof value !== "function")) {
      return `${typeof value}:${String(value)}`;
    }

    const count = (this.#counts.get(kind) ?? 0) + 1;
    const label = `${kind}#${count}`;

    this.#counts.set(kind, count);
    this.#names.set(value, label);

    return label;
  }

  /** The label a value already has, without naming a fresh one. */
  known(value: unknown): string | undefined {
    return this.#names.get(value);
  }
}

/**
 * The class of a thrown value, by brand and prototype rather than by `name`: `Error.isError`
 * (ES2026) reads the internal error slot, so a plain object dressed as an error is not one.
 */
const isError = (Error as unknown as { isError(this: void, value: unknown): value is Error })
  .isError;
const errorClasses = [TypeError, RangeError, SyntaxError, URIError, Error] as const;

export function errorClass(value: unknown): string {
  if (!isError(value)) {
    return "not an Error";
  }

  return (
    errorClasses.find((kind) => kind.prototype === Object.getPrototypeOf(value))?.name ??
    "Error subclass"
  );
}

/** The value recorded at `checkpoint`, or undefined when the driver recorded none. */
export function at(
  trace: ReadonlyArray<{ readonly checkpoint: string; readonly value: unknown }>,
  checkpoint: string,
): unknown {
  return trace.find((observation) => observation.checkpoint === checkpoint)?.value;
}

/**
 * Angular's dev-mode global, as the first test copy had it. oracle-gaps removes the globals each
 * copy of a test file adds, while Node keeps Angular's modules loaded across copies, so
 * `ngDevMode`, which Angular defines once as it loads, is missing from every later copy, and
 * Angular's injector reads it unguarded. An empty object is what Angular's own dev-mode
 * initializer fills with its counters. Call it before an oracle's first Angular injector.
 */
export function restoreAngularDevMode(): void {
  const scope = globalThis as { ngDevMode?: unknown };

  scope.ngDevMode ??= {};
}

/** How a driver records an observation. */
export type Observe = (checkpoint: string, value: unknown) => void;

/**
 * A driver that records whether it ran to the end, as its `completed` observation: `true`, or the
 * class and message of what production threw while the driver built or read a record. A law
 * expects `true` first, so such a throw is judged rather than ending the property as a crash.
 */
export function judged<Plan>(
  drive: (plan: Plan, observe: Observe) => void | Promise<void>,
): (plan: Plan, observe: Observe) => Promise<void> {
  return async (plan, observe) => {
    try {
      await drive(plan, observe);
      observe("completed", true);
    } catch (error) {
      observe(
        "completed",
        `threw ${errorClass(error)}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  };
}
