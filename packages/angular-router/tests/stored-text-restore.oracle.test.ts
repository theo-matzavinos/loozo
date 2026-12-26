/**
 * This oracle owns what a stored remembered value restores, checked on what
 * `storedValues(codec, text)` returns for one key's stored text before the restore puts it in the
 * URL. It owns `_generated/src/remembered.ts#storedValues` and the presence rules it reads.
 *
 * ```ts
 * storedValues(remembered(arrayParam(stringParam), "tags"), "a%26b&%2526&&a+b") // → ["a&b", "%26", "", "a+b"]
 * storedValues(remembered(withFallback(numberParam, 20), "size"), "0x14") // → ["0x14"]: as stored
 * storedValues(remembered(stringParam, "q"), "bad%zz") // → undefined, no parse
 * storedValues(remembered(stringParam, "q"), "\uD800") // → undefined, no parse
 * storedValues(remembered(stringParam, "q"), "\uD800\uDC00") // → ["𐀀"]: a pair is valid
 * ```
 *
 * Why is a raw `"\uD800"` refused when it decodes without an error? Web Storage and a custom
 * adapter can hold any JavaScript string, but a URL can't carry half of a surrogate pair: Angular
 * fails to serialize the restored URL, so a key holding one would block the whole navigation and
 * take its valid siblings down with it. The reader treats an unpaired surrogate in any decoded part
 * like malformed percent-encoding, and the restore forgets only that key.
 *
 * Three parts decide. The split: literal `&` separates parts and each part is decoded exactly once,
 * so `%26` is an ampersand inside a value and `%2526` reads `%26`. The well-formedness: damaged
 * escaping or an unpaired surrogate anywhere invalidates the whole key, every list member included,
 * before any codec runs. The presence: a scalar needs exactly one part whose parse succeeds with
 * something other than undefined, a list parses its parts in order until one fails.
 *
 * The law. Restore original values: for every stored string, the reader returns exactly its parts
 * as decoded strings, in order, when they form a present valid value, aliases and fallback-equal
 * values included, plus signs, empty parts, repeated values and escaped delimiters kept, and it
 * never stringifies; malformed escaping or any unpaired surrogate invalidates the key before codec
 * work, and an ordinary parse failure or the wrong number of parts invalidates it too; a parse that
 * returns a thenable throws a TypeError, with the thenable's rejection observed. A broken law shows
 * as a restored URL that differs from what was stored, or a damaged value that blocks the
 * navigation and loses its siblings. (SPEC §4, §7 "Remembered search keys" Text; decision by
 * Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: the three approved stored-text laws
 * and the rule that a stored unpaired surrogate is invalid like malformed percent-encoding.)
 *
 * How the oracle knows: stored text is built from fragments whose decoded values are written here,
 * lowercase and uppercase escapes, raw and escaped Unicode, plus signs, escaped delimiters and raw
 * lone surrogates, beside damaged fragments; the model decodes by those values and scans code units
 * for unpaired surrogates, never calling `decodeURIComponent` or `isWellFormed`. That works because
 * every fragment decodes the same beside any neighbour, except a cut-off escape (`%`, `%E2%8C`),
 * which the next fragment could complete: `%` then `50` is `%50`, the letter P. So a cut-off escape
 * is drawn only last in its part, where it stays damaged, and what a neighbour could make of one is
 * a whole fragment of its own: `%50`, the completed three-byte `%E2%8C%80` (⌀) and the interrupted
 * `%E2%8C%21`. Malformed escapes that nothing completes (`%zz`, the interrupted sequence, an
 * overlong form, an escaped surrogate) are drawn anywhere, between readable fragments too. A scripted codec
 * refuses decoded text that starts with `!`, returns undefined for `~` and a thenable for `?`;
 * `numberParam` answers from a table written from SPEC §4. The driver records the outcome, the
 * scripted parses as decoded texts, any stringify and stray thenables; the check compares them all.
 *
 * Limits: what the restore does with an invalid key (forget it, restore its siblings) is checked
 * through Angular by the lifecycle suite. Stored text is drawn only from the fragment table: up to
 * three parts of up to eight fragments, a number part one listed example. A cut-off escape (`%`,
 * `%E2%8C`) is drawn only last in its part, so text in which a later fragment completes or
 * interrupts one is drawn only as the whole fragments `%50`, `%E2%8C%80` and `%E2%8C%21`, not as
 * other byte combinations. Error messages aren't compared.
 */
import { differs, oracleProperty, pass, violation, type Observation } from "@tanstack/oracles";
import { at, judged } from "./native-oracle.js";
import {
  cutOffFragments,
  decodedPart,
  driveRead,
  expectRead,
  isWellFormedText,
  readArbitrary,
  type ExpectedRead,
  type ReadHistory,
} from "./stored-text-oracle.js";

const law = "restore original values";

const arbitrary = readArbitrary({ thenables: true });

const isHigh = (unit: number) => unit >= 0xd800 && unit <= 0xdbff;
const isLow = (unit: number) => unit >= 0xdc00 && unit <= 0xdfff;

/** The states this law depends on, from the plan and the model. */
function reached(plan: ReadHistory): string[] {
  const states = new Set<string>([`a ${plan.codec} codec`]);
  const expected = expectRead(plan);
  const fragments = plan.parts.flat();
  const decoded = plan.parts.map((part) => decodedPart(plan, part));
  const readable = decoded.every((part) => part !== undefined);
  const restored = "values" in expected.outcome ? expected.outcome.values : [];

  for (const part of decoded) {
    if (part === undefined) {
      continue;
    }

    for (let index = 0; index < part.length; index += 1) {
      const unit = part.charCodeAt(index);
      const next = part.charCodeAt(index + 1);

      if (isHigh(unit) && isLow(next)) {
        states.add("a surrogate pair inside one part");
        index += 1;
      } else if (isHigh(unit)) {
        states.add("a lone high surrogate");
      } else if (isLow(unit)) {
        states.add("a lone low surrogate");
      }
    }
  }

  for (let index = 0; index + 1 < decoded.length; index += 1) {
    const before = decoded[index];
    const after = decoded[index + 1];

    if (
      before !== undefined &&
      after !== undefined &&
      isHigh(before.charCodeAt(before.length - 1)) &&
      isLow(after.charCodeAt(0))
    ) {
      states.add("a pair split by the separator");
    }
  }

  if (
    readable &&
    plan.shape === "array" &&
    decoded.length >= 2 &&
    decoded.some((part) => isWellFormedText(part!)) &&
    decoded.some((part) => !isWellFormedText(part!))
  ) {
    states.add("an unpaired surrogate in one list member beside valid members");
  }

  if (expected.reason === "damaged" && fragments.some((fragment) => fragment === "%ED%A0%80")) {
    states.add("an escaped surrogate");
  }

  if (expected.reason === "damaged") {
    states.add("damaged percent-encoding");
  }

  if (
    expected.reason === "damaged" &&
    plan.parts.some((part) => part.length >= 2 && cutOffFragments.has(part.at(-1)!))
  ) {
    states.add("a cut-off escape last in a part");
  }

  if (
    expected.reason === "damaged" &&
    plan.parts.some((part) =>
      part.some(
        (fragment, index) =>
          index > 0 && index < part.length - 1 && malformedAnywhere.has(fragment),
      ),
    )
  ) {
    states.add("a malformed escape between readable fragments");
  }

  if (restored.length > 0 && fragments.includes("%50")) {
    states.add("a complete escape");
  }

  if (restored.length > 0 && fragments.includes("%ce%bb")) {
    states.add("lowercase escapes");
  }

  if (restored.some((part) => part.includes("+"))) {
    states.add("a literal plus");
  }

  if (restored.length >= 2 && restored.includes("")) {
    states.add("an empty part");
  }

  if (restored.length >= 2 && new Set(restored).size < restored.length) {
    states.add("repeated values");
  }

  if (restored.some((part) => part.includes("&")) && restored.length >= 2) {
    states.add("an escaped & beside the separator");
  }

  if (restored.length > 0 && fragments.includes("%2526")) {
    states.add("a part decoded once");
  }

  if (
    plan.codec === "number" &&
    restored.some((part) => part.startsWith("0x") || part.startsWith(" ") || part === "-0")
  ) {
    states.add("a number alias kept as stored");
  }

  if (
    plan.shape === "fallback" &&
    restored.length === 1 &&
    ((plan.codec === "number" && restored[0] === "20") ||
      (plan.codec !== "number" && restored[0] === "x"))
  ) {
    states.add("a fallback-equal value restored");
  }

  if (expected.reason === "cardinality") {
    states.add("a repeated scalar");
  }

  if (expected.reason === "codec") {
    states.add("a parse refusal");
  }

  if (
    plan.shape === "array" &&
    plan.codec === "scripted" &&
    restored.some((part) => part.startsWith("~"))
  ) {
    states.add("undefined elements in a list");
  }

  if (expected.reason === "thenable") {
    states.add("a thenable");
  }

  return [...states];
}

/** Damaged fragments that no neighbour can complete or repair, drawn anywhere in a part. */
const malformedAnywhere: ReadonlySet<string> = new Set(["%zz", "%E2%8C%21", "%C0%80", "%ED%A0%80"]);

/** Compares the outcome, then the parses, then that nothing was stringified and no stray thenable. */
function check(_plan: ReadHistory, trace: ReadonlyArray<Observation>, expected: ExpectedRead) {
  const outcome = differs(
    "outcome",
    law,
    at(trace, "outcome"),
    expected.outcome,
    "another restore",
  );

  if (outcome) {
    return outcome;
  }

  const parses = differs("parses", law, at(trace, "parses"), expected.parses, "other parse calls");

  if (parses) {
    return parses;
  }

  const stringifies = at(trace, "stringifies");

  if (stringifies !== 0) {
    return violation("stringifies", `the read stringified ${String(stringifies)} value(s)`, law);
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
  id: "stored text restore original values",
  law: {
    statement:
      "For every stored string, storedValues returns exactly its &-separated parts, each decoded once, in order, when they form a present valid value, aliases and fallback-equal values included, plus signs, empty parts, repeats and escaped delimiters kept, and never stringifies; malformed percent-encoding or any unpaired surrogate in a decoded part invalidates the whole key before any parse, and an ordinary parse failure or the wrong number of parts invalidates it too; a parse that returns a thenable throws a TypeError and its rejection is observed.",
    authority:
      'SPEC §4 and §7 "Remembered search keys" Text; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: the three approved stored-text laws, law 3 "restore original values", and the rule that a stored unpaired surrogate is invalid like malformed percent-encoding.',
    limits:
      "What the restore does with an invalid key is checked through Angular by the lifecycle suite. Stored text comes only from the fragment table: up to three parts of up to eight fragments, a number part one listed example. A cut-off escape (% or %E2%8C) is drawn only last in its part, so a later fragment completing or interrupting one appears only as the whole fragments %50, %E2%8C%80 and %E2%8C%21, never as other byte combinations. Error messages aren't compared.",
  },
  owns: ["_generated/src/remembered.ts#storedValues"],
  histories: {
    arbitrary,
    runs: 200,
    fixedSeeds: [1],
    states: [
      "a lone high surrogate",
      "a lone low surrogate",
      "a surrogate pair inside one part",
      "a pair split by the separator",
      "an unpaired surrogate in one list member beside valid members",
      "damaged percent-encoding",
      "a cut-off escape last in a part",
      "a malformed escape between readable fragments",
      "a complete escape",
      "an escaped surrogate",
      "lowercase escapes",
      "a literal plus",
      "an empty part",
      "repeated values",
      "an escaped & beside the separator",
      "a part decoded once",
      "a number alias kept as stored",
      "a fallback-equal value restored",
      "a repeated scalar",
      "a parse refusal",
      "undefined elements in a list",
      "a thenable",
    ],
    measured: ["a scripted codec", "a number codec", "a string codec"],
    constructed: [
      {
        name: "a lone high surrogate",
        enters: ["a lone high surrogate"],
        build: (): ReadHistory => ({ codec: "string", shape: "plain", parts: [["\uD800"]] }),
      },
      {
        name: "a lone low surrogate after an escaped space",
        enters: ["a lone low surrogate"],
        build: (): ReadHistory => ({
          codec: "scripted",
          shape: "fallback",
          parts: [["x", "%20", "\uDC00"]],
        }),
      },
      {
        name: "a pair inside one part beside a pair split by the separator",
        enters: [
          "a surrogate pair inside one part",
          "a pair split by the separator",
          "a lone high surrogate",
          "a lone low surrogate",
        ],
        build: (): ReadHistory => ({
          codec: "scripted",
          shape: "array",
          parts: [["\uD800", "\uDC00", "\uD800"], ["\uDC00"]],
        }),
      },
      {
        name: "a valid pair alone",
        enters: ["a surrogate pair inside one part"],
        build: (): ReadHistory => ({
          codec: "string",
          shape: "plain",
          parts: [["\uD800", "\uDC00"]],
        }),
      },
      {
        name: "an unpaired surrogate in the middle member of a list",
        enters: [
          "an unpaired surrogate in one list member beside valid members",
          "a lone high surrogate",
        ],
        build: (): ReadHistory => ({
          codec: "scripted",
          shape: "array",
          parts: [["news"], ["\uD800"], ["guides"]],
        }),
      },
      {
        name: "an escaped surrogate",
        enters: ["damaged percent-encoding", "an escaped surrogate"],
        build: (): ReadHistory => ({ codec: "scripted", shape: "plain", parts: [["%ED%A0%80"]] }),
      },
      {
        name: "a complete escape beside text",
        enters: ["a complete escape"],
        build: (): ReadHistory => ({ codec: "string", shape: "plain", parts: [["%50", "ok"]] }),
      },
      {
        name: "a complete escape before a cut-off one",
        enters: ["damaged percent-encoding", "a cut-off escape last in a part"],
        build: (): ReadHistory => ({ codec: "scripted", shape: "plain", parts: [["%50", "%"]] }),
      },
      {
        name: "a cut-off three-byte escape ending a list member",
        enters: ["damaged percent-encoding", "a cut-off escape last in a part"],
        build: (): ReadHistory => ({
          codec: "scripted",
          shape: "array",
          parts: [["news"], ["ok", "%E2%8C"]],
        }),
      },
      {
        name: "a malformed escape between readable fragments of a list member",
        enters: ["damaged percent-encoding", "a malformed escape between readable fragments"],
        build: (): ReadHistory => ({
          codec: "scripted",
          shape: "array",
          parts: [["a", "%zz", "%50"], ["guides"]],
        }),
      },
      {
        name: "lowercase escapes, a literal plus and an escaped & in a list",
        enters: ["lowercase escapes", "a literal plus", "an escaped & beside the separator"],
        build: (): ReadHistory => ({
          codec: "string",
          shape: "array",
          parts: [
            ["%ce%bb", "+"],
            ["a", "%26", "b"],
          ],
        }),
      },
      {
        name: "decoded once, an empty part and repeats",
        enters: ["a part decoded once", "an empty part", "repeated values"],
        build: (): ReadHistory => ({
          codec: "scripted",
          shape: "array",
          parts: [["%2526"], [], ["%2526"]],
        }),
      },
      {
        name: "a number alias equal to its fallback",
        enters: ["a number alias kept as stored"],
        build: (): ReadHistory => ({ codec: "number", shape: "fallback", parts: [["0x14"]] }),
      },
      {
        name: "a stored fallback",
        enters: ["a fallback-equal value restored"],
        build: (): ReadHistory => ({ codec: "number", shape: "fallback", parts: [["20"]] }),
      },
      {
        name: "a repeated scalar",
        enters: ["a repeated scalar"],
        build: (): ReadHistory => ({ codec: "scripted", shape: "fallback", parts: [["x"], ["y"]] }),
      },
      {
        name: "an escaped refusal",
        enters: ["a parse refusal"],
        build: (): ReadHistory => ({ codec: "scripted", shape: "plain", parts: [["%21", "x"]] }),
      },
      {
        name: "undefined elements in a list",
        enters: ["undefined elements in a list"],
        build: (): ReadHistory => ({
          codec: "scripted",
          shape: "array",
          parts: [["~"], ["x"], ["~"]],
        }),
      },
      {
        name: "a thenable after a valid member",
        enters: ["a thenable"],
        build: (): ReadHistory => ({ codec: "scripted", shape: "array", parts: [["ok"], ["?"]] }),
      },
    ],
    fixed: [...rootReads(), ...completedEscapes()],
  },
  model: (plan: ReadHistory) => expectRead(plan),
  reached: (plan: ReadHistory) => reached(plan),
  driver: judged(driveRead),
  check,
  calibrations: [
    {
      name: "a lone surrogate restored as text",
      law,
      history: { constructed: "a lone high surrogate" },
      corrupt: (trace) => replace(trace, "outcome", { values: ["\uD800"] }),
    },
    {
      name: "a damaged list member's siblings restored",
      law,
      history: { constructed: "an unpaired surrogate in the middle member of a list" },
      corrupt: (trace) => replace(trace, "outcome", { values: ["news", "guides"] }),
    },
    {
      name: "a valid pair refused",
      law,
      history: { constructed: "a valid pair alone" },
      corrupt: (trace) => replace(trace, "outcome", { invalid: true }),
    },
    {
      name: "plus read as a space",
      law,
      history: { constructed: "lowercase escapes, a literal plus and an escaped & in a list" },
      corrupt: (trace) => replace(trace, "outcome", { values: ["λ ", "a&b"] }),
    },
    {
      name: "an alias rewritten on read",
      law,
      history: { constructed: "a number alias equal to its fallback" },
      corrupt: (trace) => replace(replace(trace, "outcome", { values: ["20"] }), "stringifies", 1),
    },
    {
      name: "a complete escape refused as damaged",
      law,
      history: { constructed: "a complete escape beside text" },
      corrupt: (trace) => replace(trace, "outcome", { invalid: true }),
    },
    {
      name: "a cut-off escape restored as text",
      law,
      history: { constructed: "a complete escape before a cut-off one" },
      corrupt: (trace) => replace(trace, "outcome", { values: ["P%"] }),
    },
    {
      name: "an interrupted three-byte escape restored as text",
      law,
      history: { fixed: "%E2%8C%21ok" },
      corrupt: (trace) =>
        replace(replace(trace, "outcome", { values: ["\uFFFD!ok"] }), "parses", ["\uFFFD!ok"]),
    },
    {
      name: "an interrupted three-byte escape skipped, its neighbour restored",
      law,
      history: { fixed: "%E2%8C%21ok" },
      corrupt: (trace) => replace(replace(trace, "outcome", { values: ["ok"] }), "parses", ["ok"]),
    },
    {
      name: "a completed three-byte escape's neighbour dropped",
      law,
      history: { fixed: "%E2%8C%80ok" },
      corrupt: (trace) => replace(replace(trace, "outcome", { values: ["⌀"] }), "parses", ["⌀"]),
    },
    {
      name: "a damaged value parsed before it is refused",
      law,
      history: { constructed: "an escaped surrogate" },
      corrupt: (trace) => replace(trace, "parses", ["\uD800"]),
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

/**
 * root.test.mjs's restore assertions, kept as regressions in this grammar's words: `size` is
 * `withFallback(numberParam, 20)`, `tags` an `arrayParam(stringParam)` and `name` a `stringParam`.
 * The model gives their answers.
 */
function rootReads(): { name: string; history: ReadHistory }[] {
  const size = (parts: string[][]): ReadHistory => ({ codec: "number", shape: "fallback", parts });
  const tags = (parts: string[][]): ReadHistory => ({ codec: "string", shape: "array", parts });
  const name = (parts: string[][]): ReadHistory => ({ codec: "string", shape: "plain", parts });

  return [
    { name: "size 50", history: size([["50"]]) },
    { name: "tags news and guides", history: tags([["news"], ["guides"]]) },
    {
      name: "tags a%26b, 50%25 and x%20y",
      history: tags([
        ["a", "%26", "b"],
        ["50", "%25"],
        ["x", "%20", "y"],
      ]),
    },
    { name: "name empty", history: name([[]]) },
    {
      name: "name a%26b%3Dc%3B%20d",
      history: name([["a", "%26", "b", "%3D", "c", "%3B", "%20", "d"]]),
    },
    { name: "size at its fallback 20", history: size([["20"]]) },
    { name: "size bad%zz", history: size([["bad%zz"]]) },
    { name: "size abc", history: size([["abc"]]) },
    { name: "size 50&60", history: size([["50"], ["60"]]) },
    { name: "tags ok&%", history: tags([["ok"], ["%"]]) },
  ];
}

/**
 * Stored texts in which a cut-off escape was once drawn before another fragment, spelled with whole
 * fragments: the shrunk seed-5 counterexample `%50` and the longer `%50~%2526ok`, where a bare `%`
 * met `50`; `%E2%8C%80ok`, a three-byte sequence completed beside a readable neighbour (⌀ok); and
 * `%E2%8C%21ok`, the same sequence interrupted by a valid escape, which is refused before any
 * parse. Their cut-off and malformed neighbours are constructed above.
 */
function completedEscapes(): { name: string; history: ReadHistory }[] {
  return [
    { name: "%50 alone", history: { codec: "scripted", shape: "plain", parts: [["%50"]] } },
    {
      name: "%50~%2526ok",
      history: { codec: "scripted", shape: "plain", parts: [["%50", "~", "%2526", "ok"]] },
    },
    {
      name: "%E2%8C%80ok",
      history: { codec: "scripted", shape: "plain", parts: [["%E2%8C%80", "ok"]] },
    },
    {
      name: "%E2%8C%21ok",
      history: { codec: "scripted", shape: "plain", parts: [["%E2%8C%21", "ok"]] },
    },
  ];
}
