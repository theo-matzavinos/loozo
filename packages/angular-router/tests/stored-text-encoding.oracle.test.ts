/**
 * This oracle owns the exact text a remembered key stores and how preparing it fails, checked on
 * what `storedText(codec, raws)` returns or throws for a selected value. It owns
 * `_generated/src/remembered.ts#storedText`.
 *
 * ```ts
 * storedText(remembered(arrayParam(stringParam), "tags"), ["a&b", "", "a&b"]) // → "a%26b&&a%26b"
 * storedText(remembered(arrayParam(stringParam), "tags"), ["", ""]) // → "&"
 * storedText(remembered(stringParam, "q"), ["(x) λ"]) // → "(x)%20%CE%BB": parentheses stay literal
 * storedText(remembered(codec, "k"), ["v"]) // → throws what codec.stringify threw, nothing stored
 * storedText(remembered(stringParam, "q"), ["\uD800"]) // → URIError
 * ```
 *
 * Why does `["", ""]` store `"&"` and not `""`? Each element is written in order and joined with a
 * literal `&`, so empty elements keep their places and duplicates stay; one empty string is `""`
 * and two are `"&"`. The escaping is a UTF-8 component encoding with uppercase hex, where
 * parentheses stay literal: the URL writer escapes them, the stored text doesn't.
 *
 * Three parts decide. The canonical string: each element goes through the codec's stringify, so an
 * alias the codec read is written in the codec's own spelling. The encoding: every code point
 * outside `A–Z a–z 0–9 - _ . ! ~ * ' ( )` becomes its UTF-8 bytes as `%XX`. The first failure: a
 * stringify that throws, returns something that isn't a string, or returns text UTF-8 can't carry
 * (an unpaired surrogate) ends the write there.
 *
 * The law. Exact text and errors: for every selected value, the text is each element's canonical
 * string in order, encoded as a UTF-8 component and joined with literal `&`, duplicates and empty
 * parts kept; the first failure throws the stringify's original value, a TypeError for output that
 * isn't a string or a URIError for malformed output, calls no later stringify and returns no partial
 * text; a parse that returns a thenable throws a TypeError, with the thenable's rejection observed.
 * A broken law shows as stored bytes a later restore reads differently, or an error that isn't the
 * application's. (SPEC §7 "Remembered search keys" Text; root.test.mjs's type assertion for a
 * non-string stringify; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16:
 * the three approved stored-text laws and the approved commit error behavior.)
 *
 * How the oracle knows: the expected escapes are built from the code points' UTF-8 bytes and the
 * literal set, never with `encodeURIComponent`. A scripted stringify spells each value token as
 * planned text drawn from punctuation, raw Unicode of every UTF-8 length and lone surrogates, or
 * throws (an Error, or undefined, which no wrapper may replace), or returns a number, null, undefined or an object; `numberParam` writes from SPEC §4's
 * examples. The driver records the outcome, whether a thrown value is the very one the stringify
 * threw, the stringify calls and stray thenables without a rejection handler; the check compares
 * them all.
 *
 * Limits: which values are selected is the write-or-forget law's. What the commit does with a
 * failure (report it, keep the old entry) belongs to the commit, not to this helper. Up to three
 * values of up to three fragments each; error messages aren't compared.
 */
import { differs, oracleProperty, pass, violation, type Observation } from "@tanstack/oracles";
import { at, judged } from "./native-oracle.js";
import {
  driveWrite,
  expectWrite,
  plainSpellings,
  presence,
  rootWrites,
  text,
  writeArbitrary,
  type ExpectedWrite,
  type WriteHistory,
} from "./stored-text-oracle.js";

const law = "exact text and errors";

const arbitrary = writeArbitrary({ thenables: true, failures: true });

const reserved = ["&", "=", ";", "/", "?", "#", "%", "+", " "];

/** The canonical texts of a selected scripted or string value, in order, as planned. */
function canonicalTexts(plan: WriteHistory): string[] | undefined {
  const present = presence(plan);

  if (present.kind !== "present" || plan.codec === "number") {
    return undefined;
  }

  if (plan.codec === "string") {
    return [...present.elements];
  }

  const texts: string[] = [];

  for (const element of present.elements) {
    const spelled = plan.spellings[element as keyof typeof plan.spellings];

    if (spelled.kind !== "text") {
      return texts;
    }

    texts.push(spelled.fragments.join(""));
  }

  return texts;
}

/** The states this law depends on, from the plan and the model. */
function reached(plan: WriteHistory): string[] {
  const states = new Set<string>([`a ${plan.codec} codec`]);
  const expected = expectWrite(plan);
  const present = presence(plan);
  const texts = canonicalTexts(plan) ?? [];
  const outcome = expected.outcome;
  const written = "text" in outcome ? texts : [];

  if (present.kind === "thenable") {
    states.add("a parse that returns a thenable");
  }

  if (written.length >= 2 && new Set(written).size < written.length) {
    states.add("duplicate elements kept");
  }

  if (written.length >= 2 && written.includes("")) {
    states.add("an empty element kept");
  }

  if (written.length === 2 && written.every((element) => element === "")) {
    states.add("two empty strings");
  }

  if (written.some((element) => element.includes("(") || element.includes(")"))) {
    states.add("parentheses");
  }

  if (written.some((element) => reserved.some((character) => element.includes(character)))) {
    states.add("reserved characters");
  }

  if (written.some((element) => /[\u0080-\uFFFF]/.test(element) && !element.includes("😄"))) {
    states.add("Unicode of two or three UTF-8 bytes");
  }

  if (written.some((element) => element.includes("😄"))) {
    states.add("an astral character");
  }

  if ("threw" in outcome && outcome.original) {
    states.add("a stringify that throws");
  }

  if ("threw" in outcome && outcome.original && outcome.threw === "not an Error") {
    states.add("a stringify that throws something other than an Error");
  }

  if ("threw" in outcome && outcome.threw === "TypeError" && present.kind === "present") {
    states.add("a stringify that returns something other than a string");
  }

  if ("threw" in outcome && outcome.threw === "URIError") {
    states.add("an unpaired surrogate written");
  }

  if (
    "threw" in outcome &&
    plan.shape === "array" &&
    expected.stringifies.length === 2 &&
    present.kind === "present" &&
    present.elements.length === 3
  ) {
    states.add("a failure on the second of three elements");
  }

  if (
    plan.codec === "number" &&
    "text" in outcome &&
    plan.raws.some((raw) => ["0x32", " 5e1 ", "0x10", "1e1", "-0"].includes(raw as string))
  ) {
    states.add("a built-in alias written canonically");
  }

  return [...states];
}

/** Compares the outcome, then the stringify calls, then the stray thenables, with the model. */
function check(_plan: WriteHistory, trace: ReadonlyArray<Observation>, expected: ExpectedWrite) {
  const outcome = differs(
    "outcome",
    law,
    at(trace, "outcome"),
    expected.outcome,
    "another outcome",
  );

  if (outcome) {
    return outcome;
  }

  const stringifies = differs(
    "stringifies",
    law,
    at(trace, "stringifies"),
    expected.stringifies,
    "other stringify calls",
  );

  if (stringifies) {
    return stringifies;
  }

  const strays = at(trace, "unsubscribed thenables");

  if (strays !== 0) {
    return violation(
      "unsubscribed thenables",
      `${String(strays)} thenables got no rejection handler`,
      law,
    );
  }

  return pass;
}

oracleProperty({
  id: "stored text exact text and errors",
  law: {
    statement:
      "For every selected remembered value, storedText returns each element's canonical string in order, encoded as a UTF-8 URI component with uppercase hex and the literal set A–Z a–z 0–9 - _ . ! ~ * ' ( ), joined with literal &, duplicates and empty parts kept; the first failing stringify throws its original value, a TypeError for output that isn't a string or a URIError for malformed output, calls no later stringify and returns no partial text; a parse that returns a thenable throws a TypeError and its rejection is observed.",
    authority:
      'SPEC §7 "Remembered search keys" Text; root.test.mjs\'s TypeError assertion for a non-string stringify; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: the three approved stored-text laws, law 2 "exact text and errors", and the approved commit error behavior.',
    limits:
      "Selection is the write-or-forget law's; what a commit does with a failure is the commit's. Up to three values of up to three fragments; error messages aren't compared; numberParam writes only its listed example texts.",
  },
  owns: ["_generated/src/remembered.ts#storedText"],
  histories: {
    arbitrary,
    runs: 200,
    fixedSeeds: [1],
    states: [
      "duplicate elements kept",
      "an empty element kept",
      "two empty strings",
      "parentheses",
      "reserved characters",
      "Unicode of two or three UTF-8 bytes",
      "an astral character",
      "a stringify that throws",
      "a stringify that throws something other than an Error",
      "a stringify that returns something other than a string",
      "an unpaired surrogate written",
      "a failure on the second of three elements",
      "a parse that returns a thenable",
      "a built-in alias written canonically",
    ],
    measured: ["a scripted codec", "a number codec", "a string codec"],
    constructed: [
      {
        name: "duplicates and an empty element in a list",
        enters: ["duplicate elements kept", "an empty element kept", "reserved characters"],
        build: (): WriteHistory => ({
          codec: "string",
          shape: "array",
          fallback: "",
          raws: [["a&b"], [], ["a&b"]],
        }),
      },
      {
        name: "two empty strings",
        enters: ["two empty strings", "an empty element kept"],
        build: (): WriteHistory => ({
          codec: "scripted",
          shape: "array",
          fallback: "A",
          raws: ["A", "fresh"],
          spellings: plainSpellings({ A: text(), fresh: text("") }),
        }),
      },
      {
        name: "parentheses and Unicode of every UTF-8 length",
        enters: [
          "parentheses",
          "Unicode of two or three UTF-8 bytes",
          "an astral character",
          "reserved characters",
        ],
        build: (): WriteHistory => ({
          codec: "string",
          shape: "array",
          fallback: "x",
          raws: [
            ["(", "é", ")"],
            ["⌘", " ", "😄"],
          ],
        }),
      },
      {
        name: "a stringify that throws on the second of three elements",
        enters: ["a stringify that throws", "a failure on the second of three elements"],
        build: (): WriteHistory => ({
          codec: "scripted",
          shape: "array",
          fallback: "A",
          raws: ["A", "null", "fresh"],
          spellings: plainSpellings({ null: { kind: "throws", thrown: "Error" } }),
        }),
      },
      {
        name: "a stringify that throws undefined on the second element",
        enters: [
          "a stringify that throws",
          "a stringify that throws something other than an Error",
        ],
        build: (): WriteHistory => ({
          codec: "scripted",
          shape: "array",
          fallback: "A",
          raws: ["A", "null"],
          spellings: plainSpellings({ null: { kind: "throws", thrown: "undefined" } }),
        }),
      },
      {
        name: "a stringify that returns undefined",
        enters: ["a stringify that returns something other than a string"],
        build: (): WriteHistory => ({
          codec: "scripted",
          shape: "fallback",
          fallback: "F",
          raws: ["fresh"],
          spellings: plainSpellings({ fresh: { kind: "non-string", value: "undefined" } }),
        }),
      },
      {
        name: "an unpaired surrogate after a valid pair",
        enters: ["an unpaired surrogate written"],
        build: (): WriteHistory => ({
          codec: "string",
          shape: "array",
          fallback: "",
          raws: [["😄"], ["x", "\uD800"]],
        }),
      },
      {
        name: "a parse that returns a thenable after a valid value",
        enters: ["a parse that returns a thenable"],
        build: (): WriteHistory => ({
          codec: "scripted",
          shape: "array",
          fallback: "A",
          raws: ["A", "thenable"],
          spellings: plainSpellings(),
        }),
      },
      {
        name: "negative zero written as the number codec's 0",
        enters: ["a built-in alias written canonically"],
        build: (): WriteHistory => ({
          codec: "number",
          shape: "array",
          fallback: "20",
          raws: ["-0", "0x32"],
        }),
      },
    ],
    fixed: rootWrites(),
  },
  model: (plan: WriteHistory) => expectWrite(plan),
  reached: (plan: WriteHistory) => reached(plan),
  driver: judged(driveWrite),
  check,
  calibrations: [
    {
      name: "empty parts dropped",
      law,
      history: { constructed: "duplicates and an empty element in a list" },
      corrupt: (trace) => replace(trace, "outcome", { text: "a%26b&a%26b" }),
    },
    {
      name: "duplicates dropped",
      law,
      history: { constructed: "duplicates and an empty element in a list" },
      corrupt: (trace) => replace(trace, "outcome", { text: "a%26b&" }),
    },
    {
      name: "parentheses escaped as the URL writer does",
      law,
      history: { constructed: "parentheses and Unicode of every UTF-8 length" },
      corrupt: (trace) =>
        replace(trace, "outcome", { text: "%28%C3%A9%29&%E2%8C%98%20%F0%9F%98%84" }),
    },
    {
      name: "the application's error replaced by a copy",
      law,
      history: { constructed: "a stringify that throws on the second of three elements" },
      corrupt: (trace) => replace(trace, "outcome", { threw: "Error", original: false }),
    },
    {
      name: "a thrown undefined wrapped in an Error",
      law,
      history: { constructed: "a stringify that throws undefined on the second element" },
      corrupt: (trace) => replace(trace, "outcome", { threw: "Error", original: false }),
    },
    {
      name: "the write going on after a failure",
      law,
      history: { constructed: "a stringify that throws on the second of three elements" },
      corrupt: (trace) => replace(trace, "stringifies", ["A", "null", "fresh"]),
    },
    {
      name: "a stray thenable left without a rejection handler",
      law,
      history: { constructed: "a parse that returns a thenable after a valid value" },
      corrupt: (trace) => replace(trace, "unsubscribed thenables", 1),
    },
  ],
});

function replace(
  trace: ReadonlyArray<Observation>,
  checkpoint: string,
  value: unknown,
): ReadonlyArray<Observation> {
  return trace.map((observation) =>
    observation.checkpoint === checkpoint ? { ...observation, value } : observation,
  );
}
