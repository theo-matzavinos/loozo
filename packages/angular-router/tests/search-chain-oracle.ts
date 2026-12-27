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

export type EndVariant =
  | "once"
  | "twice"
  | "wrong id"
  | "no success"
  | "replaced"
  | "reentered"
  | "advanced";

/**
 * A navigation an application starts synchronously from a router-event subscriber while this
 * navigation runs, in the orders Angular 22.3 delivers them to the store. A start-time interrupt
 * fires at an attempt's `NavigationStart`: `start` at the navigation's first attempt (`attempt:
 * "first"`, a continuation when the previous navigation redirected), at its restored attempt
 * (`"restored"`, fired only on a navigation that restored) or at the retry its handler's view
 * starts (`"retry"`, fired only on a navigation that recovered), `skip` at the restored attempt;
 * an end-time one at a `NavigationEnd` that commits once.
 *
 * Where the navigating subscriber was registered decides what the store receives first. A `late`
 * listener, registered after `provideSearchStorage()`, sees the attempt's `NavigationStart` after
 * the store did. An `early` one, registered before it, navigates before the store has seen that
 * start: Angular delivers the newer navigation's events to every subscriber at once, so the store
 * receives them first and the attempt's own `NavigationStart` only afterwards, while the newer
 * navigation (or, once Angular skipped it, none) is current.
 *
 * Angular ignores a navigation to the URL it is on (`onSameUrlNavigation: 'ignore'`): one whose
 * URL is exactly the committed URL, query and fragment included. A navigation to any other URL,
 * the same page with another query, fragment or team included, starts. Before any page's URL is
 * committed, Angular is on its initial URL, which no page here has.
 *
 * - `start`: during the attempt's `NavigationStart`, a navigation to `page`, bare. When that URL
 *   isn't the committed one, the store receives the newer `NavigationStart`, then (for an `early`
 *   listener) this attempt's own start, then this attempt's `SupersededByNewNavigation`
 *   cancellation, then the newer navigation runs to `outcome` (`deny`: its guard refuses its own
 *   restored values; `recover`: a resolver fails with a not-found the handler recognizes). When it
 *   is, Angular skips it, as for `skip` at `start`.
 * - `skip` at `start`: the same, to the committed URL: `NavigationSkipped` for the newer navigation
 *   while it is current, then (`early`) this attempt's own start with no navigation current, then
 *   this attempt's cancellation with no navigation current. With no page URL committed it doesn't
 *   fire: the current URL is Angular's initial one.
 * - `end`: a subscriber ahead of the store starts a navigation to `page` during this navigation's
 *   `NavigationEnd`: the store receives the newer `NavigationStart`, then this `NavigationEnd`
 *   with the newer navigation current, then the newer navigation runs to `outcome`. A `page` URL
 *   that is the URL this navigation just committed is skipped, as for `skip` at `end`.
 * - `skip` at `end`: the same, to the URL this navigation just committed: the store receives
 *   `NavigationSkipped` for the newer navigation, then this `NavigationEnd` with no navigation
 *   current, which commits as usual.
 * - `own skip`: controlled only, an order Angular 22.3 never produces (it emits both kinds of
 *   `NavigationSkipped` before that navigation's `NavigationStart`): the restored attempt
 *   ends in `NavigationSkipped` with its own id.
 * - `fail`: during the first `GuardRejected`, `NoDataFromResolver` or `NavigationError` of this
 *   navigation's chain, a subscriber navigates to `page`, bare, or with its page's first key when
 *   `fresh`. Angular cancels a refused or empty navigation once more with
 *   `SupersededByNewNavigation` while that cancellation is delivered; an error gets none. A `late`
 *   listener's store receives the failure first, then that cancellation, then the newer start. An
 *   `early` one's receives the cancellation, then the newer start, and the failure last, while the
 *   newer navigation (or, once Angular skipped it, none) is current. A newer URL that is the
 *   committed one gives its `NavigationSkipped` in the newer start's place. `nested` names the
 *   listener that navigates once more, to `page` bare, during the newer start: an `early` one
 *   makes the store receive that start first, then the newer one's, then the newer one's
 *   supersede cancellation; a `late` one gives the newer start, that start, then the cancellation.
 *   The navigation that runs last goes on to `outcome`.
 */
export type Interrupt =
  | { readonly kind: "none" }
  | {
      readonly kind: "start";
      readonly page: Exclude<Page, "outside">;
      readonly outcome: InterruptOutcome;
      readonly attempt: "first" | "restored" | "retry";
      readonly listener: Listener;
    }
  | {
      readonly kind: "end";
      readonly page: Exclude<Page, "outside">;
      readonly outcome: InterruptOutcome;
    }
  | { readonly kind: "skip"; readonly at: "start"; readonly listener: Listener }
  | { readonly kind: "skip"; readonly at: "end" }
  | { readonly kind: "own skip" }
  | {
      readonly kind: "fail";
      readonly page: Exclude<Page, "outside">;
      readonly outcome: InterruptOutcome;
      readonly listener: Listener;
      readonly nested: "none" | Listener;
      readonly fresh: boolean;
    };

/** Where the navigating subscriber was registered: before (`early`) or after the store. */
export type Listener = "early" | "late";

/** How the navigation an interrupt starts ends. */
export type InterruptOutcome = "end" | "deny" | "recover";

/**
 * How a navigation ends, on its last attempt. A restore adds an attempt: the first attempt's gate
 * redirects and Angular continues with the restored URL, which repeats every guard.
 *
 * - `end`: `NavigationEnd` and the commit. `twice` delivers it again; `wrong id` names another
 *   navigation as the last successful one; `no success` names none (controlled only: Angular
 *   sets the last successful navigation before every `NavigationEnd`); `reentered` starts a newer navigation during the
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
  /**
   * A `NavigationError` of another navigation arrives right after this navigation's own
   * cancellation or error, in the same delivery: one older than every navigation in the history,
   * or, controlled only, one newer than every navigation in it (Angular can't fail a newer
   * navigation before its recognize step yields).
   */
  readonly trailing: "none" | "older" | "newer";
  /** The application keeps the retry view it reads just before the outcome. */
  readonly peek: boolean;
  /**
   * While Angular delivers a refusal, empty data or error during this navigation, the storage
   * adapter's `forget` and Angular's `ErrorHandler` each read the retry view and call its
   * `forget()`: what code running inside a failing chain's own cleanup sees.
   */
  readonly reenter: boolean;
  /** After the outcome, the application calls `forget()` on every view it kept. */
  readonly stale: boolean;
  readonly interrupt: Interrupt;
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
      variant: fc.constantFrom(
        "twice",
        "wrong id",
        "no success",
        "replaced",
        "reentered",
        "advanced",
      ),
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

const interruptArbitrary: fc.Arbitrary<Interrupt> = fc.oneof(
  { weight: 6, arbitrary: fc.record({ kind: fc.constant("none") }) },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("start"),
      page: fc.constantFrom("team", "items", "other"),
      outcome: fc.constantFrom("end", "deny", "recover"),
      attempt: fc.constantFrom("first", "restored", "retry"),
      listener: fc.constantFrom("early", "late"),
    }),
  },
  fc.record({
    kind: fc.constant("end"),
    page: fc.constantFrom("team", "items", "other"),
    outcome: fc.constantFrom("end", "deny", "recover"),
  }),
  fc.record({
    kind: fc.constant("skip"),
    at: fc.constant("start"),
    listener: fc.constantFrom("early", "late"),
  }),
  fc.record({ kind: fc.constant("skip"), at: fc.constant("end") }),
  fc.record({ kind: fc.constant("own skip") }),
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("fail"),
      page: fc.constantFrom("team", "items", "other"),
      outcome: fc.constantFrom("end", "deny", "recover"),
      listener: fc.constantFrom("early", "late"),
      nested: fc.constantFrom("none", "early", "late"),
      fresh: fc.boolean(),
    }),
  },
) as fc.Arbitrary<Interrupt>;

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
  // "newer" is controlled only and never drawn. oracleProperty requires the arbitrary to take back
  // every constructed history, so the unmapper takes "newer" back through "older".
  trailing: fc.constantFrom<Navigation["trailing"]>("none", "older").map(
    (trailing) => trailing,
    (value): Navigation["trailing"] =>
      value === "newer" ? "older" : (value as Navigation["trailing"]),
  ),
  peek: fc.boolean(),
  reenter: fc.boolean(),
  stale: fc.boolean(),
  interrupt: interruptArbitrary,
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
  | "trailing"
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
 * A redirect chain as the model tracks it (SPEC §7 "Redirect chains" and "Retry"). Which chain an
 * attempt belongs to comes from the plan, never from the order events arrive in: a navigation's
 * attempts (its restored attempt, its retry) share its chain, and a plan navigation continues the
 * previous one's chain exactly when that one's own outcome was a redirect. `number` distinguishes
 * chains, so a kept view knows whether its chain still lives; the first restore records the
 * original attempt to rebuild its URL for a retry.
 */
interface ModelChain {
  readonly number: number;
  /**
   * Until its current navigation's outcome ends it, a continuation skipped before its start ends
   * it, or a navigation that doesn't continue it starts: one navigation runs at a time.
   */
  live: boolean;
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
  /** The URL Angular is on: the last committed navigation's final URL, or null before any. */
  committedUrl: string | null;
  /** Chain `n` is at index `n - 1`. */
  readonly chains: ModelChain[];
  /** The chain of every attempt Angular started, by navigation id. */
  readonly attemptChain: Map<number, number>;
  attempts: number;
  /** The navigation Angular's `currentNavigation()` names, which may belong to no chain. */
  current: number | null;
  readonly views: number[];
  ops: string[];
  reported: string[];
  /** What each forget and report inside a failure's cleanup saw (`Navigation.reenter`). */
  inside: string[];
}

function idOf(key: Key): StorageId {
  return keyFacts.find((facts) => facts.key === key)!.id;
}

/** The ordered model of one history: every step's expected observation. */
export function expectHistory(plan: History): Step[] {
  const state: ModelState = {
    memory: new Map(),
    committed: plan.from,
    committedUrl:
      plan.from === "initial" ? null : urlOf({ ...visitNavigation, page: plan.from }, []),
    chains: [],
    attemptChain: new Map(),
    attempts: 0,
    current: null,
    views: [],
    ops: [],
    reported: [],
    inside: [],
  };
  const steps: Step[] = [];
  const store = plan.provider !== "none";

  for (const [id, token] of Object.entries(plan.memory) as [StorageId, string][]) {
    const table: Readonly<Record<string, string>> = storedTexts[id];

    state.memory.set(id, table[token]);
  }

  let fault: Fault = "none";
  // The plan navigation under way, whose peek, late and interrupt fields its own attempts carry.
  let ongoing: Navigation = visitNavigation;
  // The chain the previous plan navigation's own redirect left for this one to continue.
  let continuation: number | undefined;
  // Whether the ongoing navigation's `fail` interrupt fired: once, at its chain's first failure.
  let failFired = false;
  // A failure's cleanup is under way and the ongoing navigation reenters it.
  let reentering = false;
  let navigationIndex = 0;
  let stepIndex = 0;

  const record = (kind: StepKind, value: Record<string, unknown>): void => {
    steps.push({
      checkpoint: checkpointOf(navigationIndex, stepIndex, kind),
      kind,
      value: {
        ...value,
        ops: state.ops,
        reported: state.reported,
        ...(state.inside.length > 0 ? { inside: state.inside } : {}),
      },
    });
    stepIndex += 1;
    state.ops = [];
    state.reported = [];
    state.inside = [];
  };

  // SPEC §7 "Retry": a failing chain's retry ends before its cleanup, so code running inside a
  // forget or a report of that cleanup reads no view, and its forget() can't forget again.
  const reenter = (where: string): void => {
    if (!reentering) {
      return;
    }

    const seen = view();

    state.inside.push(`${where}: ${seen === null ? "none" : seen.originalUrl}`);

    if (seen !== null) {
      forgetThrough(chainOf(state.current)!.number);
    }
  };

  // The adapter's operations (SPEC §7 "Storage"): the operation is recorded, then a planned
  // fault throws before memory changes, and the router reports a write or forget failure.
  const forget = (id: StorageId): void => {
    state.ops.push(`forget ${id}`);
    reenter(`forget ${id}`);

    if (fault === `forget ${id}`) {
      state.reported.push(`forget ${id}`);
      reenter(`report forget ${id}`);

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

  const newChain = (): number => {
    const number = state.chains.length + 1;

    state.chains.push({
      number,
      live: true,
      read: new Set(),
      restored: [],
      original: undefined,
      recovered: false,
    });

    return number;
  };

  const chainOf = (attempt: number | null): ModelChain | undefined => {
    const number = attempt === null ? undefined : state.attemptChain.get(attempt);

    return number === undefined ? undefined : state.chains[number - 1];
  };

  // SPEC §7 "Retry": a view exists while Angular's current navigation belongs to a live chain
  // that restored something and hasn't retried.
  const view = (): ViewDescription => {
    const chain = chainOf(state.current);

    if (!store || chain === undefined || !chain.live || chain.restored.length === 0) {
      return null;
    }

    if (chain.recovered) {
      return null;
    }

    return { originalUrl: chain.original!.url, frozen: true };
  };

  // Angular starts an attempt of `chainNumber`; any other live chain's navigation is superseded.
  const start = (chainNumber: number): void => {
    state.attempts += 1;
    state.current = state.attempts;
    state.attemptChain.set(state.attempts, chainNumber);

    for (const chain of state.chains) {
      if (chain.number !== chainNumber) {
        chain.live = false;
      }
    }

    record("start", { id: state.attempts, view: view() });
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

    const chain = chainOf(state.current)!;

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

  // A step that names its navigation, where a law needs to tell an older navigation's outcome
  // from a newer one's start.
  const named = (kind: StepKind, id: number | null, fields: Record<string, unknown> = {}): void => {
    record(kind, { id, ...fields, view: view() });
  };

  // An outcome of the current attempt that ends its chain (SPEC §7 "Redirect chains"): the
  // chain's own refusal, empty data or error forgets every id it restored, in restore order.
  const terminal = (
    kind: "deny" | "empty" | "error" | "abort" | "supersede",
    trailing: Navigation["trailing"] = "none",
  ): void => {
    const interrupt = ongoing.interrupt;
    const fails = kind === "deny" || kind === "empty" || kind === "error";

    if (interrupt.kind === "fail" && fails && !failFired) {
      failFired = true;
      failing(kind, interrupt);

      return;
    }

    const attemptId = state.current;
    const chain = chainOf(attemptId)!;

    // The chain ends before its own failure forgets what it restored.
    chain.live = false;

    if (fails) {
      reentering = ongoing.reenter;

      for (const id of chain.restored) {
        forget(id);
      }

      reentering = false;
    }

    state.current = null;

    if (kind === "supersede") {
      named(kind, attemptId);
    } else {
      event(kind);
    }

    // An outcome of a navigation that no chain holds forgets nothing, even while the chain that
    // just ended waits for its own (SPEC §7 "Redirect chains").
    if (trailing !== "none") {
      event("trailing");
    }
  };

  // A `Redirect` cancellation: its chain lives on into the attempt or navigation that continues it.
  const redirectCancel = (): void => {
    event("redirect");
  };

  const end = (navigation: Navigation, query: readonly QueryEntry[], variant: EndVariant): void => {
    const attemptId = state.current;

    if (variant === "once" || variant === "twice" || variant === "reentered") {
      commit(navigation, query);
    }

    chainOf(attemptId)!.live = false;
    state.committed = navigation.page;
    state.committedUrl = urlOf(navigation, query);
    state.current = null;
    named("end", attemptId);

    if (variant === "twice") {
      named("end", attemptId);
    }
  };

  const peek = (navigation: Navigation): void => {
    if (!navigation.peek) {
      return;
    }

    const seen = view();

    if (seen !== null) {
      state.views.push(chainOf(state.current)!.number);
    }

    record("peek", { view: seen });
  };

  // A view's forget() works while its chain lives and hasn't retried.
  const forgetThrough = (chainNumber: number): void => {
    const chain = state.chains[chainNumber - 1];

    if (!chain.live || chain.recovered) {
      return;
    }

    chain.recovered = true;

    for (const id of chain.restored) {
      forget(id);
    }
  };

  const runNewer = (navigation: Navigation): void => {
    const query = queryOf(navigation);

    proceed(navigation, urlOf(navigation, query), query, navigation.outcome, false, false);
  };

  /**
   * A subscriber navigates while Angular delivers the chain's first refusal, empty data or error
   * (see `Interrupt`). Wherever that failure reaches the store, before or after the newer
   * navigation's start, it is still the chain's own outcome, so it forgets every id the chain
   * restored, a chain that already retried included (SPEC §7 "Redirect chains"). The newer
   * navigation, and the one a nested listener starts during its start, each continue no
   * `Redirect`: each starts a chain of its own, and the one that runs last goes on. A nested
   * request to the committed URL is skipped instead, and still supersedes the newer navigation,
   * so none goes on.
   */
  const failing = (
    kind: "deny" | "empty" | "error",
    interrupt: Extract<Interrupt, { readonly kind: "fail" }>,
  ): void => {
    const older = state.current!;
    const chain = chainOf(older)!;
    const newer = failNavigation(interrupt);
    // A navigation to the committed URL is skipped (Angular's `onSameUrlNavigation: 'ignore'`).
    const skipped = urlOf(newer, queryOf(newer)) === state.committedUrl;
    const fail = (): void => {
      chain.live = false;
      reentering = ongoing.reenter;

      for (const id of chain.restored) {
        forget(id);
      }

      reentering = false;
      named(kind, older);
    };

    if (interrupt.listener === "late") {
      fail();
    }

    // Angular cancels a refused or empty navigation once more as the newer one supersedes it.
    if (kind !== "error") {
      chain.live = false;
      named("supersede", older);
    }

    let running: Navigation | undefined;

    if (skipped) {
      state.attempts += 1;
      state.current = state.attempts;
      named("skip", state.attempts);
      state.current = null;
    } else if (interrupt.nested === "none") {
      start(newChain());
      running = newer;
    } else {
      const nested = interruptNavigation(interrupt);
      const nestedSkipped = urlOf(nested, queryOf(nested)) === state.committedUrl;
      let displaced: number;

      if (interrupt.nested === "late") {
        start(newChain());
        displaced = state.attempts;
      } else {
        state.attempts += 1;
        displaced = state.attempts;
        state.attemptChain.set(displaced, newChain());
      }

      if (nestedSkipped) {
        // Skipped while the newer navigation's start is delivered; it belongs to no chain.
        state.attempts += 1;
        state.current = state.attempts;
        named("skip", state.attempts);
        state.current = null;
      } else {
        start(newChain());
        running = nested;
      }

      if (interrupt.nested === "early") {
        named("start", displaced);
      }

      named("supersede", displaced);
    }

    if (interrupt.listener === "early") {
      fail();
    }

    if (running !== undefined) {
      runNewer(running);
    }
  };

  /**
   * Angular starts an attempt of `chainNumber`, as the plan decides, and a subscriber navigates
   * during its `NavigationStart` (see `Interrupt`): to `newer`, or to the committed URL, which
   * Angular skips. A late listener's store has received this attempt's start already; an early
   * listener's receives the newer navigation's start or skip first and this start afterwards,
   * while the newer navigation, or none, is current. Either way the newer navigation supersedes
   * this attempt, whose chain ends forgetting nothing, and starts a chain of its own: it continues
   * no `Redirect` (SPEC §7 "Redirect chains").
   */
  const interrupted = (
    chainNumber: number,
    newer: Navigation | undefined,
    listener: Listener,
  ): void => {
    let older: number;

    if (listener === "late") {
      start(chainNumber);
      older = state.attempts;
    } else {
      state.attempts += 1;
      older = state.attempts;
      state.attemptChain.set(older, chainNumber);
    }

    if (newer === undefined) {
      // The skipped navigation is current but belongs to no chain.
      state.attempts += 1;
      state.current = state.attempts;
      named("skip", state.attempts);
      state.current = null;
    } else {
      start(newChain());
    }

    if (listener === "early") {
      named("start", older);
    }

    if (newer === undefined) {
      // Read by a subscriber ahead of the store as the cancellation arrives.
      const before = view();

      chainOf(older)!.live = false;
      named("supersede", older, { before });

      return;
    }

    named("supersede", older);
    runNewer(newer);
  };

  /**
   * Runs one attempt and the attempts that continue it within the navigation: the restored attempt
   * after a restore, and the retry after a recovery. `own` is false for the retry and for a
   * navigation an interrupt starts, which carry no peek, late or interrupt of their own, except a
   * start interrupt at the retry of a plan navigation's recovery (`retrying`).
   */
  const attempt = (
    navigation: Navigation,
    url: string,
    query: QueryEntry[],
    outcome: Outcome,
    restoredAttempt: boolean,
    own: boolean,
    chainNumber: number,
    retrying = false,
  ): void => {
    const interrupt = ongoing.interrupt;
    const at = retrying ? "retry" : own ? (restoredAttempt ? "restored" : "first") : undefined;

    if (interrupt.kind === "start" && interrupt.attempt === at) {
      const newer = interruptNavigation(interrupt);
      // A navigation to the committed URL is skipped (Angular's `onSameUrlNavigation: 'ignore'`).
      const skipped = urlOf(newer, queryOf(newer)) === state.committedUrl;

      interrupted(chainNumber, skipped ? undefined : newer, interrupt.listener);

      return;
    }

    if (
      own &&
      restoredAttempt &&
      interrupt.kind === "skip" &&
      interrupt.at === "start" &&
      state.committedUrl !== null
    ) {
      interrupted(chainNumber, undefined, interrupt.listener);

      return;
    }

    start(chainNumber);

    if (own && restoredAttempt && interrupt.kind === "own skip") {
      // A skip ends the chain and forgets nothing (SPEC §7 "Redirect chains").
      const attemptId = state.current;

      chainOf(attemptId)!.live = false;
      state.current = null;
      named("skip", attemptId);

      return;
    }

    proceed(navigation, url, query, outcome, restoredAttempt, own);
  };

  // The rest of an attempt after its start: the gate, then the outcome.
  const proceed = (
    navigation: Navigation,
    url: string,
    query: QueryEntry[],
    outcome: Outcome,
    restoredAttempt: boolean,
    own: boolean,
  ): void => {
    const chainNumber = chainOf(state.current)!.number;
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
          chainNumber,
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

    const interrupt = ongoing.interrupt;
    const endInterrupt =
      interrupt.kind === "end" || (interrupt.kind === "skip" && interrupt.at === "end");

    if (own && endInterrupt && effective.kind === "end" && effective.variant === "once") {
      // Angular installed this navigation's state; a subscriber ahead of the store navigates.
      const older = state.current;
      const committedUrl = urlOf(navigation, query);
      const newer = interrupt.kind === "end" ? interruptNavigation(interrupt) : undefined;

      state.committed = navigation.page;
      state.committedUrl = committedUrl;

      if (newer === undefined || urlOf(newer, queryOf(newer)) === committedUrl) {
        // To the URL just committed: Angular skips it; this NavigationEnd then arrives with no
        // navigation current and commits as usual.
        state.attempts += 1;
        state.current = state.attempts;
        named("skip", state.attempts);
        state.current = null;
        commit(navigation, query);
        chainOf(older)!.live = false;
        named("end", older);
      } else {
        // The newer navigation's start arrives first. This NavigationEnd still commits.
        start(newChain());
        commit(navigation, query);
        named("end", older);
        runNewer(newer);
      }
    } else if (effective.kind === "end") {
      end(navigation, query, effective.variant);
    } else if (effective.kind === "redirect") {
      redirectCancel();
      continuation = chainNumber;
    } else if (effective.kind === "recover") {
      recover(effective.then, own);
    } else if (effective.kind !== "skip") {
      terminal(effective.kind, own ? ongoing.trailing : "none");
    }
  };

  // SPEC §7 "Retry": the handler's view forgets every restored id and retries the chain's
  // original URL; without a view, the not-found error fails the navigation.
  const recover = (then: "end" | "recover" | "redirect", own: boolean): void => {
    const seen = view();

    if (seen === null) {
      record("recover", { view: null, after: null, again: [] });
      terminal("error");

      return;
    }

    const chain = chainOf(state.current)!;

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

    attempt(
      original.navigation,
      original.url,
      original.query,
      retry,
      false,
      false,
      chain.number,
      own,
    );
  };

  for (const [index, navigation] of plan.navigations.entries()) {
    navigationIndex = index;
    stepIndex = 0;
    fault = navigation.fault;
    ongoing = navigation;
    failFired = false;

    const continues = continuation;

    continuation = undefined;

    if (navigation.outcome.kind === "skip") {
      // A navigation that never starts: only a continuation skipped before its start ends the chain.
      state.attempts += 1;

      if (continues !== undefined) {
        state.chains[continues - 1].live = false;
      }

      state.current = null;
      named("skip", state.attempts);
    } else {
      const query = queryOf(navigation);

      attempt(
        navigation,
        urlOf(navigation, query),
        query,
        navigation.outcome,
        false,
        true,
        continues ?? newChain(),
      );
    }

    if (navigation.stale) {
      for (const chainNumber of state.views) {
        forgetThrough(chainNumber);
      }

      record("stale", {});
    }
  }

  fault = "none";
  ongoing = visitNavigation;
  navigationIndex = plan.navigations.length;
  stepIndex = 0;

  // The next visit: commit /outside, then enter each owner's page bare and abort. A visit is one
  // observation: the entry gate's result and every storage operation the visit caused.
  for (const page of ["items", "other"] as const) {
    const mark = steps.length;
    const visitIndex = stepIndex;

    start(newChain());
    end({ ...visitNavigation, page: "outside" }, [], "once");
    start(newChain());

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

const interruptOutcomes: Readonly<Record<InterruptOutcome, Outcome>> = {
  end: { kind: "end", variant: "once" },
  deny: { kind: "deny", when: "restored" },
  recover: { kind: "recover", then: "end" },
};

/** The navigation an interrupt starts: its page bare, with no flags of its own. */
export function interruptNavigation(
  interrupt: Extract<Interrupt, { readonly page: Page }>,
): Navigation {
  return {
    ...visitNavigation,
    page: interrupt.page,
    outcome: interruptOutcomes[interrupt.outcome],
  };
}

/**
 * The navigation a `fail` interrupt starts: its page, bare, or with the page's first remembered
 * key at its first URL value when `fresh`.
 */
export function failNavigation(
  interrupt: Extract<Interrupt, { readonly kind: "fail" }>,
): Navigation {
  const navigation = interruptNavigation(interrupt);

  if (!interrupt.fresh) {
    return navigation;
  }

  const key = pageKeys[interrupt.page][0];

  return { ...navigation, query: { [key]: Object.keys(urlValues[key])[0] } };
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
  trailing: "none",
  peek: false,
  reenter: false,
  stale: false,
  interrupt: { kind: "none" },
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

/**
 * Whether navigation `index`'s steps hold `sequence` as consecutive kinds: how a law's `reached`
 * tells that an interrupt fired, since one fires only on an attempt that restored.
 */
export function stepsInclude(
  expected: readonly Step[],
  index: number,
  sequence: readonly StepKind[],
): boolean {
  const kinds = expected
    .filter((step) => step.checkpoint.startsWith(`n${index}.`))
    .map((step) => step.kind);

  return kinds.some((_, start) => sequence.every((kind, offset) => kinds[start + offset] === kind));
}

/** The navigation id a step names (start, end, skip and supersede steps name one). */
function stepId(step: Step): number | null | undefined {
  return (step.value as { readonly id?: number | null }).id;
}

/**
 * Whether navigation `index`'s steps hold a step of `kind` that names an older navigation right
 * after `first` names a newer one: a `start` (or `skip`) of a navigation that began while the
 * older one ran, then the older one's `kind`. Adjacent kinds alone don't show it: a navigation's
 * own start followed by its own end names one id twice.
 */
export function olderAfterNewer(
  expected: readonly Step[],
  index: number,
  first: "start" | "skip",
  kind: "start" | "supersede" | "end",
): boolean {
  const own = expected.filter((step) => step.checkpoint.startsWith(`n${index}.`));

  return own.some((step, at) => {
    const previous = own[at - 1];

    if (at === 0 || step.kind !== kind || previous.kind !== first) {
      return false;
    }

    const older = stepId(step);
    const newer = stepId(previous);

    return typeof older === "number" && typeof newer === "number" && newer > older;
  });
}

/** A start that reached the store after a newer navigation's start or skip: an early listener's order. */
export interface DisplacedStart {
  /** The plan navigation whose steps hold it. */
  readonly navigation: number;
  /** Whether the displaced attempt continues a chain: a `Redirect` cancellation came just before. */
  readonly continuation: boolean;
  /** Whether Angular skipped the newer navigation, so none was current. */
  readonly skipped: boolean;
  /** The steps after it within its plan navigation. */
  readonly after: readonly Step[];
}

/**
 * Every `start` step that names an older navigation right after a `start` or `skip` naming a
 * newer one. Read from the steps' ids, so a navigation's own start and outcome never count.
 */
export function displacedStarts(expected: readonly Step[]): DisplacedStart[] {
  const found: DisplacedStart[] = [];

  for (const [at, step] of expected.entries()) {
    const previous = expected[at - 1];
    const older = stepId(step);
    const newer = previous === undefined ? undefined : stepId(previous);

    if (
      step.kind !== "start" ||
      (previous?.kind !== "start" && previous?.kind !== "skip") ||
      typeof older !== "number" ||
      typeof newer !== "number" ||
      newer <= older
    ) {
      continue;
    }

    // A kept view's forget() after the previous plan navigation's redirect sits between them.
    let before = at - 2;

    while (expected[before]?.kind === "stale") {
      before -= 1;
    }

    const prefix = step.checkpoint.slice(0, step.checkpoint.indexOf(".") + 1);

    found.push({
      navigation: Number(prefix.slice(1, -1)),
      continuation: expected[before]?.kind === "redirect",
      skipped: previous.kind === "skip",
      after: expected.slice(at + 1).filter((later) => later.checkpoint.startsWith(prefix)),
    });
  }

  return found;
}

/** Whether navigation `index`'s steps hold a `start` and then a `skip` naming the same navigation. */
export function skippedAfterOwnStart(expected: readonly Step[], index: number): boolean {
  const own = expected.filter((step) => step.checkpoint.startsWith(`n${index}.`));

  return own.some(
    (step, at) =>
      at > 0 &&
      step.kind === "skip" &&
      own[at - 1].kind === "start" &&
      stepId(step) === stepId(own[at - 1]),
  );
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

/** A failure step a `fail` interrupt delivered: it names its navigation, unlike other failures. */
export interface InterruptedFailure {
  /** The plan navigation whose steps hold it. */
  readonly navigation: number;
  readonly kind: "deny" | "empty" | "error";
  /** Newer starts that reached the store before it: none for a late listener's order. */
  readonly newerStarts: number;
  /** Whether Angular skipped the newer navigation before it reached the store. */
  readonly skipped: boolean;
  /** The ids it forgot. */
  readonly forgot: readonly string[];
  /** The steps before it within its plan navigation. */
  readonly before: readonly Step[];
  /** The steps after it within its plan navigation. */
  readonly after: readonly Step[];
}

/**
 * Every refusal, empty data or error step that names its navigation, with the newer starts and
 * skips that reached the store before it, read from the steps' ids.
 */
export function interruptedFailures(expected: readonly Step[]): InterruptedFailure[] {
  const found: InterruptedFailure[] = [];

  for (const step of expected) {
    const older = stepId(step);

    if (
      (step.kind !== "deny" && step.kind !== "empty" && step.kind !== "error") ||
      older === null ||
      older === undefined
    ) {
      continue;
    }

    const prefix = step.checkpoint.slice(0, step.checkpoint.indexOf(".") + 1);
    const own = expected.filter((later) => later.checkpoint.startsWith(prefix));
    const at = own.indexOf(step);
    const before = own.slice(0, at);
    const newer = before.filter((earlier) => {
      const id = stepId(earlier);

      return (
        (earlier.kind === "start" || earlier.kind === "skip") &&
        typeof id === "number" &&
        id > older
      );
    });

    found.push({
      navigation: Number(prefix.slice(1, -1)),
      kind: step.kind,
      newerStarts: newer.filter((earlier) => earlier.kind === "start").length,
      skipped: newer.some((earlier) => earlier.kind === "skip"),
      forgot: (step.value as { readonly ops: string[] }).ops
        .filter((op) => op.startsWith("forget "))
        .map((op) => op.slice("forget ".length)),
      before,
      after: own.slice(at + 1),
    });
  }

  return found;
}
