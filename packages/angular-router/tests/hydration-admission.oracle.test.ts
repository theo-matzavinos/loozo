/// <reference lib="esnext.disposable" />

/**
 * This oracle owns whether a hydrated browser page shows the server's chain before its first
 * navigation: what `provideActiveRouteHydration()` takes from TransferState, which children tables
 * it loads, what it parses, and the chain it publishes or drops, checked after Angular's app
 * initializers settle and through an active reader created then. It owns
 * `_generated/src/hydration.ts#provideActiveRouteHydration` and its call tree.
 *
 * ```ts
 * // Server seed for /w0/l0/7/l1/8;m=1;p1=999/t0(side:aside/1)?s1=v2#top, browser at it with #other
 * await appInitializers   // → loads l0's children table only, parses each record once, publishes
 * injectActiveRoute()()   // → level1's handle: { p0: "p0:7", p1: "p1:8" }, { s1: "s1:v2", f: "f:home" }, the server's data and title
 * // The browser URL moved, a table failed to load, a range is invalid, a codec throws, or any
 * // navigation outcome other than a redirect or a supersession arrived while waiting
 * injectActiveRoute()()   // → undefined, as without the provider; a dev-mode warning for a failure
 * ```
 *
 * Why does a navigation that succeeds while a table is still loading stop the seed even though
 * every check that ran before the load passed? Because publication is a promise about the
 * browser's first commit: the seed stands in only while nothing has committed and the URL is
 * still the one it was checked against, and both can change while the provider awaits a
 * children table. A redirect or a superseding navigation leaves the seed waiting; it is display
 * state for the navigation that follows.
 *
 * Three parts decide. The path: each seeded record is found by id from `Router.config` down,
 * through native eager children only, never through a native lazy branch or another generated
 * record, and every record but the last has its children table loaded through its generated
 * loader, in order. The ranges: ordered, integral, non-overlapping and within the browser URL's
 * primary segments, with gaps where native wrappers consumed segments and empty ranges for
 * pathless records. The window: the URL is checked before the loads and after them, and a
 * terminal outcome or a success in between drops the seed. A navigation that has started without
 * an outcome yet leaves the seed published; its outcome decides.
 *
 * The law. Admission: for every browser seed, URL history and route configuration, the provider
 * takes the transfer entry once and publishes only a complete, usable chain, while still waiting,
 * with no successful navigation and a fragment-free browser URL equal to the seed's at both checks;
 * it loads exactly the required parent tables in order, parses each seeded record once, and every
 * failure leaves readers as without the provider, with one dev-mode warning naming the cause and
 * none in production.
 * (SPEC §7 "Hydrated pages" steps 2 and 3, the outcome table and its failure paragraph; decision by
 * Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-17: rule B of the hydration design.)
 *
 * How the oracle knows: the model walks the plan's fixture description (the levels, their
 * wrappers, the decoys in every table, the seed after its corruption and the one disturbance)
 * and predicts the loads, the parse calls by record, whether a chain is published, every
 * handle's params, search, data and title, the warning's facts and the router-event subscriptions
 * left. The driver builds real declarations and records, a controlled router and Location,
 * Angular's TransferState and event classes and the existing provider, runs its environment and
 * app initializers, and delivers each disturbance from inside the loader it belongs to.
 *
 * The URLs vary what the provider compares but doesn't own: native segments after the last record
 * (a valid trailing gap no range covers), a named outlet at the root or beside a deeper
 * primary child, and a matrix param named after the same level's path param. The matrix value
 * doesn't replace the path value. Ranges count primary segments across groups, ignoring siblings.
 *
 * Limits: one disturbance or one fault per history, plus an optional failure of the load after a
 * disturbance. Loads must follow the required order through the last table or a failure.
 * Only an outcome that retires the seed during a load allows a shorter prefix ending at or
 * after that table. A URL change or a silent success still requires all loads. A later failure's
 * warning is required only when its load ran. A pending navigation is one `NavigationStart` with
 * `currentNavigation` set, before the app initializer or in the first load. A strategy skip has
 * no start but is current during delivery. A new request after cancellation gets a fresh id.
 * Requests use the imperative navigateByUrl defaults. RoutesRecognized exposes the target
 * before activation and leaves the seed waiting. A guard may still be deciding when
 * the table arrives. Its recognized target cannot displace the browser's seeded page.
 * Ordinary outcomes follow one start on the same navigation object. A canLoad rejection
 * precedes recognition, whereas a canActivate rejection and empty resolver follow it.
 * Redirect, supersession, error and abort occur on either side of recognition.
 * An initializer can request a different URL from the matching browser and seed.
 * A redirectTo changes the recognized URL within one request. A terminal event retires
 * the seed immediately, even when the later success check could hide a missed End.
 * The selected Angular mode and warning capture cover both applications through teardown.
 * Cleanup includes direct subscriber errors reported by RxJS for these events.
 * The codec log has no record boundaries. Expected call counts partition it up to the
 * failing record, which takes the rest. Order within a group is free, so a retry can look like
 * unused calls of the failing record, even across a path-bearing parent. Warnings are judged by count
 * in both modes and, in dev mode, by whether each one names its cause as a whole word: `URL`,
 * `range`, `array`, a record id, `table<i>-unavailable` or `p<i>` (§1: wording is illustrative, so
 * the rest of the text, its prefix included, isn't compared). URL texts are plain ASCII. Real asset
 * loading, bootstrap order, hydration, URL parsing of the request and Angular's own navigation are
 * the SSR suite's (`tests/ssr.mjs`), named outlets in a real app `tests/outlets.mjs`'s.
 */
import "@angular/compiler";
import { TransferState, runInInjectionContext, createEnvironmentInjector } from "@angular/core";
import { differs, oracleProperty, pass, type Observation } from "@tanstack/oracles";
import fc from "fast-check";
import { config as rxjsConfig } from "rxjs";
import { injectGeneratedActiveRoute } from "../_generated/src/active.js";
import { SEED } from "../_generated/src/hydration.js";
import {
  application,
  controlledLocation,
  controlledRouter,
  declareChain,
  guardTarget,
  installState,
  seedKey,
  segmentText,
  captureWarnings,
  deliverOutcome,
  endNavigation,
  recognizeNavigation,
  startNavigation,
  type Application,
  type ControlledRouter,
  type ExtensionLog,
  type LevelFacts,
} from "./hydration-oracle-driver.js";
import {
  chainSegments,
  attempt,
  guardFailures,
  requestPaths,
  requestCases,
  requestState,
  type Attempt,
  beforeRecognition,
  recognitionCases,
  expectedParams,
  expectedParses,
  expectedSearch,
  fallbackValue,
  firstThrowingLevel,
  namesWord,
  levelId,
  mergedData,
  nearestTitle,
  ranges,
  spellUrl,
  type Level,
  type QueryEntry,
} from "./hydration-oracle.js";
import { at, errorClass } from "./native-oracle.js";

const law = "admission";

// ---------------------------------------------------------------------------------------------
// Histories.

const dataKeys = ["a", "b", "shared"] as const;
const levelDraw = fc.record({
  wrapper: fc.constantFrom("none" as const, "segment" as const, "pathless" as const),
  pathless: fc.boolean(),
  // A raw text starting with "t" makes the scripted codec throw.
  raw: fc.constantFrom("7", "v8", "ab", "t9"),
  matrix: fc.boolean(),
  data: fc.uniqueArray(fc.constantFrom(...dataKeys), { maxLength: 3 }),
  title: fc.constantFrom("none" as const, "static" as const, "dynamic" as const),
});
const queryDraw = fc.array(
  fc.tuple(fc.constantFrom("s0", "s1", "s2", "f", "zz"), fc.constantFrom("v1", "v2", "t3")),
  { maxLength: 4 },
);
const outcomes = [
  "redirect",
  "supersede",
  "reject",
  "noData",
  "abort",
  "skip",
  "error",
  "canLoad",
] as const;
type Outcome = (typeof outcomes)[number];
const nonterminalLoads = ["redirect", "supersede", "fragment change"] as const;
const loadEvents = [
  ...outcomes,
  "success",
  "silent success",
  "url change",
  "fragment change",
] as const;
type LoadEvent = (typeof loadEvents)[number];
const faults = [
  "missing seed",
  "empty routes",
  "negative range",
  "fractional range",
  "fractional range start",
  "overlapping ranges",
  "backward range",
  "range past the URL",
  "unknown id",
  "only in a native lazy branch",
  "only under another generated record",
  "no loader",
  "load throws",
  "load is not an array",
] as const;
type Fault = (typeof faults)[number];
const troubleDraw = fc.oneof(
  { withCrossShrink: true },
  { weight: 3, arbitrary: fc.record({ kind: fc.constant("none" as const) }) },
  fc.record({ kind: fc.constant("browser URL differs" as const) }),
  fc.record({
    kind: fc.constant("before" as const),
    event: fc.constantFrom(...outcomes, "success" as const),
  }),
  fc.record({
    kind: fc.constant("during load" as const),
    event: fc.constantFrom(...loadEvents),
    at: fc.nat(1),
    // A later children load then throws: the event and a failure in one window.
    later: fc.boolean(),
  }),
  fc.record({
    kind: fc.constant("fault" as const),
    fault: fc.constantFrom(...faults),
    at: fc.nat(2),
  }),
);
const historyDraw = fc.record({
  levels: fc.array(levelDraw, { minLength: 1, maxLength: 3 }),
  // Native segments after the last generated record, in both URLs; no range covers them.
  tail: fc.nat(2),
  // A named-outlet group: none, the same in both URLs, or another one in the browser's.
  group: fc.constantFrom("none" as const, "same" as const, "changed" as const),
  // Zero puts the outlet at the root. Otherwise it follows this many levels.
  groupDepth: fc.nat(2),
  // A navigation started without an outcome yet: before the app initializer, or while the
  // first children table loads.
  pending: fc.constantFrom("none" as const, "before start" as const, "during load" as const),
  query: queryDraw,
  serverFragment: fc.boolean(),
  browserFragment: fc.constantFrom("same" as const, "other" as const, "none" as const),
  trouble: troubleDraw,
  production: fc.boolean(),
  early: fc.boolean(),
  path: fc.constantFrom(...requestPaths),
  failure: fc.constantFrom(...guardFailures),
});
type History = typeof historyDraw extends fc.Arbitrary<infer H> ? H : never;
type LevelDraw = History["levels"][number];

/** One history's concrete plan: troubles that the chain can't carry are dropped here. */
type Trouble =
  | { readonly kind: "none" }
  | { readonly kind: "browser URL differs" }
  | { readonly kind: "before"; readonly event: Outcome | "success" }
  | {
      readonly kind: "during load";
      readonly event: LoadEvent;
      readonly at: number;
      /** The load after `at` throws; dropped when there is none. */
      readonly later: boolean;
    }
  | { readonly kind: "fault"; readonly fault: Fault; readonly at: number };

interface Plan {
  readonly levels: readonly LevelDraw[];
  readonly tail: number;
  /** The seed's and the browser's named-outlet group, or undefined for none. */
  readonly serverGroup: string | undefined;
  readonly browserGroup: string | undefined;
  readonly split: number;
  readonly pending: "none" | "before start" | "during load";
  readonly guardPending: boolean;
  readonly query: readonly QueryEntry[];
  readonly serverUrl: string;
  readonly browserUrl: string;
  readonly trouble: Trouble;
  /** A production build: Angular's isDevMode() is false. */
  readonly production: boolean;
  readonly beforeRecognition: boolean;
  readonly request: Attempt;
  /** The seed placed in TransferState, or undefined for none. */
  readonly seed: Seed | undefined;
}

interface SeedRoute {
  readonly id: string;
  readonly from: number;
  readonly to: number;
  readonly data?: Record<string, string>;
  readonly title?: string;
}

interface Seed {
  readonly url: string;
  readonly routes: readonly SeedRoute[];
}

/** The server's resolver results for a level: one string per declared key. */
const serverData = (level: LevelDraw, index: number): (readonly [string, string])[] =>
  level.data.map((key) => [key, `server ${index} ${key}`]);
const serverTitle = (index: number): string => `server title ${index}`;

/**
 * Which troubles the chain can carry: a load happens only above the last level, a level-indexed
 * fault needs its level, `no loader` a level below it, and overlapping ranges a second record.
 */
function resolve(history: History): Plan {
  const levels = history.levels;
  const loads = levels.length - 1;
  let trouble: Trouble = history.trouble;

  if (trouble.kind === "during load") {
    if (loads === 0) {
      trouble = { kind: "none" };
    } else {
      const at = Math.min(trouble.at, loads - 1);

      trouble = { ...trouble, at, later: trouble.later && at + 1 < loads };
    }
  } else if (trouble.kind === "fault") {
    const loadFault = ["no loader", "load throws", "load is not an array"].includes(trouble.fault);
    const last = loadFault ? loads - 1 : levels.length - 1;

    // A fractional start passes every other range check only on a level with segments.
    const segmented = levels.some((level) => !level.pathless);

    if (
      last < 0 ||
      (trouble.fault === "overlapping ranges" && levels.length < 2) ||
      (trouble.fault === "fractional range start" && !segmented)
    ) {
      trouble = { kind: "none" };
    } else {
      trouble = { ...trouble, at: Math.min(trouble.at, last) };
    }
  }

  const query = history.query;
  const segments = chainSegments(levels, history.tail);
  const serverGroup = history.group === "none" ? undefined : sideGroup;
  const browserGroup = history.group === "changed" ? otherGroup : serverGroup;
  // Nest only at a record boundary with primary segments on both sides.
  const boundary = ranges(levels)[history.groupDepth - 1]?.to;
  let split = 0;
  if (serverGroup !== undefined && boundary > 0 && boundary < segments.length) {
    split = boundary;
  }

  const serverUrl = spellUrl(
    segments,
    query,
    history.serverFragment ? "top" : undefined,
    serverGroup,
    split,
  );
  const moved: QueryEntry[] =
    trouble.kind === "browser URL differs" ? [...query, ["zz", "moved"]] : [...query];
  const fragment = {
    same: history.serverFragment ? "top" : undefined,
    other: "other",
    none: undefined,
  }[history.browserFragment];
  const browserUrl = spellUrl(segments, moved, fragment, browserGroup, split);

  // Angular skips instead of starting that navigation. Even a skip inside a later loader
  // rules out a start for its id in the first loader or before initialization.
  let pending = history.pending;
  if ((trouble.kind === "before" || trouble.kind === "during load") && trouble.event === "skip") {
    pending = "none";
  } else if (pending === "during load" && loads === 0) {
    pending = "before start";
  }

  const event =
    trouble.kind === "before" || trouble.kind === "during load" ? trouble.event : undefined;
  const early = event !== undefined && beforeRecognition(event, history.early);
  // With no outcome to deliver, early stops at the start. Otherwise the request can
  // reach its guard in the first load and stay there through publication.
  const guardPending = pending === "during load" && trouble.kind === "none" && !history.early;
  const native = event === "success" || event === "silent success";
  const navigates = event !== undefined && event !== "url change" && event !== "fragment change";

  return {
    levels,
    tail: history.tail,
    serverGroup,
    browserGroup,
    split,
    pending,
    guardPending,
    query,
    serverUrl,
    browserUrl,
    trouble,
    production: history.production,
    beforeRecognition: early,
    request: attempt(
      native ? "/native" : browserUrl,
      navigates || guardPending ? history.path : "direct",
      event,
      early,
      history.failure,
    ),
    seed: seedOf(levels, segments.length, fragmentFree(serverUrl), trouble),
  };
}

/** The named-outlet groups: the server's, and another the browser may show instead. */
const sideGroup = "aside/1";
const otherGroup = "aside/2";

/** The seed a server sends for the chain (hydration-transfer's law), then the plan's corruption. */
function seedOf(
  levels: readonly LevelDraw[],
  total: number,
  url: string,
  trouble: Trouble,
): Seed | undefined {
  const fault = trouble.kind === "fault" ? trouble : undefined;

  if (fault?.fault === "missing seed") {
    return undefined;
  }

  const spans = ranges(levels);
  const routes: SeedRoute[] = levels.map((level, index) => ({
    id: levelId(index),
    ...spans[index],
    ...(level.data.length > 0 ? { data: Object.fromEntries(serverData(level, index)) } : {}),
    ...(level.title !== "none" ? { title: serverTitle(index) } : {}),
  }));
  const last = routes.length - 1;
  const change = (index: number, patch: Partial<SeedRoute>) => {
    routes[index] = { ...routes[index], ...patch };
  };

  switch (fault?.fault) {
    case "empty routes":
      return { url, routes: [] };
    case "negative range":
      change(0, { from: -1 });
      break;
    case "fractional range":
      change(0, { to: routes[0].to + 0.5 });
      break;
    case "fractional range start": {
      const index = levels.findIndex((level) => !level.pathless);

      change(index, { from: routes[index].from + 0.5 });
      break;
    }
    case "overlapping ranges":
      change(1, { from: routes[0].to - 1 });
      break;
    case "backward range":
      change(last, { to: routes[last].from - 1 });
      break;
    case "range past the URL":
      change(last, { to: total + 1 });
      break;
    case "unknown id":
      change(fault.at, { id: `unknown${fault.at}` });
      break;
    default:
      break;
  }

  return { url, routes };
}

// ---------------------------------------------------------------------------------------------
// The model.

/** One handle of a published chain, as a reader reads it. */
interface HandleView {
  readonly params: Record<string, string>;
  readonly search: Record<string, string>;
  readonly data: Record<string, unknown>;
  readonly title: string | undefined;
  readonly is: boolean[];
  readonly contains: boolean[];
}

interface Expected {
  /** Children loads in order: every allowed trace is `required.slice(0, n)` with n ≥ `atLeast`. */
  readonly required: readonly string[];
  readonly atLeast: number;
  /** Codec calls by record, in record order; `failing` is the record whose parse throws. */
  readonly parses: readonly (readonly string[])[];
  readonly failing: { readonly record: number; readonly call: string } | undefined;
  /** The published chain: each record's level, segment texts, data and title; or null. */
  readonly published:
    | readonly {
        readonly record: string;
        readonly segments: readonly string[];
        readonly data: Record<string, string>;
        readonly title: string | undefined;
      }[]
    | null;
  /** The reader's chain, top-level first, or null for undefined. */
  readonly reader: readonly HandleView[] | null;
  /** A dev-mode warning identifies the URL, range or array failure, or names the affected id, load or param. */
  readonly warnings: number;
  readonly names: readonly string[];
  /**
   * After a terminal outcome dropped the seed, a later load that throws warns, naming its
   * table, only if the loads reached it (stopping first is allowed): then `warnings` and `names`
   * apply when `load` ran and none otherwise.
   */
  readonly whenLoaded: string | undefined;
  /** The provider's router-event subscriptions after its environment initializer and after start. */
  readonly observingAfterInit: number;
  readonly observingAfterStart: number;
  /** The fragment-free browser URL a published seed records, or null. */
  readonly publishedUrl: string | null;
}

/** The endpoints, including the URL boundaries, form one nondecreasing integer sequence.
 * Equality permits pathless records and adjacent ranges. A jump can skip a native wrapper. */
function validRanges(routes: readonly SeedRoute[], length: number): boolean {
  const endpoints = [0, ...routes.flatMap(({ from, to }) => [from, to]), length];

  return (
    routes.length > 0 &&
    endpoints.every(
      (point, index) => Number.isInteger(point) && (index === 0 || endpoints[index - 1] <= point),
    )
  );
}

const fragmentFree = (url: string): string => url.split("#")[0];

/** Whether an outcome drops a waiting or published seed (SPEC §7 outcome table). */
const terminal = (event: Outcome | "success"): boolean =>
  event !== "redirect" && event !== "supersede";

function model(plan: Plan): Expected {
  const levels = plan.levels;
  const none = (observingAfterInit: number, extra: Partial<Expected> = {}): Expected => ({
    required: [],
    atLeast: 0,
    parses: [],
    failing: undefined,
    published: null,
    reader: null,
    warnings: 0,
    names: [],
    whenLoaded: undefined,
    observingAfterInit,
    observingAfterStart: 0,
    publishedUrl: null,
    ...extra,
  });
  const seed = plan.seed;

  if (seed === undefined) {
    return none(0);
  }

  const trouble = plan.trouble;

  // An outcome between the environment initializer and the app initializer.
  if (trouble.kind === "before" && terminal(trouble.event)) {
    return none(1);
  }

  // A failure warns once in dev mode and never in production.
  const fail = (names: string[], extra: Partial<Expected> = {}): Expected =>
    none(1, plan.production ? extra : { warnings: 1, names, ...extra });

  if (fragmentFree(plan.browserUrl) !== seed.url) {
    return fail(["URL"]);
  }

  if (!validRanges(seed.routes, chainSegments(levels, plan.tail).length)) {
    return fail(["range"]);
  }

  // The path: find each record, loading the table of every record but the last.
  const fault = trouble.kind === "fault" ? trouble : undefined;
  const loads: string[] = [];

  for (let index = 0; index < levels.length; index += 1) {
    const hidden =
      fault !== undefined &&
      fault.at === index &&
      [
        "unknown id",
        "only in a native lazy branch",
        "only under another generated record",
      ].includes(fault.fault);

    if (hidden) {
      return fail([seed.routes[index].id], { required: loads, atLeast: loads.length });
    }

    if (index === levels.length - 1) {
      break;
    }

    if (fault?.fault === "no loader" && fault.at === index) {
      return fail([levelId(index + 1)], { required: loads, atLeast: loads.length });
    }

    loads.push(`load ${index}`);

    if (fault?.at === index && fault.fault === "load throws") {
      return fail([loadFailure(index)], { required: loads, atLeast: loads.length });
    }

    if (fault?.at === index && fault.fault === "load is not an array") {
      return fail(["array"], { required: loads, atLeast: loads.length });
    }
  }

  // The window: a disturbance during load `at`. A terminal outcome drops the seed at once, so the
  // loads after it are no longer required; a recorded success or a moved URL is seen once the loads
  // are done, by the checks after them. A redirect, a supersession or a new fragment changes nothing.
  // A later load that throws ends the loads there: a failure, unless a terminal outcome already
  // dropped the seed and the loads stopped before it.
  if (trouble.kind === "during load") {
    const failing = trouble.later ? trouble.at + 1 : undefined;
    const upTo = failing === undefined ? loads : loads.slice(0, failing + 1);
    const loaded = { required: upTo, atLeast: upTo.length };

    if (failing !== undefined && !terminalLoad(trouble.event)) {
      return fail([loadFailure(failing)], loaded);
    }

    switch (trouble.event) {
      case "redirect":
      case "supersede":
      case "fragment change":
        break;
      case "silent success":
        return none(1, loaded);
      case "url change":
        return fail(["URL"], loaded);
      default: {
        const dropped = none(1, { required: upTo, atLeast: trouble.at + 1 });

        return failing === undefined || plan.production
          ? dropped
          : {
              ...dropped,
              warnings: 1,
              names: [loadFailure(failing)],
              whenLoaded: `load ${failing}`,
            };
      }
    }
  }

  // Parsing: each record once, in order; the first record whose params include a throwing raw fails.
  const throwing = firstThrowingLevel(levels);
  const parses = levels.map((_level, index) => expectedParses(levels, index, plan.query));

  if (throwing !== undefined) {
    return fail([`p${throwing}`], {
      required: loads,
      atLeast: loads.length,
      parses: parses.slice(0, throwing + 1),
      failing: { record: throwing, call: `p${throwing}=${levels[throwing].raw}` },
    });
  }

  const data = levels.map((level, index) => serverData(level, index));
  const titles = levels.map((level, index) =>
    level.title === "none" ? undefined : serverTitle(index),
  );
  const declared = levels.map((level) => level.title);
  const segments = chainSegments(levels, plan.tail);
  const spans = ranges(levels);

  return {
    required: loads,
    atLeast: loads.length,
    parses,
    failing: undefined,
    published: levels.map((_level, index) => ({
      record: levelId(index),
      segments: segments.slice(spans[index].from, spans[index].to),
      data: Object.fromEntries(data[index]),
      title: titles[index],
    })),
    reader: levels.map((_level, index) => ({
      params: expectedParams(levels, index),
      search: expectedSearch(levels, index, plan.query),
      data: mergedData(data, index),
      title: nearestTitle(titles, declared, index),
      is: levels.map((_other, other) => other === index),
      contains: levels.map((_other, other) => other <= index),
    })),
    warnings: 0,
    names: [],
    whenLoaded: undefined,
    observingAfterInit: 1,
    observingAfterStart: 1,
    publishedUrl: fragmentFree(plan.browserUrl),
  };
}

const loadFailure = (index: number): string => `table${index}-unavailable`;

/** Whether a during-load event drops the seed at once (SPEC §7 outcome table). */
const terminalLoad = (event: LoadEvent): boolean =>
  event !== "redirect" &&
  event !== "supersede" &&
  event !== "fragment change" &&
  event !== "silent success" &&
  event !== "url change";

// ---------------------------------------------------------------------------------------------
// Reach, from the plan alone.

function reached(plan: Plan): string[] {
  const states = new Set<string>();
  // Only development reports failures, including a later failure if its load runs.
  const expected = model({ ...plan, production: false });
  const trouble = plan.trouble;
  // A browser URL that differs before the loads ends the attempt before any load or range check.
  const checked = plan.seed !== undefined && fragmentFree(plan.browserUrl) === plan.seed.url;

  if (plan.seed === undefined) {
    states.add("no seed");
  }

  if (expected.published) {
    states.add("published");

    if (plan.levels.some((level) => level.wrapper === "segment")) {
      states.add("a range gap from a native wrapper");
    }

    if (plan.levels.some((level) => level.pathless)) {
      states.add("an empty pathless range");
    }

    if (plan.levels.some((level) => level.wrapper === "pathless")) {
      states.add("a record below a pathless native wrapper");
    }

    if (plan.levels.length > 1) {
      states.add("a parent table loaded");
    }

    if (plan.levels.some((level) => !level.pathless && level.matrix)) {
      states.add("matrix params beside a seeded record");
    }

    if (
      fragmentFree(plan.browserUrl) === fragmentFree(plan.serverUrl) &&
      plan.browserUrl !== plan.serverUrl
    ) {
      states.add("only the fragment differs");
    }

    const firstTitle = plan.levels.findIndex((level) => level.title !== "none");
    const inheritsTitle = plan.levels.some(
      (level, index) => index > firstTitle && level.title === "none",
    );
    if (firstTitle >= 0 && inheritsTitle) {
      states.add("a title from an ancestor");
    }

    if (expectedSearch(plan.levels, plan.levels.length - 1, plan.query).f === fallbackValue) {
      states.add("search read with a fallback key");
    }

    if (
      trouble.kind === "during load" &&
      (trouble.event === "redirect" || trouble.event === "supersede")
    ) {
      states.add(`published after a ${trouble.event} during a load`);
    }

    if (trouble.kind === "during load" && trouble.event === "fragment change") {
      states.add("published after a fragment change during a load");
    }

    if (trouble.kind === "before" && !terminal(trouble.event)) {
      states.add("published after a redirect or supersession before start");
    }

    if (plan.tail > 0) {
      states.add("native segments after the last record");
    }

    if (plan.serverGroup !== undefined) {
      states.add("a named-outlet group in both URLs");
      if (plan.split > 0) {
        states.add("published across nested primary groups");
      }
    }

    const cancelledBeforeLoad = trouble.kind === "before" && plan.pending === "before start";
    const cancelledDuringLoad =
      trouble.kind === "during load" && trouble.event !== "fragment change";
    if (plan.pending !== "none" && !cancelledBeforeLoad && !cancelledDuringLoad) {
      states.add(`published while a navigation is pending ${plan.pending}`);
      if (plan.pending === "during load" && trouble.kind === "none") {
        states.add(
          plan.guardPending ? "published while a guard waits" : "published before recognition",
        );
      }
    }
  }

  if (plan.seed !== undefined && plan.serverGroup !== plan.browserGroup) {
    states.add("the browser's named-outlet group differs");
    if (plan.split > 0) {
      states.add("the nested outlet differs");
    }
  }

  // Only a start that ran can span a refusal. Redirect and supersession end that request,
  // even if a separate failure follows. A new start in a later loader is independent.
  const startedBefore = plan.pending === "before start";
  const startedInLoad = plan.pending === "during load" && expected.atLeast > 0;
  const cancelled =
    (trouble.kind === "before" || (trouble.kind === "during load" && checked)) &&
    (trouble.event === "redirect" || trouble.event === "supersede");
  const cancelledPending = cancelled && (trouble.kind === "during load" || startedBefore);
  if (plan.seed && !expected.published && (startedBefore || startedInLoad) && !cancelledPending) {
    states.add("dropped while a navigation is pending");
  }

  if (trouble.kind === "fault" && checked && plan.seed) {
    if (trouble.fault === "overlapping ranges") {
      const [first, second] = plan.seed.routes;
      const shared = Math.max(first.from, second.from) < Math.min(first.to, second.to);
      if (shared) {
        states.add("fault: overlapping ranges");
      } else {
        states.add("out-of-order ranges without a shared segment");
      }
    } else {
      states.add(`fault: ${trouble.fault}`);
    }
  }

  if (trouble.kind === "during load" && checked && expected.atLeast > trouble.at) {
    const state = requestState(
      trouble.event,
      plan.beforeRecognition,
      plan.request,
      plan.browserUrl,
    );
    if (state) {
      states.add(`${state} during a load`);
    }
    for (const timing of recognitionCases()) {
      if (timing.event === trouble.event && timing.early === plan.beforeRecognition) {
        states.add(`${timing.name} during a load`);
      }
    }
    if (plan.production && trouble.event === "noData") {
      states.add("empty resolver in production during a load");
    }
  }

  if (trouble.kind === "during load" && checked && !expected.published) {
    if (trouble.later) {
      states.add(
        terminalLoad(trouble.event)
          ? "a load fails after a terminal outcome during a load"
          : "a load fails after a nonterminal event during a load",
      );
    } else if (expected.failing) {
      states.add(`codec failure after ${trouble.event} during a load`);
    } else {
      states.add(`dropped by ${trouble.event} during a load`);
      if (
        plan.production &&
        trouble.event === "skip" &&
        firstThrowingLevel(plan.levels) === undefined
      ) {
        states.add("a production skip during an otherwise successful load");
      }
    }
  }

  if (trouble.kind === "before" && terminal(trouble.event)) {
    states.add(`dropped by ${trouble.event} before start`);
  }

  if (trouble.kind === "browser URL differs") {
    states.add("browser URL differs before the loads");
  }

  if (expected.failing) {
    states.add("a codec throws while the chain is parsed");
  }

  if (plan.production && expected.warnings > 0) {
    states.add("failed without a warning in production");
  }

  return [...states];
}

// ---------------------------------------------------------------------------------------------
// The driver.

async function driver(plan: Plan, observe: (checkpoint: string, value: unknown) => void) {
  const parses: string[] = [];
  const loads: string[] = [];
  const extensionLog: ExtensionLog = { builds: 0, injectors: [] };
  const levels: readonly Level[] = plan.levels;
  const facts: LevelFacts[] = plan.levels.map((level) => ({
    keys: level.data,
    title: level.title,
  }));
  const chain = declareChain(levels, facts, parses, extensionLog);
  const decoy = declareChain(
    [levels[0]],
    [{ keys: [], title: "none" }],
    parses,
    extensionLog,
    "decoy-",
  );
  const trouble = plan.trouble;
  const fault = trouble.kind === "fault" ? trouble : undefined;
  let lazyLoads = 0;
  // The provider never starts a navigation: Angular's own initial navigation does (SPEC §7).
  const started: string[] = [];
  const router = Object.assign(controlledRouter(), {
    navigate: (...args: unknown[]) => started.push(`navigate ${String(args[0])}`),
    navigateByUrl: (...args: unknown[]) => started.push(`navigateByUrl ${String(args[0])}`),
  });
  const location = controlledLocation(plan.browserUrl);
  const configs = chain.configs.map((config) => ({ ...config }) as Record<string, unknown>);

  // The table holding level `index`: a native lazy branch and another generated record that each
  // hold a copy of the level's record, a native eager branch without it, then the level itself
  // inside its native wrapper.
  const table = (index: number): unknown[] => {
    const genuine = configs[index];
    const placed =
      levels[index].wrapper === "none"
        ? genuine
        : { path: levels[index].wrapper === "segment" ? `w${index}` : "", children: [genuine] };
    const lazy = {
      path: "lazy",
      loadChildren: () => {
        lazyLoads += 1;

        return [placed];
      },
    };
    const other = { ...decoy.configs[0], children: [{ ...genuine }] };

    if (fault?.at === index && fault.fault === "only in a native lazy branch") {
      return [lazy];
    }

    if (fault?.at === index && fault.fault === "only under another generated record") {
      return [{ ...decoy.configs[0], children: [placed] }];
    }

    const elsewhere = { path: "elsewhere", children: [{ path: "inside" }] };

    return [lazy, other, elsewhere, placed];
  };

  // Each record's generated loader, which delivers this history's disturbance while it loads.
  configs.forEach((config, index) => {
    if (fault?.fault === "no loader" && fault.at === index) {
      return;
    }

    config.loadChildren = async () => {
      loads.push(`load ${index}`);
      await Promise.resolve();

      if (plan.pending === "during load" && index === 0) {
        startPending();
        if (plan.guardPending) {
          recognizeNavigation(router, request.initialUrl, attemptedTarget());
          recognized();
        }
      }

      if (trouble.kind === "during load" && trouble.at === index) {
        disturb(trouble.event);
      }

      if (fault?.at === index && fault.fault === "load throws") {
        throw new Error(loadFailure(index));
      }

      if (trouble.kind === "during load" && trouble.later && trouble.at + 1 === index) {
        throw new Error(loadFailure(index));
      }

      if (fault?.at === index && fault.fault === "load is not an array") {
        // Iterable, so only the array check refuses it.
        return new Set(table(index + 1));
      }

      return table(index + 1);
    };
  });

  const request = plan.request;
  const attemptedTarget = () =>
    guardTarget(request.targetUrl, plan.browserUrl, levels, (depth) => configs[depth], plan.tail);
  const seedStatus = () => {
    const state = app.injector.get(SEED)!.state();
    return { state: state.kind, observers: router.events.observers.length };
  };
  let atRecognition: ReturnType<typeof seedStatus> | undefined;
  let atOutcome: ReturnType<typeof seedStatus> | undefined;
  const recognized = () => {
    atRecognition = seedStatus();
  };
  let requests = 0;
  const startPending = () => {
    requests += 1;
    const afterRedirect = requests > 1 && trouble.kind === "before" && trouble.event === "redirect";
    startNavigation(router, requests, request.initialUrl, afterRedirect);
  };
  const disturb = (event: LoadEvent | Outcome | "success") => {
    switch (event) {
      case "url change":
        location.value = spellUrl(
          chainSegments(levels, plan.tail),
          [...plan.query, ["zz", "moved"]],
          undefined,
          plan.browserGroup,
          plan.split,
        );
        return;
      case "fragment change":
        location.value = `${fragmentFree(location.value)}#moved`;
        return;
      default:
        break;
    }

    // A skip never starts. An ordinary outcome either finishes the pending request or
    // starts one here, including when both events happen inside the same loader.
    if (event === "skip") {
      requests += 1;
    } else if (router.currentNavigation() === null) {
      startPending();
    }

    if (event === "success" || event === "silent success") {
      succeed(router, request.initialUrl, recognized);
      if (event === "success") {
        endNavigation(router, requests, request.initialUrl, request.targetUrl);
      }
    } else {
      deliverOutcome(
        router,
        event,
        requests,
        request,
        plan.beforeRecognition,
        attemptedTarget,
        recognized,
      );
    }
    if (event !== "silent success") {
      // Snapshot before another load or the final URL and success checks can settle the seed.
      atOutcome = seedStatus();
    }
  };

  router.config = table(0) as never;

  // What the server rendered, as the browser parses it from the page: a copy of the plan's seed.
  const transfer = new TransferState();

  if (plan.seed !== undefined) {
    transfer.set(seedKey, structuredClone(plan.seed));
  }

  using capture = captureWarnings(plan.production);
  let app: Application;

  // The environment initializer runs while the injector is made.
  try {
    app = application("browser", router, location, transfer);
  } catch (error) {
    observe("completed", `threw ${errorClass(error)} while creating the injector`);

    return;
  }

  const listenerErrors: string[] = [];
  const previous = rxjsConfig.onUnhandledError;
  await using delivery = new AsyncDisposableStack();
  delivery.defer(async () => {
    try {
      if (requests > 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
    } finally {
      rxjsConfig.onUnhandledError = previous;
    }
  });
  rxjsConfig.onUnhandledError = (error) => {
    listenerErrors.push(errorClass(error));
  };

  using cleanup = new DisposableStack();
  cleanup.defer(() => app.injector.destroy());
  let threw: string | undefined;
  let observingAfterInit = 0;
  let secondApp = 0;
  // The environment initializer already ran when `application` created the injector.
  observingAfterInit = router.events.observers.length;
  observe("taken", !app.transfer.hasKey(seedKey));

  // A second application on the same TransferState finds nothing left to take.
  {
    using secondary = new DisposableStack();
    const otherRouter = controlledRouter();
    const other = application(
      "browser",
      otherRouter,
      controlledLocation(plan.browserUrl),
      app.transfer,
    );
    secondary.defer(() => other.injector.destroy());
    secondApp = otherRouter.events.observers.length;
  }

  if (plan.pending === "before start") {
    startPending();
  }

  if (trouble.kind === "before") {
    disturb(trouble.event);
  }

  try {
    await app.start();
  } catch (error) {
    threw = errorClass(error);
  }

  observe("completed", threw === undefined ? true : `threw ${threw}`);
  observe("navigations started", started);
  observe("observing after init", observingAfterInit);
  observe("second application observing", secondApp);
  observe("observing after start", router.events.observers.length);
  observe("at recognition", atRecognition);
  observe("at outcome", atOutcome);
  observe("loads", loads);
  observe("native lazy loads", lazyLoads);
  observe("parses", parses.splice(0));

  // The context readers inject: without it they read as without the provider.
  const state = app.injector.get(SEED, null)?.state() ?? { kind: "no seed context" as const };

  let published: unknown;
  try {
    published =
      state.kind === "published"
        ? state.chain.map(({ record, snapshot }) => ({
            record: describeRecord(record, configs, chain.configs),
            segments: snapshot.url.map(segmentText),
            data: { ...snapshot.data },
            title: snapshot.title,
          }))
        : null;
  } catch (error) {
    published = `threw ${errorClass(error)}`;
  }

  observe("published", published);
  observe("published url", state.kind === "published" ? state.url : null);

  const readerInjector = createEnvironmentInjector([], app.injector);
  cleanup.defer(() => readerInjector.destroy());

  let view: unknown;
  try {
    const reader = runInInjectionContext(readerInjector, () => injectGeneratedActiveRoute());
    const handle = reader();

    view =
      handle === undefined
        ? null
        : handle.chain.map((entry) => ({
            params: { ...entry.params() },
            search: { ...entry.search() },
            data: { ...entry.data() },
            title: entry.title(),
            is: chain.destinations.map((destination) => entry.is(destination as never)),
            contains: chain.destinations.map((destination) => entry.contains(destination as never)),
          }));
  } catch (error) {
    view = `threw ${errorClass(error)}`;
  }

  observe("reader", view);
  observe("parses on read", parses.splice(0));
  cleanup.dispose();

  // Record cleanup immediately. Only then drain RxJS's queued error reports.
  // Waiting earlier would give an initializer that returned too soon time to finish.
  const remaining = router.events.observers.length;
  observe("warnings", capture.warnings);
  await delivery.disposeAsync();
  observe(
    "observing after destroy",
    listenerErrors.length === 0 ? remaining : { remaining, listenerErrors },
  );
}

/** Which record a published entry holds: a level's genuine record by identity, else "another record". */
function describeRecord(
  record: unknown,
  placed: readonly unknown[],
  genuine: readonly unknown[],
): string {
  const index = placed.indexOf(record);

  if (index !== -1) {
    return levelId(index);
  }

  return genuine.includes(record) ? "an unplaced record" : "another record";
}

function succeed(router: ControlledRouter, initialUrl: string, recognized: () => void): void {
  // A success to a native page: the live chain has no generated record.
  installState(
    router,
    "/native",
    [{ config: { path: "native" }, segments: 1, data: {}, title: undefined }],
    undefined,
    (target) => {
      recognizeNavigation(router, initialUrl, target);
      recognized();
    },
  );
  router.lastSuccessfulNavigation.set(router.currentNavigation());
}

// ---------------------------------------------------------------------------------------------
// The check.

function check(plan: Plan, trace: ReadonlyArray<Observation>, expected: Expected) {
  const loads = (at(trace, "loads") ?? []) as readonly string[];
  const trouble = plan.trouble;
  const waiting = { state: "waiting", observers: 1 };
  let recognition;
  let outcome;
  if (plan.guardPending && expected.atLeast > 0) {
    recognition = waiting;
  }
  if (
    trouble.kind === "before" ||
    (trouble.kind === "during load" &&
      expected.atLeast > trouble.at &&
      trouble.event !== "url change" &&
      trouble.event !== "fragment change")
  ) {
    if (trouble.event !== "skip" && !plan.beforeRecognition) {
      recognition = waiting;
    }
    if (trouble.event !== "silent success") {
      const retired =
        trouble.kind === "before" ? terminal(trouble.event) : terminalLoad(trouble.event);
      outcome = retired ? { state: "retired", observers: 0 } : waiting;
    }
  }

  const loadsAllowed =
    loads.length >= expected.atLeast &&
    loads.length <= expected.required.length &&
    loads.every((load, index) => load === expected.required[index]);
  const warnings = (at(trace, "warnings") ?? []) as readonly string[];
  const published = at(trace, "published") as unknown;
  // A later load's failure after a terminal outcome warns only if the loads reached it.
  const stoppedFirst = expected.whenLoaded !== undefined && !loads.includes(expected.whenLoaded);
  const warningCount = stoppedFirst ? 0 : expected.warnings;
  const names = stoppedFirst ? [] : expected.names;

  return (
    differs("completed", law, at(trace, "completed"), true, "the app initializers rejected") ??
    differs(
      "navigations started",
      law,
      at(trace, "navigations started"),
      [],
      "the provider started a navigation",
    ) ??
    differs("at recognition", law, at(trace, "at recognition"), recognition) ??
    differs("at outcome", law, at(trace, "at outcome"), outcome) ??
    differs("taken", law, at(trace, "taken"), true, "the seed is still in TransferState") ??
    differs(
      "second application observing",
      law,
      at(trace, "second application observing"),
      0,
      "a second application found a seed",
    ) ??
    differs(
      "observing after init",
      law,
      at(trace, "observing after init"),
      expected.observingAfterInit,
    ) ??
    differs(
      "loads",
      law,
      loadsAllowed,
      true,
      "the children loads differ from the required tables",
    ) ??
    differs(
      "native lazy loads",
      law,
      at(trace, "native lazy loads"),
      0,
      "a native lazy branch was loaded",
    ) ??
    checkParses(trace, expected) ??
    differs("published", law, published, expected.published) ??
    differs(
      "published url",
      law,
      at(trace, "published url"),
      expected.publishedUrl,
      "the published seed records another URL",
    ) ??
    differs("reader", law, at(trace, "reader"), expected.reader) ??
    differs(
      "parses on read",
      law,
      at(trace, "parses on read"),
      [],
      "reading a seeded handle parsed again",
    ) ??
    differs(
      "warnings",
      law,
      warnings.length,
      warningCount,
      "the number of dev-mode warnings differs",
    ) ??
    differs(
      "warnings",
      law,
      warnings.every((warning) => names.every((name) => namesWord(warning, name))),
      true,
      "a warning doesn't name its cause",
    ) ??
    differs(
      "observing after start",
      law,
      at(trace, "observing after start"),
      expected.observingAfterStart,
    ) ??
    differs(
      "observing after destroy",
      law,
      at(trace, "observing after destroy"),
      0,
      "a navigation listener threw or outlived the injector",
    ) ??
    pass
  );
}

// Infer groups from expected counts. The remaining calls must fit the failing record,
// but the log cannot distinguish an earlier retry from one of its unused calls.
function checkParses(trace: ReadonlyArray<Observation>, expected: Expected) {
  const calls = [...((at(trace, "parses") ?? []) as readonly string[])];
  const groups: string[][] = [];

  expected.parses.forEach((group, index) => {
    const isFailing = expected.failing?.record === index;
    const size = isFailing ? calls.length : group.length;

    groups.push(calls.splice(0, size).sort());
  });

  const failing = expected.failing;

  if (failing) {
    const last = groups.at(-1) ?? [];
    // A key can recur on a child snapshot, but each codec runs at most once in this record.
    const ok =
      last.includes(failing.call) &&
      new Set(last).size === last.length &&
      last.every((call) => expected.parses[failing.record].includes(call));

    return (
      differs(
        "parses",
        law,
        groups.slice(0, -1),
        expected.parses.slice(0, -1),
        "the parses before the failing record differ",
      ) ??
      differs("parses", law, ok, true, "the failing record's parse calls differ") ??
      undefined
    );
  }

  return differs(
    "parses",
    law,
    [...groups, ...(calls.length > 0 ? [calls] : [])],
    expected.parses,
    "the parse calls differ by record",
  );
}

// ---------------------------------------------------------------------------------------------
// Constructed histories.

const level = (overrides: Partial<LevelDraw> = {}): LevelDraw => ({
  wrapper: "none",
  pathless: false,
  raw: "7",
  matrix: false,
  data: [],
  title: "none",
  ...overrides,
});
// Keeps the drawn tail, a matching named-outlet group and any pending navigation: incidental here.
const healthy = (h: History): History => ({
  ...h,
  production: false,
  early: false,
  path: "direct",
  failure: "Error",
  levels: h.levels.map((l) => ({ ...l, raw: l.raw.startsWith("t") ? "7" : l.raw })),
  group: h.group === "changed" ? "same" : h.group,
  trouble: { kind: "none" },
});
// Vary what a seeded reader parses while keeping the wrapper and parent table boundaries.
const threeLevels = (base: History): History => {
  const h = healthy(base);
  return {
    ...h,
    levels: [
      level({ wrapper: "segment", title: "static", data: ["a", "shared"], raw: h.levels[0].raw }),
      level({ wrapper: "pathless", pathless: true, data: ["b"] }),
      level({ matrix: true, data: ["shared"], raw: "v8" }),
    ],
    query: [
      ["s2", "v1"],
      ["zz", "v2"],
      ["s0", "t3"],
    ],
  };
};
const withTrouble =
  (trouble: History["trouble"]) =>
  (h: History): History => ({ ...threeLevels(h), trouble });

oracleProperty({
  id: "hydration admission",
  law: {
    statement:
      "For every browser seed, URL history and route configuration, the provider takes the transfer entry once and publishes only a complete, usable chain while still waiting, with no successful navigation and a fragment-free browser URL equal to the seed's at both checks; it finds each record from Router.config down through native eager children only, loads exactly the children tables of the records above the last in order, parses each record once, and otherwise leaves readers as without the provider, with one dev-mode warning naming the cause of a failure.",
    authority:
      'SPEC §7 "Hydrated pages" steps 2 and 3, its outcome table, failure paragraph and "never starts, awaits or alters a navigation"; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-17: rule B of the hydration design.',
    limits:
      "One disturbance or fault per history, plus an optional failure of the load after a disturbance. After an outcome drops the seed during a load, the remaining loads may stop or continue, so that failure's warning is required only when its load ran. A pending navigation is one NavigationStart with currentNavigation set, before the app initializer or in the first load. A strategy skip is current without a start. Cleanup includes direct subscriber errors reported by RxJS for these events. The codec log has no record boundaries: each completed record takes the next run of parse calls its expected count names, compared in any order within that run, and the failing record takes the rest, so a retry of an earlier record can look like calls the failing record could have made but did not reach. Warnings judged by count in both modes and, in dev mode, by naming their cause as a whole word (URL, range, array, a record id, table<i>-unavailable or p<i>); the rest of the text isn't compared. A controlled router and Location stand in for Angular's; real imports, bootstrap and hydration are the SSR suite's.",
  },
  owns: ["_generated/src/hydration.ts#provideActiveRouteHydration"],
  resolve,
  histories: {
    arbitrary: historyDraw,
    runs: 40,
    fixedSeeds: [1],
    states: [
      ...requestCases.map(({ name }) => `${name} during a load`),
      ...recognitionCases().map(({ name }) => `${name} during a load`),
      "empty resolver in production during a load",
      "published",
      "no seed",
      "a range gap from a native wrapper",
      "an empty pathless range",
      "a record below a pathless native wrapper",
      "a parent table loaded",
      "matrix params beside a seeded record",
      "only the fragment differs",
      "a title from an ancestor",
      "search read with a fallback key",
      "published after a redirect during a load",
      "published after a supersede during a load",
      "published after a fragment change during a load",
      "published after a redirect or supersession before start",
      "browser URL differs before the loads",
      "a codec throws while the chain is parsed",
      ...nonterminalLoads.map((event) => `codec failure after ${event} during a load`),
      "failed without a warning in production",
      "out-of-order ranges without a shared segment",
      ...faults.filter((fault) => fault !== "missing seed").map((fault) => `fault: ${fault}`),
      ...[
        "reject",
        "canLoad",
        "noData",
        "abort",
        "skip",
        "error",
        "success",
        "silent success",
        "url change",
      ].map((event) => `dropped by ${event} during a load`),
      ...["reject", "skip", "error", "success", "canLoad"].map(
        (event) => `dropped by ${event} before start`,
      ),
      "native segments after the last record",
      "a named-outlet group in both URLs",
      "published across nested primary groups",
      "the nested outlet differs",
      "the browser's named-outlet group differs",
      "published while a navigation is pending before start",
      "published while a navigation is pending during load",
      "published before recognition",
      "published while a guard waits",
      "dropped while a navigation is pending",
      "a production skip during an otherwise successful load",
      "a load fails after a terminal outcome during a load",
      "a load fails after a nonterminal event during a load",
    ],
    measured: ["dropped by noData before start", "dropped by abort before start"],
    constructed: [
      ...recognitionCases().map(({ event, early, name }) => ({
        name: `${name} during a production load`,
        enters: [`${name} during a load`],
        build: (h: History): History => ({
          ...threeLevels(h),
          production: true,
          early,
          trouble: { kind: "during load", event, at: 0, later: false },
        }),
      })),
      {
        name: "an empty resolver during a production load",
        enters: ["empty resolver in production during a load"],
        build: (h: History): History => ({
          ...threeLevels(h),
          production: true,
          trouble: { kind: "during load", event: "noData", at: 0, later: false },
        }),
      },
      {
        name: "three levels with wrappers, a pathless level and matrix params",
        enters: [
          "published",
          "a range gap from a native wrapper",
          "an empty pathless range",
          "a record below a pathless native wrapper",
          "a parent table loaded",
          "matrix params beside a seeded record",
          "a title from an ancestor",
        ],
        build: threeLevels,
      },
      {
        name: "the fragment alone differs",
        enters: ["published", "only the fragment differs", "search read with a fallback key"],
        build: (h: History): History => ({
          ...threeLevels(h),
          query: [["s2", "v1"]],
          serverFragment: true,
          browserFragment: "other",
        }),
      },
      {
        name: "a failed load in production",
        enters: ["failed without a warning in production", "fault: load throws"],
        build: (h: History): History => ({
          ...withTrouble({ kind: "fault", fault: "load throws", at: 0 })(h),
          production: true,
        }),
      },
      {
        name: "no seed",
        enters: ["no seed"],
        build: withTrouble({ kind: "fault", fault: "missing seed", at: 0 }),
      },
      {
        name: "the browser URL differs",
        enters: ["browser URL differs before the loads"],
        build: withTrouble({ kind: "browser URL differs" }),
      },
      {
        name: "a codec throws",
        enters: ["a codec throws while the chain is parsed"],
        build: (h: History): History => {
          const base = threeLevels(h);

          return {
            ...base,
            levels: base.levels.map((l, i) => (i === 2 ? { ...l, raw: "t9" } : l)),
          };
        },
      },
      ...faults
        .filter((fault) => fault !== "missing seed")
        .map((fault) => ({
          name: `fault: ${fault}`,
          enters: [`fault: ${fault}`],
          build: withTrouble({ kind: "fault", fault, at: 1 }),
        })),
      {
        name: "the second range starts before an empty first range",
        enters: ["out-of-order ranges without a shared segment"],
        build: (h: History): History => {
          const base = threeLevels(h);
          return {
            ...base,
            levels: [{ ...base.levels[0], pathless: true }, ...base.levels.slice(1)],
            trouble: { kind: "fault", fault: "overlapping ranges", at: 1 },
          };
        },
      },
      ...(["redirect", "supersede"] as const).map((event) => ({
        name: `a ${event} during a load`,
        enters: ["published", `published after a ${event} during a load`],
        build: withTrouble({ kind: "during load", event, at: 1, later: false }),
      })),
      ...nonterminalLoads.map((event) => ({
        name: `a codec throws after ${event} during a load`,
        enters: [
          "a codec throws while the chain is parsed",
          `codec failure after ${event} during a load`,
        ],
        build: (h: History): History => {
          const chain = threeLevels(h);
          return {
            ...chain,
            levels: [chain.levels[0], chain.levels[1], { ...chain.levels[2], raw: "t9" }],
            trouble: { kind: "during load", event, at: 0, later: false },
          };
        },
      })),
      {
        name: "a fragment change during a load",
        enters: ["published", "published after a fragment change during a load"],
        build: withTrouble({ kind: "during load", event: "fragment change", at: 0, later: false }),
      },
      ...(
        [
          "reject",
          "canLoad",
          "noData",
          "abort",
          "skip",
          "error",
          "success",
          "silent success",
          "url change",
        ] as const
      ).map((event) => ({
        name: `${event} during a load`,
        enters: [`dropped by ${event} during a load`],
        build: withTrouble({ kind: "during load", event, at: 0, later: false }),
      })),
      ...(["reject", "skip", "error", "success", "canLoad"] as const).map((event) => ({
        name: `${event} before start`,
        enters: [`dropped by ${event} before start`],
        build: withTrouble({ kind: "before", event }),
      })),
      {
        name: "a production skip while a valid table loads",
        enters: [
          "a production skip during an otherwise successful load",
          "dropped by skip during a load",
        ],
        build: (h: History): History => ({
          ...threeLevels(h),
          production: true,
          trouble: { kind: "during load", event: "skip", at: 0, later: false },
        }),
      },
      {
        name: "a supersession before start",
        enters: ["published", "published after a redirect or supersession before start"],
        build: withTrouble({ kind: "before", event: "supersede" }),
      },
      ...(["redirect", "supersede"] as const).map((event) => ({
        name: `a fresh navigation during a load after ${event}`,
        enters: [
          "published after a redirect or supersession before start",
          "published while a navigation is pending during load",
        ],
        build: (h: History): History => ({
          ...threeLevels(h),
          pending: "during load",
          trouble: { kind: "before", event },
        }),
      })),
      {
        name: "native tail segments and a named-outlet group",
        enters: [
          "published",
          "native segments after the last record",
          "a named-outlet group in both URLs",
        ],
        build: (h: History): History => ({
          ...threeLevels(h),
          tail: 1 + (h.tail % 2),
          group: "same",
          groupDepth: 0,
        }),
      },
      {
        name: "a named outlet beside the deeper primary child",
        enters: ["published across nested primary groups"],
        build: (h: History): History => ({ ...threeLevels(h), group: "same", groupDepth: 1 }),
      },
      {
        name: "only the deeper named outlet changes",
        enters: ["the nested outlet differs"],
        build: (h: History): History => ({ ...threeLevels(h), group: "changed", groupDepth: 1 }),
      },
      {
        name: "a range past a URL with native tail segments",
        enters: ["fault: range past the URL"],
        build: (h: History): History => ({
          ...withTrouble({ kind: "fault", fault: "range past the URL", at: 0 })(h),
          tail: 2,
        }),
      },
      {
        name: "the browser shows another named-outlet group",
        enters: ["the browser's named-outlet group differs"],
        build: (h: History): History => ({ ...threeLevels(h), group: "changed", groupDepth: 0 }),
      },
      ...(["before start", "during load"] as const).map((pending) => ({
        name: `a navigation pending ${pending}`,
        enters: [
          "published",
          `published while a navigation is pending ${pending}`,
          ...(pending === "during load" ? ["published before recognition"] : []),
        ],
        build: (h: History): History => ({ ...threeLevels(h), pending, early: true }),
      })),
      {
        name: "a pending navigation's rejection during a load",
        enters: ["dropped while a navigation is pending", "dropped by reject during a load"],
        build: (h: History): History => ({
          ...withTrouble({ kind: "during load", event: "reject", at: 0, later: false })(h),
          pending: "during load",
        }),
      },
      {
        name: "a pending navigation's error before start",
        enters: ["dropped while a navigation is pending", "dropped by error before start"],
        build: (h: History): History => ({
          ...withTrouble({ kind: "before", event: "error" })(h),
          pending: "before start",
        }),
      },
      ...(["reject", "redirect"] as const).map((event) => ({
        name: `a load fails after a ${event} during a load`,
        enters: [
          terminalLoad(event)
            ? "a load fails after a terminal outcome during a load"
            : "a load fails after a nonterminal event during a load",
        ],
        build: withTrouble({ kind: "during load", event, at: 0, later: true }),
      })),
      ...requestCases.flatMap(({ name, event, path, failure, early }) =>
        [false, true].map((production) => ({
          name: `${name} during a ${production ? "production" : "development"} load`,
          enters: [`${name} during a load`],
          build: (h: History): History => ({
            ...threeLevels(h),
            production,
            path,
            failure,
            early,
            trouble: { kind: "during load", event, at: 0, later: false },
          }),
        })),
      ),
      ...requestPaths.map((path) => ({
        name: `publication while a guard waits on a ${path} request`,
        enters: ["published while a guard waits"],
        build: (h: History): History => ({
          ...threeLevels(h),
          production: h.production,
          pending: "during load",
          path,
        }),
      })),
    ],
    fixed: [
      {
        name: "the parent table arrives while another page's guard waits",
        history: {
          levels: [level(), level()],
          tail: 0,
          group: "none",
          groupDepth: 0,
          pending: "during load",
          query: [],
          serverFragment: false,
          browserFragment: "same",
          trouble: { kind: "none" },
          production: false,
          early: false,
          path: "elsewhere",
          failure: "Error",
        },
        enters: ["published while a guard waits"],
      },
      {
        // Reproduces the redirect and first-record codec failure from CI seed 961380920.
        // The second record uses v8 here and 7 in CI. The first codec throws before it runs.
        name: "a redirect during a load, then a codec throws in the first record",
        history: {
          levels: [level({ raw: "t9" }), level({ raw: "v8" })],
          tail: 0,
          group: "none",
          groupDepth: 0,
          pending: "none",
          query: [],
          serverFragment: false,
          browserFragment: "same",
          trouble: { kind: "during load", event: "redirect", at: 0, later: false },
          production: false,
          early: false,
          path: "direct",
          failure: "Error",
        },
        enters: [
          "a codec throws while the chain is parsed",
          "codec failure after redirect during a load",
        ],
      },
    ],
  },
  model,
  reached,
  driver,
  check,
  calibrations: [
    {
      name: "a recognized request hides the published reader",
      law,
      history: { constructed: "publication while a guard waits on a direct request" },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === "reader" ? { ...o, value: null } : o)),
    },
    {
      name: "recognition retires the seed before the guard responds",
      law,
      history: { constructed: "reject during a load" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "at recognition"
            ? { ...o, value: { state: "retired", observers: 0 } }
            : o,
        ),
    },
    {
      name: "the successful navigation check hides a missed End",
      law,
      history: { constructed: "native commit after redirectTo during a production load" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "at outcome" ? { ...o, value: { state: "waiting", observers: 1 } } : o,
        ),
    },
    {
      name: "a listener throws after retiring the waiting seed",
      law,
      history: { constructed: "skip during a load" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "observing after destroy"
            ? { ...o, value: { remaining: 0, listenerErrors: ["Error"] } }
            : o,
        ),
    },
    {
      name: "the failing record calls its throwing codec twice",
      law,
      history: { constructed: "a codec throws after redirect during a load" },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint !== "parses") {
            return o;
          }
          const calls = o.value as readonly string[];
          return { ...o, value: [...calls, "p2=t9"] };
        }),
    },
    ...[
      { name: "no load reaches the retirement", loads: [] },
      { name: "the loads are out of order at retirement", loads: ["load 1", "load 0"] },
      { name: "a retired chain loads beyond its leaf", loads: ["load 0", "load 1", "load 2"] },
    ].map(({ name, loads }) => ({
      name,
      law,
      history: { constructed: "reject during a load" },
      corrupt: (trace: readonly Observation[]) =>
        trace.map((o) => {
          if (o.checkpoint === "loads") {
            return { ...o, value: loads };
          }
          return o;
        }),
    })),
    {
      name: "the leaf's children table loads too",
      law,
      history: { constructed: "three levels with wrappers, a pathless level and matrix params" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "loads" ? { ...o, value: ["load 0", "load 1", "load 2"] } : o,
        ),
    },
    {
      name: "a redirect drops the seed",
      law,
      history: { constructed: "a redirect during a load" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "published" || o.checkpoint === "reader" ? { ...o, value: null } : o,
        ),
    },
    {
      name: "the seed stays in TransferState",
      law,
      history: { constructed: "three levels with wrappers, a pathless level and matrix params" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "second application observing" ? { ...o, value: 1 } : o,
        ),
    },
    {
      name: "a stale chain after a success during a load",
      law,
      history: { constructed: "success during a load" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "published"
            ? { ...o, value: [{ record: "level0", segments: [], data: {}, title: undefined }] }
            : o,
        ),
    },
    {
      name: "a failure without a warning",
      law,
      history: { constructed: "fault: load throws" },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === "warnings" ? { ...o, value: [] } : o)),
    },
    {
      name: "a moved URL blamed on a bad segment range",
      law,
      history: { constructed: "url change during a load" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "warnings" ? { ...o, value: ["invalid segment range"] } : o,
        ),
    },
    {
      name: "a subscription kept after a retirement",
      law,
      history: { constructed: "reject during a load" },
      corrupt: (trace) =>
        trace.map((o) => (o.checkpoint === "observing after start" ? { ...o, value: 1 } : o)),
    },
  ],
});
