// Shared grammar, model and driver for retention selection, serialization and results.
// The merge oracle also uses the codec fixtures. Importing this module registers no tests.
//
// The model reads only the plan: the declarations it names, the current URL's raw values and
// owners it plans, and the caller's record. It never calls a router function, Angular's URL
// parser or encoder, or production's owner lookup, codecs, merge or composition.
import { DefaultUrlSerializer, PRIMARY_OUTLET, UrlTree } from "@angular/router";
import type { Observation } from "@tanstack/oracles";
import fc from "fast-check";
import {
  arrayParam,
  defineDestination,
  defineRoute,
  retained,
  withFallback,
  type ParamCodec,
} from "../_core/src/index.js";
import { createDestinationHandle } from "../_generated/src/index.js";
import { spell } from "./create-url-oracle.js";

const serializer = new DefaultUrlSerializer();

// ---------------------------------------------------------------- codecs
// Four application codecs whose every answer the model knows. SPEC §4: a parse throw is an
// invalid value, a thenable is a programming error, and stringify's own throw, nonstring output
// and ill-formed text are createUrl's errors.

export const kinds = ["text", "number", "falsy", "hazard"] as const;
export type Kind = (typeof kinds)[number];

// Raw text ↔ value for the falsy codec: every value a check for truthiness would lose.
const falsyValues: ReadonlyArray<readonly [string, unknown]> = [
  ["", ""],
  ["zero", 0],
  ["no", false],
  ["nil", null],
  ["u", undefined],
];

/** What `raw` parses to under `kind`. */
export function parsed(
  kind: Kind,
  raw: string,
): { value: unknown } | { invalid: true } | { thenable: true } {
  switch (kind) {
    case "text":
      return { value: raw };
    case "number":
      return /^(?:0x[0-9a-f]+|[0-9]+)$/i.test(raw) ? { value: Number(raw) } : { invalid: true };
    case "falsy": {
      const entry = falsyValues.find(([text]) => text === raw);

      return entry ? { value: entry[1] } : { invalid: true };
    }
    case "hazard":
      return raw === "boom"
        ? { invalid: true }
        : raw === "later"
          ? { thenable: true }
          : { value: raw };
  }
}

/** What stringify gives `value` under `kind`: its text, its own throw, or a nonstring. */
export function stringified(
  kind: Kind,
  value: unknown,
): { text: string } | { throws: true } | { nonstring: number } {
  switch (kind) {
    case "text":
      return { text: value as string };
    case "number":
      return { text: String(value) };
    case "falsy":
      return { text: falsyValues.find(([, v]) => Object.is(v, value))![0] };
    case "hazard":
      return value === "explode"
        ? { throws: true }
        : value === "count"
          ? { nonstring: 42 }
          : value === "lone"
            ? { text: "\uD800" }
            : { text: value as string };
  }
}

/** The one value a hazard stringifier throws: a caller catches this very object. */
export const thrown = { reason: "stringify failed" };

/** A stringifier call: its codec and the value it was given. */
export type Stringified = [codec: string, kind: Kind, value: unknown];

export function codecOf(source: string, kind: Kind, log: Stringified[]): ParamCodec<unknown> {
  return {
    parse(raw) {
      const result = parsed(kind, raw);

      if ("invalid" in result) {
        throw new Error(`not a ${kind} value`);
      }

      if ("thenable" in result) {
        // An async parse: it rejects, so a stray result nobody observes surfaces as an
        // unhandled rejection.
        return Promise.reject(new Error("a later value"));
      }

      return result.value;
    },
    stringify(value) {
      log.push([source, kind, value]);

      const result = stringified(kind, value);

      if ("throws" in result) {
        throw thrown;
      }

      return ("nonstring" in result ? result.nonstring : result.text) as string;
    },
  };
}

// ---------------------------------------------------------------- declarations
// O owns the generated keys and has a child C with its own retained `tab`, and a grandchild G
// with a param. U, with child UC, owns a retained key named like O's first: a different key. X
// declares no search. P opens the `panel` outlet below O.

export type Name = "O" | "C" | "G" | "U" | "UC" | "X" | "P";

export const handles: readonly Name[] = ["O", "C", "G", "U", "UC", "X"];
export const records = ["O", "C", "G", "U", "UC", "X", "unknown"] as const;
export type Record_ = (typeof records)[number];

const parentOf: Readonly<Partial<Record<Name, Name>>> = { C: "O", G: "C", UC: "U", P: "O" };

/** The declaration ancestry of `name`, nearest first. */
export function ancestry(name: Name): Name[] {
  const chain: Name[] = [];

  for (let at: Name | undefined = name; at; at = parentOf[at]) {
    chain.push(at);
  }

  return chain;
}

const fragmentsOf: Readonly<Partial<Record<Name, readonly string[]>>> = {
  O: ["f"],
  G: ["f", "top"],
  X: ["f"],
};

export function fragments(name: Name): readonly string[] {
  return fragmentsOf[name] ?? [];
}

/** The decoded primary path of a declaration with its `id`. */
export function pathOf(name: Exclude<Name, "P">, id: string): string[] {
  return {
    O: ["o"],
    C: ["o", "c"],
    G: ["o", "c", "g", id],
    U: ["u"],
    UC: ["u", "k"],
    X: ["x"],
  }[name];
}

// Key names: integer-like ones Angular reorders, ones that need encoding, an Object member.
export const names = ["workspace", "page", "10", "9", "a b", "é", "constructor", "tags"];
// Every query key a URL here may hold: the generated names, C's `tab` and a key nobody declares.
export const slots = [...names, "tab", "zz"];

export const wraps = ["scalar", "fallback", "array", "plain"] as const;
export type Wrap = (typeof wraps)[number];

export interface Key {
  readonly name: string;
  readonly wrap: Wrap;
  readonly kind: Kind;
  /** The declaration that declares it. */
  readonly owner: "O" | "C" | "U";
}

const fallbacks: Readonly<Record<Kind, unknown>> = {
  text: "fb",
  number: 1,
  falsy: 0,
  hazard: "fb",
};

function codecFor(key: Key, log: Stringified[]): ParamCodec<unknown> {
  const codec = codecOf(`${key.owner}.search.${key.name}`, key.kind, log);

  switch (key.wrap) {
    case "scalar":
      return retained(codec);
    case "fallback":
      return retained(withFallback(codec as never, fallbacks[key.kind] as never));
    case "array":
      return retained(arrayParam(codec as never) as never);
    case "plain":
      return codec;
  }
}

/** The search keys `name` has: its own and its ancestors'. A branch takes params only. */
export function searchOf(plan: Plan, name: Name): Key[] {
  switch (name) {
    case "O":
      return [...plan.keys];
    case "C":
    case "G":
      return [...plan.keys, plan.tab];
    case "U":
    case "UC":
      return [plan.same];
    case "X":
    case "P":
      return [];
  }
}

let built = 0;

/** Genuine destinations for the plan, their codecs writing to `log`. */
function declare(plan: Plan, log: Stringified[]): Record<Name, object> {
  const search = (keys: readonly Key[]) =>
    Object.fromEntries(keys.map((key) => [key.name, codecFor(key, log)]));
  const suffix = `retention-${(built += 1)}`;
  const O = defineDestination(
    "o",
    { search: search(plan.keys), fragments: ["f"] } as never,
    `O-${suffix}`,
  );
  const C = defineDestination(
    "c",
    { parent: O, search: search([plan.tab]) } as never,
    `C-${suffix}`,
  );
  const G = defineDestination(
    "g/$id",
    {
      parent: C,
      params: { id: codecOf("G.params.id", "hazard", log) },
      fragments: ["f", "top"],
    } as never,
    `G-${suffix}`,
  );
  const U = defineDestination("u", { search: search([plan.same]) } as never, `U-${suffix}`);
  const UC = defineDestination("k", { parent: U } as never, `UC-${suffix}`);
  const X = defineDestination("x", { fragments: ["f"] } as never, `X-${suffix}`);
  const P = defineDestination(
    "item/$id",
    { parent: O, outlet: "panel", params: { id: codecOf("P.params.id", "hazard", log) } } as never,
    `P-${suffix}`,
  );

  return { O, C, G, U, UC, X, P };
}

// ---------------------------------------------------------------- grammar

export const rawPool = [
  "acme",
  "",
  "0x32",
  "007",
  "boom",
  "later",
  "explode",
  "count",
  "lone",
  "zero",
  "no",
  "nil",
  "u",
  "a b",
  "é",
  "%41",
  "b",
  "a",
];
// A thenable, a throwing stringifier, a nonstring and ill-formed text: one failure at a time.
const hazards = new Set(["later", "explode", "count", "lone"]);

export const ids = ["7", "a b", "é"];

export const singleOptions = [
  "replaceUrl",
  "state",
  "info",
  "skipLocationChange",
  "browserUrl",
  "onSameUrlNavigation",
  "scroll",
  "focusReset",
] as const;

/**
 * Options in insertion order. Both methods see unknown keys and present undefined values.
 * A link rejects every key outside the URL fields, even one Angular doesn't recognize.
 */
export const optionKinds = [
  "none",
  ...singleOptions,
  "replaceURL",
  "__proto__",
  "replaceUrl undefined",
  "state undefined and info",
  "state and replaceUrl",
  "replaceUrl and state",
  "state and info",
  "skipLocationChange and replaceUrl",
  "replaceUrl and skipLocationChange",
  "browserUrl, onSameUrlNavigation and replaceUrl",
] as const;
export type OptionKind = (typeof optionKinds)[number];

export const misuses = [
  "none",
  "unknown search key",
  "search not a record",
  "inherited search record",
  "close with values",
  "search undefined on a branch",
  "fragment undefined without fragments",
  "link with a behavior option",
  "caller stringify throws",
  "missing params",
  "close of a primary destination",
  "search undefined without search",
  "params undefined without params",
  "two arguments",
  "an array record",
  "close not true",
  "to a route",
  "unknown string selector",
  "undeclared empty fragment",
] as const;
export type Misuse = (typeof misuses)[number];

const callFields = {
  /** own, `..`, `to` O C G U UC X, `to` P, close P */
  target: fc.nat(9),
  navigate: fc.boolean(),
  /** omitted, undefined, a record, a record */
  search: fc.nat(3),
  /** Per slot: omitted, a value, undefined, a value. */
  entries: fc.array(fc.nat(3), { minLength: slots.length, maxLength: slots.length }),
  values: fc.array(fc.nat(5), { minLength: slots.length, maxLength: slots.length }),
  /** omitted, undefined, a declared name */
  fragment: fc.nat(2),
  getter: fc.boolean(),
  /** One of `optionKinds`. */
  options: fc.nat(optionKinds.length - 1),
  misuse: fc.oneof(
    { arbitrary: fc.constant(0), weight: 5 },
    { arbitrary: fc.nat(misuses.length - 1), weight: 1 },
  ),
  id: fc.nat(ids.length - 1),
};
const stateFields = {
  record: fc.nat(records.length - 1),
  raws: fc.array(fc.array(fc.nat(rawPool.length - 1), { maxLength: 3 }), {
    minLength: slots.length,
    maxLength: slots.length,
  }),
  fragment: fc.boolean(),
  id: fc.nat(ids.length - 1),
};
const keyFields = {
  name: fc.nat(names.length - 1),
  wrap: fc.nat(wraps.length - 1),
  kind: fc.nat(kinds.length - 1),
};

export const historyDraw = fc.record({
  keys: fc.array(fc.record(keyFields), { minLength: 1, maxLength: 4 }),
  handle: fc.nat(handles.length - 1),
  calls: fc.array(fc.record({ call: fc.record(callFields), state: fc.record(stateFields) }), {
    minLength: 1,
    maxLength: 4,
  }),
});

export type History = {
  keys: { name: number; wrap: number; kind: number }[];
  handle: number;
  calls: { call: CallDraw; state: StateDraw }[];
};
export type CallDraw = {
  target: number;
  navigate: boolean;
  search: number;
  entries: number[];
  values: number[];
  fragment: number;
  getter: boolean;
  options: number;
  misuse: number;
  id: number;
};
export type StateDraw = {
  record: number;
  raws: number[][];
  fragment: boolean;
  id: number;
};

// ---------------------------------------------------------------- plan

export interface State {
  readonly record: Record_;
  readonly id: string;
  /** Each slot's raw values, in URL order; a slot without values is absent. */
  readonly query: ReadonlyArray<readonly [string, readonly string[]]>;
  readonly fragment: string | null;
  /** The URL's text, spelled from the plan. */
  readonly url: string;
}

export type Target =
  | { kind: "own" }
  | { kind: "up" }
  | { kind: "to"; to: Name }
  | { kind: "close"; to: Name };

/** A caller's search entry: a value, or an own undefined. */
export type Entry = { value: unknown } | { undefined: true };

export interface Call {
  readonly method: "link" | "navigate";
  readonly target: Target;
  readonly params: "omitted" | "undefined" | { id: string };
  readonly search:
    | "omitted"
    | "undefined"
    | "not a record"
    | { entries: ReadonlyArray<readonly [string, Entry]>; inherited: boolean };
  /** The scalar entry the record holds as a getter. */
  readonly getter: string | null;
  /** A declared name, an own undefined, or null when the record has none. */
  readonly fragment: string | null | undefined;
  readonly options: OptionKind;
  readonly misuse: Misuse;
  readonly state: State;
}

export interface Plan {
  readonly keys: readonly Key[];
  readonly tab: Key;
  readonly same: Key;
  readonly handle: { readonly own: Name; readonly up: Name | null };
  readonly calls: readonly Call[];
}

export const callerPools: Readonly<Record<Kind, readonly unknown[]>> = {
  text: ["acme", "", "a b", "%41"],
  number: [0, 50, 7],
  falsy: ["", 0, false, null],
  hazard: ["safe", "", "x y"],
};

function callerValue(key: Key, n: number): unknown {
  const pool = callerPools[key.kind];
  const one = pool[n % pool.length];

  if (key.wrap !== "array") {
    return one;
  }

  return [[], [one], [pool[0], one]][n % 3];
}

function spellQuery(pairs: ReadonlyArray<readonly [string, string]>): string {
  return pairs.map(([key, value]) => `${spell(key)}=${spell(value)}`).join("&");
}

function spellUrl(
  path: readonly string[],
  pairs: ReadonlyArray<readonly [string, string]>,
  fragment: string | null,
): string {
  let url = `/${path.map(spell).join("/")}`;

  if (pairs.length > 0) {
    url += `?${spellQuery(pairs)}`;
  }

  return fragment === null ? url : `${url}#${spell(fragment)}`;
}

function resolveState(draw: StateDraw): State {
  const record = records[draw.record];
  const id = ids[draw.id];
  let hazard = false;
  const query: [string, string[]][] = [];

  draw.raws.forEach((indices, slot) => {
    const raws = indices.map((index) => {
      const raw = rawPool[index];

      // A thenable only as a key's one value, and one failure per URL: which of two comes first
      // is open, and a thenable after an invalid value of the same key may never be parsed.
      if (hazards.has(raw) && (hazard || (raw === "later" && indices.length > 1))) {
        return "acme";
      }

      hazard ||= hazards.has(raw);

      return raw;
    });

    if (raws.length > 0) {
      query.push([slots[slot], raws]);
    }
  });

  const fragment = draw.fragment ? "old" : null;
  const path = pathOf(record === "unknown" ? "O" : record, id);
  const pairs = query.flatMap(([key, raws]) => raws.map((raw): [string, string] => [key, raw]));

  return { record, id, query, fragment, url: spellUrl(path, pairs, fragment) };
}

const targetNames: readonly Name[] = ["O", "C", "G", "U", "UC", "X"];

/** The destination a target selects, or null for `..` without a parent. */
export function selected(plan: Plan, target: Target): Name | null {
  switch (target.kind) {
    case "own":
      return plan.handle.own;
    case "up":
      return plan.handle.up;
    case "to":
    case "close":
      return target.to;
  }
}

function resolveCall(plan: Omit<Plan, "calls">, draw: CallDraw, stateDraw: StateDraw): Call {
  const misuse = misuses[draw.misuse];
  let method: Call["method"] = draw.navigate ? "navigate" : "link";
  let target: Target =
    draw.target === 0
      ? { kind: "own" }
      : draw.target === 1
        ? { kind: "up" }
        : draw.target === 8
          ? { kind: "to", to: "P" }
          : draw.target === 9
            ? { kind: "close", to: "P" }
            : { kind: "to", to: targetNames[draw.target - 2] };

  switch (misuse) {
    case "close with values":
      target = { kind: "close", to: "P" };
      break;
    case "search undefined on a branch":
      target = { kind: "to", to: "P" };
      break;
    case "undeclared empty fragment":
      target = { kind: "to", to: "O" };
      break;
    case "fragment undefined without fragments":
      target = { kind: "to", to: "U" };
      break;
    case "caller stringify throws":
    case "missing params":
      target = { kind: "to", to: "G" };
      break;
    case "close of a primary destination":
      target = { kind: "close", to: "O" };
      break;
    case "search undefined without search":
      target = { kind: "to", to: "X" };
      break;
    case "params undefined without params":
      target = { kind: "to", to: "O" };
      break;
    // `close: false` on a branch without params: only the close check refuses it.
    case "close not true":
      target = { kind: "to", to: "P" };
      break;
    case "link with a behavior option":
      method = "link";
      break;
    default:
      break;
  }

  const name = selected({ ...plan, calls: [] }, target);
  const close = target.kind === "close";
  const keys = name === null || close ? [] : searchOf({ ...plan, calls: [] }, name);
  let params: Call["params"] =
    !close && (name === "G" || name === "P") ? { id: ids[draw.id] } : "omitted";
  let search: Call["search"] = "omitted";
  let getter: string | null = null;
  let fragment: Call["fragment"] = null;

  if (keys.length > 0 && draw.search === 1) {
    search = "undefined";
  } else if (keys.length > 0 && draw.search >= 2) {
    const entries: [string, Entry][] = [];

    for (const key of keys) {
      const slot = slots.indexOf(key.name);
      const choice = draw.entries[slot];

      if (choice === 1 || choice === 3) {
        entries.push([key.name, { value: callerValue(key, draw.values[slot]) }]);
      } else if (choice === 2) {
        entries.push([key.name, { undefined: true }]);
      }
    }

    search = { entries, inherited: false };
    getter = draw.getter
      ? (entries.find(
          ([key, entry]) => "value" in entry && keys.find((k) => k.name === key)!.wrap !== "array",
        )?.[0] ?? null)
      : null;
  }

  if (name !== null && !close && fragments(name).length > 0) {
    fragment = [null, undefined, fragments(name)[0]][draw.fragment];
  }

  switch (misuse) {
    case "unknown search key":
      search = {
        entries: [...(typeof search === "object" ? search.entries : []), ["zz", { value: "x" }]],
        inherited: false,
      };
      getter = null;
      break;
    case "search not a record":
      search = "not a record";
      getter = null;
      break;
    case "inherited search record":
      search = { entries: typeof search === "object" ? search.entries : [], inherited: true };
      getter = null;
      break;
    case "close with values":
    case "fragment undefined without fragments":
      fragment = undefined;
      break;
    case "search undefined on a branch":
    case "search undefined without search":
      search = "undefined";
      break;
    case "caller stringify throws":
      params = { id: "explode" };
      break;
    case "undeclared empty fragment":
      fragment = "";
      break;
    case "missing params":
      params = "omitted";
      break;
    case "params undefined without params":
      params = "undefined";
      break;
    // A bare record, so only the `to` check refuses it: a route takes no values here, and a
    // parent selector, which an unknown string mustn't become, takes none either.
    case "close not true":
    case "to a route":
    case "unknown string selector":
      params = "omitted";
      search = "omitted";
      getter = null;
      fragment = null;
      break;
    default:
      break;
  }

  const options = optionsFor(misuse, method, optionKinds[draw.options]);
  const call: Call = {
    method,
    target,
    params,
    search,
    getter,
    fragment,
    options,
    misuse,
    state: resolveState(stateDraw),
  };

  // A thenable that nothing needs to parse may or may not be parsed: keep it off such keys.
  return { ...call, state: withoutIdleThenable({ ...plan, calls: [] }, call) };
}

/** Refused links need at least one option. Other links and malformed calls pass none. */
function optionsFor(misuse: Misuse, method: Call["method"], drawn: OptionKind): OptionKind {
  if (misuse === "link with a behavior option") {
    if (drawn === "none") {
      return "replaceUrl";
    }

    return drawn;
  }

  if (
    misuse === "to a route" ||
    misuse === "close not true" ||
    misuse === "unknown string selector" ||
    method === "link"
  ) {
    return "none";
  }

  return drawn;
}

function withoutIdleThenable(plan: Plan, call: Call): State {
  const name = selected(plan, call.target);
  const eligible =
    call.misuse === "none" && name !== null && call.target.kind !== "close"
      ? retainedKeys(plan, name).filter((key) => candidate(plan, call, key))
      : [];
  let changed = false;
  const query = call.state.query.map(([slot, raws]): [string, string[]] => {
    const key = eligible.find((k) => k.name === slot);

    if (raws.includes("later") && !(key && key.kind === "hazard")) {
      changed = true;

      return [slot, raws.map((raw) => (raw === "later" ? "acme" : raw))];
    }

    return [slot, [...raws]];
  });

  if (!changed) {
    return call.state;
  }

  const path = pathOf(call.state.record === "unknown" ? "O" : call.state.record, call.state.id);
  const pairs = query.flatMap(([key, raws]) => raws.map((raw): [string, string] => [key, raw]));

  return { ...call.state, query, url: spellUrl(path, pairs, call.state.fragment) };
}

export function resolve(history: History): Plan {
  const used = new Set<string>();
  const keys = history.keys.map((draw, index): Key => {
    let at = draw.name;

    while (used.has(names[at])) {
      at = (at + 1) % names.length;
    }

    used.add(names[at]);

    // The first key is retained, so U's key of the same name is always a retained one.
    const wrap = index === 0 && wraps[draw.wrap] === "plain" ? "scalar" : wraps[draw.wrap];

    return { name: names[at], wrap, kind: kinds[draw.kind], owner: "O" };
  });
  const own = handles[history.handle];
  const base = {
    keys,
    tab: { name: "tab", wrap: "scalar", kind: "text", owner: "C" } as Key,
    same: { name: keys[0].name, wrap: "scalar", kind: "text", owner: "U" } as Key,
    handle: { own, up: parentOf[own] ?? null },
  };

  return {
    ...base,
    calls: history.calls.map(({ call, state }) => resolveCall(base, call, state)),
  };
}

// ---------------------------------------------------------------- model

/** A UrlTree as data: its primary path, the outlets it opens, its query and its fragment. */
export interface Tree {
  readonly segments: readonly string[];
  readonly outlets: readonly string[];
  readonly query: ReadonlyArray<readonly [string, readonly string[]]>;
  readonly fragment: string | null;
}

/** Each kind's option names, sorted: the record's keys besides `to` and the URL fields. */
export const optionNames: Readonly<Record<OptionKind, readonly string[]>> = {
  none: [],
  replaceUrl: ["replaceUrl"],
  state: ["state"],
  info: ["info"],
  skipLocationChange: ["skipLocationChange"],
  browserUrl: ["browserUrl"],
  onSameUrlNavigation: ["onSameUrlNavigation"],
  scroll: ["scroll"],
  focusReset: ["focusReset"],
  replaceURL: ["replaceURL"],
  ["__proto__"]: ["__proto__"],
  "replaceUrl undefined": ["replaceUrl"],
  "state undefined and info": ["info", "state"],
  "state and replaceUrl": ["replaceUrl", "state"],
  "replaceUrl and state": ["replaceUrl", "state"],
  "state and info": ["info", "state"],
  "skipLocationChange and replaceUrl": ["replaceUrl", "skipLocationChange"],
  "replaceUrl and skipLocationChange": ["replaceUrl", "skipLocationChange"],
  "browserUrl, onSameUrlNavigation and replaceUrl": [
    "browserUrl",
    "onSameUrlNavigation",
    "replaceUrl",
  ],
};

/** The option names and the URL fields that can be confused with them. */
const nameable: readonly string[] = [
  ...singleOptions,
  "replaceURL",
  "__proto__",
  "to",
  "params",
  "search",
  "fragment",
  "close",
];

export type Expected =
  | {
      readonly throws: "TypeError" | "URIError" | "thrown";
      /** Whether the current URL was read before the failure. */
      readonly afterRead: boolean;
      /**
       * For a link refused for its behavior options: the names its message must name, sorted,
       * in any order and wording.
       */
      readonly rejected?: readonly string[];
    }
  | {
      readonly kind: "primary" | "branch" | "close";
      /** The URL handed to the router's parser; none for a close. */
      readonly url: string | null;
      /** That URL's query, decoded: the caller's pairs and the copies. */
      readonly query: ReadonlyArray<readonly [string, readonly string[]]>;
      readonly copied: readonly string[];
      readonly tree: Tree;
      readonly stringified: readonly Stringified[];
      readonly getter: boolean;
    };

/** The retained keys a primary destination has; a branch retains none (SPEC §6). */
export function retainedKeys(plan: Plan, name: Name): Key[] {
  return searchOf(plan, name).filter((key) => key.wrap !== "plain");
}

/** The caller's own entry for `key`, if any: an own undefined is one. */
export function ownEntry(call: Call, key: string): Entry | undefined {
  return typeof call.search === "object"
    ? call.search.entries.find(([name]) => name === key)?.[1]
    : undefined;
}

/** Whether the URL's value for `key` would be copied if present and valid (SPEC §6). */
export function candidate(plan: Plan, call: Call, key: Key): boolean {
  const record = call.state.record;
  const active = record === "unknown" ? [] : ancestry(record);

  return active.includes(key.owner) && ownEntry(call, key.name) === undefined;
}

/** A present valid value, per SPEC §4, or why there is none. */
export function present(
  key: Key,
  raws: readonly string[],
): { value: unknown } | { none: true } | { thenable: true } {
  if (key.wrap === "array") {
    if (raws.length === 0) {
      return { none: true };
    }

    const values: unknown[] = [];

    for (const raw of raws) {
      const result = parsed(key.kind, raw);

      if ("thenable" in result) {
        return result;
      }

      if ("invalid" in result) {
        return { none: true };
      }

      values.push(result.value);
    }

    return { value: values };
  }

  if (raws.length !== 1) {
    return { none: true };
  }

  const result = parsed(key.kind, raws[0]);

  if ("thenable" in result) {
    return result;
  }

  return "invalid" in result || result.value === undefined ? { none: true } : result;
}

/** Keys sorted by UTF-16 code units, as SPEC §5 orders the query. */
function byCodeUnits<T>(entries: ReadonlyArray<readonly [string, T]>): [string, T][] {
  return [...entries]
    .map(([key, value]): [string, T] => [key, value])
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

function isWellFormed(text: string): boolean {
  return !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(text);
}

export function sortStringified(log: readonly Stringified[]): Stringified[] {
  const label = ([source, kind, value]: Stringified) =>
    `${source}\u0000${kind}\u0000${typeof value}\u0000${String(value)}`;

  return [...log].sort((a, b) => (label(a) < label(b) ? -1 : label(a) > label(b) ? 1 : 0));
}

/** Why a call is refused before the current URL is read, per SPEC §5 and §6; null when it isn't. */
function refusal(plan: Plan, call: Call): Expected | null {
  const name = selected(plan, call.target);

  if (name === null) {
    return { throws: "TypeError", afterRead: false };
  }

  switch (call.misuse) {
    case "none":
      return null;
    case "caller stringify throws":
      return { throws: "thrown", afterRead: false };
    case "link with a behavior option":
      return { throws: "TypeError", afterRead: false, rejected: optionNames[call.options] };
    default:
      return { throws: "TypeError", afterRead: false };
  }
}

export function expectCall(plan: Plan, call: Call): Expected {
  const refused = refusal(plan, call);

  if (refused) {
    return refused;
  }

  const name = selected(plan, call.target)!;
  const { state } = call;
  const stateTree: Tree = {
    segments: pathOf(state.record === "unknown" ? "O" : state.record, state.id),
    outlets: [],
    query: byCodeUnits(state.query),
    fragment: state.fragment,
  };

  // SPEC §6: a close of an outlet the URL doesn't show leaves the URL as it is.
  if (call.target.kind === "close") {
    return {
      kind: "close",
      url: null,
      query: [],
      copied: [],
      tree: stateTree,
      stringified: [],
      getter: false,
    };
  }

  const id = typeof call.params === "object" ? call.params.id : null;
  const log: Stringified[] = id === null ? [] : [[`${name}.params.id`, "hazard", id]];

  if (name === "P") {
    // SPEC §5: the branch below its anchor, with no query; §6: it keeps the current query and
    // fragment while the current path is on the anchor's, and drops them otherwise.
    const onPath = state.record === "unknown" || ancestry(state.record).includes("O");

    return {
      kind: "branch",
      url: `/o/(panel:item/${spell(id!)})`,
      query: [],
      copied: [],
      tree: {
        segments: ["o"],
        outlets: ["panel"],
        query: onPath ? stateTree.query : [],
        fragment: onPath ? state.fragment : null,
      },
      stringified: log,
      getter: false,
    };
  }

  const keys = searchOf(plan, name);
  const pairs: [string, string[]][] = [];

  // The caller's values, written once each (createUrl).
  if (typeof call.search === "object") {
    for (const [key, entry] of call.search.entries) {
      if (!("value" in entry)) {
        continue;
      }

      const codec = keys.find((k) => k.name === key)!;
      const values = codec.wrap === "array" ? (entry.value as unknown[]) : [entry.value];

      for (const value of values) {
        log.push([`${codec.owner}.search.${key}`, codec.kind, value]);
      }

      if (values.length > 0) {
        pairs.push([
          key,
          values.map((value) => (stringified(codec.kind, value) as { text: string }).text),
        ]);
      }
    }
  }

  // Selection: one state, its owners, no own entry, a present valid value.
  const copies: [Key, unknown][] = [];

  for (const key of retainedKeys(plan, name)) {
    if (!candidate(plan, call, key)) {
      continue;
    }

    const value = present(key, state.query.find(([slot]) => slot === key.name)?.[1] ?? []);

    if ("thenable" in value) {
      return { throws: "TypeError", afterRead: true };
    }

    if ("value" in value) {
      copies.push([key, value.value]);
    }
  }

  // Each copy is written as createUrl writes a caller's value, its failures included.
  for (const [key, value] of byCodeUnits(copies.map(([k, v]) => [k.name, [k, v] as const]))) {
    const [codec] = value;
    const values = codec.wrap === "array" ? (value[1] as unknown[]) : [value[1]];
    const texts: string[] = [];

    for (const element of values) {
      log.push([`${codec.owner}.search.${key}`, codec.kind, element]);

      const result = stringified(codec.kind, element);

      if ("throws" in result) {
        return { throws: "thrown", afterRead: true };
      }

      if ("nonstring" in result) {
        return { throws: "TypeError", afterRead: true };
      }

      if (!isWellFormed(result.text)) {
        return { throws: "URIError", afterRead: true };
      }

      texts.push(result.text);
    }

    pairs.push([key, texts]);
  }

  const query = byCodeUnits(pairs);
  const fragment = call.fragment ?? null;
  const path = pathOf(name, id ?? "");
  const flat = query.flatMap(([key, values]) => values.map((v): [string, string] => [key, v]));

  return {
    kind: "primary",
    url: spellUrl(path, flat, fragment),
    query,
    copied: copies.map(([key]) => key.name).sort(),
    // SPEC §6: a primary destination's URL replaces a current URL with no open outlet.
    tree: { segments: path, outlets: [], query, fragment },
    stringified: sortStringified(log),
    getter: call.getter !== null,
  };
}

export function model(plan: Plan): Expected[] {
  return plan.calls.map((call) => expectCall(plan, call));
}

// ---------------------------------------------------------------- driver

/** What the caller caught: its class by prototype, and whether it is the stringifier's throw. */
export function classify(error: unknown): string {
  if (error === thrown) {
    return "thrown";
  }

  if (typeof error !== "object" || error === null) {
    return typeof error;
  }

  const prototype: unknown = Object.getPrototypeOf(error);

  return (
    [TypeError, URIError, Error].find((kind) => kind.prototype === prototype)?.name ??
    "another object"
  );
}

export function treeOf(tree: UrlTree): Tree {
  const segments: string[] = [];
  const outlets: string[] = [];

  for (let group = tree.root; ;) {
    segments.push(...group.segments.map((segment) => segment.path));
    outlets.push(...Object.keys(group.children).filter((outlet) => outlet !== PRIMARY_OUTLET));

    const next = group.children[PRIMARY_OUTLET];

    if (!next) {
      break;
    }

    group = next;
  }

  return {
    segments,
    outlets: outlets.sort(),
    query: byCodeUnits(
      Object.keys(tree.queryParams).map((key): [string, string[]] => [
        key,
        tree.queryParamMap.getAll(key),
      ]),
    ),
    fragment: tree.fragment,
  };
}

/** The query of a URL text, decoded with the platform's decoder: key → values in URL order. */
export function queryOf(url: string): [string, string[]][] {
  const hash = url.indexOf("#");
  const rest = hash === -1 ? url : url.slice(0, hash);
  const mark = rest.indexOf("?");
  const pairs: [string, string[]][] = [];

  if (mark === -1) {
    return pairs;
  }

  for (const part of rest.slice(mark + 1).split("&")) {
    const equals = part.indexOf("=");
    const key = decodeURIComponent(part.slice(0, equals));
    const value = decodeURIComponent(part.slice(equals + 1));
    const entry = pairs.find(([k]) => k === key);

    if (entry) {
      entry[1].push(value);
    } else {
      pairs.push([key, [value]]);
    }
  }

  return byCodeUnits(pairs);
}

export interface CallObservation {
  /** A link's tree, or what it returned instead of one. */
  readonly outcome: { returned: Tree | { notATree: string } | null } | { error: string };
  /** Names in a refused link's option list, sorted, or null for other failures. */
  readonly named: readonly string[] | null;
  readonly reads: number;
  readonly parsed: readonly string[];
  readonly sent: ReadonlyArray<{
    tree: Tree | { notATree: string };
    options: string[];
    identical: boolean;
  }>;
  /** Whether navigate returned the very promise the router's navigateByUrl returned. */
  readonly promise: boolean | null;
  readonly stringified: readonly Stringified[];
  readonly getter: { reads: number; receiver: boolean } | null;
  /** Rejections nobody handled, by the time the call's work settled. */
  readonly unhandled: number;
}

function optionsOf(kind: Call["options"]): Record<string, unknown> {
  switch (kind) {
    case "none":
      return {};
    case "replaceUrl":
      return { replaceUrl: true };
    case "state":
      return { state: { from: "retention" } };
    case "info":
      return { info: { tag: "info" } };
    case "skipLocationChange":
      return { skipLocationChange: true };
    case "browserUrl":
      return { browserUrl: "/elsewhere" };
    case "onSameUrlNavigation":
      return { onSameUrlNavigation: "reload" };
    case "scroll":
      return { scroll: "manual" };
    case "focusReset":
      return { focusReset: "after-transition" };
    case "replaceURL":
      return { replaceURL: true };
    case "__proto__":
      return { ["__proto__"]: { own: true } };
    case "replaceUrl undefined":
      return { replaceUrl: undefined };
    case "state undefined and info":
      return { state: undefined, info: { tag: "info" } };
    case "state and replaceUrl":
      return { state: { from: "retention" }, replaceUrl: true };
    case "replaceUrl and state":
      return { replaceUrl: true, state: { from: "retention" } };
    case "state and info":
      return { state: { from: "retention" }, info: { tag: "info" } };
    case "skipLocationChange and replaceUrl":
      return { skipLocationChange: true, replaceUrl: true };
    case "replaceUrl and skipLocationChange":
      return { replaceUrl: true, skipLocationChange: true };
    case "browserUrl, onSameUrlNavigation and replaceUrl":
      return { browserUrl: "/elsewhere", onSameUrlNavigation: "reload", replaceUrl: true };
  }
}

/**
 * A clause made up of keys is a list. A rejection can also name keys in prose,
 * even separately from the list. Keep ordinary words in other advice out of it.
 * In an unlabelled message the supplied keys locate the list.
 */
function namedIn(error: unknown, options: Record<string, unknown>): string[] | null {
  if (!(error instanceof Error) || typeof error.message !== "string") {
    return null;
  }

  const found = new Set<string>();
  const unlabelled = new Set<string>();
  // Keep qualified and hyphenated names together. A final period is punctuation.
  // A leading field label describes the subject, not a rejection.
  const text = error.message.replace(/^\s*(?:to|params|search|fragment|close):\s+/u, "");
  const parts = text.split(/[()[\]{}:;!?\n]|\.(?![$\p{ID_Continue}])/u);

  for (const part of parts) {
    const words = part.match(/[$\p{ID_Continue}]+(?:[.-][$\p{ID_Continue}]+)*/gu) ?? [];
    const names: string[] = [];
    let onlyKeys = true;

    const refusal =
      /\b(?:reject(?:ed|s)?|refuse[ds]?|invalid|unsupported|forbidden|not allowed)\b/iu.test(part);
    // A list can be followed by another clause, as in "replaceUrl and search stays here".
    let beforeConjunction = 0;
    for (const word of words) {
      if (word === "and" || word === "or" || word === "also") {
        beforeConjunction = names.length;
        continue;
      }

      const optionSpelling = /^[a-z].*[A-Z]/u.test(word);
      if (Object.hasOwn(options, word) || optionSpelling || nameable.includes(word)) {
        names.push(word);
      } else if (onlyKeys && beforeConjunction > 0 && !refusal && !names.includes("to")) {
        names.length = beforeConjunction;
        break;
      } else {
        onlyKeys = false;
      }
    }

    let target = found;
    if (!onlyKeys && !refusal) {
      if (!names.some((name) => Object.hasOwn(options, name))) {
        continue;
      }

      target = unlabelled;
    }

    const hasPreposition = !onlyKeys && /\sto\s+[$\p{ID_Continue}]/u.test(part);
    for (const name of names) {
      if (name === "to" && hasPreposition) {
        continue;
      }
      target.add(name);
    }
  }

  // Advice cannot supply a missing name when the message gives an empty list.
  const emptyList = /\(\s*\)|\[\s*\]|\{\s*\}/u.test(error.message);
  if (found.size > 0 || emptyList) {
    return [...found].sort();
  }

  return [...unlabelled].sort();
}

/** The record a call passes, and what a check needs to judge it. */
function argumentOf(
  call: Call,
  destinations: Record<Name, object>,
  route: object,
): {
  args: unknown[];
  record: Record<string, unknown>;
  options: Record<string, unknown>;
  search: object | null;
  getter: { reads: number; receiver: boolean };
} {
  const record: Record<string, unknown> = {};
  const getter = { reads: 0, receiver: true };
  let search: object | null = null;

  if (call.target.kind === "up") {
    record.to = "..";
  } else if (call.target.kind === "to" || call.target.kind === "close") {
    record.to = destinations[call.target.to];
  }

  if (call.target.kind === "close") {
    record.close = true;
  } else if (call.misuse === "close not true") {
    record.close = false;
  }

  if (call.misuse === "to a route") {
    record.to = route;
  } else if (call.misuse === "unknown string selector") {
    record.to = "elsewhere";
  }

  if (typeof call.params === "object") {
    record.params = { id: call.params.id };
  } else if (call.params === "undefined") {
    record.params = undefined;
  }

  if (call.search === "undefined") {
    record.search = undefined;
  } else if (call.search === "not a record") {
    record.search = [];
  } else if (typeof call.search === "object") {
    const own: Record<string, unknown> = call.search.inherited
      ? (Object.create({ inherited: true }) as Record<string, unknown>)
      : {};

    for (const [key, entry] of call.search.entries) {
      const value = "value" in entry ? entry.value : undefined;

      if (key === call.getter) {
        Object.defineProperty(own, key, {
          enumerable: true,
          get(this: unknown) {
            getter.reads += 1;
            getter.receiver &&= this === own;

            return value;
          },
        });
      } else {
        own[key] = value;
      }
    }

    record.search = own;
    search = own;
  }

  if (call.fragment === undefined) {
    record.fragment = undefined;
  } else if (call.fragment !== null) {
    record.fragment = call.fragment;
  }

  const options = optionsOf(call.options);

  // Define an own __proto__ like any other option, without invoking the inherited setter.
  Object.defineProperties(record, Object.getOwnPropertyDescriptors(options));

  // Not one plain record: the valid record's entries with a second argument, or on an array.
  const args =
    call.misuse === "two arguments"
      ? [record, {}]
      : call.misuse === "an array record"
        ? [Object.assign([], record)]
        : [record];

  return { args, record, options, search, getter };
}

/**
 * A stringifier's argument as data: an object, such as a promise a broken parse let through,
 * by its tag.
 */
function dataOf(value: unknown): unknown {
  return typeof value === "object" && value !== null
    ? { object: Object.prototype.toString.call(value) }
    : value;
}

/** A returned or sent tree as data, or what came instead of one. */
function treeOrKind(value: unknown): Tree | { notATree: string } {
  return value instanceof UrlTree ? treeOf(value) : { notATree: typeof value };
}

/** A URL every owner is active in, which a second read of the current URL would see. */
function alternateOf(destinations: Record<Name, object>) {
  const url = `/x?${slots.map((slot) => `${spell(slot)}=0x10`).join("&")}#alt`;

  return {
    tree: serializer.parse(url),
    owners: new Set(Object.values(destinations)),
  };
}

/**
 * Runs the plan's calls on one handle. With `settle`, each call waits for the work it started
 * to settle and counts the rejections nobody handled; without it the run is synchronous, so a
 * work bound can judge it.
 */
export function driver(
  plan: Plan,
  observe: (checkpoint: string, value: unknown) => void,
  settle: boolean,
): Promise<void> | void {
  const log: Stringified[] = [];
  const destinations = declare(plan, log);
  // Not a genuine destination, though createUrl takes it.
  const route = defineRoute("r" as never, {} as never);
  const alternate = alternateOf(destinations);
  const parsedUrls: string[] = [];
  const sent: {
    tree: unknown;
    options: Record<string, unknown> | undefined;
    promise: Promise<boolean>;
  }[] = [];
  const router = {
    parseUrl(url: string) {
      parsedUrls.push(url);

      return serializer.parse(url);
    },
    navigateByUrl(tree: unknown, options: Record<string, unknown> | undefined) {
      const promise = Promise.resolve(true);

      sent.push({ tree, options, promise });

      return promise;
    },
  };
  let state = alternate;
  let reads = 0;
  const up = plan.handle.up === null ? undefined : destinations[plan.handle.up];
  const handle = createDestinationHandle(
    destinations[plan.handle.own] as never,
    up as never,
    router as never,
    { params: null, search: null, data: null, title: null } as never,
    () => {
      reads += 1;

      return (reads === 1 ? state : alternate) as never;
    },
  ) as unknown as {
    link(...args: unknown[]): unknown;
    navigate(...args: unknown[]): unknown;
  };

  function run(call: Call): (unhandled: number) => CallObservation {
    state = {
      tree: serializer.parse(call.state.url),
      owners: new Set(
        call.state.record === "unknown"
          ? []
          : ancestry(call.state.record).map((name) => destinations[name]),
      ),
    };
    reads = 0;
    parsedUrls.length = 0;
    sent.length = 0;
    log.length = 0;

    const argument = argumentOf(call, destinations, route);
    let outcome: CallObservation["outcome"];
    let named: string[] | null = null;
    let returned: unknown;

    try {
      returned =
        call.method === "link" ? handle.link(...argument.args) : handle.navigate(...argument.args);
      outcome = { returned: call.method === "link" ? treeOrKind(returned) : null };
    } catch (error) {
      outcome = { error: classify(error) };
      if (call.misuse === "link with a behavior option") {
        named = namedIn(error, argument.options);
      }
    }

    const observation = {
      outcome,
      named,
      reads,
      parsed: [...parsedUrls],
      sent: sent.map(({ tree, options }) =>
        typeof options === "object" && options !== null
          ? {
              tree: treeOrKind(tree),
              options: Object.keys(options).sort(),
              identical:
                Object.keys(options).length === Object.keys(argument.options).length &&
                Object.keys(argument.options).every(
                  (key) => Object.hasOwn(options, key) && options[key] === argument.options[key],
                ),
            }
          : // Anything but an options object, recorded rather than read.
            {
              tree: treeOrKind(tree),
              options: [`not an object: ${typeof options}`],
              identical: false,
            },
      ),
      promise:
        call.method === "navigate" && "returned" in outcome
          ? sent.length === 1 && returned === sent[0].promise
          : null,
      stringified: sortStringified(log).map(([source, kind, value]): Stringified => [
        source,
        kind,
        dataOf(value),
      ]),
      getter: call.getter === null ? null : { ...argument.getter },
    };

    return (unhandled) => ({ ...observation, unhandled });
  }

  if (!settle) {
    for (const [index, call] of plan.calls.entries()) {
      observe(`call ${index}`, run(call)(0));
    }

    return;
  }

  return (async () => {
    let unhandled = 0;
    const onUnhandled = () => {
      unhandled += 1;
    };

    process.on("unhandledRejection", onUnhandled);

    try {
      for (const [index, call] of plan.calls.entries()) {
        unhandled = 0;

        const observed = run(call);

        // Node reports an unhandled rejection once the microtask queue has drained.
        await new Promise((settled) => setImmediate(settled));
        observe(`call ${index}`, observed(unhandled));
      }
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  })();
}

export function callsOf(trace: ReadonlyArray<Observation>): CallObservation[] {
  return trace
    .filter((o) => o.checkpoint.startsWith("call "))
    .map((o) => o.value as CallObservation);
}

// ---------------------------------------------------------------- reach

/** The states a plan enters, from the plan and the model alone. */
export function reachOf(plan: Plan, expected: readonly Expected[]): string[] {
  const states = new Set<string>();
  const records: Record_[] = [];

  plan.calls.forEach((call, index) => {
    const result = expected[index];
    const name = selected(plan, call.target);

    if (
      name !== null &&
      call.fragment === "" &&
      fragments(name).length > 0 &&
      !fragments(name).includes("")
    ) {
      states.add(`refused: undeclared empty fragment on ${call.method}`);
    } else if (call.misuse !== "none") {
      states.add(`refused: ${call.misuse}`);
    } else if (name === null) {
      states.add("refused: unknown selector");
    }

    if ("rejected" in result && result.rejected !== undefined) {
      const hasUrlFields =
        call.target.kind === "close" ||
        typeof call.params === "object" ||
        typeof call.search === "object" ||
        typeof call.fragment === "string";

      if (result.rejected.length === 1) {
        states.add(`refused: link with only ${result.rejected[0]}`);
      } else if (call.options === "state and info") {
        states.add("refused: link with state and info");
      } else if (
        call.options === "state and replaceUrl" ||
        call.options === "replaceUrl and state"
      ) {
        states.add(`refused: link with ${call.options}`);
      }

      if (call.options === "replaceUrl undefined" || call.options === "state undefined and info") {
        states.add(`refused: link with ${call.options}`);
      }

      if (result.rejected.length > 1) {
        states.add("refused: link with several behavior options");
      }

      if (hasUrlFields) {
        states.add("refused: link with behavior options beside URL fields");
      }
    }

    if ("throws" in result) {
      if (result.afterRead) {
        const raws = call.state.query.flatMap(([, values]) => values);

        states.add(
          raws.includes("later")
            ? "thenable value"
            : raws.includes("explode")
              ? "copied stringify throws"
              : raws.includes("count")
                ? "copied nonstring"
                : "copied ill-formed",
        );
      }

      return;
    }

    states.add(call.method);

    if (call.method === "navigate") {
      if (
        call.options === "replaceURL" ||
        call.options === "__proto__" ||
        call.options === "replaceUrl undefined" ||
        call.options === "state undefined and info"
      ) {
        states.add(`navigate with ${call.options}`);
      }

      if (call.options === "state and info") {
        states.add("navigate with state and info");
      } else if (call.options === "none") {
        states.add("navigate without options");
      } else if (optionNames[call.options].includes("replaceUrl")) {
        states.add("navigate with replaceUrl");
      }
    }

    if (result.kind === "close") {
      states.add("close");

      return;
    }

    if (result.kind === "branch") {
      states.add(
        result.tree.fragment === null && result.tree.query.length === 0
          ? "branch target off the path"
          : "branch target",
      );

      return;
    }

    records.push(call.state.record);
    states.add(
      call.target.kind === "own"
        ? "own target"
        : call.target.kind === "up"
          ? "parent selector"
          : "destination target",
    );

    if (
      call.target.kind === "to" &&
      ancestry(name!).includes(plan.handle.own) &&
      name !== plan.handle.own
    ) {
      states.add("ancestor handle");
    }

    if (call.state.record === plan.handle.own) {
      states.add("active handle");
    }

    states.add(
      call.search === "undefined"
        ? "whole search undefined"
        : call.search === "omitted"
          ? "search omitted"
          : "search record",
    );

    if (call.fragment === undefined) {
      states.add("fragment undefined omitted");
    } else if (call.fragment !== null) {
      states.add("fragment written");
    }

    if (call.getter !== null) {
      states.add("getter entry");
    }

    const active = call.state.record === "unknown" ? [] : ancestry(call.state.record);

    for (const key of retainedKeys(plan, name!)) {
      const raws = call.state.query.find(([slot]) => slot === key.name)?.[1] ?? [];
      const value = present(key, raws);
      const own = ownEntry(call, key.name);

      if ("value" in value && !active.includes(key.owner)) {
        states.add(call.state.record === "unknown" ? "no known owners" : "owner inactive");
      }

      if ("value" in value && own !== undefined && active.includes(key.owner)) {
        states.add("value" in own ? "caller value replaces" : "caller undefined clears");
      }

      if (!candidate(plan, call, key)) {
        continue;
      }

      if (!("value" in value)) {
        states.add(
          raws.length === 0
            ? key.wrap === "fallback"
              ? "fallback key missing"
              : "missing value not copied"
            : key.wrap !== "array" && raws.length > 1
              ? "repeated scalar not copied"
              : raws.length === 1 && key.wrap !== "array" && "value" in parsed(key.kind, raws[0])
                ? "undefined parse not copied"
                : "invalid value not copied",
        );

        continue;
      }

      const values = key.wrap === "array" ? (value.value as unknown[]) : [value.value];

      states.add(key.wrap === "array" ? "copied array" : "copied scalar");

      if (values.some((v) => v === 0 || v === false || v === "" || v === null)) {
        states.add("copied falsy value");
      }

      if (values.includes(undefined)) {
        states.add("copied undefined element");
      }

      if (key.kind === "number" && raws.some((raw) => raw !== String(Number(raw)))) {
        states.add("canonicalized copy");
      }

      if (values.length > 1) {
        states.add("repeated values");
      }
    }

    // A same-named key of another owner, while that owner is active.
    if (
      active.includes(name === "U" || name === "UC" ? "O" : "U") &&
      call.state.query.some(([slot]) => slot === plan.same.name)
    ) {
      states.add("same-name key, other owner");
    }

    const written = result.query.map(([key]) => key);
    const copied = new Set(result.copied);

    if (written.includes("10") && written.includes("9")) {
      states.add("integer-like keys");
    }

    if (written.some((key) => key !== spell(key))) {
      states.add("encoded key");
    }

    if (
      written.some((key, at) => at > 0 && copied.has(key) !== copied.has(written[at - 1])) &&
      copied.size > 0 &&
      copied.size < written.length
    ) {
      states.add("interleaved pairs");
    }

    if (result.query.some(([, values]) => values.includes(""))) {
      states.add("empty value");
    }

    if (copied.size > 0 && result.tree.fragment !== null) {
      states.add("fragment and copies");
    }
  });

  if (new Set(records).size > 1) {
    states.add("owner change on one handle");
  }

  return [...states];
}

// ---------------------------------------------------------------- constructed histories

export interface KeySpec {
  readonly name: string;
  readonly wrap: Wrap;
  readonly kind: Kind;
}

export interface StateSpec {
  readonly record: Record_;
  readonly raws?: Readonly<Record<string, readonly string[]>>;
  readonly fragment?: boolean;
  readonly id?: string;
}

export interface CallSpec {
  readonly target?: "own" | "up" | Exclude<Name, "P"> | "P" | "close";
  readonly navigate?: boolean;
  /** A record maps a key to its caller value's draw, or to an own undefined. */
  readonly search?: "omitted" | "undefined" | Readonly<Record<string, number | "undefined">>;
  readonly fragment?: "omitted" | "undefined" | "name";
  readonly getter?: boolean;
  readonly options?: OptionKind;
  readonly misuse?: Misuse;
  readonly id?: string;
  readonly state: StateSpec;
}

function index<T>(list: readonly T[], value: T): number {
  const at = list.indexOf(value);

  if (at < 0) {
    throw new Error(`not in the grammar: ${String(value)}`);
  }

  return at;
}

/** A history the arbitrary can draw, written by name. */
export function historyOf(
  keys: readonly KeySpec[],
  handle: Name,
  calls: readonly CallSpec[],
): History {
  return {
    keys: keys.map((key) => ({
      name: index(names, key.name),
      wrap: index(wraps, key.wrap),
      kind: index(kinds, key.kind),
    })),
    handle: index(handles, handle),
    calls: calls.map((spec) => {
      const entries = slots.map(() => 0);
      const values = slots.map(() => 0);
      let search = 0;

      if (spec.search === "undefined") {
        search = 1;
      } else if (typeof spec.search === "object") {
        search = 2;

        for (const [key, value] of Object.entries(spec.search)) {
          const slot = index(slots, key);

          if (value === "undefined") {
            entries[slot] = 2;
          } else {
            entries[slot] = 1;
            values[slot] = value;
          }
        }
      }

      const target = spec.target ?? "own";

      return {
        call: {
          target:
            target === "own"
              ? 0
              : target === "up"
                ? 1
                : target === "P"
                  ? 8
                  : target === "close"
                    ? 9
                    : 2 + index(targetNames, target),
          navigate: spec.navigate ?? false,
          search,
          entries,
          values,
          fragment: index(["omitted", "undefined", "name"], spec.fragment ?? "omitted"),
          getter: spec.getter ?? false,
          options: index(optionKinds, spec.options ?? "none"),
          misuse: index(misuses, spec.misuse ?? "none"),
          id: index(ids, spec.id ?? "7"),
        },
        state: {
          record: index(records, spec.state.record),
          raws: slots.map((slot) =>
            (spec.state.raws && Object.hasOwn(spec.state.raws, slot)
              ? spec.state.raws[slot]
              : []
            ).map((raw) => index(rawPool, raw)),
          ),
          fragment: spec.state.fragment ?? false,
          id: index(ids, spec.state.id ?? "7"),
        },
      };
    }),
  };
}
