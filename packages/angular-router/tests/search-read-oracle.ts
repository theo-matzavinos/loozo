/**
 * The shared parts of the three search-reading oracles: the history grammar, the model that
 * predicts every reading from the plan, and the driver that reads search through a route copy's
 * generated adapters. Each oracle file states one law and compares its own part of the trace.
 *
 * The plan is a short declaration chain (a parent destination and a child below it, sometimes
 * with a hand-written native record between their records), each search key's codec and wrappers,
 * the raw values each key gets in the URL, and a schedule of reads: which generated adapter runs,
 * in which phase, on which snapshot. A custom codec is scripted by its raw text, so the plan alone
 * says what each parse returns or throws; a built-in codec reads from a table of examples written
 * here, never by calling the codec. The model walks the schedule the way the approved rules
 * describe and never reads production.
 */
import "@angular/compiler";
import { DefaultUrlSerializer, convertToParamMap, type ParamMap } from "@angular/router";
import fc from "fast-check";
import {
  arrayParam,
  booleanParam,
  createRouteFactory,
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
import { callbacks } from "../_generated/src/callbacks.js";
import { seededView } from "../_generated/src/handle.js";
import { record } from "../_generated/src/record.js";
import type { Observation } from "@tanstack/oracles";
import { Labels, errorClass, type Observe, type Subject } from "./native-oracle.js";

// =============================================================================================
// The plan.

/** Which codec parses a key's values: a scripted one, or one of the package's built-ins. */
export type CodecKind = "scripted" | "number" | "boolean" | "enum" | "string";
/** How a key reads (SPEC §4 "Search params"): a plain codec, `withFallback` or `arrayParam`. */
export type Shape = "plain" | "fallback" | "array";
/** What `withFallback` is given: an object (by identity), undefined, null or negative zero. */
export type FallbackKind = "object" | "undefined" | "null" | "negative zero";
/** The marking wrappers around the codec, outermost last: they read as the codec they wrap. */
export type Marks =
  | "none"
  | "retained"
  | "remembered"
  | "retained around remembered"
  | "remembered around retained";
/** A raw value that isn't a string, which only a query map handed over directly can hold. */
export type NonString = "number" | "null" | "object" | "undefined" | "boolean";
export type RawDraw = { readonly text: string } | { readonly nonString: NonString };

export interface KeyPlan {
  readonly name: string;
  /** The parent declares it and the child inherits it, or the child declares it. */
  readonly owner: "parent" | "child";
  readonly codec: CodecKind;
  readonly shape: Shape;
  readonly fallback: FallbackKind;
  readonly marks: Marks;
  /** The key's raw values in URL order; none means the key is missing. */
  readonly raws: readonly RawDraw[];
}

/**
 * The generated adapters that read inputs. Matching readers run on the child's matching
 * snapshot: the generated `canMatch` guard, which reports only its result, and two authored
 * `canMatch` callbacks. Activation readers run on the child's complete snapshot: two authored
 * `canActivate` guards, a resolver and a title callback; the route's seeded view, which reads
 * the inputs a page handle reads (its `search` signal, outside any callback); and the parent's
 * `canActivateChild`, which reads the parent's own inputs from the parent's record.
 */
export type Reader =
  | "match guard"
  | "match callback"
  | "second match callback"
  | "activate guard"
  | "second activate guard"
  | "resolver"
  | "title"
  | "seeded view"
  | "parent's child guard";

export interface ReadPlan {
  readonly reader: Reader;
  /** Snapshot 0, or snapshot 1: fresh snapshot objects built from the same URL. */
  readonly snapshot: 0 | 1;
}

export interface History {
  readonly keys: readonly KeyPlan[];
  /** Angular parses a URL, or Angular's `convertToParamMap` holds the raw values directly. */
  readonly query: "url" | "map";
  /** How the URL interleaves its keys' pairs; each key's own values keep their order. */
  readonly order: "grouped" | "interleaved" | "reversed";
  /** Undeclared query keys, each given one value. */
  /** Undeclared query keys in order; a name drawn twice is a repeated undeclared key. */
  readonly noise: readonly string[];
  /** The child's path value, parsed by a scripted path codec. */
  readonly path: string;
  /** A hand-written native record between the parent's record and the child's. */
  readonly wrapper: boolean;
  /** The child's route copy comes from an extension factory, so callbacks get their own container. */
  readonly extension: boolean;
  /** The matching snapshot is a separate object, or the very object activation reads. */
  readonly phaseObject: "separate" | "shared";
  readonly reads: readonly ReadPlan[];
}

// =============================================================================================
// Scripted raw texts and the built-in conversion examples.

/**
 * What a scripted codec does with one raw text, named by its first letter so the plan predicts
 * every parse: `v` a fresh object, `h` a fresh object whose `then` isn't callable (not a
 * thenable), `u` undefined, `n` null, `z` negative zero, `t` throws a fresh Error, `x` throws
 * undefined, `p` a native Promise, `f` a callable thenable, `o` an object thenable.
 */
export type Behaviour =
  | "object"
  | "object with a plain then"
  | "undefined"
  | "null"
  | "negative zero"
  | "throws an error"
  | "throws undefined"
  | "promise"
  | "callable thenable"
  | "object thenable";

const behaviours: Readonly<Record<string, Behaviour>> = {
  v: "object",
  h: "object with a plain then",
  u: "undefined",
  n: "null",
  z: "negative zero",
  t: "throws an error",
  x: "throws undefined",
  p: "promise",
  f: "callable thenable",
  o: "object thenable",
};

export function behaviourOf(raw: string): Behaviour {
  return behaviours[raw[0] ?? ""] ?? "object";
}

const thenables: readonly Behaviour[] = ["promise", "callable thenable", "object thenable"];
const throwers: readonly Behaviour[] = ["throws an error", "throws undefined"];

export const scriptedTexts = ["v1", "v2", "h1", "u1", "n1", "z1", "t1", "x1"] as const;
export const thenableTexts = ["p1", "f1", "o1"] as const;

/**
 * A built-in's answer for a raw text: its value, tagged as the driver tags values, or `invalid`
 * when the codec must throw. Written from SPEC §4's codec table and its number examples, never
 * by calling a codec: `Number` coercion with hexadecimal, binary, octal, exponent and signed
 * forms and surrounding whitespace; blank, NaN, infinite and partly numeric text fails.
 */
export const builtinExamples: Readonly<
  Record<Exclude<CodecKind, "scripted">, readonly (readonly [string, string])[]>
> = {
  number: [
    ["0", "number:0"],
    ["-0", "number:-0"],
    [" 42 ", "number:42"],
    ["\t7\n", "number:7"],
    ["1e3", "number:1000"],
    ["0x10", "number:16"],
    ["0b11", "number:3"],
    ["0o7", "number:7"],
    ["+5", "number:5"],
    [".5", "number:0.5"],
    ["", "invalid"],
    [" ", "invalid"],
    ["NaN", "invalid"],
    ["Infinity", "invalid"],
    ["-Infinity", "invalid"],
    ["4cats", "invalid"],
    ["1e400", "invalid"],
    ["1_000", "invalid"],
  ],
  boolean: [
    ["true", "boolean:true"],
    ["false", "boolean:false"],
    ["TRUE", "invalid"],
    ["False", "invalid"],
    ["1", "invalid"],
    [" true ", "invalid"],
    ["", "invalid"],
  ],
  // enumParam(["", "Open", "toString"]): exact, case-sensitive membership.
  enum: [
    ["", 'string:""'],
    ["Open", 'string:"Open"'],
    ["toString", 'string:"toString"'],
    ["open", "invalid"],
    [" Open", "invalid"],
    ["constructor", "invalid"],
  ],
  // stringParam keeps the decoded text, empty and percent-looking text included.
  string: [
    ["", 'string:""'],
    ["plain", 'string:"plain"'],
    ["%41", 'string:"%41"'],
    ["a+b c", 'string:"a+b c"'],
    ["&=?#/", 'string:"&=?#/"'],
    ["é💡", 'string:"é💡"'],
  ],
};

const enumMembers = ["", "Open", "toString"] as const;

// =============================================================================================
// The history grammar.

/**
 * Key names: ordinary ones, names of `Object.prototype` members (an absent one must still read
 * as absent), integer-like names (which `Object.keys` orders first) and a long one. `__proto__`
 * and the empty name are refused where a key is declared (SPEC §2), so they're never drawn.
 */
export const keyNames = [
  "q",
  "page",
  "toString",
  "constructor",
  "hasOwnProperty",
  "valueOf",
  "isPrototypeOf",
  "1",
  "07",
  "a.b",
  "long".repeat(10),
] as const;

const nonStrings: readonly NonString[] = ["number", "null", "object", "undefined", "boolean"];

export interface GrammarOptions {
  /** Scripted texts that return thenables are drawn. */
  readonly thenables: boolean;
  /** The child's path value may be one its path codec refuses. */
  readonly pathFailures: boolean;
  /** The most reads in a schedule. */
  readonly reads: number;
  /** Fresh snapshots and a matching snapshot shared with activation are drawn. */
  readonly snapshots: boolean;
}

function rawArbitrary(codec: CodecKind, options: GrammarOptions, map: boolean) {
  let texts: string[];

  if (codec === "scripted") {
    texts = [...scriptedTexts, ...(options.thenables ? thenableTexts : [])];
  } else {
    texts = builtinExamples[codec].map(([raw]) => raw);
  }

  const text = fc.record({ text: fc.constantFrom(...texts) });

  if (!map) {
    return text;
  }

  return fc.oneof(
    { weight: 4, arbitrary: text },
    { weight: 1, arbitrary: fc.record({ nonString: fc.constantFrom(...nonStrings) }) },
  );
}

function keyArbitrary(options: GrammarOptions, map: boolean) {
  const codecs: readonly CodecKind[] = ["scripted", "number", "boolean", "enum", "string"];

  return fc
    .record({
      name: fc.constantFrom(...keyNames),
      owner: fc.constantFrom<"parent" | "child">("parent", "child"),
      codec: fc.constantFrom(...codecs),
      shape: fc.constantFrom<Shape>("plain", "fallback", "array"),
      fallback: fc.constantFrom<FallbackKind>("object", "undefined", "null", "negative zero"),
      marks: fc.constantFrom<Marks>(
        "none",
        "retained",
        "remembered",
        "retained around remembered",
        "remembered around retained",
      ),
      // One generator per codec kind keeps the raw texts legal for the codec drawn.
      rawsScripted: fc.array(rawArbitrary("scripted", options, map), { maxLength: 3 }),
      rawsNumber: fc.array(rawArbitrary("number", options, map), { maxLength: 3 }),
      rawsBoolean: fc.array(rawArbitrary("boolean", options, map), { maxLength: 3 }),
      rawsEnum: fc.array(rawArbitrary("enum", options, map), { maxLength: 3 }),
      rawsString: fc.array(rawArbitrary("string", options, map), { maxLength: 3 }),
    })
    .map(
      ({ rawsScripted, rawsNumber, rawsBoolean, rawsEnum, rawsString, ...key }): KeyPlan => {
        const byCodec = {
          scripted: rawsScripted,
          number: rawsNumber,
          boolean: rawsBoolean,
          enum: rawsEnum,
          string: rawsString,
        };

        return { ...key, raws: byCodec[key.codec] };
      },
      (value) => {
        // The inverse puts the key's raws back under its codec, the other lists empty.
        const key = value as KeyPlan;
        const raws = [...key.raws];
        const empty: RawDraw[] = [];

        return {
          name: key.name,
          owner: key.owner,
          codec: key.codec,
          shape: key.shape,
          fallback: key.fallback,
          marks: key.marks,
          rawsScripted: key.codec === "scripted" ? raws : empty,
          rawsNumber: key.codec === "number" ? raws : empty,
          rawsBoolean: key.codec === "boolean" ? raws : empty,
          rawsEnum: key.codec === "enum" ? raws : empty,
          rawsString: key.codec === "string" ? raws : empty,
        };
      },
    );
}

const readers: readonly Reader[] = [
  "match guard",
  "match callback",
  "second match callback",
  "activate guard",
  "second activate guard",
  "resolver",
  "title",
  "seeded view",
  "parent's child guard",
];

/** Legal histories for one law: the options narrow the domain that law speaks about. */
export function historyArbitrary(options: GrammarOptions): fc.Arbitrary<History> {
  // A refused path value throws; with thenables drawn, the path codec may return one too.
  const pathTexts = options.pathFailures
    ? ["v1", "u1", "t1", "x1", ...(options.thenables ? thenableTexts : [])]
    : ["v1", "u1"];
  const read = fc.record({
    reader: fc.constantFrom(...readers),
    snapshot: options.snapshots ? fc.constantFrom<0 | 1>(0, 1) : fc.constant<0 | 1>(0),
  });
  const common = {
    order: fc.constantFrom<History["order"]>("grouped", "interleaved", "reversed"),
    noise: fc.array(fc.constantFrom("zz", "toLocaleString", "id"), { maxLength: 3 }),
    path: fc.constantFrom(...pathTexts),
    wrapper: fc.boolean(),
    extension: fc.boolean(),
    phaseObject: options.snapshots
      ? fc.constantFrom<History["phaseObject"]>("separate", "shared")
      : fc.constant<History["phaseObject"]>("separate"),
    reads: fc.array(read, { minLength: 1, maxLength: options.reads }),
  };
  const keys = (map: boolean) =>
    fc.uniqueArray(keyArbitrary(options, map), {
      minLength: 1,
      maxLength: 4,
      selector: (key) => key.name,
    });

  return fc.oneof(
    fc.record({ ...common, query: fc.constant<"url">("url"), keys: keys(false) }),
    fc.record({ ...common, query: fc.constant<"map">("map"), keys: keys(true) }),
  );
}

// =============================================================================================
// The model.

/** A value as the driver records it: a primitive spelled out, an object by label and freezing. */
export type Tag =
  | string
  | { readonly ref: string; readonly frozen: boolean }
  | { readonly list: readonly Tag[]; readonly frozen: boolean };

/** One key's predicted reading, and the raw texts its codec is called with, in order. */
export interface KeyReading {
  readonly present: boolean;
  readonly value: Tag;
  readonly calls: readonly string[];
  /** The last call returned a thenable: the parse fails with a TypeError there. */
  readonly thenable: boolean;
}

/** The tag of a scripted value the codec returned at a call, labelled by read, key and call. */
function scriptedTag(behaviour: Behaviour, label: string): Tag {
  switch (behaviour) {
    case "undefined":
      return "undefined";
    case "null":
      return "null";
    case "negative zero":
      return "number:-0";
    default:
      return { ref: label, frozen: false };
  }
}

function fallbackTag(key: KeyPlan): Tag {
  switch (key.fallback) {
    case "object":
      return { ref: `fallback:${key.name}`, frozen: false };
    case "undefined":
      return "undefined";
    case "null":
      return "null";
    case "negative zero":
      return "number:-0";
  }
}

/** One parse of a raw text: the value's tag, an invalid input, or a thenable. */
type Parsed = { readonly tag: Tag } | { readonly invalid: true } | { readonly thenable: true };

function parseRaw(key: KeyPlan, raw: string, label: string): Parsed {
  if (key.codec !== "scripted") {
    const example = builtinExamples[key.codec].find(([text]) => text === raw);
    const answer = example?.[1] ?? "invalid";

    return answer === "invalid" ? { invalid: true } : { tag: answer };
  }

  const behaviour = behaviourOf(raw);

  if (thenables.includes(behaviour)) {
    return { thenable: true };
  }

  if (throwers.includes(behaviour)) {
    return { invalid: true };
  }

  return { tag: scriptedTag(behaviour, label) };
}

/**
 * One key's reading (approved reading law 1, SPEC §4 table and the approved §4 clarification):
 * a scalar parses only when it has exactly one string value, and a successful parse supplies the
 * value, undefined included; otherwise a fallback key reads its fallback unchanged and a plain
 * key is absent. A list parses each value in URL order, keeping duplicates, and reads `[]` once a
 * value isn't a string or its parse throws, parsing nothing after it. A thenable stops the parse.
 * `read` is the read whose evaluation this is, which labels the objects the codec returns.
 */
export function readKey(key: KeyPlan, read: number): KeyReading {
  const label = (index: number) => `${read}:${key.name}:${index}`;

  if (key.shape === "array") {
    const calls: string[] = [];
    const values: Tag[] = [];

    for (const raw of key.raws) {
      if (!("text" in raw)) {
        return { present: true, value: { list: [], frozen: true }, calls, thenable: false };
      }

      calls.push(raw.text);

      const parsed = parseRaw(key, raw.text, label(calls.length - 1));

      if ("thenable" in parsed) {
        return { present: false, value: "undefined", calls, thenable: true };
      }

      if ("invalid" in parsed) {
        return { present: true, value: { list: [], frozen: true }, calls, thenable: false };
      }

      values.push(parsed.tag);
    }

    return { present: true, value: { list: values, frozen: true }, calls, thenable: false };
  }

  const only = key.raws.length === 1 ? key.raws[0] : undefined;
  const missing: KeyReading =
    key.shape === "fallback"
      ? { present: true, value: fallbackTag(key), calls: [], thenable: false }
      : { present: false, value: "undefined", calls: [], thenable: false };

  if (only === undefined || !("text" in only)) {
    return missing;
  }

  const parsed = parseRaw(key, only.text, label(0));

  if ("thenable" in parsed) {
    return { present: false, value: "undefined", calls: [only.text], thenable: true };
  }

  if ("invalid" in parsed) {
    return { ...missing, calls: [only.text] };
  }

  return { present: true, value: parsed.tag, calls: [only.text], thenable: false };
}

/** Which declaration an evaluation reads: the child's effective search, or the parent's own. */
type Declaration = "child" | "parent";

/** The keys a declaration reads: the parent's own, or the child's and every inherited one. */
export function declaredKeys(plan: History, declaration: Declaration): readonly KeyPlan[] {
  return plan.keys.filter((key) => declaration === "child" || key.owner === "parent");
}

/** What one evaluation (one parse of one declaration on one snapshot in one phase) yields. */
export type Evaluation =
  | { readonly kind: "path refused" }
  | { readonly kind: "path error" }
  | { readonly kind: "thenable"; readonly keys: Readonly<Record<string, KeyReading>> }
  | { readonly kind: "map"; readonly keys: Readonly<Record<string, KeyReading>> };

/** The child's scripted path codec: a throw (either kind) refuses the path value. */
function pathFails(plan: History): boolean {
  return throwers.includes(behaviourOf(plan.path));
}

function evaluate(
  plan: History,
  declaration: Declaration,
  phase: "match" | "activate",
  read: number,
): Evaluation {
  // Law 3: search is read only after the path values succeed; the parent has no path values.
  if (declaration === "child" && pathFails(plan)) {
    return { kind: phase === "match" ? "path refused" : "path error" };
  }

  // A thenable from the path codec fails the parse in either phase, before any search key.
  if (declaration === "child" && thenables.includes(behaviourOf(plan.path))) {
    return { kind: "thenable", keys: {} };
  }

  const keys: Record<string, KeyReading> = {};
  let thenable = false;

  for (const key of declaredKeys(plan, declaration)) {
    keys[key.name] = readKey(key, read);
    thenable ||= keys[key.name]!.thenable;
  }

  return { kind: thenable ? "thenable" : "map", keys };
}

/** Where an evaluation's result lives: one per declaration, phase and snapshot object. */
function evaluationId(plan: History, read: ReadPlan): string {
  const declaration = read.reader === "parent's child guard" ? "parent" : "child";
  const phase = read.reader.includes("match") ? "match" : "activate";

  // A shared matching snapshot is activation's own object; the phase still keeps them apart.
  const object =
    phase === "match" && plan.phaseObject === "shared"
      ? `child snapshot ${read.snapshot}`
      : `${phase === "match" ? "matching" : declaration} snapshot ${read.snapshot}`;

  return `${declaration} ${phase} ${object}`;
}

export interface ReadExpectation {
  readonly reader: Reader;
  readonly declaration: Declaration;
  readonly phase: "match" | "activate";
  readonly evaluation: string;
  /** This read started its evaluation (a fresh parse), rather than reusing one. */
  readonly fresh: boolean;
  /** The read whose parse this read reuses (itself when fresh). */
  readonly origin: number;
  readonly result: Evaluation;
}

/**
 * The schedule's reads, each paired with the evaluation it gets (approved reading law 2, SPEC §7
 * "Sharing"): readers of one declaration in one phase on one snapshot object share one parse,
 * success or failure; a fresh snapshot, another declaration or the other phase parses again.
 */
export function expectReads(plan: History): ReadExpectation[] {
  const started = new Map<string, { origin: number; result: Evaluation }>();
  const expectations: ReadExpectation[] = [];

  for (const [index, read] of plan.reads.entries()) {
    const declaration: Declaration = read.reader === "parent's child guard" ? "parent" : "child";
    const phase = read.reader.includes("match") ? "match" : "activate";
    const id = evaluationId(plan, read);
    const known = started.get(id);
    const entry = known ?? { origin: index, result: evaluate(plan, declaration, phase, index) };

    started.set(id, entry);
    expectations.push({
      reader: read.reader,
      declaration,
      phase,
      evaluation: id,
      fresh: known === undefined,
      origin: entry.origin,
      result: entry.result,
    });
  }

  return expectations;
}

// =============================================================================================
// What the driver records, and its predicted form.

/** A declared key as a read map shows it: own or not, and what a lookup by name gives. */
export interface EntryView {
  readonly own: boolean;
  readonly value: Tag;
}

/** One map: its label, freezing, own keys (sorted) and every declared key's entry. */
export interface MapView {
  readonly map: string;
  readonly frozen: boolean;
  /** Every own key, enumerable or not, symbols included, sorted. */
  readonly ownKeys: readonly string[];
  /** The keys `Object.keys` gives, sorted: no order between keys is promised. */
  readonly keys: readonly string[];
  readonly entries: Readonly<Record<string, EntryView>>;
}

/** A failure as a read sees it: its label and class; a path error's facts and cause. */
export interface FailureView {
  readonly failure: string;
  readonly class: string;
  readonly source?: unknown;
  readonly key?: unknown;
  readonly reason?: unknown;
  readonly cause?: string;
}

/**
 * One read's outcome: an authored callback's search map, the generated matching guard's result,
 * a refusal (the authored matching callback isn't called), or the failure it threw. A search
 * value that isn't an object is recorded by its kind, so a law rejects it rather than the driver
 * failing while it reads it.
 */
export type ReadView =
  | { readonly search: MapView }
  | { readonly notMap: string }
  | { readonly guard: string }
  | { readonly refused: true }
  | { readonly threw: FailureView };

/** One read's codec calls in order: `key=raw`, the child's path codec as `$id=raw`. */
export type CallsView = readonly string[];

// =============================================================================================
// The predicted trace.

/**
 * The calls one read must log. A read that reuses a parse logs none. A fresh parse of the child
 * logs its path value first, then each key's calls; the order between keys isn't promised, so
 * keys are compared one by one. When a thenable stops the parse, the keys parsed before it are
 * whichever the parse reached first: each other key logged all its calls or none, and the key
 * that returned the thenable logged its calls up to it, the thenable's call last of all.
 */
export interface CallRule {
  readonly path: readonly string[];
  readonly keys: Readonly<Record<string, KeyReading>>;
  readonly stopped: boolean;
}

export interface ExpectedRead {
  readonly view: ReadView;
  readonly calls: CallRule;
  readonly fresh: boolean;
  readonly evaluation: string;
}

/** A map view for a successful parse: present keys own and valued, absent ones neither. */
function expectedMap(
  plan: History,
  declaration: Declaration,
  keys: Readonly<Record<string, KeyReading>>,
  label: string,
): MapView {
  const entries: Record<string, EntryView> = {};
  const ownKeys: string[] = [];

  for (const key of declaredKeys(plan, declaration)) {
    const reading = keys[key.name]!;

    entries[key.name] = {
      own: reading.present,
      value: reading.present ? reading.value : "undefined",
    };

    if (reading.present) {
      ownKeys.push(key.name);
    }
  }

  // Every present key is an ordinary own property, so it is also enumerable.
  return { map: label, frozen: true, ownKeys: ownKeys.sort(), keys: [...ownKeys], entries };
}

/**
 * Every read's predicted outcome and calls. Maps and failures are labelled in the order a read
 * first shows them, as the driver labels them; the generated matching guard shows only its
 * result, and an authored matching callback isn't called when the path is refused (SPEC §8).
 * A path error carries source, key, reason and the path codec's own throw as its cause (§7).
 */
export function expectTrace(plan: History): ExpectedRead[] {
  const labels = new Map<string, string>();
  let maps = 0;
  let failures = 0;
  const labelOf = (evaluation: string, kind: "map" | "failure"): string => {
    let label = labels.get(evaluation);

    if (label === undefined) {
      if (kind === "map") {
        maps += 1;
        label = `map#${maps}`;
      } else {
        failures += 1;
        label = `failure#${failures}`;
      }

      labels.set(evaluation, label);
    }

    return label;
  };

  return expectReads(plan).map((read): ExpectedRead => {
    const result = read.result;
    const path = read.declaration === "child" ? [`$id=${plan.path}`] : [];
    const keys = "keys" in result ? result.keys : {};
    const calls: CallRule = read.fresh
      ? { path, keys, stopped: result.kind === "thenable" && Object.keys(keys).length > 0 }
      : { path: [], keys: {}, stopped: false };
    const base = { calls, fresh: read.fresh, evaluation: read.evaluation };

    switch (result.kind) {
      case "path refused":
        return {
          ...base,
          view: read.reader === "match guard" ? { guard: "false" } : { refused: true },
        };
      case "path error": {
        const cause =
          behaviourOf(plan.path) === "throws undefined"
            ? "undefined"
            : `thrown ${read.origin}:$id:0`;

        return {
          ...base,
          view: {
            threw: {
              failure: labelOf(read.evaluation, "failure"),
              class: "Error subclass",
              source: "path",
              key: "id",
              reason: "invalid",
              cause,
            },
          },
        };
      }
      case "thenable":
        return {
          ...base,
          view: { threw: { failure: labelOf(read.evaluation, "failure"), class: "TypeError" } },
        };
      case "map":
        break;
    }

    // A map: the generated matching guard shows only its result.
    if (read.reader === "match guard") {
      return { ...base, view: { guard: "true" } };
    }

    return {
      ...base,
      view: {
        search: expectedMap(plan, read.declaration, result.keys, labelOf(read.evaluation, "map")),
      },
    };
  });
}

/** Two call lists are the same calls: same length, same text at each place, empty text included. */
function sameCalls(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((call, index) => call === b[index]);
}

/**
 * Whether a read's logged calls follow its rule; the reason when they don't. Calls compare as
 * exact lists, so a call with empty text is never mistaken for no call. When a thenable stopped
 * the parse, the call that returned it is the read's last: no codec runs after it, though the
 * keys parsed before it may come in either order.
 */
export function callsDiffer(observed: readonly string[], rule: CallRule): string | undefined {
  if (!sameCalls(observed.slice(0, rule.path.length), rule.path)) {
    return `the path value wasn't parsed first: ${JSON.stringify(observed)}`;
  }

  const rest = observed.slice(rule.path.length);
  const byKey = new Map<string, string[]>();

  for (const call of rest) {
    const at = call.indexOf("=");
    const key = call.slice(0, at);

    if (at < 0 || !Object.hasOwn(rule.keys, key)) {
      return `a call for an unexpected key: ${call}`;
    }

    byKey.set(key, [...(byKey.get(key) ?? []), call.slice(at + 1)]);
  }

  let stopper: string | undefined;
  let stops = 0;

  for (const [key, reading] of Object.entries(rule.keys)) {
    const logged = byKey.get(key) ?? [];
    const full = sameCalls(logged, reading.calls);

    if (!rule.stopped && !full) {
      return `key ${key} was parsed with ${JSON.stringify(logged)}, not ${JSON.stringify(reading.calls)}`;
    }

    if (rule.stopped && logged.length > 0 && !full) {
      return `key ${key} was parsed partly: ${JSON.stringify(logged)} of ${JSON.stringify(reading.calls)}`;
    }

    if (rule.stopped && logged.length > 0 && reading.thenable) {
      stops += 1;
      stopper = key;
    }
  }

  if (rule.stopped && stops !== 1) {
    return `${stops} keys returned the thenable that stopped the parse`;
  }

  if (rule.stopped && stopper !== undefined) {
    const calls = rule.keys[stopper]!.calls;
    const terminal = `${stopper}=${calls[calls.length - 1]!}`;

    if (rest[rest.length - 1] !== terminal) {
      return `a codec ran after ${terminal} returned the thenable that stopped the parse: ${JSON.stringify(rest)}`;
    }
  }

  return undefined;
}

// =============================================================================================
// The driver.

const serializer = new DefaultUrlSerializer();

/** A raw value that isn't a string, made fresh for each history. */
function nonStringValue(kind: NonString): unknown {
  switch (kind) {
    case "number":
      return 7;
    case "null":
      return null;
    case "object":
      return { raw: "object" };
    case "undefined":
      return undefined;
    case "boolean":
      return true;
  }
}

/** Each undeclared key's value: `n1` for a name's first occurrence, `n2` for its second. */
function noiseValues(plan: History): (readonly [string, string])[] {
  const counts = new Map<string, number>();

  return plan.noise.map((name) => {
    const count = (counts.get(name) ?? 0) + 1;

    counts.set(name, count);

    return [name, `n${count}`] as const;
  });
}

/** The URL's query pairs in the drawn order; each key's own values keep their order. */
function queryPairs(plan: History): (readonly [string, string])[] {
  const lists: (readonly [string, string])[][] = [];

  for (const key of plan.keys) {
    const pairs: (readonly [string, string])[] = [];

    for (const raw of key.raws) {
      if ("text" in raw) {
        pairs.push([key.name, raw.text]);
      }
    }

    lists.push(pairs);
  }

  for (const [name, raw] of noiseValues(plan)) {
    lists.push([[name, raw]]);
  }

  if (plan.order === "reversed") {
    lists.reverse();
  }

  if (plan.order !== "interleaved") {
    return lists.flat();
  }

  const pairs: (readonly [string, string])[] = [];

  for (let index = 0; lists.some((list) => index < list.length); index += 1) {
    for (const list of lists) {
      const pair = list[index];

      if (pair !== undefined) {
        pairs.push(pair);
      }
    }
  }

  return pairs;
}

/**
 * The query map for one snapshot, fresh each call: Angular's parser over the URL, or Angular's
 * `convertToParamMap` over the raw values, the only way a raw that isn't a string reaches a read.
 */
function queryOf(plan: History): { readonly map: ParamMap; readonly path: string } {
  const path = encodeURIComponent(plan.path);

  if (plan.query === "url") {
    const query = queryPairs(plan)
      .map(([name, raw]) => `${encodeURIComponent(name)}=${encodeURIComponent(raw)}`)
      .join("&");
    const tree = serializer.parse(`/s/${path}${query === "" ? "" : `?${query}`}`);

    return { map: tree.queryParamMap, path };
  }

  const params: Record<string, unknown[]> = {};

  for (const key of plan.keys) {
    if (key.raws.length > 0) {
      params[key.name] = key.raws.map((raw) =>
        "text" in raw ? raw.text : nonStringValue(raw.nonString),
      );
    }
  }

  for (const [name, raw] of noiseValues(plan)) {
    // Own values only: a name like `toLocaleString` must not find Object.prototype's.
    params[name] = [...(Object.hasOwn(params, name) ? params[name]! : []), raw];
  }

  return { map: convertToParamMap(params), path };
}

/** Tags a value read from a map: primitives spelled out (negative zero apart), objects by label. */
export function tagOf(value: unknown, labels: Labels): Tag {
  if (Array.isArray(value)) {
    return { list: value.map((entry) => tagOf(entry, labels)), frozen: Object.isFrozen(value) };
  }

  if (value === undefined) {
    return "undefined";
  }

  if (value === null) {
    return "null";
  }

  if (typeof value === "number") {
    return Object.is(value, -0) ? "number:-0" : `number:${value}`;
  }

  if (typeof value === "string") {
    return `string:${JSON.stringify(value)}`;
  }

  if (typeof value === "boolean") {
    return `boolean:${value}`;
  }

  if (typeof value === "object") {
    return { ref: labels.of(value), frozen: Object.isFrozen(value) };
  }

  // A function or a symbol never belongs in a read map; its kind is enough to fail a check.
  return typeof value;
}

/**
 * Builds the chain, runs the schedule and records each read. The codecs are the plan's: a
 * scripted one returns or throws what its raw text names, and a built-in is the package's own,
 * wrapped only to log its calls. Readers run one at a time, so every call a codec logs belongs
 * to the read running it, and a returned object is named for that read, key and call.
 */
export async function drive(plan: History, observe: Observe, subject: Subject): Promise<void> {
  const labels = new Labels();
  const calls: string[][] = plan.reads.map(() => []);
  const strays: { subscribed: boolean }[] = [];
  let current = 0;

  const scripted = (key: string): ParamCodec<unknown> => {
    let count = 0;
    let read = -1;

    return {
      parse: subject.fixture((raw: string) => {
        if (read !== current) {
          read = current;
          count = 0;
        }

        calls[current]!.push(`${key}=${raw}`);

        const label = `${current}:${key}:${count}`;

        count += 1;

        return scriptedValue(behaviourOf(raw), label, labels, strays, subject);
      }),
      stringify: subject.fixture(String),
    };
  };
  const logged = (key: string, codec: ParamCodec<unknown>): ParamCodec<unknown> => ({
    parse: subject.fixture((raw: string) => {
      calls[current]!.push(`${key}=${raw}`);

      try {
        return codec.parse(raw);
      } catch (error) {
        // A built-in's refusal is the product input the example scripts.
        throw subject.scripted(error);
      }
    }),
    stringify: subject.fixture((value: unknown) => codec.stringify(value)),
  });
  const builtins = {
    number: numberParam,
    boolean: booleanParam,
    string: stringParam,
    enum: subject.call(() => enumParam(enumMembers)),
  } satisfies Record<Exclude<CodecKind, "scripted">, ParamCodec<unknown>>;

  const codecOf = (key: KeyPlan): ParamCodec<unknown> => {
    const base =
      key.codec === "scripted" ? scripted(key.name) : logged(key.name, builtins[key.codec]);
    let codec: ParamCodec<unknown> = base;

    if (key.shape === "fallback") {
      const fallback = fallbackValue(key);

      if (typeof fallback === "object" && fallback !== null) {
        labels.name(fallback, `fallback:${key.name}`);
      }

      codec = subject.call(() => withFallback(base as never, fallback as never));
    } else if (key.shape === "array") {
      codec = subject.call(() => arrayParam(base as never));
    }

    return subject.call(() => mark(codec, key));
  };

  const search = (owner: KeyPlan["owner"]) => {
    const codecs: Record<string, ParamCodec<unknown>> = {};

    for (const key of plan.keys) {
      if (key.owner === owner) {
        codecs[key.name] = codecOf(key);
      }
    }

    return codecs;
  };

  const pathCodec = scripted("$id");
  const parent = subject.call(() =>
    defineDestination("s", { search: search("parent") } as never, { id: "s" }),
  );
  const child = subject.call(() =>
    defineDestination(
      "$id",
      { parent, params: { id: pathCodec }, search: search("child") } as never,
      { id: "s/$id" },
    ),
  );

  // Each authored callback records the search map it was given and lets the navigation go on.
  const seen: { inputs?: { readonly search: unknown } } = {};
  const authored = subject.fixture((inputs: { readonly search: unknown }) => {
    seen.inputs = inputs;

    return true;
  });
  const parentCopy = subject.call(() =>
    routeOf(defineRoute, parent as never).canActivateChild([authored as never]),
  );
  const childCopy = subject.call(() => {
    if (!plan.extension) {
      return routeOf(defineRoute, child as never, parentCopy as never);
    }

    const factory = createRouteFactory({
      steps: [{ name: "extra", arity: { min: 1, max: 1 }, serverOnly: false }],
      input: subject.fixture(() => ({ member: true })),
      handle: () => ({}),
    } as never);

    return (
      routeOf(factory as never, child as never, parentCopy as never) as never as {
        extra(value: string): unknown;
      }
    ).extra("contributed");
  });
  const stage = subject.call(() =>
    (childCopy as never as ReturnType<typeof defineRoute>)
      .canMatch([authored, authored] as never)
      .canActivate([authored, authored] as never)
      .resolve({ read: authored } as never)
      .title(authored as never),
  );
  const childAdapters = subject.call(() => callbacks(stage as never));
  const parentAdapters = subject.call(() => callbacks(parentCopy as never));

  // Two snapshot sets from the same URL: snapshot 1 is equal in every value, a new object.
  const snapshotSets = [0, 1].map(() => {
    const { map, path } = queryOf(plan);
    const base = { queryParamMap: map, data: {}, title: undefined };
    const root = { ...base, routeConfig: null, url: [], pathFromRoot: [] as unknown[] };
    const parentRecord = {
      ...base,
      routeConfig: record(parent as never),
      url: serializer.parse("/s").root.children["primary"]!.segments,
      pathFromRoot: [] as unknown[],
    };
    const wrapper = { ...base, routeConfig: {}, url: [], pathFromRoot: [] as unknown[] };
    const childRecord = {
      ...base,
      routeConfig: record(child as never, parent as never),
      url: serializer.parse(`/${path}`).root.children["primary"]!.segments,
      pathFromRoot: [] as unknown[],
    };
    const chain = plan.wrapper
      ? [root, parentRecord, wrapper, childRecord]
      : [root, parentRecord, childRecord];

    for (const [index, snapshot] of chain.entries()) {
      snapshot.pathFromRoot = chain.slice(0, index + 1);
    }

    const matching =
      plan.phaseObject === "shared" ? childRecord : { ...childRecord, pathFromRoot: [] };

    return { matching, activation: childRecord };
  });
  // Angular's router state, as the resolver and title adapters' remembered-key gate reads it:
  // no generated record at its root, so the gate lets every read through.
  const state = { root: { routeConfig: null, children: [] } };

  const reads: ReadView[] = [];

  for (const [index, read] of plan.reads.entries()) {
    current = index;
    seen.inputs = undefined;

    const set = snapshotSets[read.snapshot]!;
    const outcome = subject.attempt(() =>
      runReader(read.reader, set, childAdapters, parentAdapters, state, child),
    );

    // The seeded view hands back the handle's search map itself; no authored callback runs.
    if (read.reader === "seeded view" && !("threw" in outcome)) {
      seen.inputs = { search: outcome.value };
    }

    if ("threw" in outcome) {
      reads.push({ threw: failureView(outcome.threw, labels) });
    } else if (read.reader === "match guard") {
      reads.push({ guard: String(outcome.value) });
    } else {
      // Read through a widened view: the callback set it during the attempt above.
      const given = seen.inputs as { readonly search: unknown } | undefined;

      const search = given?.search;

      if (given === undefined) {
        reads.push({ refused: true });
      } else if (typeof search === "object" && search !== null) {
        reads.push({ search: mapView(search, plan, read, labels) });
      } else {
        reads.push({ notMap: search === null ? "null" : typeof search });
      }
    }
  }

  // A thenable's handler is attached in a later job: let it run before counting strays. This
  // counts subscription only, a rejection handler handed to `then`; whether a rejection is then
  // handled for good is a process-level fact, checked by root.test.mjs in isolated processes.
  await new Promise((resolve) => setTimeout(resolve, 0));

  for (const [index, view] of reads.entries()) {
    observe(`read ${index}`, view);
    observe(`calls ${index}`, calls[index]);
  }

  observe("unsubscribed thenables", strays.filter((stray) => !stray.subscribed).length);
}

/** A generated adapter as the driver calls it, with Angular's arguments. */
type Adapter = (...args: unknown[]) => unknown;

function runReader(
  reader: Reader,
  set: { readonly matching: object; readonly activation: object },
  child: ReturnType<typeof callbacks>,
  parent: ReturnType<typeof callbacks>,
  state: object,
  destination: unknown,
): unknown {
  const matching = set.matching as { readonly routeConfig: unknown; readonly url: unknown };
  const activation = set.activation;
  const match = (index: number) =>
    (child.canMatch![index] as Adapter)(matching.routeConfig, matching.url, matching);

  switch (reader) {
    case "match guard":
      return match(0);
    case "match callback":
      return match(1);
    case "second match callback":
      return match(2);
    case "activate guard":
      return (child.canActivate![0] as Adapter)(activation, state);
    case "second activate guard":
      return (child.canActivate![1] as Adapter)(activation, state);
    case "resolver":
      return (child.resolve!["read"] as Adapter)(activation, state);
    case "title":
      return (child.title as Adapter)(activation, state);
    case "seeded view":
      return seededView(destination as never, activation as never).search();
    case "parent's child guard":
      return (parent.canActivateChild![0] as Adapter)(activation, state);
  }
}

function fallbackValue(key: KeyPlan): unknown {
  switch (key.fallback) {
    case "object":
      return { fallback: key.name };
    case "undefined":
      return undefined;
    case "null":
      return null;
    case "negative zero":
      return -0;
  }
}

function mark(codec: ParamCodec<unknown>, key: KeyPlan): ParamCodec<unknown> {
  // One id per key name: two keys of a chain never share one (SPEC §7).
  const id = `read.${key.name.replace(/[^A-Za-z0-9]/g, "_")}`;

  switch (key.marks) {
    case "none":
      return codec;
    case "retained":
      return retained(codec as never);
    case "remembered":
      return remembered(codec as never, id);
    case "retained around remembered":
      return retained(remembered(codec as never, id) as never);
    case "remembered around retained":
      return remembered(retained(codec as never) as never, id);
  }
}

/** What a scripted codec returns or throws for one call; thenables are tracked as strays. */
function scriptedValue(
  behaviour: Behaviour,
  label: string,
  labels: Labels,
  strays: { subscribed: boolean }[],
  subject: Subject,
): unknown {
  switch (behaviour) {
    case "object": {
      const value = { label };

      labels.name(value, label);

      return value;
    }
    case "object with a plain then": {
      const value = { label, then: 1 };

      labels.name(value, label);

      return value;
    }
    case "undefined":
      return undefined;
    case "null":
      return null;
    case "negative zero":
      return -0;
    case "throws an error": {
      const error = new Error(`refused ${label}`);

      labels.name(error, `thrown ${label}`);

      throw subject.scripted(error);
    }
    case "throws undefined":
      throw subject.scripted(undefined);
    case "promise": {
      // A native promise that never settles; an own `then` shows when a handler is attached,
      // which is how `catch` subscribes.
      const stray = { subscribed: false };
      const promise = new Promise<never>(() => undefined);

      strays.push(stray);
      void Object.defineProperty(promise, "then", {
        value(this: Promise<never>, ...args: Parameters<Promise<never>["then"]>) {
          stray.subscribed ||= typeof args[1] === "function";

          return Promise.prototype.then.apply(this, args as never);
        },
      });

      return promise;
    }
    case "callable thenable":
    case "object thenable": {
      const stray = { subscribed: false };
      const then = (_resolve: unknown, reject: unknown) => {
        stray.subscribed ||= typeof reject === "function";
      };

      strays.push(stray);

      return behaviour === "callable thenable"
        ? Object.assign(() => undefined, { then })
        : { then };
    }
  }
}

function mapView(search: unknown, plan: History, read: ReadPlan, labels: Labels): MapView {
  const map = search as Record<string, unknown>;
  const declaration = read.reader === "parent's child guard" ? "parent" : "child";
  const entries: Record<string, EntryView> = {};

  for (const key of declaredKeys(plan, declaration)) {
    entries[key.name] = { own: Object.hasOwn(map, key.name), value: tagOf(map[key.name], labels) };
  }

  return {
    map: labels.of(search, "map"),
    frozen: Object.isFrozen(search),
    ownKeys: Reflect.ownKeys(map)
      .map((key) => (typeof key === "symbol" ? `symbol ${key.description}` : key))
      .sort(),
    keys: Object.keys(map).sort(),
    entries,
  };
}

function failureView(thrown: unknown, labels: Labels): FailureView {
  const fields =
    thrown !== null && typeof thrown === "object" ? (thrown as Record<string, unknown>) : {};
  const view: FailureView = { failure: labels.of(thrown, "failure"), class: errorClass(thrown) };

  if (!("source" in fields)) {
    return view;
  }

  return {
    ...view,
    source: fields["source"],
    key: fields["key"],
    reason: fields["reason"],
    cause: tagLabel((thrown as Error).cause, labels),
  };
}

function tagLabel(value: unknown, labels: Labels): string {
  const known = labels.known(value);

  if (known !== undefined) {
    return known;
  }

  return value === undefined ? "undefined" : labels.of(value, "cause");
}

// =============================================================================================
// Building constructed histories, and what the checks compare.

/** A key with the given traits; the rest are the plainest: a child's scripted plain key. */
export function keyOf(name: (typeof keyNames)[number], traits: Partial<KeyPlan>): KeyPlan {
  return {
    name,
    owner: "child",
    codec: "scripted",
    shape: "plain",
    fallback: "object",
    marks: "none",
    raws: [],
    ...traits,
  };
}

export function texts(...values: string[]): RawDraw[] {
  return values.map((text) => ({ text }));
}

/**
 * A constructed history: the given keys and reads on a generated base, which keeps its query
 * form, URL order, undeclared keys, native record and extension, and its keys whose names are
 * free, up to four keys. A base key a URL can't carry is dropped when the history needs a URL;
 * `neighbour` drops others a state can't share a history with.
 */
export function construct(
  base: History,
  keys: readonly KeyPlan[],
  reads: readonly ReadPlan[],
  overrides: Partial<History> = {},
  neighbour: (key: KeyPlan) => boolean = () => true,
): History {
  const needsMap = keys.some((key) => key.raws.some((raw) => !("text" in raw)));
  const query = overrides.query ?? (needsMap ? "map" : base.query);
  const taken = new Set(keys.map((key) => key.name));
  const neighbours = base.keys.filter(
    (key) =>
      !taken.has(key.name) &&
      neighbour(key) &&
      (query === "map" || key.raws.every((raw) => "text" in raw)),
  );

  return { ...base, ...overrides, query, keys: [...keys, ...neighbours].slice(0, 4), reads };
}

/** Each declared key a map-showing read predicts, with its reading. */
export function shownKeys(
  plan: History,
): { readonly read: ReadExpectation; readonly key: KeyPlan; readonly reading: KeyReading }[] {
  const shown: { read: ReadExpectation; key: KeyPlan; reading: KeyReading }[] = [];

  for (const read of expectReads(plan)) {
    if (read.reader === "match guard" || read.result.kind !== "map") {
      continue;
    }

    for (const key of declaredKeys(plan, read.declaration)) {
      shown.push({ read, key, reading: read.result.keys[key.name]! });
    }
  }

  return shown;
}

/** A tag without freezing flags: the value a key reads, for the presence and value law. */
export function valueOnly(tag: Tag): unknown {
  if (typeof tag === "string") {
    return tag;
  }

  if ("list" in tag) {
    return { list: tag.list.map(valueOnly) };
  }

  return { ref: tag.ref };
}

/** The observation at a checkpoint, or undefined. */
export function observed(trace: ReadonlyArray<Observation>, checkpoint: string): unknown {
  return trace.find((observation) => observation.checkpoint === checkpoint)?.value;
}
