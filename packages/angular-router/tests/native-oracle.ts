/**
 * Shared pieces of the native-record oracles (`native-records`, `native-ownership` and
 * `native-guards`): the claim language a sibling pathless group owns, the reading of search values,
 * and the small tokens and labels their drivers record. It registers no test.
 *
 * Everything here that predicts an answer is pure and reads only a plan: none of it imports
 * production code.
 */
import { inject, type ProviderToken } from "@angular/core";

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

/**
 * The label of what `inject(token)` gives a fixture, or `"no injection context"` when production
 * called the fixture outside one, where Angular's `inject` throws: that is an observation of
 * production, not a fault of the fixture.
 */
export function injectedLabel(labels: Labels, token: ProviderToken<unknown>): string {
  let value: unknown;

  try {
    value = inject(token);
  } catch {
    return "no injection context";
  }

  return labels.of(value);
}

/**
 * A production result as a record to read fields from: itself when it is an object, else an empty
 * one. A driver describes whatever production returns, so a wrong value is observed, not thrown.
 */
export function fieldsOf(value: unknown): Readonly<Record<PropertyKey, unknown>> {
  if (typeof value === "object" && value !== null) {
    return value as Record<PropertyKey, unknown>;
  }

  return {};
}

/** Whether a production result is an object a driver can read fields from. */
export function isRecord(value: unknown): value is Readonly<Record<PropertyKey, unknown>> {
  return typeof value === "object" && value !== null;
}

/**
 * Each contribution in these drivers has one step, extra. Observe each position, including
 * holes and malformed records, so a wrong argument reaches the law even for an empty chain.
 */
export function contributionView(chain: unknown, labels: Labels): string[] {
  if (!Array.isArray(chain)) {
    return ["not a chain"];
  }

  return Array.from(chain, (entry: unknown) => {
    if (
      !isRecord(entry) ||
      Array.isArray(entry) ||
      Reflect.ownKeys(entry).length !== 1 ||
      !Object.hasOwn(entry, "extra")
    ) {
      return "invalid contribution";
    }

    return `extra:${labels.of(entry.extra)}`;
  });
}

/** How a driver records an observation. */
export type Observe = (checkpoint: string, value: unknown) => void;

/** Something a driver needs from its environment, such as an Angular global, checked by name. */
export interface Prerequisite {
  readonly name: string;
  readonly holds: () => boolean;
}

/** Angular's dev-mode global, which its injector reads unguarded (see `restoreAngularDevMode`). */
export const angularDevMode: Prerequisite = {
  name: "Angular's ngDevMode global",
  holds: () => "ngDevMode" in globalThis,
};

/**
 * The boundary between production and the rest of a driver. Only what a `call` or `attempt` runs
 * is production: the library's declaration API and the generated record code. Setup, fixtures, the
 * observer and the rest of the driver stay outside it.
 */
export interface Subject {
  /** Runs production. If it throws, the history's result is that throw, which every law judges. */
  call<T>(run: () => T): T;
  /** Runs production where a law judges what it throws: its value, or what it threw. */
  attempt<T>(run: () => T): { readonly value: T } | { readonly threw: unknown };
  /** A fixture production calls. A throw from it that `scripted` didn't mark is a harness fault. */
  fixture<Args extends unknown[], Result>(
    body: (...args: Args) => Result,
  ): (...args: Args) => Result;
  /** Marks a value a fixture throws on purpose, as the product input it scripts. */
  scripted<T>(value: T): T;
}

/** A production throw on its way out of a `call`, to be recorded as the history's result. */
class ProductionThrow {
  constructor(readonly error: unknown) {}
}

/**
 * A driver whose `completed` observation is `true`, or the class and message of what production
 * threw inside a `subject.call`. A law expects `true` first, so a production throw is judged.
 *
 * Everything else ends the history as a crash, never as a law's verdict: a throw from setup, the
 * observer or the rest of the driver; an unscripted throw from a fixture, even one production
 * caught; and a missing prerequisite, checked before and after every production call, so a fault
 * production only reports (such as Angular reading a missing global inside a callback) is a crash.
 */
export function judged<Plan>(
  drive: (plan: Plan, observe: Observe, subject: Subject) => void | Promise<void>,
  prerequisites: readonly Prerequisite[] = [],
): (plan: Plan, observe: Observe) => Promise<void> {
  return async (plan, observe) => {
    const faults: unknown[] = [];
    const scripted = new Set<unknown>();

    // Throws the harness faults so far, with every missing prerequisite, as one crash. The
    // message names each cause, so the runner's one-line summary says what went wrong; the
    // causes themselves stay in `errors`.
    const ensureSound = (when: string): void => {
      const missing: unknown[] = [];

      for (const prerequisite of prerequisites) {
        if (!prerequisite.holds()) {
          missing.push(new Error(`Missing environment prerequisite: ${prerequisite.name}`));
        }
      }

      if (faults.length > 0 || missing.length > 0) {
        const causes = [...faults, ...missing];

        throw new AggregateError(
          causes,
          `Harness fault ${when}: ${causes.map(messageOf).join("; ")}`,
        );
      }
    };

    const subject: Subject = {
      call(run) {
        ensureSound("before a production call");

        let result;

        try {
          result = run();
        } catch (error) {
          ensureSound("while production ran");
          throw new ProductionThrow(error);
        }

        ensureSound("while production ran");

        return result;
      },
      attempt(run) {
        ensureSound("before a production call");

        let outcome;

        try {
          outcome = { value: run() };
        } catch (error) {
          outcome = { threw: error };
        }

        ensureSound("while production ran");

        return outcome;
      },
      fixture(body) {
        return (...args) => {
          try {
            return body(...args);
          } catch (error) {
            if (!scripted.has(error)) {
              faults.push(error);
            }

            throw error;
          }
        };
      },
      scripted(value) {
        scripted.add(value);

        return value;
      },
    };

    try {
      await drive(plan, observe, subject);
    } catch (error) {
      if (!(error instanceof ProductionThrow)) {
        throw error;
      }

      ensureSound("while production ran");
      observe("completed", `threw ${errorClass(error.error)}: ${messageOf(error.error)}`);

      return;
    }

    ensureSound("after the driver");
    observe("completed", true);
  };
}

/**
 * A thrown value's message for a report: an Error's message, a primitive's text, or what kind of
 * value it is. Formatting never throws, whatever was thrown (a null-prototype object, a throwing
 * getter), so a report can't turn into another fault.
 */
export function messageOf(value: unknown): string {
  try {
    if (isError(value)) {
      return String(value.message);
    }

    if (typeof value === "function") {
      return "a thrown function";
    }

    if (typeof value === "object" && value !== null) {
      return "a thrown non-Error object";
    }

    return String(value);
  } catch {
    return "a thrown value that can't be printed";
  }
}

/**
 * Whether a thrown value's message names `id` as a whole word, hyphens included, so a longer id
 * such as a parent's or a sibling's, which starts with `id`, doesn't count.
 */
export function namesRecord(thrown: unknown, id: string): boolean {
  const words: readonly string[] = messageOf(thrown).match(/[\w-]+/g) ?? [];

  return words.includes(id);
}
