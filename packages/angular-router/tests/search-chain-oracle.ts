/**
 * Shared pieces of the remembered-search navigation oracles (`search-chain-selection`,
 * `search-chain-retry` and `search-chain-commit`): the declarations they all describe, the history
 * grammar, the URLs a plan spells and one model of what a history stores, restores, reports and
 * offers for a retry. It registers no test, and it imports no production code, so the model is
 * independent of `_generated/src`: it predicts from SPEC §7 "Remembered search keys" and the
 * approved navigation-history decisions alone. Angular's own URL classes spell the URLs, as the
 * router's callers see them.
 *
 * The world. Four generated pages, each a declaration with a primary record:
 *
 * ```text
 * team    /team/<t>          density: remembered(string, "density")
 * items   /team/<t>/items    below team; size: remembered(withFallback(number, 20), "size"),
 *                             tag: remembered(arrayParam(string), "tag")
 * other   /else              extra: remembered(string, "other")
 * outside /outside           no search
 * ```
 *
 * `team` owns density and `items` owns size and tag (§6 "Retained search keys": the owner is the
 * declaration that declares the key), so items' effective search is density, size, tag, in that
 * order. The team param `<t>` is 1 or 2: entry is per declaration, never per param value. Every
 * codec's stringify is scripted by its value: `"!throw"` and `901` throw an Error of their own,
 * `"!number"` and `902` return a number, `"!lone"` and `903` return a lone surrogate. Every other
 * value writes itself.
 */
// Angular's router classes are partially compiled and need the JIT compiler loaded first.
import "@angular/compiler";
import { DefaultUrlSerializer, UrlTree } from "@angular/router";
import { differs, pass, violation, type Observation, type Verdict } from "@tanstack/oracles";
import fc from "fast-check";

export type Page = "outside" | "team" | "items" | "other";
export type Key = "density" | "size" | "tag" | "extra";
export type StorageId = "density" | "size" | "tag" | "other";

/** A declaration that owns keys or is left by a navigation; `initial` is Angular's empty state. */
type Owner = "team" | "items" | "other" | "outside";

interface KeyFacts {
  readonly key: Key;
  readonly id: StorageId;
  readonly owner: Owner;
  readonly shape: "plain" | "fallback" | "array";
  readonly codec: "string" | "number";
}

/** Every remembered key, in effective-search order (ancestors first, then declaration order). */
export const keyFacts: readonly KeyFacts[] = [
  { key: "density", id: "density", owner: "team", shape: "plain", codec: "string" },
  { key: "size", id: "size", owner: "items", shape: "fallback", codec: "number" },
  { key: "tag", id: "tag", owner: "items", shape: "array", codec: "string" },
  { key: "extra", id: "other", owner: "other", shape: "plain", codec: "string" },
];

/** size's fallback (SPEC §4 `withFallback`): a value `Object.is` it isn't stored. */
const sizeFallback = 20;

/** The remembered keys of each page's effective search. */
export const pageKeys: Readonly<Record<Page, readonly Key[]>> = {
  outside: [],
  team: ["density"],
  items: ["density", "size", "tag"],
  other: ["extra"],
};

/** The declaration ancestry of each page's deepest record (SPEC §7 "Entering"). */
const ancestry: Readonly<Record<Page | "initial", ReadonlySet<Owner>>> = {
  initial: new Set(),
  outside: new Set(["outside"]),
  team: new Set(["team"]),
  items: new Set(["team", "items"]),
  other: new Set(["other"]),
};

/**
 * The values a URL can hold for each key, by token. Each is the list of raw query values Angular
 * reads for the key: a repeated scalar or an empty number are present but invalid.
 */
export const urlValues = {
  density: {
    compact: ["compact"],
    spaced: ["a b&c"],
    empty: [""],
    repeated: ["x", "y"],
    throws: ["!throw"],
    "non-string": ["!number"],
    lone: ["!lone"],
  },
  size: {
    "50": ["50"],
    alias: ["0x32"],
    fallback: ["20"],
    invalid: ["abc"],
    repeated: ["3", "4"],
    throws: ["901"],
    "non-string": ["902"],
    lone: ["903"],
  },
  tag: {
    list: ["red", "a&b"],
    duplicates: ["x", "x"],
    "empty element": [""],
    "throws second": ["x", "!throw"],
    lone: ["!lone"],
  },
  extra: { next: ["next"], throws: ["!throw"] },
} as const satisfies Record<Key, Record<string, readonly string[]>>;

/**
 * The texts storage can hold for each id before a history starts, by token: valid text, text a
 * restore forgets (malformed percent-encoding, a repeated scalar, a number its codec rejects) and
 * stale text that reads as a valid value its stringify can't write again.
 */
export const storedTexts = {
  density: {
    compact: "compact",
    spaced: "a%20b%26c",
    empty: "",
    malformed: "%zz",
    stale: "!throw",
  },
  size: { "50": "50", fallback: "20", invalid: "abc", repeated: "3&4", stale: "901" },
  tag: { list: "red&a%26b", "empty element": "", malformed: "a&%", stale: "x&!throw" },
  other: { next: "next", stale: "!throw" },
} as const satisfies Record<StorageId, Record<string, string>>;

/** An adapter operation that throws, during one navigation (SPEC §7 "Storage"). */
export type Fault = "none" | `${"read" | "write" | "forget"} ${StorageId}`;

/** When an outcome happens relative to the restore (`first`: before the first attempt's gate). */
export type When = "first" | "restored" | "resolved";

export type EndVariant = "once" | "twice" | "wrong id" | "replaced" | "reentered" | "advanced";

/**
 * How a navigation ends, on its last attempt. A restore adds an attempt: the first attempt's gate
 * redirects and Angular continues with the restored URL, which repeats every guard.
 *
 * - `end`: `NavigationEnd` and the commit. `twice` delivers it again; `wrong id` names another
 *   navigation as the last successful one; `reentered` starts a newer navigation during the
 *   delivery while the state is still this one's; `replaced` and `advanced` leave the router
 *   state uncommitted (a newer navigation replaced the tree, or a live route holds another
 *   snapshot).
 * - `redirect`: a `Redirect` cancellation that the next navigation continues: before the first
 *   gate (`first`, a guard), on the restored attempt (`restored`, a guard that refuses restored
 *   values; without a restore it accepts and the navigation commits) or after the last gate
 *   (`resolved`, a resolver).
 * - `deny` (`GuardRejected`), `error` (`NavigationError`), `empty` (`NoDataFromResolver`, after the
 *   gate), `abort` and `supersede` cancellations, with the same timings.
 * - `skip`: `NavigationSkipped` for a navigation that never starts: a same-URL navigation, or the
 *   continuation of a redirect back to the current URL.
 * - `recover`: a resolver fails with a not-found the handler recognizes; with a retry view it
 *   forgets, then retries the original URL, whose attempt ends by `then`.
 */
export type Outcome =
  | { readonly kind: "end"; readonly variant: EndVariant }
  | { readonly kind: "redirect"; readonly when: When }
  | { readonly kind: "deny"; readonly when: "first" | "restored" }
  | { readonly kind: "error"; readonly when: When }
  | { readonly kind: "empty" }
  | { readonly kind: "abort"; readonly when: "first" | "resolved" }
  | { readonly kind: "supersede"; readonly when: "first" | "resolved" }
  | { readonly kind: "skip" }
  | { readonly kind: "recover"; readonly then: "end" | "recover" | "redirect" };

export type Query = Readonly<Partial<Record<Key, string>>>;

/** One navigation an application starts, and everything that happens to it. */
export interface Navigation {
  readonly page: Page;
  readonly team: 1 | 2;
  /** Each key's URL token; a key absent here is absent from the URL. */
  readonly query: Query;
  /** `q=x&q=y`, an unrelated repeated key, first in the query. */
  readonly unrelated: boolean;
  /** A named outlet at the root: `(detail:note)`. */
  readonly outlet: boolean;
  readonly fragment: boolean;
  readonly fault: Fault;
  /** An older navigation's `NavigationError` arrives just before the outcome. */
  readonly late: boolean;
  /** The application keeps the retry view it reads just before the outcome. */
  readonly peek: boolean;
  /** After the outcome, the application calls `forget()` on every view it kept. */
  readonly stale: boolean;
  readonly outcome: Outcome;
}

export interface History {
  /** `provideSearchStorage` installed once, twice, or not at all. */
  readonly provider: "one" | "two" | "none";
  /** The page committed before the first navigation, or Angular's empty initial state. */
  readonly from: Page | "initial";
  /** Each id's stored text token before the history. */
  readonly memory: Readonly<Partial<Record<StorageId, string>>>;
  readonly navigations: readonly Navigation[];
}

const pages: readonly Page[] = ["outside", "team", "items", "other"];
const faults: readonly Fault[] = [
  "none",
  ...(["read", "write", "forget"] as const).flatMap((operation) =>
    (["density", "size", "tag", "other"] as const).map((id): Fault => `${operation} ${id}`),
  ),
];

function tokens<Table extends Record<string, unknown>>(table: Table): fc.Arbitrary<string> {
  return fc.constantFrom(...Object.keys(table));
}

const outcomeArbitrary: fc.Arbitrary<Outcome> = fc.oneof(
  { weight: 5, arbitrary: fc.record({ kind: fc.constant("end"), variant: fc.constant("once") }) },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("end"),
      variant: fc.constantFrom("twice", "wrong id", "replaced", "reentered", "advanced"),
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant("redirect"),
      when: fc.constantFrom("first", "restored", "resolved"),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({ kind: fc.constant("deny"), when: fc.constantFrom("first", "restored") }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("error"),
      when: fc.constantFrom("first", "restored", "resolved"),
    }),
  },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant("empty") }) },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("abort"),
      when: fc.constantFrom("first", "resolved"),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("supersede"),
      when: fc.constantFrom("first", "resolved"),
    }),
  },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant("skip") }) },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("recover"),
      then: fc.constantFrom("end", "recover", "redirect"),
    }),
  },
) as fc.Arbitrary<Outcome>;

const navigationArbitrary: fc.Arbitrary<Navigation> = fc.record({
  page: fc.constantFrom(...pages),
  team: fc.constantFrom(1, 2),
  query: fc.record(
    {
      density: tokens(urlValues.density),
      size: tokens(urlValues.size),
      tag: tokens(urlValues.tag),
      extra: tokens(urlValues.extra),
    },
    { requiredKeys: [] },
  ),
  unrelated: fc.boolean(),
  outlet: fc.boolean(),
  fragment: fc.boolean(),
  fault: fc.oneof({ weight: 6, arbitrary: fc.constant<Fault>("none") }, fc.constantFrom(...faults)),
  late: fc.boolean(),
  peek: fc.boolean(),
  stale: fc.boolean(),
  outcome: outcomeArbitrary,
}) as fc.Arbitrary<Navigation>;

/** Histories of up to six navigations over a stored state drawn from every token. */
export const historyArbitrary: fc.Arbitrary<History> = fc.record({
  provider: fc.oneof(
    { weight: 8, arbitrary: fc.constant<"one">("one") },
    fc.constantFrom<"two" | "none">("two", "none"),
  ),
  from: fc.constantFrom<Page | "initial">("initial", ...pages),
  memory: fc.record(
    {
      density: tokens(storedTexts.density),
      size: tokens(storedTexts.size),
      tag: tokens(storedTexts.tag),
      other: tokens(storedTexts.other),
    },
    { requiredKeys: [] },
  ),
  navigations: fc.array(navigationArbitrary, { minLength: 1, maxLength: 6 }),
}) as fc.Arbitrary<History>;

/**
 * The legal plan of a history. A history ends with no chain open, so its next visit starts
 * afresh: a last navigation that would continue into another ends instead. The first navigation
 * has no older navigation whose event could arrive late.
 */
export function resolve(history: History): History {
  const last = history.navigations.length - 1;

  return {
    ...history,
    navigations: history.navigations.map((navigation, index) => {
      let outcome = navigation.outcome;
      const continues =
        outcome.kind === "redirect" || (outcome.kind === "recover" && outcome.then === "redirect");

      if (index === last && continues) {
        outcome = { kind: "end", variant: "once" };
      }

      return { ...navigation, late: navigation.late && index > 0, outcome };
    }),
  };
}

const serializer = new DefaultUrlSerializer();

/** The path of a page, with the team param. */
function pathOf(page: Page, team: number): string {
  if (page === "team") {
    return `/team/${team}`;
  }

  if (page === "items") {
    return `/team/${team}/items`;
  }

  if (page === "other") {
    return "/else";
  }

  return "/outside";
}

/** One query entry: a key and its raw values, in URL order. */
export type QueryEntry = readonly [string, readonly string[]];

/** The query a navigation's URL holds before any restore: the unrelated key, then its tokens. */
export function queryOf(navigation: Navigation): QueryEntry[] {
  const entries: QueryEntry[] = [];

  if (navigation.unrelated) {
    entries.push(["q", ["x", "y"]]);
  }

  for (const { key } of keyFacts) {
    const token = navigation.query[key];

    if (token !== undefined) {
      entries.push([key, rawsOf(key, token)]);
    }
  }

  return entries;
}

function rawsOf(key: Key, token: string): readonly string[] {
  const table: Readonly<Record<string, readonly string[]>> = urlValues[key];

  return table[token];
}

/**
 * The URL as Angular serializes it: the page's path, the named outlet, the query entries in order
 * (a key with several values once per value) and the fragment. Angular's own serializer spells it,
 * so the expectation uses the escaping an application sees.
 */
export function urlOf(
  navigation: Pick<Navigation, "page" | "team" | "outlet" | "fragment">,
  query: readonly QueryEntry[],
): string {
  const path = pathOf(navigation.page, navigation.team);
  const parsed = serializer.parse(navigation.outlet ? `${path}(detail:note)` : path);
  const params: Record<string, string | string[]> = {};

  for (const [key, raws] of query) {
    params[key] = raws.length === 1 ? raws[0] : [...raws];
  }

  return serializer.serialize(new UrlTree(parsed.root, params, navigation.fragment ? "end" : null));
}

/** The bare URL of a page for the next-visit probe. */
export function bareUrl(page: Page): string {
  return pathOf(page, 1);
}

/** What one gate batch returns, as the driver describes it. */
export type GateResult =
  | "allow"
  | {
      readonly redirect: string;
      readonly keys: readonly string[];
      /** The redirect tree's query params: an array key's values stay an array, a scalar's is one string. */
      readonly params: Readonly<Record<string, string | readonly string[]>>;
      readonly state: "same" | "other";
    }
  | { readonly threw: string };

/** A retry view, as the driver describes it. */
export type ViewDescription = { readonly originalUrl: string; readonly frozen: boolean } | null;

/** The kinds of step a history records. Each law compares its own kinds. */
export type StepKind =
  | "start"
  | "gate"
  | "redirect"
  | "deny"
  | "empty"
  | "error"
  | "abort"
  | "supersede"
  | "skip"
  | "late"
  | "peek"
  | "recover"
  | "stale"
  | "end"
  | "visit"
  | "final";

/** One expected step: its checkpoint name and its observation. */
export interface Step {
  readonly checkpoint: string;
  readonly kind: StepKind;
  readonly value: unknown;
}

/** The checkpoint name of a step: navigation index, step number within it, and kind. */
export function checkpointOf(navigation: number, index: number, kind: StepKind): string {
  return `n${navigation}.${index} ${kind}`;
}

/**
 * The model's stored-text rules (SPEC §7 Text), written from the spec over this world's ASCII
 * texts: each element's canonical string (a number's `String(Number(raw))`), with every character
 * outside `A–Z a–z 0–9 - _ . ! ~ * ' ( )` as `%XX`, joined with `&`.
 */
function encode(text: string): string {
  let result = "";

  for (const character of text) {
    if (/^[A-Za-z0-9\-_.!~*'()]$/.test(character)) {
      result += character;
    } else {
      result += `%${character.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`;
    }
  }

  return result;
}

/** Reads one stored part back, or undefined for malformed percent-encoding. */
function decode(part: string): string | undefined {
  let result = "";

  for (let index = 0; index < part.length; index += 1) {
    const character = part[index];

    if (character !== "%") {
      result += character;
      continue;
    }

    const hex = part.slice(index + 1, index + 3);

    if (!/^[0-9A-Fa-f]{2}$/.test(hex)) {
      return undefined;
    }

    result += String.fromCharCode(Number.parseInt(hex, 16));
    index += 2;
  }

  return result;
}

/** SPEC §4: a number codec reads nonblank text whose `Number` is finite. */
function isNumberText(raw: string): boolean {
  return raw.trim() !== "" && Number.isFinite(Number(raw));
}

/** What a scripted stringify does with a value: the planned failure, or none. */
function stringifyFault(key: Key, value: string | number): string | undefined {
  if (value === "!throw" || value === 901) {
    return `stringify ${key}`;
  }

  if (value === "!number" || value === 902) {
    return "TypeError";
  }

  if (value === "!lone" || value === 903) {
    return "URIError";
  }

  return undefined;
}

/** What a commit does with one key's URL values: write text, forget, or fail with an error label. */
type Prepared = { readonly write: string } | { readonly forget: true } | { readonly fails: string };

/**
 * SPEC §7 Commit: a present valid value that isn't `Object.is` its fallback is written, anything
 * else forgotten; preparing the text runs each element's stringify in order, and the first
 * failure is the key's failure.
 */
function prepare(facts: KeyFacts, raws: readonly string[]): Prepared {
  if (facts.shape === "array") {
    if (raws.length === 0) {
      return { forget: true };
    }

    const parts: string[] = [];

    for (const raw of raws) {
      const fault = stringifyFault(facts.key, raw);

      if (fault !== undefined) {
        return { fails: fault };
      }

      parts.push(encode(raw));
    }

    return { write: parts.join("&") };
  }

  if (raws.length !== 1) {
    return { forget: true };
  }

  const raw = raws[0];

  if (facts.codec === "number" && !isNumberText(raw)) {
    return { forget: true };
  }

  const value = facts.codec === "number" ? Number(raw) : raw;

  if (facts.shape === "fallback" && Object.is(value, sizeFallback)) {
    return { forget: true };
  }

  const fault = stringifyFault(facts.key, value);

  if (fault !== undefined) {
    return { fails: fault };
  }

  return { write: encode(String(value)) };
}

/** SPEC §7 Text, read back: the raw URL values stored text restores, or undefined to forget it. */
function restoredRaws(facts: KeyFacts, text: string): readonly string[] | undefined {
  const raws: string[] = [];

  for (const part of text.split("&")) {
    const raw = decode(part);

    if (raw === undefined) {
      return undefined;
    }

    raws.push(raw);
  }

  if (facts.shape === "array") {
    return raws;
  }

  if (raws.length !== 1) {
    return undefined;
  }

  if (facts.codec === "number" && !isNumberText(raws[0])) {
    return undefined;
  }

  return raws;
}

/**
 * A redirect chain as the model tracks it (SPEC §7 "Redirect chains" and "Retry"). `number`
 * distinguishes chains, so a kept view can tell whether its chain is still the current one; the
 * chain's first restore records the original attempt to rebuild its URL for a retry.
 */
interface ModelChain {
  readonly number: number;
  active: number;
  readonly read: Set<StorageId>;
  readonly restored: StorageId[];
  original:
    | { readonly url: string; readonly navigation: Navigation; readonly query: QueryEntry[] }
    | undefined;
  recovered: boolean;
}

/** The model's whole state between steps. */
interface ModelState {
  readonly memory: Map<StorageId, string>;
  committed: Page | "initial";
  chain: ModelChain | undefined;
  continuing: boolean;
  chains: number;
  attempts: number;
  current: number | null;
  readonly views: number[];
  ops: string[];
  reported: string[];
}

function idOf(key: Key): StorageId {
  return keyFacts.find((facts) => facts.key === key)!.id;
}

/** The ordered model of one history: every step's expected observation. */
export function expectHistory(plan: History): Step[] {
  const state: ModelState = {
    memory: new Map(),
    committed: plan.from,
    chain: undefined,
    continuing: false,
    chains: 0,
    attempts: 0,
    current: null,
    views: [],
    ops: [],
    reported: [],
  };
  const steps: Step[] = [];
  const store = plan.provider !== "none";

  for (const [id, token] of Object.entries(plan.memory) as [StorageId, string][]) {
    const table: Readonly<Record<string, string>> = storedTexts[id];

    state.memory.set(id, table[token]);
  }

  let fault: Fault = "none";
  // The plan navigation under way, whose peek and late flags its own attempts carry.
  let ongoing: Navigation = visitNavigation;
  let navigationIndex = 0;
  let stepIndex = 0;

  const record = (kind: StepKind, value: Record<string, unknown>): void => {
    steps.push({
      checkpoint: checkpointOf(navigationIndex, stepIndex, kind),
      kind,
      value: { ...value, ops: state.ops, reported: state.reported },
    });
    stepIndex += 1;
    state.ops = [];
    state.reported = [];
  };

  // The adapter's operations (SPEC §7 "Storage"): the operation is recorded, then a planned
  // fault throws before memory changes, and the router reports a write or forget failure.
  const forget = (id: StorageId): void => {
    state.ops.push(`forget ${id}`);

    if (fault === `forget ${id}`) {
      state.reported.push(`forget ${id}`);

      return;
    }

    state.memory.delete(id);
  };

  const write = (id: StorageId, text: string): void => {
    state.ops.push(`write ${id}=${text}`);

    if (fault === `write ${id}`) {
      state.reported.push(`write ${id}`);

      return;
    }

    state.memory.set(id, text);
  };

  // SPEC §7 "Retry": a view exists during the current navigation of a chain that restored and
  // hasn't retried.
  const view = (): ViewDescription => {
    const chain = state.chain;

    if (
      !store ||
      chain === undefined ||
      chain.active !== state.current ||
      chain.restored.length === 0 ||
      chain.original === undefined ||
      chain.recovered
    ) {
      return null;
    }

    return { originalUrl: chain.original.url, frozen: true };
  };

  const retire = (): void => {
    state.chain = undefined;
    state.continuing = false;
  };

  // A chain that fails on its own forgets every id it restored, in restore order.
  const forgetRestored = (): void => {
    for (const id of state.chain?.restored ?? []) {
      forget(id);
    }
  };

  const start = (): void => {
    state.attempts += 1;
    state.current = state.attempts;

    if (state.continuing && state.chain !== undefined) {
      state.chain.active = state.attempts;
    } else {
      state.chains += 1;
      state.chain = {
        number: state.chains,
        active: state.attempts,
        read: new Set(),
        restored: [],
        original: undefined,
        recovered: false,
      };
    }

    state.continuing = false;
    record("start", { view: view() });
  };

  // SPEC §7 "Restore": one decision per navigation, made by the first gate; the model returns the
  // attempt's URL query after a redirect, or the error label for a failing read.
  const gate = (
    navigation: Navigation,
    url: string,
    query: QueryEntry[],
  ): { readonly redirect: QueryEntry[] } | "allow" | "threw" => {
    const keys = pageKeys[navigation.page];

    if (!store) {
      record("gate", { result: { threw: `Error naming ${idOf(keys[0])}` }, same: true });

      return "threw";
    }

    const chain = state.chain!;

    if (chain.recovered) {
      record("gate", { result: "allow", same: true });

      return "allow";
    }

    const current = ancestry[state.committed];
    const present = new Set(query.map(([key]) => key));
    const collected: QueryEntry[] = [];
    const ids: StorageId[] = [];

    for (const key of keys) {
      const facts = keyFacts.find((entry) => entry.key === key)!;

      if (current.has(facts.owner) || present.has(key) || chain.read.has(facts.id)) {
        continue;
      }

      chain.read.add(facts.id);
      state.ops.push(`read ${facts.id}`);

      if (fault === `read ${facts.id}`) {
        record("gate", { result: { threw: `read ${facts.id}` }, same: true });

        return "threw";
      }

      const text = state.memory.get(facts.id);

      if (text === undefined) {
        continue;
      }

      const raws = restoredRaws(facts, text);

      if (raws === undefined) {
        forget(facts.id);
        continue;
      }

      collected.push([key, raws]);
      ids.push(facts.id);
    }

    if (collected.length === 0) {
      record("gate", { result: "allow", same: true });

      return "allow";
    }

    const restored = [...query, ...collected];

    chain.restored.push(...ids);
    chain.original ??= { url, navigation, query };
    record("gate", {
      result: {
        redirect: urlOf(navigation, restored),
        keys: restored.map(([key]) => key),
        // The URL's own keys as Angular parses them (one value is a string, more an array),
        // then each restored key by its codec's shape.
        params: Object.fromEntries([
          ...query.map(([key, raws]) => [key, raws.length === 1 ? raws[0] : raws]),
          ...collected.map(([key, raws]) => [
            key,
            keyFacts.find((entry) => entry.key === key)!.shape === "array" ? raws : raws[0],
          ]),
        ]),
        state: "same",
      },
      same: true,
    });

    return { redirect: restored };
  };

  // SPEC §7 "Commit": the committed state's every remembered key, each on its own.
  const commit = (navigation: Navigation, query: readonly QueryEntry[]): void => {
    if (!store) {
      return;
    }

    for (const key of pageKeys[navigation.page]) {
      const facts = keyFacts.find((entry) => entry.key === key)!;
      const raws = query.find(([name]) => name === key)?.[1] ?? [];
      const prepared = prepare(facts, raws);

      if ("fails" in prepared) {
        state.reported.push(prepared.fails);
      } else if ("forget" in prepared) {
        forget(facts.id);
      } else {
        write(facts.id, prepared.write);
      }
    }
  };

  const event = (kind: StepKind): void => {
    record(kind, { view: view() });
  };

  // A terminal event of the chain's current navigation (SPEC §7 "Redirect chains").
  const terminal = (kind: "deny" | "empty" | "error" | "abort" | "supersede"): void => {
    if (kind === "deny" || kind === "empty" || kind === "error") {
      forgetRestored();
    }

    retire();
    state.current = null;
    event(kind);
  };

  const redirectCancel = (): void => {
    state.continuing = true;
    event("redirect");
  };

  const end = (navigation: Navigation, query: readonly QueryEntry[], variant: EndVariant): void => {
    if (variant === "once" || variant === "twice" || variant === "reentered") {
      commit(navigation, query);
    }

    state.committed = navigation.page;
    retire();
    state.current = null;
    event("end");

    if (variant === "twice") {
      event("end");
    }
  };

  const peek = (navigation: Navigation): void => {
    if (!navigation.peek) {
      return;
    }

    const seen = view();

    if (seen !== null) {
      state.views.push(state.chain!.number);
    }

    record("peek", { view: seen });
  };

  // A view's forget() works while its chain is the current chain and hasn't retried.
  const forgetThrough = (chainNumber: number): void => {
    const chain = state.chain;

    if (chain === undefined || chain.number !== chainNumber || chain.recovered) {
      return;
    }

    chain.recovered = true;

    for (const id of chain.restored) {
      forget(id);
    }
  };

  /**
   * Runs one attempt and the attempts that continue it within the navigation: the restored attempt
   * after a restore, and the retry after a recovery. `own` is false for the retry, which carries no
   * peek or late event of its own.
   */
  const attempt = (
    navigation: Navigation,
    url: string,
    query: QueryEntry[],
    outcome: Outcome,
    restoredAttempt: boolean,
    own: boolean,
  ): void => {
    start();

    const gated = pageKeys[navigation.page].length > 0;
    const when = "when" in outcome ? outcome.when : "resolved";
    const beforeGate =
      (when === "first" && !restoredAttempt) || (when === "restored" && restoredAttempt);

    if (!beforeGate && gated) {
      const decision = gate(navigation, url, query);

      if (decision === "threw") {
        terminal("error");

        return;
      }

      if (decision !== "allow") {
        redirectCancel();
        attempt(
          navigation,
          urlOf(navigation, decision.redirect),
          decision.redirect,
          outcome,
          true,
          own,
        );

        return;
      }
    }

    // A guard that refuses restored values accepts an attempt nothing was restored into.
    let effective = outcome;

    if (when === "restored" && !restoredAttempt) {
      effective = { kind: "end", variant: "once" };
    }

    if (own) {
      peek(ongoing);
    }

    if (own && ongoing.late) {
      event("late");
    }

    if (effective.kind === "end") {
      end(navigation, query, effective.variant);
    } else if (effective.kind === "redirect") {
      redirectCancel();
    } else if (effective.kind === "recover") {
      recover(effective.then);
    } else if (effective.kind !== "skip") {
      terminal(effective.kind);
    }
  };

  // SPEC §7 "Retry": the handler's view forgets every restored id and retries the chain's
  // original URL; without a view, the not-found error fails the navigation.
  const recover = (then: "end" | "recover" | "redirect"): void => {
    const seen = view();

    if (seen === null) {
      record("recover", { view: null, after: null, again: [] });
      terminal("error");

      return;
    }

    const chain = state.chain!;

    state.views.push(chain.number);
    forgetThrough(chain.number);
    record("recover", { view: seen, after: view(), again: [] });
    redirectCancel();

    const original = chain.original!;
    let retry: Outcome = { kind: "end", variant: "once" };

    if (then === "redirect") {
      retry = { kind: "redirect", when: "resolved" };
    } else if (then === "recover") {
      retry = { kind: "recover", then: "end" };
    }

    attempt(original.navigation, original.url, original.query, retry, false, false);
  };

  for (const [index, navigation] of plan.navigations.entries()) {
    navigationIndex = index;
    stepIndex = 0;
    fault = navigation.fault;
    ongoing = navigation;

    if (navigation.outcome.kind === "skip") {
      // A navigation that never starts: only a continuation skipped before its start ends the chain.
      state.attempts += 1;

      if (state.continuing && state.chain !== undefined) {
        retire();
      }

      state.current = null;
      event("skip");
    } else {
      const query = queryOf(navigation);

      attempt(navigation, urlOf(navigation, query), query, navigation.outcome, false, true);
    }

    if (navigation.stale) {
      for (const chainNumber of state.views) {
        forgetThrough(chainNumber);
      }

      record("stale", {});
    }
  }

  fault = "none";
  navigationIndex = plan.navigations.length;
  stepIndex = 0;

  // The next visit: commit /outside, then enter each owner's page bare and abort. A visit is one
  // observation: the entry gate's result and every storage operation the visit caused.
  for (const page of ["items", "other"] as const) {
    const mark = steps.length;
    const visitIndex = stepIndex;

    start();
    end({ ...visitNavigation, page: "outside" }, [], "once");
    start();

    const entry: Navigation = { ...visitNavigation, page };
    const decision = gate(entry, bareUrl(page), []);

    terminal(decision === "threw" ? "error" : "abort");

    const visited = steps.splice(mark);
    const entryGate = visited.find((step) => step.kind === "gate")!;

    stepIndex = visitIndex;

    steps.push({
      checkpoint: checkpointOf(navigationIndex, stepIndex, "visit"),
      kind: "visit",
      value: {
        result: (entryGate.value as { readonly result: GateResult }).result,
        ops: visited.flatMap((step) => (step.value as { readonly ops: string[] }).ops),
      },
    });
    stepIndex += 1;
  }

  steps.push({
    checkpoint: checkpointOf(navigationIndex, stepIndex, "final"),
    kind: "final",
    value: {
      memory: [...state.memory].sort(([left], [right]) => left.localeCompare(right)),
      factories: store ? 1 : 0,
      observers: 0,
      unhandled: [],
    },
  });

  return steps;
}

/** The navigation fields the next-visit probe uses. */
export const visitNavigation: Navigation = {
  page: "outside",
  team: 1,
  query: {},
  unrelated: false,
  outlet: false,
  fragment: false,
  fault: "none",
  late: false,
  peek: false,
  stale: false,
  outcome: { kind: "abort", when: "resolved" },
};

/** The kind of a step from its checkpoint name. */
function kindOf(checkpoint: string): string {
  return checkpoint.slice(checkpoint.indexOf(" ") + 1);
}

/**
 * Compares the trace's steps of `kinds`, in order, with the model's: the same checkpoints, each
 * with the same observation. A missing, extra or reordered step is a violation at the first place
 * the sequences part, so a history that took another path names where it did. Every law first
 * requires the driver to complete: a production throw that escapes a step is no law's expectation.
 */
export function checkSteps(
  trace: ReadonlyArray<Observation>,
  expected: readonly Step[],
  kinds: ReadonlySet<StepKind>,
  law: string,
): Verdict {
  const completed = trace.find((observation) => observation.checkpoint === "completed")?.value;

  if (completed !== true) {
    return violation("completed", `the history ended with ${String(completed)}`, law);
  }

  const actual = trace.filter((observation) =>
    kinds.has(kindOf(observation.checkpoint) as StepKind),
  );
  const wanted = expected.filter((step) => kinds.has(step.kind));

  for (let index = 0; index < Math.max(actual.length, wanted.length); index += 1) {
    const observed = actual.at(index);
    const owed = wanted.at(index);

    if (owed === undefined) {
      return violation(observed!.checkpoint, "a step the model doesn't expect", law);
    }

    if (observed === undefined) {
      return violation(owed.checkpoint, "a missing step", law);
    }

    if (observed.checkpoint !== owed.checkpoint) {
      return violation(owed.checkpoint, `step ${observed.checkpoint} in its place`, law);
    }

    const difference = differs(
      owed.checkpoint,
      law,
      observed.value,
      owed.value,
      "another observation",
    );

    if (difference) {
      return difference;
    }
  }

  return pass;
}

/** One navigation of a constructed history: the plan's defaults, ending with a commit. */
export function planNavigation(fields: Partial<Navigation> & Pick<Navigation, "page">): Navigation {
  return { ...visitNavigation, outcome: { kind: "end", variant: "once" }, ...fields };
}

/** Replaces the value of the `occurrence`th observation (from 1) of `kind` with `change(value)`. */
export function withStep(
  trace: ReadonlyArray<Observation>,
  kind: StepKind,
  change: (value: Record<string, unknown>) => Record<string, unknown>,
  occurrence = 1,
): ReadonlyArray<Observation> {
  let seen = 0;

  return trace.map((observation) => {
    if (!observation.checkpoint.endsWith(` ${kind}`)) {
      return observation;
    }

    seen += 1;

    if (seen !== occurrence) {
      return observation;
    }

    return { ...observation, value: change(observation.value as Record<string, unknown>) };
  });
}
