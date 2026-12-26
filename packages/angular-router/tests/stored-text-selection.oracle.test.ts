/**
 * This oracle owns which committed values a remembered key stores and which it forgets, checked on
 * what `storedText(codec, raws)` returns for one key's decoded URL values. It owns
 * `_generated/src/remembered.ts#storedText` and the presence rules it reads.
 *
 * ```ts
 * storedText(remembered(withFallback(numberParam, 20), "size"), ["50"]) // → "50": stored
 * storedText(remembered(withFallback(numberParam, 20), "size"), ["0x14"]) // → undefined: its fallback
 * storedText(remembered(withFallback(numberParam, 0), "offset"), ["-0"]) // → "0": -0 isn't 0
 * storedText(remembered(withFallback(codec, shared), "k"), ["50", "60"]) // → undefined, no stringify
 * ```
 *
 * Why does `?offset=-0` store `"0"` when the fallback is `0`? The fallback test is `Object.is`, not
 * `===` and not structure: negative zero isn't zero, NaN is NaN, and an object equal in every field
 * to its fallback is still another object. The comparison happens on parsed values, so an alias
 * the codec reads as its fallback (`0x14` for `20`) is forgotten too, and the text written is
 * the codec's, so `-0` stores the number codec's `"0"`.
 *
 * Two parts decide. The presence: a scalar needs exactly one decoded value whose parse succeeds
 * with something other than undefined; a list needs one or more, parsed in order until one fails,
 * undefined elements kept. The fallback: a present scalar that is `Object.is` its fallback is
 * forgotten like an absent one.
 *
 * The law. Write or forget: for every remembered codec and list of decoded URL values, the key is
 * selected for serialization (stored text, or a failure of its own stringify) exactly when its
 * value is present, valid and not its fallback by `Object.is`; absence, a repeated scalar, a parse
 * failure, a scalar parse of undefined or equality to the fallback is an omission, with no
 * stringify call. A broken law shows as a preference stored that should be forgotten, so the next
 * entry restores a value the user cleared, or one forgotten that should be kept. (SPEC §6 present
 * values, §7 "Remembered search keys" Commit and Text; decision by Theophilos Matzavinos (GitHub
 * theo-matzavinos), 2026-12-16: the three approved stored-text laws.)
 *
 * How the oracle knows: the model reads the plan only. A scripted codec's raw values are tokens
 * naming what its parse returns, a shared object, a fresh one, NaN, both zeros, false, null, the
 * empty string or undefined, or that it throws; its fallback is a token too, the shared object, a
 * distinct object or a primitive, so `Object.is` follows from the tokens. Every object has the same
 * fields, so only identity tells a value from its fallback, and a structural comparison would
 * forget a fresh object beside the distinct one. `numberParam` answers from
 * a table of examples written from SPEC §4, aliases and signed zero included, and `stringParam`
 * keeps text. The driver calls `storedText` once and records the outcome and the scripted parse
 * and stringify calls; the check compares the selection, the parses and that an omission
 * stringified nothing.
 *
 * Limits: thenables are the exact-text law's, and so is the stored text itself. Up to three
 * decoded values; built-in codecs answer only for the listed example texts; arrays have no
 * fallback, as `arrayParam` refuses one.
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

const law = "write or forget";

const arbitrary = writeArbitrary({ thenables: false, failures: true });

const aliases = new Set(["0x32", " 5e1 ", "0x10", "1e1", "0x14"]);

/** The states this law depends on, from the plan and the model's presence. */
function reached(plan: WriteHistory): string[] {
  const states = new Set<string>([`a ${plan.codec} codec`]);
  const present = presence(plan);
  const isScalar = plan.shape !== "array";
  const only = present.kind === "present" ? present.elements[0] : undefined;
  const raw = plan.raws.length === 1 ? plan.raws[0] : undefined;

  if (plan.raws.length === 0) {
    states.add("a missing key");
  }

  if (isScalar && plan.raws.length >= 2) {
    states.add("a repeated scalar");
  }

  if (isScalar && raw !== undefined && present.kind === "absent" && raw !== "undef") {
    states.add("a scalar whose parse fails");
  }

  if (isScalar && plan.codec === "scripted" && raw === "undef") {
    states.add("a scalar whose parse returns undefined");
  }

  if (
    !isScalar &&
    present.kind === "present" &&
    present.elements.includes("undef") &&
    plan.codec === "scripted"
  ) {
    states.add("a list holding undefined");
  }

  if (!isScalar && present.kind === "absent" && present.parsed >= 2) {
    states.add("a list emptied by a refused value after a valid one");
  }

  if (plan.shape === "fallback" && only !== undefined) {
    const pair = `${only} ${plan.fallback}`;

    if (plan.codec === "scripted") {
      const named: Record<string, string> = {
        "A A": "the shared object as its own fallback",
        "fresh F": "a fresh object beside a distinct fallback object",
        "nan nan": "NaN as its NaN fallback",
        "negzero zero": "negative zero beside a zero fallback",
        "zero negzero": "zero beside a negative zero fallback",
        "false false": "false, null or the empty string as its fallback",
        "null null": "false, null or the empty string as its fallback",
        "empty empty": "false, null or the empty string as its fallback",
      };

      if (named[pair] !== undefined) {
        states.add(named[pair]);
      }
    }

    if (plan.codec === "number" && only === "-0" && plan.fallback === "0") {
      states.add("negative zero beside a zero fallback");
    }

    if (plan.codec === "string" && only === "" && plan.fallback === "") {
      states.add("false, null or the empty string as its fallback");
    }

    if (expectWrite(plan).selected) {
      states.add("a fallback key that isn't its fallback");
    }
  }

  if (plan.codec === "number" && typeof raw === "string" && aliases.has(raw)) {
    states.add("a built-in alias");
  }

  if (
    plan.codec === "number" &&
    raw === "0x14" &&
    plan.shape === "fallback" &&
    plan.fallback === "20"
  ) {
    states.add("an alias of its fallback");
  }

  return [...states];
}

/** Whether the driver saw the key selected: anything but an omission came out of `storedText`. */
function selectedIn(trace: ReadonlyArray<Observation>): unknown {
  const outcome = at(trace, "outcome") as Record<string, unknown> | undefined;

  if (outcome === undefined) {
    return "no outcome";
  }

  return !("omitted" in outcome);
}

/**
 * Compares the selection with the model's, then the scripted parses, then that an omission called
 * no stringify. The text and the failures are the exact-text law's.
 */
function check(plan: WriteHistory, trace: ReadonlyArray<Observation>, expected: ExpectedWrite) {
  const selected = selectedIn(trace);

  if (selected !== expected.selected) {
    return violation(
      "outcome",
      `expected the key ${expected.selected ? "stored" : "forgotten"}, observed ${JSON.stringify(at(trace, "outcome"))}`,
      law,
    );
  }

  const parses = differs("parses", law, at(trace, "parses"), expected.parses, "other parse calls");

  if (parses) {
    return parses;
  }

  const stringifies = at(trace, "stringifies") as readonly unknown[];

  if (!expected.selected && stringifies.length > 0) {
    return violation("stringifies", `an omission stringified ${stringifies.length} value(s)`, law);
  }

  if (expected.selected && plan.codec === "scripted" && stringifies.length === 0) {
    return violation("stringifies", "a selected value was never stringified", law);
  }

  return pass;
}

oracleProperty({
  id: "stored text write or forget",
  law: {
    statement:
      "For every remembered codec and list of decoded URL values, storedText selects the key for serialization (stored text, or a failure of its own stringify) exactly when its value is present, valid and not Object.is its fallback: a scalar needs exactly one value whose parse succeeds with something other than undefined, a list one or more values that all parse, undefined elements kept; absence, a repeated scalar, a parse failure, a scalar parse of undefined or equality to the fallback is an omission that calls no stringify.",
    authority:
      'SPEC §6 present values; §7 "Remembered search keys", Commit and Text; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: the three approved stored-text laws, law 1 "write or forget".',
    limits:
      "Thenables and the stored text itself are the exact-text law's. Up to three decoded values; numberParam answers only for its listed example texts; arrays have no fallback. Calls to built-in codecs aren't observed.",
  },
  owns: ["_generated/src/remembered.ts#storedText"],
  histories: {
    arbitrary,
    runs: 200,
    fixedSeeds: [1],
    states: [
      "a missing key",
      "a repeated scalar",
      "a scalar whose parse fails",
      "a scalar whose parse returns undefined",
      "a list holding undefined",
      "a list emptied by a refused value after a valid one",
      "the shared object as its own fallback",
      "a fresh object beside a distinct fallback object",
      "NaN as its NaN fallback",
      "negative zero beside a zero fallback",
      "zero beside a negative zero fallback",
      "false, null or the empty string as its fallback",
      "a fallback key that isn't its fallback",
      "a built-in alias",
      "an alias of its fallback",
    ],
    measured: ["a scripted codec", "a number codec", "a string codec"],
    constructed: [
      {
        name: "a missing key",
        enters: ["a missing key"],
        build: (h: WriteHistory): WriteHistory => ({ ...h, raws: [] }),
      },
      {
        name: "a repeated scalar of its own non-fallback values",
        enters: ["a repeated scalar"],
        build: (): WriteHistory => ({
          codec: "scripted",
          shape: "fallback",
          fallback: "F",
          raws: ["fresh", "A"],
          spellings: plainSpellings(),
        }),
      },
      {
        name: "a scalar whose parse throws undefined",
        enters: ["a scalar whose parse fails"],
        build: (): WriteHistory => ({
          codec: "scripted",
          shape: "plain",
          fallback: "A",
          raws: ["throwundef"],
          spellings: plainSpellings(),
        }),
      },
      {
        name: "a scalar whose parse returns undefined",
        enters: ["a scalar whose parse returns undefined"],
        build: (): WriteHistory => ({
          codec: "scripted",
          shape: "fallback",
          fallback: "null",
          raws: ["undef"],
          spellings: plainSpellings(),
        }),
      },
      {
        name: "a list holding undefined between objects",
        enters: ["a list holding undefined"],
        build: (): WriteHistory => ({
          codec: "scripted",
          shape: "array",
          fallback: "A",
          raws: ["A", "undef", "fresh"],
          spellings: plainSpellings(),
        }),
      },
      {
        name: "a list emptied by a throw after a valid value",
        enters: ["a list emptied by a refused value after a valid one"],
        build: (): WriteHistory => ({
          codec: "scripted",
          shape: "array",
          fallback: "A",
          raws: ["null", "throw", "A"],
          spellings: plainSpellings(),
        }),
      },
      {
        name: "the shared object as its own fallback",
        enters: ["the shared object as its own fallback"],
        build: (): WriteHistory => ({
          codec: "scripted",
          shape: "fallback",
          fallback: "A",
          raws: ["A"],
          spellings: plainSpellings(),
        }),
      },
      {
        name: "a fresh object beside a distinct fallback object",
        enters: [
          "a fresh object beside a distinct fallback object",
          "a fallback key that isn't its fallback",
        ],
        build: (): WriteHistory => ({
          codec: "scripted",
          shape: "fallback",
          fallback: "F",
          raws: ["fresh"],
          spellings: plainSpellings(),
        }),
      },
      {
        name: "NaN as its NaN fallback",
        enters: ["NaN as its NaN fallback"],
        build: (): WriteHistory => ({
          codec: "scripted",
          shape: "fallback",
          fallback: "nan",
          raws: ["nan"],
          spellings: plainSpellings(),
        }),
      },
      {
        name: "negative zero beside a zero fallback",
        enters: ["negative zero beside a zero fallback", "a fallback key that isn't its fallback"],
        build: (): WriteHistory => ({
          codec: "number",
          shape: "fallback",
          fallback: "0",
          raws: ["-0"],
        }),
      },
      {
        name: "zero beside a negative zero fallback",
        enters: ["zero beside a negative zero fallback"],
        build: (): WriteHistory => ({
          codec: "scripted",
          shape: "fallback",
          fallback: "negzero",
          raws: ["zero"],
          spellings: plainSpellings({ zero: text("x") }),
        }),
      },
      {
        name: "false as its fallback",
        enters: ["false, null or the empty string as its fallback"],
        build: (): WriteHistory => ({
          codec: "scripted",
          shape: "fallback",
          fallback: "false",
          raws: ["false"],
          spellings: plainSpellings(),
        }),
      },
      {
        name: "the empty string as its string fallback",
        enters: ["false, null or the empty string as its fallback"],
        build: (): WriteHistory => ({
          codec: "string",
          shape: "fallback",
          fallback: "",
          raws: [[]],
        }),
      },
      {
        name: "a built-in alias that isn't its fallback, and one that is",
        enters: ["a built-in alias", "an alias of its fallback"],
        build: (): WriteHistory => ({
          codec: "number",
          shape: "fallback",
          fallback: "20",
          raws: ["0x14"],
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
      name: "every key forgotten",
      law,
      history: { constructed: "a fresh object beside a distinct fallback object" },
      corrupt: (trace) => replace(trace, "outcome", { omitted: true }),
    },
    {
      name: "the fallback compared with ===, so NaN is stored",
      law,
      history: { constructed: "NaN as its NaN fallback" },
      corrupt: (trace) => replace(trace, "outcome", { text: "Ab9" }),
    },
    {
      name: "the fallback compared with ===, so negative zero is forgotten",
      law,
      history: { constructed: "negative zero beside a zero fallback" },
      corrupt: (trace) => replace(trace, "outcome", { omitted: true }),
    },
    {
      name: "a repeated scalar's values stringified",
      law,
      history: { constructed: "a repeated scalar of its own non-fallback values" },
      corrupt: (trace) => replace(trace, "stringifies", ["fresh"]),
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
