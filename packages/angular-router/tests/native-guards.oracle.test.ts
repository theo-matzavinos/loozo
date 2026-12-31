/**
 * This oracle owns what a generated record's matching guards do when Angular invokes them: which
 * of them parse inputs or call authored callbacks, what those callbacks receive and what each
 * guard hands back to Angular. It owns `_generated/src/callbacks.ts#callbacks`'s `canMatch`
 * adapters, `_generated/src/owned.ts#owned`'s, and the matching inputs they read in
 * `_generated/src/inputs.ts`.
 *
 * ```ts
 * // route items/$id, canMatch([first, second]), onInvalidParams(handler); claims home | team : | docs **
 * group.canMatch.map((guard) => guard(config, url("HOME"), partial))     // → false ×4: no parse, no call
 * route.canMatch.map((guard) => guard(config, url("items/7"), partial))  // → true, then first's and second's
 *                                                                        //   own results, unchanged
 * route.canMatch[0](config, url("items/bad"), partial)                   // → handler's UrlTree or
 *                                                                        //   RedirectCommand; true → TypeError
 * route.canMatch[1](config, url("items/bad"), partial)                   // → false, first never called
 * ```
 *
 * Why does an authored `canMatch` that returned a `UrlTree` still run on a URL its group doesn't
 * own, or for a param its codec refuses? It mustn't, and it isn't obvious why it could: Angular
 * calls every `canMatch` guard of a candidate, even after one refused, and takes the first
 * non-true result. So each adapter must check eligibility itself. An adapter that skips the check
 * calls an authored guard with inputs it was promised never to see, and a redirect it returns
 * wins over the group's refusal.
 *
 * Three parts decide. Eligibility: a group's claims fit the remaining segments, and an `onlyAtEnd`
 * leaf has no primary segment left. The partial snapshot: Angular passes one to all of a
 * candidate's guards, so everything parsed from it, path and search, failure included, is parsed
 * once and shared. The adapters: the generated matching guard first (it parses, then refuses or
 * defers to `onInvalidParams`), then one per authored callback, in order.
 *
 * The law. Matching guards: for every candidate and each invocation of its matching guards,
 * eligibility controls all parsing and calls: an ineligible candidate refuses at every adapter with
 * no parse, no extension input and no authored call. An eligible candidate shares, per partial
 * snapshot, one local path parse, then one effective search parse, and one container of inputs for
 * its authored callbacks; a fresh snapshot parses again. The adapters preserve the order,
 * Angular's arguments, injection context, effects, outcomes and failures of the callbacks that may
 * run: invalid local params refuse every authored adapter, and the generated guard returns `false`
 * or what `onInvalidParams` delivers, rejecting `true` or any other value with a TypeError; a
 * thenable parse fails every guard with one TypeError; an authored callback's result or throw comes
 * back as itself. An eligible candidate whose record carries another declaration's facts, or none,
 * fails every adapter that reads inputs with the wiring error naming its own destination, before
 * any parse or call. (SPEC §8 "Guard adaptation" and "Matching", and "Check the exact record before
 * parsing/callback invocation"; §7 "Input ownership and errors", "Sharing" and the wiring errors;
 * §11 `onlyAtEnd`; decision by Theophilos Matzavinos (GitHub theo-matzavinos),
 * 2026-12-17: rule C of the native records design, with the approved search-reading rules; and
 * his decision of 2026-12-19 to check a diagnostic's class, timing and relevant id, not its
 * wording.)
 *
 * How the oracle knows: codecs, callbacks, the handler and the extension's `input` are scripted by
 * the plan, so the model predicts every parse, call and result from the plan alone: a raw text
 * names what its codec does (a value, undefined, a throw or a thenable), each callback has a drawn
 * result, and values and failures are named tokens. The model walks the same invocations Angular
 * would make, keeping per-snapshot memo cells as the §7 sharing rule describes; it never reads
 * production. The driver builds real route copies and records, calls each adapter inside an
 * injection context in the drawn order (forward, reverse, rotated), on fresh or reused partial
 * snapshots, and records a log of parses, extension input, handler and authored calls (with
 * argument identities, the injected value and the inputs: container, maps, values, freezing),
 * then each result by identity, awaiting only results it doesn't know (the handler's deliveries).
 *
 * Limits: Angular's own scheduling (which guard result wins, cancellation, the next candidate) is
 * the application proofs'. Activation callbacks, resolver keys and the title are the records
 * oracle's. A drawn thenable search value is the only search value parsed in its snapshot, since
 * the order keys are parsed in isn't promised. Whether a thenable's rejection is handled is seen
 * only through Vitest's unhandled-rejection report, not by a law. Records have at most three local
 * segments and a catchall, three own search keys and one inherited one, three authored callbacks.
 * A wrong record is drawn as another declaration's facts or none on the candidate's own config.
 * Matching guards run only on snapshots Angular delivers, which start with its own root route, so
 * no generated record at index 0 is drawn here (hydration's seed chain, which has one, is the
 * records oracle's).
 */
import "@angular/compiler";
import { InjectionToken, Injector, runInInjectionContext } from "@angular/core";
import { RedirectCommand, UrlSegment, UrlTree, convertToParamMap } from "@angular/router";
import { differs, oracleProperty, pass, type Observation } from "@tanstack/oracles";
import fc from "fast-check";
import { isObservable, of, throwError, type Observable } from "rxjs";
import {
  arrayParam,
  createRouteFactory,
  defineDestination,
  defineRoute,
  routeOf,
  withFallback,
} from "../_core/src/index.js";
import { callbacks } from "../_generated/src/callbacks.js";
import { owned } from "../_generated/src/owned.js";
import { record, resolverKeys } from "../_generated/src/record.js";
import {
  Labels,
  angularDevMode,
  at,
  behaviourOf,
  contributionView,
  errorClass,
  fieldsOf,
  groupOwns,
  injectedLabel,
  judged,
  namesRecord,
  readSearchKey,
  restoreAngularDevMode,
  searchParses,
  segmentWords,
  staticWords,
  type Claim,
  type Observe,
  type SearchKind,
  type Subject,
} from "./native-oracle.js";

restoreAngularDevMode();

const law = "matching guards";
// §7: an input error is an Error with source, key and reason, of no exported class.
const inputError = "Error subclass";

// ---------------------------------------------------------------------------------------------
// The history grammar.

// Raw texts name their codec's behaviour (see `behaviourOf`): values are common, the rest rarer.
const raws = ["v1", "v2", "v3", "u1", "t1", "p1"] as const;
const rawDraw = fc.constantFrom(...raws);
// Static path words: legal authored segments (§3), so no slash.
const pathWords = staticWords;

const tokenDraw = fc.oneof(
  fc.record({ word: fc.constantFrom(...pathWords) }),
  fc.record({ scalar: fc.constantFrom("a", "b"), raw: rawDraw }),
);
const queryShapes = ["missing", "one", "two", "non-string"] as const;
const searchDraw = fc.record({
  kind: fc.constantFrom<SearchKind>("plain", "fallback", "array"),
  shape: fc.constantFrom(...queryShapes),
  first: rawDraw,
  second: rawDraw,
});
const results = [
  "true",
  "false",
  "tree",
  "command",
  "promise",
  "stream",
  "throw",
  "undefined",
] as const;
const handlerResults = ["false", "tree", "command", "true", "other", "throw"] as const;
const modes = ["now", "promise", "stream"] as const;
const shapes = ["plain", "onlyAtEnd", "group", "bare group"] as const;
const extensions = ["none", "members", "throws", "names params", "names search"] as const;
const malformations = ["none", "non-string", "short"] as const;
const orders = ["forward", "reverse", "rotate"] as const;
const wirings = ["foreign", "missing"] as const;

const claimDraw = fc.record({
  words: fc.array(fc.oneof(fc.constantFrom(...staticWords), fc.constant(":")), { maxLength: 2 }),
  rest: fc.boolean(),
});

const historyDraw = fc.record({
  shape: fc.constantFrom(...shapes),
  path: fc.array(tokenDraw, { maxLength: 3 }),
  catchall: fc.option(fc.array(rawDraw, { maxLength: 2 }), { nil: null }),
  malformed: fc.constantFrom(...malformations),
  extra: fc.array(fc.constantFrom(...segmentWords), { maxLength: 2 }),
  own: fc.array(searchDraw, { maxLength: 3 }),
  inherited: fc.option(searchDraw, { nil: null }),
  parentParam: fc.boolean(),
  authored: fc.array(fc.constantFrom(...results), { maxLength: 3 }),
  handler: fc.option(
    fc.record({ result: fc.constantFrom(...handlerResults), mode: fc.constantFrom(...modes) }),
    { nil: null },
  ),
  extension: fc.constantFrom(...extensions),
  others: fc.boolean(),
  claims: fc.array(claimDraw, { maxLength: 3 }),
  // A group's remaining URL: a claim filled in (fits), the same one word longer, or free words.
  groupUrl: fc.record({
    claim: fc.nat(2),
    fill: fc.array(fc.constantFrom(...segmentWords), { maxLength: 2 }),
    longer: fc.boolean(),
  }),
  rounds: fc.array(fc.record({ fresh: fc.boolean(), order: fc.constantFrom(...orders) }), {
    minLength: 1,
    maxLength: 3,
  }),
  // Which record facts the candidate's native record carries: its own, another declaration's
  // (a copy's adapters spread into the wrong record), or none (a hand-written native record).
  wiring: fc.oneof(
    { arbitrary: fc.constant("own" as const), weight: 6 },
    { arbitrary: fc.constantFrom(...wirings), weight: 2 },
  ),
});
type History = typeof historyDraw extends fc.Arbitrary<infer H> ? H : never;

// ---------------------------------------------------------------------------------------------
// The plan: the history resolved into the record, its URL, its search and its invocations.

type Token =
  | { readonly kind: "static"; readonly word: string }
  | { readonly kind: "scalar"; readonly name: string; readonly raw: string }
  | { readonly kind: "catchall"; readonly raws: readonly string[] };

interface SearchKey {
  readonly key: string;
  readonly kind: SearchKind;
  readonly values: readonly unknown[];
}

interface Plan {
  readonly shape: History["shape"];
  readonly tokens: readonly Token[];
  /** Whether the record's own path has a param: the generated guard and `onInvalidParams`. */
  readonly local: boolean;
  /** The partial snapshot's consumed segments, as Angular would hand them over or malformed. */
  readonly url: readonly unknown[];
  readonly malformed: History["malformed"];
  /** The remaining segments `canMatch` receives. */
  readonly segments: readonly string[];
  readonly search: readonly SearchKey[];
  readonly parentParam: boolean;
  readonly authored: History["authored"];
  readonly handler: History["handler"];
  readonly extension: History["extension"];
  readonly others: boolean;
  readonly claims: readonly Claim[];
  readonly wiring: History["wiring"];
  readonly rounds: readonly {
    readonly snapshot: number;
    readonly order: History["rounds"][number]["order"];
  }[];
}

function queryValues({ shape, first, second }: History["own"][number]): readonly unknown[] {
  switch (shape) {
    case "missing":
      return [];
    case "one":
      return [first];
    case "two":
      return [first, second];
    default:
      return [7];
  }
}

/** A path token as Angular hands it over: its word, its raw value or the catchall's raws. */
function tokenRaws(token: Token): readonly unknown[] {
  if (token.kind === "static") {
    return [token.word];
  }

  if (token.kind === "scalar") {
    return [token.raw];
  }

  return token.raws;
}

/** A path token as the declaration spells it. */
function tokenSpelling(token: Token): string {
  if (token.kind === "static") {
    return token.word;
  }

  if (token.kind === "scalar") {
    return `$${token.name}`;
  }

  return "$rest[]";
}

/** Whether the candidate may match: `onlyAtEnd` with nothing left, or a group that owns the URL. */
function eligibleFor(plan: Plan): boolean {
  if (plan.shape === "onlyAtEnd") {
    return plan.segments.length === 0;
  }

  if (plan.shape === "group" || plan.shape === "bare group") {
    return groupOwns(plan.claims, plan.segments);
  }

  return true;
}

/** What an authored adapter's drawn result becomes in the round's outcomes. */
function authoredOutcome(result: History["authored"][number], index: number): string {
  if (result === "throw") {
    return `threw throw:${index}`;
  }

  if (result === "true" || result === "false") {
    return `boolean:${result}`;
  }

  if (result === "undefined") {
    return "undefined";
  }

  return `${result}:${index}`;
}

function resolve(h: History): Plan {
  const grouped = h.shape === "group" || h.shape === "bare group";
  const tokens: Token[] = [];

  if (h.shape === "plain") {
    for (const token of h.path) {
      if ("word" in token) {
        tokens.push({ kind: "static", word: token.word });
      } else {
        tokens.push({ kind: "scalar", name: token.scalar, raw: token.raw });
      }
    }

    if (h.catchall !== null) {
      tokens.push({ kind: "catchall", raws: h.catchall });
    }
  }

  const local = tokens.some((token) => token.kind !== "static");
  const url: unknown[] = tokens.flatMap(tokenRaws);
  let malformed: History["malformed"] = "none";
  const firstParam = tokens.findIndex((token) => token.kind !== "static");
  const firstPosition = tokens
    .slice(0, Math.max(firstParam, 0))
    .reduce((sum, token) => sum + (token.kind === "catchall" ? token.raws.length : 1), 0);

  if (h.malformed === "non-string" && firstParam >= 0 && firstPosition < url.length) {
    url[firstPosition] = 7;
    malformed = "non-string";
  } else if (h.malformed === "short" && tokens.at(-1)?.kind === "scalar") {
    url.pop();
    malformed = "short";
  }

  const claims = h.claims.map(({ words, rest }): Claim => (rest ? [...words, "**"] : words));
  let segments: readonly string[] = [];

  if (h.shape === "plain") {
    segments = [...url.map((part) => (typeof part === "string" ? part : "7")), ...h.extra];
  } else if (h.shape === "onlyAtEnd") {
    segments = h.extra;
  } else {
    const claim = claims.length === 0 ? [] : claims[h.groupUrl.claim % claims.length];
    const filled: string[] = [];
    const fill = h.groupUrl.fill;

    for (const [index, token] of claim.entries()) {
      if (token === "**") {
        filled.push(...fill);
      } else {
        filled.push(token === ":" ? (fill[index % Math.max(fill.length, 1)] ?? "x") : token);
      }
    }

    segments = h.groupUrl.longer ? [...filled, ...h.extra, "x"] : filled;
  }

  // Effective search: the parent's key, then the record's own. A thenable value is drawn alone:
  // the order keys parse in isn't promised, so no other key may parse in a snapshot where one does.
  let search: SearchKey[] = [];

  if (h.shape !== "bare group") {
    if (h.inherited !== null) {
      search.push({ key: "p", kind: h.inherited.kind, values: queryValues(h.inherited) });
    }

    for (const [index, draw] of h.own.entries()) {
      search.push({ key: `q${index}`, kind: draw.kind, values: queryValues(draw) });
    }
  }

  const thenable = search.find((key) =>
    searchParses(key.kind, key.values).some((raw) => behaviourOf(raw) === "thenable"),
  );

  if (thenable !== undefined) {
    search = search.map((key) => (key === thenable ? key : { ...key, values: [] }));
  }

  let snapshot = -1;
  const rounds = h.rounds.map(({ fresh, order }) => {
    if (fresh || snapshot < 0) {
      snapshot += 1;
    }

    return { snapshot, order };
  });

  return {
    shape: h.shape,
    tokens,
    local,
    url,
    malformed,
    segments: grouped || h.shape === "onlyAtEnd" || h.shape === "plain" ? segments : [],
    search,
    parentParam: h.parentParam && h.shape !== "bare group",
    authored: h.shape === "bare group" ? [] : h.authored,
    handler: h.shape === "plain" && local ? h.handler : null,
    extension: h.shape === "bare group" ? "none" : h.extension,
    others: h.others && h.shape === "group",
    claims: grouped ? claims : [],
    wiring: h.wiring,
    rounds,
  };
}

// ---------------------------------------------------------------------------------------------
// The model.

/** One entry of the log the driver keeps, in the order things happen. */
type Entry =
  | { readonly e: "path"; readonly key: string; readonly raw: string }
  | { readonly e: "search" }
  | { readonly e: "observed"; readonly thenable: string }
  | { readonly e: "input"; readonly chain: readonly string[]; readonly injected: string }
  | {
      readonly e: "handler";
      readonly error: ErrorView;
      readonly args: readonly boolean[];
      readonly injected: string;
    }
  | {
      readonly e: "authored";
      readonly index: number;
      readonly inputs: InputsView;
      readonly args: readonly boolean[];
      readonly injected: string;
    };

interface ErrorView {
  readonly label: string;
  readonly class: string;
  readonly source: unknown;
  readonly key: unknown;
  readonly reason: unknown;
  readonly cause: string;
}

/** What an authored callback's inputs container shows: labels, keys, values and freezing. */
interface InputsView {
  readonly container: string;
  readonly frozen: boolean;
  readonly keys: readonly string[];
  readonly params: string;
  readonly paramsFrozen: boolean;
  readonly paramValues: readonly (readonly [string, unknown])[];
  readonly search: string;
  readonly searchFrozen: boolean;
  readonly searchValues: readonly (readonly [string, unknown])[];
  readonly member: string;
}

/** A list value: its element labels and whether the array is frozen. */
interface ListView {
  readonly list: readonly string[];
  readonly frozen: boolean;
}

interface Round {
  readonly outcomes: readonly string[];
  readonly log: readonly Entry[];
}

interface Expected {
  readonly adapters: number | "no slot";
  readonly rounds: readonly Round[];
  readonly parses: Readonly<Record<string, readonly string[]>>;
  readonly passthrough: unknown;
  readonly states: readonly string[];
}

/** A failure the model predicts: named the first time it is seen, as the driver names it. */
interface Failure {
  readonly class: string;
  label?: string;
}

type Parsed =
  | { readonly value: unknown }
  | { readonly failure: Failure }
  | { readonly token: string };

/** Which adapters a candidate has, in `canMatch` order. */
type Adapter =
  | { readonly kind: "ownership" }
  | { readonly kind: "generated" }
  | { readonly kind: "authored"; readonly index: number };

function adaptersOf(plan: Plan): readonly Adapter[] {
  const list: Adapter[] = [];

  if (plan.shape === "group" || plan.shape === "bare group") {
    list.push({ kind: "ownership" });
  }

  // §8 "Matching": a generated guard for a local param or any effective search, first.
  if (plan.local || plan.search.length > 0) {
    list.push({ kind: "generated" });
  }

  plan.authored.forEach((_, index) => list.push({ kind: "authored", index }));

  return list;
}

function orderOf<T>(list: readonly T[], order: Plan["rounds"][number]["order"]): readonly T[] {
  if (order === "reverse") {
    return [...list].reverse();
  }

  if (order === "rotate" && list.length > 1) {
    return [...list.slice(1), list[0]];
  }

  return list;
}

function model(plan: Plan): Expected {
  const adapters = adaptersOf(plan);
  const counts: Record<string, number> = {};
  const parses: Record<string, string[]> = {};
  const named = new Map<string, number>();
  // Per-snapshot memo cells (§7 "Sharing", §8 "Matching").
  const pathCells = new Map<number, PathCell>();
  const searchCells = new Map<number, SearchCell>();
  const extensionCells = new Map<number, Parsed>();
  let members = 0;
  let inputCalls = 0;

  const name = (failure: Failure): string => {
    if (failure.label === undefined) {
      const count = (named.get(failure.class) ?? 0) + 1;

      named.set(failure.class, count);
      failure.label = `${failure.class}#${count}`;
    }

    return failure.label;
  };

  // One codec call: the per-key count names its value, throw or thenable.
  const call = (
    key: string,
    raw: string,
    log: Entry[],
    thenables: string[],
    path: boolean,
  ): Parsed => {
    const n = (counts[key] = (counts[key] ?? 0) + 1);

    (parses[key] ??= []).push(raw);
    log.push(path ? { e: "path", key, raw } : { e: "search" });

    switch (behaviourOf(raw)) {
      case "undefined":
        return { value: "undefined" };
      case "throw":
        return { token: `${key}!${n}` };
      case "thenable":
        thenables.push(`${key}?${n}`);

        return { failure: { class: "TypeError" } };
      default:
        return { value: `${key}#${n}` };
    }
  };

  type PathCell =
    | { readonly ok: readonly (readonly [string, unknown])[] }
    | {
        readonly invalid: {
          readonly key: string;
          readonly reason: string;
          readonly cause: Failure | string | undefined;
        };
        readonly error: Failure;
      }
    | { readonly failure: Failure };
  type SearchCell =
    | { readonly ok: readonly (readonly [string, unknown])[] }
    | { readonly failure: Failure };

  // §7: validate every position's cardinality and type first, then parse jobs in declaration
  // order; a repeated name parses its last occurrence's raw at its first position.
  const pathOf = (snapshot: number, log: Entry[], thenables: string[]): PathCell => {
    const cached = pathCells.get(snapshot);

    if (cached) {
      return cached;
    }

    const jobs = new Map<string, { raws: readonly unknown[]; array: boolean }>();
    let position = 0;
    let cell: PathCell | undefined;

    for (const token of plan.tokens) {
      if (token.kind === "static") {
        position += 1;
        continue;
      }

      const array = token.kind === "catchall";
      const name = array ? "rest" : token.name;
      const values = array ? plan.url.slice(position) : plan.url.slice(position, position + 1);

      position += 1;

      if (!array && values.length === 0) {
        cell = {
          invalid: { key: name, reason: "missing", cause: undefined },
          error: { class: inputError },
        };
        break;
      }

      if (values.some((value) => typeof value !== "string")) {
        cell = {
          invalid: { key: name, reason: "invalid", cause: { class: "TypeError" } },
          error: { class: inputError },
        };
        break;
      }

      jobs.set(name, { raws: values, array });
    }

    if (cell === undefined) {
      const params: [string, unknown][] = [];

      jobs: for (const [key, { raws, array }] of jobs) {
        const values: unknown[] = [];

        for (const raw of raws as readonly string[]) {
          const parsed = call(key, raw, log, thenables, true);

          if ("failure" in parsed) {
            cell = { failure: parsed.failure };
            break jobs;
          }

          if ("token" in parsed) {
            cell = {
              invalid: { key, reason: "invalid", cause: parsed.token },
              error: { class: inputError },
            };
            break jobs;
          }

          values.push(parsed.value);
        }

        params.push([key, array ? { list: values, frozen: true } : values[0]]);
      }

      // Codec effects above follow declaration order. A callback sees a map, so compare
      // its entries by key even when the path declares $b before $a.
      params.sort(([left], [right]) => {
        if (left < right) {
          return -1;
        }

        if (left > right) {
          return 1;
        }

        return 0;
      });
      cell ??= { ok: params };
    }

    pathCells.set(snapshot, cell);

    return cell;
  };

  // The approved search-reading law 1, key by key, after the path parsed.
  const searchOf = (snapshot: number, log: Entry[], thenables: string[]): SearchCell => {
    const cached = searchCells.get(snapshot);

    if (cached) {
      return cached;
    }

    const values: [string, unknown][] = [];
    let cell: SearchCell | undefined;

    for (const { key, kind, values: raw } of plan.search) {
      const reading = readSearchKey(kind, raw);
      const results = searchParses(kind, raw).map((text) => call(key, text, log, thenables, false));
      const failed = results.find((result) => "failure" in result);

      if (failed && "failure" in failed) {
        cell = { failure: failed.failure };
        break;
      }

      const named = results.map((result) => ("value" in result ? result.value : undefined));

      if (reading.kind === "parsed") {
        values.push([key, named[0]]);
      } else if (reading.kind === "fallback") {
        values.push([key, `fallback:${key}`]);
      } else if (reading.kind === "list") {
        values.push([key, { list: reading.raws.length === 0 ? [] : named, frozen: true }]);
      }
    }

    cell ??= { ok: values };
    searchCells.set(snapshot, cell);

    return cell;
  };

  // §7 "Sharing": the extension's input runs once per snapshot, at the first authored callback.
  const extensionOf = (snapshot: number, round: number, log: Entry[]): Parsed => {
    const cached = extensionCells.get(snapshot);

    if (cached) {
      return cached;
    }

    let cell: Parsed;

    if (plan.extension === "none") {
      cell = { value: "absent" };
    } else {
      inputCalls += 1;
      log.push({ e: "input", chain: ["extra:contribution"], injected: `injected@${round}` });

      if (plan.extension === "throws") {
        cell = { token: `input!${inputCalls}` };
      } else if (plan.extension === "names params" || plan.extension === "names search") {
        cell = { failure: { class: "TypeError" } };
      } else {
        members += 1;
        cell = { value: `member#${members}` };
      }
    }

    extensionCells.set(snapshot, cell);

    return cell;
  };

  const handlerValue = (result: (typeof handlerResults)[number]): string => {
    switch (result) {
      case "false":
        return "boolean:false";
      case "tree":
        return "handler tree";
      case "command":
        return "handler command";
      default:
        return "";
    }
  };

  const rounds: Round[] = [];

  for (const [roundIndex, round] of plan.rounds.entries()) {
    const log: Entry[] = [];
    const thenables: string[] = [];
    const sync: (string | (() => string))[] = [];
    const eligible = eligibleFor(plan);

    for (const adapter of orderOf(adapters, round.order)) {
      if (adapter.kind === "ownership") {
        sync.push(`boolean:${eligible}`);
        continue;
      }

      if (!eligible) {
        sync.push("boolean:false");
        continue;
      }

      // §7 "Input ownership and errors", §8 "Check the exact record before parsing/callback
      // invocation": a record carrying another declaration's facts, or none, fails every adapter
      // that would read inputs, naming the adapter's own destination, before any parse or call.
      // Its class and the destination's whole id are checked; the wording may change (§1).
      if (plan.wiring !== "own") {
        sync.push("threw Error naming the destination");
        continue;
      }

      const path = pathOf(round.snapshot, log, thenables);

      if ("failure" in path) {
        sync.push(`threw ${name(path.failure)}`);
        continue;
      }

      if ("invalid" in path) {
        if (adapter.kind === "authored" || plan.handler === null) {
          sync.push("boolean:false");
          continue;
        }

        const { result, mode } = plan.handler;
        const cause = path.invalid.cause;
        const error = name(path.error);
        let causeLabel = "undefined";

        if (typeof cause === "string") {
          causeLabel = cause;
        } else if (cause !== undefined) {
          causeLabel = name(cause);
        }

        log.push({
          e: "handler",
          error: {
            label: error,
            class: inputError,
            source: "path",
            key: path.invalid.key,
            reason: path.invalid.reason,
            cause: causeLabel,
          },
          args: [true, true, true],
          injected: `injected@${roundIndex}`,
        });

        const legal = handlerValue(result);

        // A handler's own throw, its legal value, or the TypeError for an illegal one. The
        // TypeError's label is drawn only when the outcome is read, as before.
        const outcome = (): string => {
          if (result === "throw") {
            return "threw handler error";
          }

          if (legal !== "") {
            return legal;
          }

          return `threw ${name({ class: "TypeError" })}`;
        };

        if (mode === "now") {
          sync.push(outcome());
        } else {
          // Promise and stream deliveries are awaited after the round, in order.
          sync.push((): string => `delivered ${outcome()}`);
        }

        continue;
      }

      const search = searchOf(round.snapshot, log, thenables);

      if ("failure" in search) {
        sync.push(`threw ${name(search.failure)}`);
        continue;
      }

      if (adapter.kind === "generated") {
        sync.push("boolean:true");
        continue;
      }

      const extension = extensionOf(round.snapshot, roundIndex, log);

      if ("token" in extension) {
        sync.push(`threw ${extension.token}`);
        continue;
      }

      if ("failure" in extension) {
        sync.push(`threw ${name(extension.failure)}`);
        continue;
      }

      const s = round.snapshot;
      const container = plan.extension === "none" ? "inputs" : "callback inputs";

      log.push({
        e: "authored",
        index: adapter.index,
        inputs: {
          container: `${container}@${s}`,
          frozen: true,
          keys: plan.extension === "none" ? ["params", "search"] : ["member", "params", "search"],
          params: `params@${s}`,
          paramsFrozen: true,
          paramValues: path.ok,
          search: `search@${s}`,
          searchFrozen: true,
          searchValues: search.ok,
          member: String(extension.value),
        },
        args: [true, true, true],
        injected: `injected@${roundIndex}`,
      });

      const result = plan.authored[adapter.index];

      sync.push(authoredOutcome(result, adapter.index));
    }

    // Labels are given in the order the driver sees them: every synchronous result first, then
    // each awaited delivery in invocation order.
    const outcomes = sync.map((outcome) => (typeof outcome === "string" ? outcome : ""));

    sync.forEach((outcome, index) => {
      if (typeof outcome !== "string") {
        outcomes[index] = outcome();
      }
    });

    for (const thenable of thenables) {
      log.push({ e: "observed", thenable });
    }

    rounds.push({ outcomes, log });
  }

  return {
    adapters: adapters.length === 0 ? "no slot" : adapters.length,
    rounds,
    parses,
    passthrough: plan.others ? { keys: true, same: true, stamp: true } : null,
    states: statesOf(plan, rounds),
  };
}

// ---------------------------------------------------------------------------------------------
// Reach: predicates over the plan and the model's own prediction.

function statesOf(plan: Plan, rounds: readonly Round[]): readonly string[] {
  const states = new Set<string>();
  const entries = rounds.flatMap((round) => round.log);
  const outcomes = rounds.flatMap((round) => round.outcomes);
  const grouped = plan.shape === "group" || plan.shape === "bare group";

  states.add(`shape ${plan.shape}`);

  if (grouped) {
    states.add(
      groupOwns(plan.claims, plan.segments) ? "group owns the URL" : "group refuses the URL",
    );
  }

  if (plan.shape === "onlyAtEnd") {
    states.add(plan.segments.length === 0 ? "leaf ends the path" : "segments left after the leaf");
  }

  for (const entry of entries) {
    if (entry.e === "handler") {
      states.add(`handler ${plan.handler!.result} ${plan.handler!.mode}`);
      states.add(`input error ${String(entry.error.reason)}`);
    }

    if (entry.e === "authored") {
      states.add("authored callback called");

      if (entry.inputs.member !== "absent") {
        states.add("extension members");
      }

      if (
        entry.inputs.searchValues.some(
          ([, value]) => typeof value === "string" && value.startsWith("fallback:"),
        )
      ) {
        states.add("fallback read");
      }

      if (
        entry.inputs.searchValues.some(
          ([, value]) =>
            typeof value === "object" && value !== null && (value as ListView).list.length > 0,
        )
      ) {
        states.add("list read");
      }

      if (entry.inputs.searchValues.length < plan.search.length) {
        states.add("plain key absent");
      }
    }

    if (entry.e === "observed") {
      states.add(
        entry.thenable.startsWith("q") || entry.thenable.startsWith("p?")
          ? "search thenable"
          : "path thenable",
      );
    }
  }

  if (entries.some((entry) => entry.e === "input") && plan.extension !== "members") {
    states.add(`extension ${plan.extension}`);
  }

  if (
    plan.handler === null &&
    plan.local &&
    outcomes.includes("boolean:false") &&
    entries.some((entry) => entry.e === "path")
  ) {
    states.add("invalid path without handler");
  }

  for (const result of plan.authored) {
    if (entries.some((entry) => entry.e === "authored" && plan.authored[entry.index] === result)) {
      states.add(`authored ${result}`);
    }
  }

  if (
    plan.rounds.some(
      (round, index) => index > 0 && round.snapshot === plan.rounds[index - 1].snapshot,
    ) &&
    entries.some((entry) => entry.e === "path" || entry.e === "search")
  ) {
    states.add("snapshot reused");
  }

  if (
    plan.rounds.some(
      (round, index) => index > 0 && round.snapshot !== plan.rounds[index - 1].snapshot,
    ) &&
    entries.some((entry) => entry.e === "path" || entry.e === "search")
  ) {
    states.add("fresh snapshot");
  }

  if (
    plan.rounds.some((round) => round.order !== "forward") &&
    plan.authored.length > 0 &&
    entries.some((entry) => entry.e === "authored")
  ) {
    states.add("adapters out of order");
  }

  const names = plan.tokens.flatMap((token) => (token.kind === "scalar" ? [token.name] : []));

  if (
    names.indexOf("b") >= 0 &&
    names.indexOf("a") > names.indexOf("b") &&
    entries.some((entry) => entry.e === "authored")
  ) {
    states.add("params declared out of lexical order");
  }

  if (new Set(names).size < names.length && entries.some((entry) => entry.e === "path")) {
    states.add("repeated local name");
  }

  if (
    plan.tokens.some((token) => token.kind === "catchall") &&
    entries.some((entry) => entry.e === "authored")
  ) {
    states.add("catchall read");
  }

  if (plan.parentParam && entries.some((entry) => entry.e === "authored")) {
    states.add("ancestor param not read");
  }

  if (
    plan.search.some((key) => key.values.some((value) => typeof value !== "string")) &&
    entries.some((entry) => entry.e === "authored")
  ) {
    states.add("non-string query value");
  }

  // An array key whose values are all there but one is invalid: it reads as an empty list.
  const invalidList = plan.search.some((key) => {
    const reading = readSearchKey(key.kind, key.values);

    return (
      key.kind === "array" &&
      key.values.length > 0 &&
      reading.kind === "list" &&
      reading.raws.length === 0
    );
  });

  if (invalidList && entries.some((entry) => entry.e === "authored")) {
    states.add("invalid list read");
  }

  if (plan.others) {
    states.add("other slots beside the group");
  }

  const readers = adaptersOf(plan).some((adapter) => adapter.kind !== "ownership");

  if (plan.wiring !== "own" && readers) {
    states.add(
      `record carries ${plan.wiring === "foreign" ? "another declaration's" : "no"} facts`,
    );

    if (outcomes.includes("threw Error naming the destination")) {
      states.add("wiring error before any parse or call");
    } else {
      states.add("ineligible candidate never reads its record facts");
    }
  }

  return [...states];
}

// ---------------------------------------------------------------------------------------------
// The driver.

interface Stage {
  readonly [step: string]: (...args: unknown[]) => Stage;
}

const looseDestination = defineDestination as unknown as (
  path: string,
  facts: object,
  generated: { id: string },
) => object;
const looseRouteOf = routeOf as unknown as (
  factory: unknown,
  destination: unknown,
  parent?: unknown,
) => Stage;
const looseFallback = withFallback as unknown as (codec: object, fallback: unknown) => object;
const looseArray = arrayParam as unknown as (codec: object) => object;
const looseFactory = createRouteFactory as unknown as (spec: object) => unknown;
type Guard = (route: unknown, segments: unknown, snapshot: unknown) => unknown;

let declarations = 0;

async function drive(plan: Plan, observe: Observe, subject: Subject): Promise<void> {
  const labels = new Labels();
  const counts: Record<string, number> = {};
  const parses: Record<string, string[]> = {};
  let log: Entry[] = [];
  const token = new InjectionToken<object>("round");
  let snapshotIndex = 0;

  // A scripted codec: the raw text says what it does, and every call is logged.
  const codec = (key: string, path: boolean) => ({
    parse: subject.fixture((raw: string): unknown => {
      const n = (counts[key] = (counts[key] ?? 0) + 1);

      (parses[key] ??= []).push(raw);
      log.push(path ? { e: "path", key, raw } : { e: "search" });

      switch (behaviourOf(raw)) {
        case "undefined":
          return undefined;
        case "throw": {
          const thrown = subject.scripted({ thrown: `${key}!${n}` });

          labels.name(thrown, `${key}!${n}`);
          throw thrown;
        }
        case "thenable": {
          const name = `${key}?${n}`;
          const reason = { rejected: name };

          return {
            then: subject.fixture((_resolve: unknown, reject: (reason: unknown) => void) => {
              log.push({ e: "observed", thenable: name });
              reject(reason);
            }),
          };
        }
        default: {
          const value = { parsed: `${key}#${n}` };

          labels.name(value, `${key}#${n}`);

          return value;
        }
      }
    }),
    stringify: String,
  });

  // The record's search, the parent's first.
  const search = (keys: readonly SearchKey[]): Record<string, object> =>
    Object.fromEntries(
      keys.map(({ key, kind }) => {
        const scripted = codec(key, false);

        if (kind === "array") {
          return [key, subject.call(() => looseArray(scripted))];
        }

        if (kind === "fallback") {
          const fallback = { fallback: key };

          labels.name(fallback, `fallback:${key}`);

          return [key, subject.call(() => looseFallback(scripted, fallback))];
        }

        return [key, scripted];
      }),
    );

  declarations += 1;

  const id = `guards-${declarations}`;
  const inherited = plan.search.filter((key) => key.key === "p");
  const own = plan.search.filter((key) => key.key !== "p");
  const parentPath = plan.parentParam ? "par/$z" : "par";
  const parentFacts = {
    ...(plan.parentParam ? { params: { z: codec("z", true) } } : {}),
    ...(inherited.length > 0 ? { search: search(inherited) } : {}),
  };
  const parent = subject.call(() =>
    looseDestination(parentPath, parentFacts, { id: `${id}-parent` }),
  );
  const names = new Set(
    plan.tokens.flatMap((token) => (token.kind === "scalar" ? [token.name] : [])),
  );
  const pathText = plan.tokens.map(tokenSpelling).join("/");
  const params: Record<string, object> = {};

  for (const name of names) {
    params[name] = codec(name, true);
  }

  if (plan.tokens.some((token) => token.kind === "catchall")) {
    params.rest = codec("rest", true);
  }

  const facts = {
    parent,
    ...(names.size > 0 || "rest" in params ? { params } : {}),
    ...(own.length > 0 ? { search: search(own) } : {}),
  };
  const destination = subject.call(() => looseDestination(pathText, facts, { id }));

  // The extension: its input logs the chain it is given and the injected value.
  const contribution = { contribution: true };

  labels.name(contribution, "contribution");

  let inputs = 0;
  let members = 0;
  const input = subject.fixture((chain: unknown) => {
    inputs += 1;
    log.push({
      e: "input",
      chain: contributionView(chain, labels),
      injected: injectedLabel(labels, token),
    });

    if (plan.extension === "throws") {
      const thrown = subject.scripted({ thrown: `input!${inputs}` });

      labels.name(thrown, `input!${inputs}`);
      throw thrown;
    }

    if (plan.extension === "names params") {
      return { params: {} };
    }

    if (plan.extension === "names search") {
      return { search: {} };
    }

    members += 1;

    const member = { member: members };

    labels.name(member, `member#${members}`);

    return { member };
  });
  const factory = subject.call(() =>
    looseFactory({
      steps: [{ name: "extra", arity: { min: 1, max: 1 }, serverOnly: false }],
      input,
      handle: () => ({}),
    }),
  );
  const extended = plan.extension !== "none";
  const make = extended ? factory : defineRoute;
  const parentCopy = subject.call(() => looseRouteOf(make, parent));
  let copy = subject.call(() => looseRouteOf(make, destination, parentCopy));

  if (extended) {
    const contributed = copy;

    copy = subject.call(() => contributed.extra!(contribution));
  }

  let config: Record<PropertyKey, unknown> = {};
  let segments: UrlSegment[] = [];
  let snapshot: Record<string, unknown> = {};
  let injector = Injector.create({ providers: [] });

  // Tokens each authored callback returns, the same object on every call.
  const returned = plan.authored.map((result, index): unknown => {
    switch (result) {
      case "true":
        return true;
      case "false":
        return false;
      case "undefined":
        return undefined;
      case "tree":
        return new UrlTree();
      case "command":
        return new RedirectCommand(new UrlTree());
      case "promise":
        return Promise.resolve(true);
      case "stream":
        return of(true);
      default:
        return subject.scripted({ thrown: `throw:${index}` });
    }
  });

  returned.forEach((value, index) => {
    if (typeof value === "object" && value !== null) {
      labels.name(
        value,
        plan.authored[index] === "throw" ? `throw:${index}` : `${plan.authored[index]}:${index}`,
      );
    }
  });

  // An object first seen with snapshot s is `<kind>@s`; another one there `<kind>@s.2`, and so on.
  const seen = new Map<string, number>();
  const snapshotLabel = (kind: string, value: unknown): string => {
    const known = labels.known(value);

    if (known !== undefined) {
      return known;
    }

    const key = `${kind}@${snapshotIndex}`;
    const count = (seen.get(key) ?? 0) + 1;
    const label = count === 1 ? key : `${key}.${count}`;

    seen.set(key, count);
    labels.name(value, label);

    return label;
  };
  const valueView = (value: unknown): unknown =>
    Array.isArray(value)
      ? { list: value.map((element) => labels.of(element)), frozen: Object.isFrozen(value) }
      : labels.of(value);
  const entries = (map: unknown): [string, unknown][] => {
    if (typeof map !== "object" || map === null) {
      return [["not a map", labels.of(map)]];
    }

    return Object.keys(map)
      .sort()
      .map((key) => [key, valueView((map as Record<string, unknown>)[key])]);
  };

  const authored = plan.authored.map((_, index) =>
    subject.fixture(
      (inputsValue: unknown, route: unknown, passed: unknown, partial: unknown): unknown => {
        const fields = fieldsOf(inputsValue);
        const extensionMember = Object.hasOwn(fields, "member")
          ? labels.of(fields.member)
          : "absent";

        log.push({
          e: "authored",
          index,
          inputs: {
            container: snapshotLabel(extended ? "callback inputs" : "inputs", inputsValue),
            frozen: Object.isFrozen(inputsValue),
            keys: Object.keys(fields).sort(),
            params: snapshotLabel("params", fields.params),
            paramsFrozen: Object.isFrozen(fields.params),
            paramValues: entries(fields.params),
            search: snapshotLabel("search", fields.search),
            searchFrozen: Object.isFrozen(fields.search),
            searchValues: entries(fields.search),
            member: extensionMember,
          },
          args: [route === config, passed === segments, partial === snapshot],
          injected: injectedLabel(labels, token),
        });

        if (plan.authored[index] === "throw") {
          throw returned[index];
        }

        return returned[index];
      },
    ),
  );

  const handlerError = subject.scripted({ thrown: "handler error" });
  const handlerTree = new UrlTree();
  const handlerCommand = new RedirectCommand(new UrlTree());

  labels.name(handlerError, "handler error");
  labels.name(handlerTree, "handler tree");
  labels.name(handlerCommand, "handler command");

  const handler = subject.fixture(
    (error: unknown, route: unknown, passed: unknown, partial: unknown): unknown => {
      const fields = fieldsOf(error);
      const label = labels.of(error, errorClass(error));
      const cause =
        fields.cause === undefined
          ? "undefined"
          : labels.of(fields.cause, errorClass(fields.cause));

      log.push({
        e: "handler",
        error: {
          label,
          class: errorClass(error),
          source: fields.source,
          key: fields.key,
          reason: fields.reason,
          cause,
        },
        args: [route === config, passed === segments, partial === snapshot],
        injected: injectedLabel(labels, token),
      });

      const { result, mode } = plan.handler!;
      const value = {
        false: false,
        tree: handlerTree,
        command: handlerCommand,
        true: true,
        other: 0,
        throw: undefined,
      }[result];

      if (mode === "now") {
        if (result === "throw") {
          throw handlerError;
        }

        return value;
      }

      if (mode === "promise") {
        return result === "throw" ? Promise.reject(handlerError) : Promise.resolve(value);
      }

      return result === "throw" ? throwError(() => handlerError) : of(value);
    },
  );

  if (plan.authored.length > 0) {
    copy = subject.call(() => copy.canMatch!(authored));
  }

  if (plan.handler !== null) {
    copy = subject.call(() => copy.onInvalidParams!(handler));
  }

  if (plan.others) {
    copy = subject.call(() =>
      copy.canActivate!([() => true]).resolve!({ user: () => "ada", [Symbol("s")]: () => 1 })
        .title!("Group"),
    );
  }

  const options = plan.shape === "onlyAtEnd" ? [{ onlyAtEnd: true }] : [];
  const base =
    plan.shape === "bare group"
      ? undefined
      : subject.call(() => callbacks(copy as never, ...options));
  const native =
    plan.shape === "group" || plan.shape === "bare group"
      ? subject.call(() => owned(plan.claims, base))
      : base!;
  // The facts the candidate's record carries: its own, another declaration's, or none.
  const stampOf = () => {
    if (plan.wiring === "own") {
      return subject.call(() => record(destination as never));
    }

    if (plan.wiring === "foreign") {
      return subject.call(() => record(parent as never));
    }

    return {};
  };
  const stamp = stampOf();

  config = {
    path: plan.shape === "plain" ? pathText : "",
    ...stamp,
    ...native,
  };

  const nativeFields = fieldsOf(native);
  const baseFields = fieldsOf(base);
  const slot = nativeFields.canMatch;
  const guards = (Array.isArray(slot) ? slot : []) as Guard[];

  // A record with no matching guard has no `canMatch` slot at all (§8 "Guard adaptation").
  const adapterCount = (): number | string => {
    if (!Object.hasOwn(nativeFields, "canMatch")) {
      return "no slot";
    }

    if (!Array.isArray(slot)) {
      return `not a list: ${labels.of(slot)}`;
    }

    return guards.length;
  };

  observe("adapters", adapterCount());

  if (plan.others && base) {
    const baseKeys = Reflect.ownKeys(baseFields).filter((key) => key !== "canMatch");
    const nativeKeys = Reflect.ownKeys(nativeFields).filter((key) => key !== "canMatch");

    observe("passthrough", {
      keys:
        baseKeys.length === nativeKeys.length && baseKeys.every((key) => nativeKeys.includes(key)),
      same: baseKeys.every((key) => nativeFields[key] === baseFields[key]),
      stamp: subject.call(() => resolverKeys(native as never) === resolverKeys(base as never)),
    });
  } else {
    observe("passthrough", null);
  }

  const partials: Record<string, unknown>[] = [];
  const query: Record<string, unknown> = {};

  for (const key of plan.search) {
    if (key.values.length > 0) {
      query[key.key] = key.values.length === 1 ? key.values[0] : [...key.values];
    }
  }

  const rounds: Round[] = [];

  for (const [index, { snapshot: wanted, order }] of plan.rounds.entries()) {
    snapshotIndex = wanted;
    log = [];

    const roundToken = { round: index };

    labels.name(roundToken, `injected@${index}`);
    injector = Injector.create({ providers: [{ provide: token, useValue: roundToken }] });
    segments = plan.segments.map((text) => new UrlSegment(text, {}));

    if (partials[wanted] === undefined) {
      partials[wanted] = {
        routeConfig: config,
        url: plan.url.map((part) => new UrlSegment(part as string, { matrix: "ignored" })),
        queryParamMap: convertToParamMap(query),
      };
    }

    snapshot = partials[wanted];

    // Synchronously, as Angular calls them: each in the candidate's injection context.
    const raw = orderOf(guards, order).map((guard) =>
      subject.attempt(() =>
        runInInjectionContext(injector, () => guard(config, segments, snapshot)),
      ),
    );
    const outcomes: string[] = raw.map((outcome) => {
      if ("threw" in outcome) {
        // A plain Error naming the destination's whole id is the wiring error (§7). Its identity
        // isn't promised: adapters that share a parse may share one.
        if (errorClass(outcome.threw) === "Error" && namesRecord(outcome.threw, id)) {
          return "threw Error naming the destination";
        }

        return `threw ${labels.of(outcome.threw, errorClass(outcome.threw))}`;
      }

      const known = labels.known(outcome.value);

      if (known !== undefined || !isDeferred(outcome.value)) {
        return labels.of(outcome.value);
      }

      return "";
    });
    // Unknown deferred results (the handler's deliveries): subscribed all at once, then awaited.
    const deliveries = raw.map((outcome) =>
      "value" in outcome && labels.known(outcome.value) === undefined && isDeferred(outcome.value)
        ? settle(outcome.value)
        : undefined,
    );

    for (const [position, delivery] of deliveries.entries()) {
      if (delivery !== undefined) {
        const settled = await delivery;

        outcomes[position] =
          "threw" in settled
            ? `delivered threw ${labels.of(settled.threw, errorClass(settled.threw))}`
            : `delivered ${labels.of(settled.value)}`;
      }
    }

    // A thenable's rejection is observed through a microtask; one macrotask turn settles them.
    await new Promise((done) => setImmediate(done));
    rounds.push({ outcomes: [...outcomes], log: [...log] });
  }

  observe("rounds", rounds);
  observe("parses", parses);
}

function isDeferred(value: unknown): value is Observable<unknown> | PromiseLike<unknown> {
  return (
    isObservable(value) ||
    (typeof value === "object" &&
      value !== null &&
      typeof (value as PromiseLike<unknown>).then === "function")
  );
}

/** The first value a stream or promise delivers, or its error. */
function settle(
  value: Observable<unknown> | PromiseLike<unknown>,
): Promise<{ value: unknown } | { threw: unknown }> {
  if (!isObservable(value)) {
    return Promise.resolve(value).then(
      (delivered) => ({ value: delivered }),
      (error: unknown) => ({ threw: error }),
    );
  }

  return new Promise((done) => {
    let first = true;
    const subscription = value.subscribe({
      next(delivered) {
        if (first) {
          first = false;
          done({ value: delivered });
        }
      },
      error(error: unknown) {
        done({ threw: error });
      },
      complete() {
        done({ value: "completed empty" });
      },
    });

    if (!first) {
      subscription.unsubscribe();
    }
  });
}

// ---------------------------------------------------------------------------------------------
// The property.

const authoredHistory = (h: History, overrides: Partial<History>): History => ({
  ...h,
  shape: "plain",
  path: [{ word: "item" }, { scalar: "a", raw: "v1" }],
  catchall: null,
  malformed: "none",
  extra: [],
  own: [],
  inherited: null,
  parentParam: false,
  authored: ["true", "false"],
  handler: null,
  extension: "none",
  others: false,
  rounds: [{ fresh: true, order: "forward" }],
  wiring: "own",
  ...overrides,
});
const query = (
  kind: SearchKind,
  shape: (typeof queryShapes)[number],
  first: (typeof raws)[number] = "v1",
  second: (typeof raws)[number] = "v2",
) => ({
  kind,
  shape,
  first,
  second,
});

const handlerStates = handlerResults.flatMap((result) =>
  modes.map((mode) => `handler ${result} ${mode}`),
);

oracleProperty({
  id: "matching guard adapters",
  law: {
    statement:
      "For every candidate and each invocation of its matching guards, eligibility (a group's claims fit the remaining segments; an onlyAtEnd leaf has none left) controls all parsing and calls: an ineligible candidate refuses at every adapter with no parse, extension input or authored call. An eligible candidate shares one local path parse, then one effective search parse, and one authored inputs container per partial snapshot, and parses again for a fresh one. The adapters preserve the order, Angular's arguments, injection context, effects, outcomes and failures of the callbacks that may run: invalid local params refuse every authored adapter while the generated guard returns false or what onInvalidParams delivers (true or any other value fails with a TypeError); a thenable parse fails every guard with one TypeError; an authored result or throw comes back as itself. An eligible candidate whose record carries another declaration's facts, or none, fails every input-reading adapter with the wiring error naming its own destination, before any parse or call.",
    authority:
      'SPEC §8 "Guard adaptation" (signatures, results unchanged, synchronous call in Angular\'s injection context) and "Matching" (generated guard, onInvalidParams, shared parse per candidate, sibling pathless groups, and checking the exact record before parsing or callback invocation); §7 "Input ownership and errors", "Sharing" and the wiring identity error; §11 onlyAtEnd; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-17: rule C of the native records design and the approved search-reading rules; decision by Theophilos Matzavinos, 2026-12-19: these tests check the class, timing and relevant id of a diagnostic, not its wording.',
    limits:
      "Angular's scheduling and winner selection are the application proofs'. Activation callbacks, resolver keys and titles are the records oracle's. A thenable search value is the only search value parsed in its snapshot (key order isn't promised). A thenable's handled rejection is seen only through Vitest's unhandled-rejection report. At most three local segments plus a catchall, three own search keys and one inherited, three authored callbacks, three rounds. A local scalar always gets at most one raw value from Angular's segments, so the `repeated` input error cannot arise here. The wiring check looks for the destination's whole id in the diagnostic, so a longer id that starts with it doesn't count, and allows any wording (§1). A wrong record is drawn as another declaration's facts or none on the candidate's own config. Matching guards run only on snapshots Angular delivers, which start with its own root route, so no generated record at index 0 is drawn here; hydration's seed chain is the records oracle's.",
  },
  owns: [
    "_generated/src/callbacks.ts#callbacks",
    "_generated/src/owned.ts#owned",
    "_generated/src/inputs.ts#matchingCallbackInputs",
  ],
  resolve,
  histories: {
    arbitrary: historyDraw,
    runs: 60,
    fixedSeeds: [1],
    states: [
      "shape plain",
      "shape onlyAtEnd",
      "shape group",
      "shape bare group",
      "group owns the URL",
      "group refuses the URL",
      "leaf ends the path",
      "segments left after the leaf",
      ...handlerStates,
      "input error invalid",
      "input error missing",
      "invalid path without handler",
      "path thenable",
      "search thenable",
      "authored callback called",
      ...results.map((result) => `authored ${result}`),
      "extension members",
      "extension throws",
      "extension names params",
      "extension names search",
      "invalid list read",
      "fallback read",
      "list read",
      "plain key absent",
      "snapshot reused",
      "fresh snapshot",
      "adapters out of order",
      "repeated local name",
      "params declared out of lexical order",
      "catchall read",
      "ancestor param not read",
      "non-string query value",
      "other slots beside the group",
      "record carries another declaration's facts",
      "record carries no facts",
      "wiring error before any parse or call",
      "ineligible candidate never reads its record facts",
    ],
    fixed: [
      {
        name: "b then a with equal values and an empty catchall",
        history: {
          shape: "plain",
          path: [
            { scalar: "b", raw: "v1" },
            { scalar: "a", raw: "v1" },
          ],
          catchall: [],
          malformed: "none",
          extra: [],
          own: [],
          inherited: null,
          parentParam: false,
          authored: ["true"],
          handler: null,
          extension: "none",
          others: false,
          claims: [],
          groupUrl: { claim: 0, fill: [], longer: false },
          rounds: [{ fresh: false, order: "forward" }],
          wiring: "own",
        },
      },
    ],
    constructed: [
      {
        name: "another declaration's facts fail every adapter before any parse or call",
        enters: [
          "record carries another declaration's facts",
          "wiring error before any parse or call",
        ],
        build: (h: History): History =>
          authoredHistory(h, {
            path: [{ word: "item" }, { scalar: "a", raw: "t1" }],
            own: [query("plain", "one")],
            handler: { result: "tree", mode: "now" },
            extension: "members",
            authored: ["tree", "true"],
            rounds: [
              { fresh: true, order: "forward" },
              { fresh: false, order: "reverse" },
            ],
            wiring: "foreign",
          }),
      },
      {
        name: "a record without facts fails an owning group's adapters",
        enters: [
          "record carries no facts",
          "wiring error before any parse or call",
          "shape group",
          "group owns the URL",
        ],
        build: (h: History): History =>
          authoredHistory(h, {
            shape: "group",
            claims: [{ words: ["team", ":"], rest: false }],
            groupUrl: { claim: 0, fill: ["x"], longer: false },
            own: [query("plain", "one")],
            authored: ["tree"],
            wiring: "missing",
          }),
      },
      {
        name: "an ineligible candidate refuses without reading wrong facts",
        enters: [
          "record carries another declaration's facts",
          "ineligible candidate never reads its record facts",
          "segments left after the leaf",
        ],
        build: (h: History): History =>
          authoredHistory(h, {
            shape: "onlyAtEnd",
            path: [],
            extra: ["x"],
            own: [query("plain", "one")],
            authored: ["tree", "true"],
            wiring: "foreign",
          }),
      },
      {
        name: "a callback gets both params while b parses before a",
        enters: ["params declared out of lexical order", "catchall read"],
        build: (h: History): History =>
          authoredHistory(h, {
            path: [{ scalar: "b", raw: "v2" }, { word: "item" }, { scalar: "a", raw: "v1" }],
            catchall: ["v3"],
            authored: ["true"],
          }),
      },
      {
        name: "a group that doesn't own the URL refuses at every adapter",
        enters: ["shape group", "group refuses the URL", "other slots beside the group"],
        build: (h: History): History =>
          authoredHistory(h, {
            shape: "group",
            claims: [
              { words: ["home"], rest: false },
              { words: ["team", ":"], rest: false },
              { words: ["docs"], rest: true },
            ],
            groupUrl: { claim: 0, fill: [], longer: true },
            extra: [],
            own: [query("plain", "one")],
            authored: ["tree", "true"],
            extension: "members",
            others: true,
          }),
      },
      {
        name: "a group that owns the URL runs every adapter",
        enters: [
          "shape group",
          "group owns the URL",
          "authored callback called",
          "authored promise",
          "authored stream",
          "extension members",
          "other slots beside the group",
        ],
        build: (h: History): History =>
          authoredHistory(h, {
            shape: "group",
            claims: [
              { words: ["home"], rest: false },
              { words: ["team", ":"], rest: false },
              { words: ["docs"], rest: true },
            ],
            groupUrl: { claim: 1, fill: ["x"], longer: false },
            own: [query("plain", "one")],
            authored: ["promise", "stream"],
            extension: "members",
            others: true,
          }),
      },
      {
        name: "a bare group only guards ownership",
        enters: ["shape bare group", "group owns the URL"],
        build: (h: History): History =>
          authoredHistory(h, {
            shape: "bare group",
            claims: [{ words: [], rest: false }],
            groupUrl: { claim: 0, fill: [], longer: false },
          }),
      },
      {
        name: "an onlyAtEnd leaf with segments left, then at the end",
        enters: ["shape onlyAtEnd", "segments left after the leaf"],
        build: (h: History): History =>
          authoredHistory(h, {
            shape: "onlyAtEnd",
            extra: ["home"],
            own: [query("plain", "one")],
            authored: ["tree"],
            extension: "members",
          }),
      },
      {
        name: "an onlyAtEnd leaf where the path ends",
        enters: [
          "shape onlyAtEnd",
          "leaf ends the path",
          "authored callback called",
          "extension members",
        ],
        build: (h: History): History =>
          authoredHistory(h, {
            shape: "onlyAtEnd",
            extra: [],
            own: [query("plain", "one")],
            authored: ["true"],
            extension: "members",
          }),
      },
      ...handlerResults.flatMap((result) =>
        modes.map((mode) => ({
          name: `onInvalidParams ${result} delivered ${mode}`,
          enters: [`handler ${result} ${mode}`, "input error invalid", "shape plain"],
          build: (h: History): History =>
            authoredHistory(h, {
              path: [{ word: "item" }, { scalar: "a", raw: "t1" }],
              handler: { result, mode },
              authored: ["tree"],
              rounds: [
                { fresh: true, order: "forward" },
                { fresh: false, order: "reverse" },
              ],
            }),
        })),
      ),
      {
        name: "a missing local param reaches onInvalidParams",
        enters: ["input error missing", "handler tree now"],
        build: (h: History): History =>
          authoredHistory(h, {
            path: [{ word: "item" }, { scalar: "a", raw: "v1" }],
            malformed: "short",
            handler: { result: "tree", mode: "now" },
          }),
      },
      {
        name: "a non-string local param reaches onInvalidParams",
        enters: ["input error invalid", "handler command now"],
        build: (h: History): History =>
          authoredHistory(h, {
            path: [{ scalar: "b", raw: "v1" }, { word: "item" }],
            malformed: "non-string",
            handler: { result: "command", mode: "now" },
          }),
      },
      {
        name: "an invalid param without a handler refuses everywhere",
        enters: ["invalid path without handler", "shape plain"],
        build: (h: History): History =>
          authoredHistory(h, {
            path: [
              { scalar: "a", raw: "v1" },
              { scalar: "b", raw: "t1" },
            ],
            own: [query("plain", "one")],
            authored: ["tree", "command"],
          }),
      },
      {
        name: "a thenable path value fails every guard with one TypeError",
        enters: ["path thenable"],
        build: (h: History): History =>
          authoredHistory(h, {
            path: [{ scalar: "a", raw: "p1" }],
            authored: ["true", "tree"],
            handler: { result: "false", mode: "now" },
            rounds: [
              { fresh: true, order: "forward" },
              { fresh: false, order: "rotate" },
            ],
          }),
      },
      {
        name: "a thenable search value fails every guard with one TypeError",
        enters: ["search thenable"],
        build: (h: History): History =>
          authoredHistory(h, {
            own: [query("array", "two", "v1", "p1")],
            authored: ["true"],
            rounds: [{ fresh: true, order: "reverse" }],
          }),
      },
      {
        name: "every authored result comes back as itself",
        enters: ["authored true", "authored false", "authored tree", "authored callback called"],
        build: (h: History): History =>
          authoredHistory(h, {
            authored: ["true", "false", "tree"],
            rounds: [
              { fresh: true, order: "forward" },
              { fresh: true, order: "reverse" },
            ],
          }),
      },
      {
        name: "authored throws and undefined",
        enters: ["authored throw", "authored undefined", "authored command"],
        build: (h: History): History =>
          authoredHistory(h, { authored: ["throw", "undefined", "command"] }),
      },
      {
        name: "authored promise and stream",
        enters: ["authored promise", "authored stream"],
        build: (h: History): History => authoredHistory(h, { authored: ["promise", "stream"] }),
      },
      {
        name: "extension input throws once per snapshot",
        enters: ["extension throws"],
        build: (h: History): History =>
          authoredHistory(h, {
            extension: "throws",
            authored: ["true", "true"],
            rounds: [
              { fresh: true, order: "forward" },
              { fresh: false, order: "forward" },
              { fresh: true, order: "forward" },
            ],
          }),
      },
      {
        name: "extension input naming params fails every authored guard",
        enters: ["extension names params"],
        build: (h: History): History =>
          authoredHistory(h, { extension: "names params", authored: ["true", "tree"] }),
      },
      {
        name: "extension input naming search fails every authored guard",
        enters: ["extension names search"],
        build: (h: History): History =>
          authoredHistory(h, { extension: "names search", authored: ["tree"] }),
      },
      {
        name: "an array key with an invalid value reads as an empty list",
        enters: ["invalid list read", "list read", "non-string query value"],
        build: (h: History): History =>
          authoredHistory(h, {
            own: [
              query("array", "two", "v1", "t1"),
              query("array", "non-string"),
              query("array", "one", "v2"),
            ],
          }),
      },
      {
        name: "extension members shared per snapshot and rebuilt for a fresh one",
        enters: ["extension members", "snapshot reused", "fresh snapshot", "adapters out of order"],
        build: (h: History): History =>
          authoredHistory(h, {
            extension: "members",
            authored: ["true", "tree"],
            own: [query("plain", "one")],
            rounds: [
              { fresh: true, order: "forward" },
              { fresh: false, order: "reverse" },
              { fresh: true, order: "rotate" },
            ],
          }),
      },
      {
        name: "fallback, list and absent search keys",
        enters: ["fallback read", "list read", "plain key absent", "non-string query value"],
        build: (h: History): History =>
          authoredHistory(h, {
            own: [
              query("fallback", "two"),
              query("array", "two", "v1", "u1"),
              query("plain", "non-string"),
            ],
            inherited: query("fallback", "one", "t1"),
          }),
      },
      {
        name: "a repeated local name reads its last raw, a catchall its rest",
        enters: ["repeated local name", "catchall read"],
        build: (h: History): History =>
          authoredHistory(h, {
            path: [{ scalar: "a", raw: "v1" }, { word: "item" }, { scalar: "a", raw: "u1" }],
            catchall: ["v2", "v3"],
            authored: ["true"],
          }),
      },
      {
        name: "an ancestor's param is never matching input",
        enters: ["ancestor param not read", "authored callback called"],
        build: (h: History): History =>
          authoredHistory(h, { parentParam: true, inherited: query("plain", "one") }),
      },
    ],
  },
  model,
  reached: (_plan, _trace, expected) => expected.states,
  driver: judged(drive, [angularDevMode]),
  check: (_plan, trace: ReadonlyArray<Observation>, expected) =>
    differs(
      "completed",
      law,
      at(trace, "completed"),
      true,
      "production threw while the record was built or read",
    ) ??
    differs(
      "adapters",
      law,
      at(trace, "adapters"),
      expected.adapters,
      "the record has other matching guards",
    ) ??
    differs(
      "passthrough",
      law,
      at(trace, "passthrough"),
      expected.passthrough,
      "owned changed another slot",
    ) ??
    differs("rounds", law, at(trace, "rounds"), expected.rounds) ??
    differs(
      "parses",
      law,
      at(trace, "parses"),
      expected.parses,
      "codecs were called with other raw values",
    ) ??
    pass,
  calibrations: [
    {
      name: "an authored result replaced by true",
      law,
      history: { constructed: "every authored result comes back as itself" },
      corrupt: (trace) =>
        replaceRounds(trace, (round) => ({
          ...round,
          outcomes: round.outcomes.map((o) => (o === "tree:2" ? "boolean:true" : o)),
        })),
    },
    {
      name: "an authored callback called for a group that doesn't own the URL",
      law,
      history: { constructed: "a group that doesn't own the URL refuses at every adapter" },
      corrupt: (trace) =>
        replaceRounds(trace, (round) => ({
          ...round,
          outcomes: round.outcomes.map((o, i) => (i === 2 ? "tree:0" : o)),
        })),
    },
    {
      name: "a cloned segments argument",
      law,
      history: { constructed: "every authored result comes back as itself" },
      corrupt: (trace) =>
        replaceRounds(trace, (round) => ({
          ...round,
          log: round.log.map((entry) =>
            entry.e === "authored" ? { ...entry, args: [true, false, true] } : entry,
          ),
        })),
    },
    {
      name: "a fresh parse for every adapter",
      law,
      history: { constructed: "extension members shared per snapshot and rebuilt for a fresh one" },
      corrupt: (trace) =>
        replaceRounds(trace, (round, index) =>
          index === 1
            ? { ...round, log: [{ e: "path", key: "a", raw: "v1" }, ...round.log] }
            : round,
        ),
    },
    {
      name: "an adapter parses another declaration's facts",
      law,
      history: {
        constructed: "another declaration's facts fail every adapter before any parse or call",
      },
      corrupt: (trace) =>
        replaceRounds(trace, (round) => ({
          ...round,
          outcomes: round.outcomes.map((o, i) => (i === 0 ? "boolean:true" : o)),
        })),
    },
    {
      name: "onInvalidParams true accepted",
      law,
      history: { constructed: "onInvalidParams true delivered now" },
      corrupt: (trace) =>
        replaceRounds(trace, (round) => ({
          ...round,
          outcomes: round.outcomes.map((o, i) => (i === 0 ? "boolean:true" : o)),
        })),
    },
  ],
});

function replaceRounds(
  trace: ReadonlyArray<Observation>,
  change: (round: Round, index: number) => Round,
): ReadonlyArray<Observation> {
  return trace.map((o) =>
    o.checkpoint === "rounds" ? { ...o, value: (o.value as Round[]).map(change) } : o,
  );
}
