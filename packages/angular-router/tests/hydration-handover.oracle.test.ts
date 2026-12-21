/**
 * This oracle owns what happens to a published active-route seed after the browser starts
 * navigating, and what the readers of `injectGeneratedActiveRoute()` show meanwhile: the seed's
 * outcome state (`SeedControl`) and each reader's handles, their identities, values,
 * subscriptions and cleanup.
 *
 * ```ts
 * // Seeded /l0/7/l1/8; reader A was read, reader Q never was.
 * A() // → seeded handles a0 → a1, values from the browser URL and the server's data
 * // NavigationCancel(Redirect), then NavigationEnd for /l0/7/l1/9 reusing l0's record
 * A() // → a0 → a1 again, now following the live records, which give the new values
 * Q() // → fresh handles q0 → q1: it never read the seed, so it has nothing to adopt
 * // A later commit that drops l1
 * a1.params() // → still { p0: "p0:7", p1: "p1:9" }: a departed handle keeps its last values
 * ```
 *
 * Why does a reader adopt only a prefix? A seeded handle stands for the record the server
 * committed at its generated depth. The first commit may land on a different leaf (a redirect
 * to a sibling), a shorter chain or another root. Each reader keeps its seeded handle at depth k
 * only when that commit activated a record of the same declaration at depth k and kept every
 * seeded handle above it, so that an identity a page holds never changes what it stands for.
 *
 * A navigation may start before the initializer, during a table load or after publication.
 * The start object gains its final URL at recognition. A canLoad rejection precedes that
 * point, a canActivate rejection follows it, and both have the same cancellation code.
 * Redirect, supersession, abort and error can arrive on either side of recognition.
 * The attempted request can differ from the displayed page. A redirectTo keeps the
 * request id and raw URL through End or refusal. Neither a changed URL nor the value
 * thrown by a guard changes the outcome table.
 * A default imperative request carries its trigger and options even without a start.
 * A redirect cancellation supplies replacement options for the next request.
 * RoutesRecognized reports the attempted tree while the previous tree is still live.
 * Once dispatch returns, A must still see the same handles while the guard waits.
 * Q can stay silent or make its first read then. It can be created while the guard waits,
 * before recognition on this request, on an earlier unresolved request or at rest.
 * After a redirect the next outcome decides retirement, even when the new URL differs
 * from the displayed page or a reader leaves between the two requests.
 * Each history runs in its selected Angular mode from setup through disposal.
 * A skip is current but has no start of its own. Before success the URL handling strategy skips the URL.
 * After success a navigation to the committed URL can skip even before the end event.
 * When a navigation crosses publication, either reader can be destroyed before its outcome.
 * The first navigation step finishes that same navigation. During activation, a reader can
 * leave before route notifications or the outcome. The driver installs all target snapshots
 * before checking cleanup. Angular deactivates outgoing pages before advancing snapshots.
 * Check subscriptions while the other readers still follow the navigation.
 * When a skip arrives before the successful navigation's end, check the seed and subscriptions
 * after the skip and again after the end. Waiting until the end would hide a late handover.
 *
 * Three parts decide. The seed's outcome: a redirect or a superseding navigation keeps it, the
 * first success it sees hands it over to that success's navigation, even when another
 * navigation's skip arrives before the success's `NavigationEnd`, and any other terminal outcome,
 * a failed activation's `NavigationError` included, retires it for good. The reader: before any
 * success, a published seed is what it reads; afterwards it reads the committed chain,
 * reconciling at each `NavigationEnd` whether read or not. A reader that followed the last commit
 * keeps it through a later navigation's activation, failed or not; one created after it and first
 * read during an activation reads nothing until that navigation ends, unless it goes to the last
 * success's URL, and after a failure reads the restored chain, or nothing when a route Angular
 * advanced no longer matches. The handles: live ones follow their records, every router event and
 * record emission bringing in the record's current snapshot; departed and destroyed ones keep
 * their last values and hold no subscription.
 *
 * How the oracle knows: the model states those rules over each reader's history rather than
 * replaying the reader's cache. Which chain a reader shows follows from its first read, the last
 * commit and the activation under way. Which handles it holds follows from prefix lengths: between
 * two chains it reconciles with it keeps the handles of their longest common prefix of records,
 * and at the handover commit a reader that read the seed keeps the seeded handles of the longest
 * common prefix of declarations. An incremental formulation, which reconciles entry by entry and
 * recomputes on dependency changes as production does, agreed with it on every sampled history.
 *
 * The law. Handover: for every sequence of navigation outcomes, commits and reads after a seed
 * is published, the seed is kept through redirects and supersession, handed to the first
 * successful commit or retired at any other terminal outcome; each reader shows the seeded
 * chain until the first success and then the committed chain, adopting at the handover commit
 * only the seeded handles of the matching declaration prefix under kept parents, and only if it
 * read the seed; it reuses each live handle while its record and parent handle stay; handles
 * show their record's values (params and search from the URL, data and title from their
 * records), departed ones keep their last values; and every subscription ends when its handle
 * departs, its reader's injector is destroyed or the seed is settled.
 */
import "@angular/compiler";
import "./locale-urls-oracle-table.js";
import {
  TransferState,
  createEnvironmentInjector,
  runInInjectionContext,
  type EnvironmentInjector,
  type Signal,
} from "@angular/core";
import type { Route } from "@angular/router";
import { differs, oracleProperty, pass, type Observation } from "@tanstack/oracles";
import fc from "fast-check";
import { config as rxjsConfig } from "rxjs";
import { injectGeneratedActiveRoute } from "../_generated/src/active.js";
import { SEED } from "../_generated/src/hydration.js";
import {
  application,
  captureWarnings,
  controlledLocation,
  controlledRouter,
  declareChain,
  guardTarget,
  installState,
  navigationEvent,
  deliverOutcome,
  endNavigation,
  recognizeNavigation,
  startNavigation,
  skipCommittedUrl,
  recordObservers,
  seedKey,
  type Activated,
  type Application,
  type ExtensionLog,
  type StateNode,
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
  expectedLocaleUrls,
  expectedParams,
  expectedSearch,
  levelId,
  mergedData,
  nearestTitle,
  ranges,
  spellUrl,
  type Level,
  type QueryEntry,
  type TitleKind,
} from "./hydration-oracle.js";
import { errorClass } from "./native-oracle.js";

const law = "handover";

// ---------------------------------------------------------------------------------------------
// Histories.

const raws = ["7", "v8", "ab"] as const;
const rawDraw = fc.constantFrom(...raws);
const levelDraw = fc.record({
  wrapper: fc.constantFrom("none" as const, "segment" as const, "pathless" as const),
  pathless: fc.boolean(),
  raw: rawDraw,
  data: fc.uniqueArray(fc.constantFrom("a", "shared"), { maxLength: 2 }),
  title: fc.constantFrom("none" as const, "static" as const, "dynamic" as const),
});
// "home" is the fallback's raw text for `f`; "t3" fails to parse.
const queryDraw = fc.array(
  fc.tuple(fc.constantFrom("s0", "s1", "s2", "f"), fc.constantFrom("v1", "home", "t3")),
  { maxLength: 3 },
);
const outcomeEvents = [
  "redirect",
  "supersede",
  "reject",
  "canLoad",
  "noData",
  "abort",
  "skip",
  "error",
] as const;
type OutcomeEvent = (typeof outcomeEvents)[number];
const terminalOutcomes = outcomeEvents.filter(
  (event) => event !== "redirect" && event !== "supersede",
);
const shapes = ["same", "altLeaf", "altRoot", "shorter", "native"] as const;
type Shape = (typeof shapes)[number];
const activationDraw = {
  shape: fc.constantFrom(...shapes),
  // Per generated depth: reuse the last committed ActivatedRoute of the same record there.
  keep: fc.tuple(fc.boolean(), fc.boolean(), fc.boolean()),
  raws: fc.tuple(rawDraw, rawDraw, rawDraw),
  query: queryDraw,
  // Angular emits a reused record's observables while it activates the navigation.
  notify: fc.boolean(),
  activationRead: fc.boolean(),
  // A reader created during this activation, such as a routed component's, and read there first.
  fresh: fc.boolean(),
  // Keep most activations available for reads by live readers.
  leave: fc.oneof(
    { withCrossShrink: true },
    { weight: 3, arbitrary: fc.constant(undefined) },
    { weight: 1, arbitrary: fc.constantFrom("A" as const, "Q" as const, "latest" as const) },
  ),
};
const stepDraw = fc.oneof(
  fc.record({
    kind: fc.constant("outcome" as const),
    event: fc.constantFrom(...outcomeEvents),
    path: fc.constantFrom(...requestPaths),
    failure: fc.constantFrom(...guardFailures),
    early: fc.boolean(),
  }),
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant("commit" as const),
      ...activationDraw,
      rewrite: fc.boolean(),
      // Another navigation's skip reaches listeners after the success is recorded, before its end.
      early: fc.boolean(),
    }),
  },
  // Angular installed the state, then activation threw: NavigationError, no success recorded.
  fc.record({ kind: fc.constant("fail" as const), ...activationDraw }),
  fc.record({
    kind: fc.constant("destroy" as const),
    reader: fc.constantFrom("A" as const, "Q" as const),
  }),
);
const historyDraw = fc.record({
  levels: fc.array(levelDraw, { minLength: 1, maxLength: 3 }),
  extended: fc.boolean(),
  query: queryDraw,
  quiet: fc.constantFrom(
    "start" as const,
    "never" as const,
    "activation" as const,
    "recognition" as const,
    "create at recognition" as const,
  ),
  side: fc.boolean(),
  start: fc.constantFrom(
    "before initialization" as const,
    "during loading" as const,
    "after publication" as const,
  ),
  // Mostly with provideActiveRouteHydration(); without it there is no seed at all.
  provider: fc.oneof({ weight: 5, arbitrary: fc.constant(true) }, fc.constant(false)),
  production: fc.boolean(),
  steps: fc.array(stepDraw, { minLength: 1, maxLength: 5 }),
});
type History = typeof historyDraw extends fc.Arbitrary<infer H> ? H : never;
type LevelDraw = History["levels"][number];
type StepDraw = History["steps"][number];
type OutcomeDraw = Extract<StepDraw, { kind: "outcome" }>;
type CommitDraw = Extract<StepDraw, { kind: "commit" }>;
type FailDraw = Extract<StepDraw, { kind: "fail" }>;
type ReaderName = "A" | "Q";

/** One declaration of the world: the main chain's levels, a sibling leaf and another root. */
interface DestInfo {
  readonly name: string;
  readonly keys: readonly string[];
  readonly title: TitleKind;
  readonly pathless: boolean;
  /** Generated depth, which is also the declaration's index for its param and search names. */
  readonly depth: number;
  /** Its declaration ancestry by name, top-level first, itself last. */
  readonly ancestry: readonly string[];
  /** The native route above it in a live state. */
  readonly wrapper: Level["wrapper"];
  /** Declares no search keys (another root without any). */
  readonly searchless: boolean;
}

/** A commit's target: per generated depth its declaration and raw text, and the query. */
interface Target {
  readonly dests: readonly DestInfo[];
  readonly raws: readonly string[];
  readonly keep: readonly boolean[];
  readonly query: readonly QueryEntry[];
  readonly url: string;
}

type Step =
  | {
      readonly kind: "outcome";
      readonly event: OutcomeEvent;
      readonly beforeRecognition: boolean;
      readonly request: Attempt;
    }
  | {
      readonly kind: "commit" | "fail";
      readonly shape: Shape;
      readonly target: Target;
      readonly initialUrl: string;
      readonly notify: boolean;
      readonly early: boolean;
      readonly activationRead: boolean;
      readonly fresh: boolean;
      readonly leave: string | undefined;
    }
  | { readonly kind: "destroy"; readonly reader: ReaderName };

interface Plan {
  readonly levels: readonly LevelDraw[];
  readonly extended: boolean;
  readonly query: readonly QueryEntry[];
  readonly quiet: History["quiet"];
  readonly side: boolean;
  readonly start: History["start"];
  readonly provider: boolean;
  readonly production: boolean;
  readonly steps: readonly Step[];
  readonly main: readonly DestInfo[];
  readonly altLeaf: DestInfo | undefined;
  readonly altRoot: DestInfo;
  /** Every declaration, in the order `is` and `contains` are observed. */
  readonly all: readonly DestInfo[];
  readonly url: string;
  readonly seed: Seed;
}

interface Seed {
  readonly url: string;
  readonly routes: readonly {
    readonly id: string;
    readonly from: number;
    readonly to: number;
    readonly data?: Record<string, string>;
    readonly title?: string;
  }[];
}

const asLevel = (level: LevelDraw): Level => ({
  wrapper: level.wrapper,
  pathless: level.pathless,
  raw: level.raw,
  matrix: false,
});
const plainLevel = (raw: string): Level => ({
  wrapper: "none",
  pathless: false,
  raw,
  matrix: false,
});

/** What `is` and `contains` throw for anything but a genuine destination (SPEC §6 "Active route"). */
const genuineOnly = "TypeError: Expected a genuine destination";

/** A record's resolver result and resolved title under a snapshot tag ("server", "c1", …). */
const dataValue = (tag: string, dest: DestInfo, key: string): string =>
  `${tag} ${dest.name} ${key}`;
const titleValue = (tag: string, dest: DestInfo): string => `${tag} ${dest.name} title`;

/** The URL a live state of `dests` spells with `levels`' raw texts, wrappers included. */
function stateUrl(
  dests: readonly DestInfo[],
  levels: readonly Level[],
  query: readonly QueryEntry[],
): string {
  if (dests.length === 0) {
    return spellUrl(["native"], query, undefined);
  }
  const segments = levels.flatMap((level, index) => [
    ...(dests[index].wrapper === "segment" ? [`w${index}`] : []),
    ...(level.pathless ? [] : [`l${index}`, level.raw]),
  ]);

  return spellUrl(segments, query, undefined);
}

function recognizes(step: Step): boolean {
  return (
    step.kind === "commit" ||
    step.kind === "fail" ||
    (step.kind === "outcome" && step.event !== "skip" && !step.beforeRecognition)
  );
}

function resolve(history: History): Plan {
  const count = history.levels.length;
  const main: DestInfo[] = history.levels.map((level, depth) => ({
    name: `main${depth}`,
    keys: level.data,
    title: level.title,
    pathless: level.pathless,
    depth,
    ancestry: Array.from({ length: depth + 1 }, (_unused, index) => `main${index}`),
    wrapper: level.wrapper,
    searchless: false,
  }));
  const altLeaf: DestInfo | undefined =
    count >= 2
      ? {
          name: "altLeaf",
          keys: ["shared"],
          title: "none",
          pathless: false,
          depth: count - 1,
          ancestry: [...main[count - 2].ancestry, "altLeaf"],
          wrapper: "none",
          searchless: false,
        }
      : undefined;
  const altRoot: DestInfo = {
    name: "altRoot",
    keys: ["a"],
    title: "static",
    pathless: false,
    depth: 0,
    ancestry: ["altRoot"],
    wrapper: "none",
    searchless: true,
  };

  const levels = history.levels.map(asLevel);
  const url = spellUrl(chainSegments(levels, 0), history.query, undefined);
  let latestReader: string | undefined;
  const steps: Step[] = history.steps.map((step: StepDraw, index): Step => {
    if (step.kind === "outcome") {
      const early = beforeRecognition(step.event, step.early);
      return {
        kind: step.kind,
        event: step.event,
        beforeRecognition: early,
        request: attempt(url, step.path, step.event, early, step.failure),
      };
    }
    if (step.kind === "destroy") {
      return step;
    }

    let leave: string | undefined = step.leave;
    if (leave === "latest") {
      leave = latestReader;
    }
    if (step.fresh) {
      latestReader = freshName(index);
    }

    let shape: Shape = step.shape;

    if (count < 2 && (shape === "altLeaf" || shape === "shorter")) {
      shape = shape === "altLeaf" ? "altRoot" : "same";
    }

    let dests: readonly DestInfo[] = main;
    if (shape === "native") {
      dests = [];
    } else if (shape === "shorter") {
      dests = main.slice(0, count - 1);
    } else if (shape === "altLeaf") {
      dests = [...main.slice(0, count - 1), altLeaf!];
    } else if (shape === "altRoot") {
      dests = [altRoot];
    }
    const levels = dests.map((dest, depth) =>
      dest.name.startsWith("main")
        ? { ...asLevel(history.levels[depth]), raw: step.raws[depth] }
        : plainLevel(step.raws[depth]),
    );
    const target: Target = {
      dests,
      raws: levels.map((level) => level.raw),
      keep: step.keep.slice(0, dests.length),
      query: step.query,
      url: stateUrl(dests, levels, step.query),
    };

    return {
      kind: step.kind,
      shape,
      target,
      initialUrl: step.kind === "commit" && step.rewrite ? "/alias" : target.url,
      notify: step.notify,
      early: step.kind === "commit" && step.early,
      activationRead: step.activationRead,
      fresh: step.fresh,
      leave,
    };
  });
  // A reader can leave while the navigation is pending. A skip cannot finish a started
  // navigation, and a single level has no table load.
  let start = history.start;
  const first = steps.find((step) => step.kind !== "destroy");
  const skipped = first?.kind === "outcome" && first.event === "skip";
  if (!history.provider || !first || skipped) {
    start = "after publication";
  } else if (start === "during loading" && count < 2) {
    start = "before initialization";
  }
  // Q must exist by its first departure or the final read, even without recognition.
  let quiet = history.quiet;
  if (quiet === "create at recognition") {
    const firstUse = steps.find(
      (step) => recognizes(step) || (step.kind === "destroy" && step.reader === "Q"),
    );
    if (!firstUse || firstUse.kind === "destroy") {
      quiet = "never";
    }
  }
  const spans = ranges(levels);
  const seed: Seed = {
    url,
    routes: main.map((dest, depth) => ({
      id: levelId(depth),
      ...spans[depth],
      ...(dest.keys.length > 0
        ? {
            data: Object.fromEntries(dest.keys.map((key) => [key, dataValue("server", dest, key)])),
          }
        : {}),
      ...(dest.title !== "none" ? { title: titleValue("server", dest) } : {}),
    })),
  };

  return {
    levels: history.levels,
    extended: history.extended,
    query: history.query,
    quiet,
    side: history.side,
    start,
    provider: history.provider,
    production: history.production,
    steps,
    main,
    altLeaf,
    altRoot,
    all: [...main, ...(altLeaf ? [altLeaf] : []), altRoot],
    url,
    seed,
  };
}

// ---------------------------------------------------------------------------------------------
// The model.

/** One owner of a snapshot: its declaration, raw text and tag. */
interface Owner {
  readonly dest: DestInfo;
  readonly raw: string;
  readonly tag: string;
}

/** What a handle shows: the owners of one snapshot, top-level first, and the URL's query. */
interface Snap {
  readonly owners: readonly Owner[];
  readonly query: readonly QueryEntry[];
}

interface Values {
  readonly params: Record<string, string>;
  readonly search: Record<string, string>;
  readonly data: Record<string, unknown>;
  readonly title: string | undefined;
  readonly localeUrls: readonly { locale: string; url: string }[];
}

/** SPEC §7 "Handle values": params and search from the URL, data and title from the owners. */
function valuesOf(snap: Snap): Values {
  const levels = snap.owners.map((owner): Level => ({
    wrapper: "none",
    pathless: owner.dest.pathless,
    raw: owner.raw,
    matrix: false,
  }));
  const index = levels.length - 1;
  // A chain without search declarations reads none, and its locale URLs carry no query.
  const searchless = snap.owners.every((owner) => owner.dest.searchless);
  const query = searchless ? [] : snap.query;
  const results = snap.owners.map((owner) =>
    owner.dest.keys.map((key): readonly [string, string] => [
      key,
      dataValue(owner.tag, owner.dest, key),
    ]),
  );
  const titles = snap.owners.map((owner) =>
    owner.dest.title === "none" ? undefined : titleValue(owner.tag, owner.dest),
  );

  return {
    params: expectedParams(levels, index),
    search: searchless ? {} : expectedSearch(levels, index, query),
    data: mergedData(results, index),
    title: nearestTitle(
      titles,
      snap.owners.map((owner) => owner.dest.title),
      index,
    ),
    localeUrls: expectedLocaleUrls(levels, index, query),
  };
}

/** A live record: one ActivatedRoute of a committed or activating state. */
interface Rec {
  readonly id: number;
  readonly dest: DestInfo;
  snap: Snap;
}

interface HandleModel {
  readonly id: number;
  readonly reader: string;
  readonly dest: DestInfo;
  readonly chain: readonly number[];
  /** What it shows: its record's snapshot at its last notification while held, or the seed's. */
  snap: Snap;
  readonly member: number | null;
  /** The record it follows; none for a seeded handle never adopted. */
  rec: Rec | undefined;
}

/**
 * One reader as SPEC §7 describes it, by what it has read and when, not by what it caches: the
 * seeded chain it read, the chain it last reconciled with and its handles, and whether it keeps
 * what it shows until the next commit.
 */
interface ReaderModel {
  readonly name: string;
  alive: boolean;
  /** Its seeded chain, made by its first read that showed the seed. */
  seeded: HandleModel[] | undefined;
  /** The chain it last reconciled with and that chain's handles: the handles it holds. */
  held: { readonly recs: readonly Rec[]; readonly handles: readonly HandleModel[] } | undefined;
  /**
   * It keeps what it shows until the next commit: it followed the last commit, or it read a
   * committed chain (or none) since, outside a navigation's activation or as one that looked
   * committed.
   */
  keeps: boolean;
  /** Its leaf handle as last shown, which a destroyed reader keeps. */
  shown: HandleModel | undefined;
}

type SeedModel =
  | { readonly kind: "none" }
  | { readonly kind: "published" }
  | { readonly kind: "handedOver"; readonly navigation: number }
  | { readonly kind: "retired" };

interface HandleView extends Values {
  readonly label: string;
  /** What `is` and `contains` do with an object that isn't a destination. */
  readonly foreign: readonly string[];
  readonly chain: readonly string[];
  readonly frozen: boolean;
  readonly is: readonly boolean[];
  readonly contains: readonly boolean[];
  readonly member: number | null;
}

interface ReaderView {
  readonly leaf: string | null;
  readonly chain: readonly HandleView[];
}

interface Expected {
  readonly observations: readonly (readonly [string, unknown])[];
  readonly reached: ReadonlySet<string>;
}

/** A handle's label: its reader's name and a counter, with a dot after a longer name. */
const labelOf = (reader: string, count: number): string =>
  reader.length > 1 ? `${reader}.${count}` : `${reader}${count}`;

/** The reader a step creates during its activation: R and the step's number. */
const freshName = (index: number): string => `R${index + 1}`;

/**
 * Replays the plan against SPEC §7's rules. Which chain a reader shows is decided by rules over
 * its history: the seed while it is published before any success; for a reader that followed the
 * last commit or has read a committed chain since, that chain; otherwise, during an activation,
 * the activating chain only when its URL is the last success's, and outside one, the live chain
 * only while the router's tree still matches its state. Which handles it holds is decided by
 * prefix lengths: between two chains it reconciles with, it keeps the handles of the longest
 * common prefix of records, and at the commit the seed is handed over to, a reader that read the
 * seed keeps the seeded handles of the longest common prefix of declarations.
 */
function model(plan: Plan): Expected {
  const observations: [string, unknown][] = [];
  const reached = new Set<string>();
  let redirected = false;
  let seed: SeedModel = plan.provider ? { kind: "published" } : { kind: "none" };
  let success: { id: number; url: string; recs: Rec[] } | null = null;
  // The state a navigation installed for its activation, until it ends or fails.
  let activation: { url: string; recs: Rec[] } | null = null;
  // The router's live generated chain outside an activation, and whether its routes still hold
  // the state's snapshots: a failed activation that advanced one of them leaves it mismatched.
  let live: Rec[] = [];
  let matches = true;
  let builds = 0;
  const injectors: string[] = [];
  let nextRec = 0;
  let nextHandle = 0;
  let nextNavigation = 1;
  let firstCommit = true;
  const handles = new Map<number, HandleModel>();
  const labels = new Map<number, string>();
  const counters = new Map<string, number>();
  const seen = new Set<Rec>();
  const latest = new Map<string, Rec>();
  const newReader = (name: string): ReaderModel => ({
    name,
    alive: true,
    seeded: undefined,
    held: undefined,
    keeps: false,
    shown: undefined,
  });
  // In creation order, which is also the order their listeners hear an event.
  const readers: ReaderModel[] = [newReader("A")];
  if (plan.quiet !== "create at recognition") {
    readers.push(newReader("Q"));
  }
  const reader = (name: string): ReaderModel => readers.find((r) => r.name === name)!;

  const seededSnap = (depth: number): Snap => ({
    owners: plan.main
      .slice(0, depth + 1)
      .map((dest) => ({ dest, raw: plan.levels[dest.depth].raw, tag: "server" })),
    query: plan.query,
  });

  function newHandle(
    owner: string,
    dest: DestInfo,
    parent: HandleModel | undefined,
    snap: Snap,
    rec: Rec | undefined,
  ): HandleModel {
    let member: number | null = null;

    if (plan.extended && dest.name === "main0") {
      builds += 1;
      member = builds;
      injectors.push(owner);
    }

    const id = nextHandle;
    const handle: HandleModel = {
      id,
      reader: owner,
      dest,
      chain: [...(parent?.chain ?? []), id],
      snap,
      member,
      rec,
    };

    nextHandle += 1;
    handles.set(id, handle);

    return handle;
  }

  // Only a published seed changes: no provider means no seed.
  function settle(next: SeedModel): void {
    if (seed.kind === "published") {
      seed = next;
    }
  }

  /** SPEC §7's outcome table, for the provider's listener, which subscribed first. */
  function seedHears(event: "start" | OutcomeEvent | "end", requestedUrl = plan.url): void {
    if (seed.kind !== "published" || event === "start") {
      return;
    }

    if (event === "redirect" || event === "supersede") {
      redirected = event === "redirect";
      reached.add(`kept through a ${event === "redirect" ? "redirect" : "supersession"}`);

      return;
    }

    if (success !== null) {
      settle({ kind: "handedOver", navigation: success.id });
      reached.add(
        event === "end"
          ? "handed over at the first commit"
          : "handed over by a skip before the success's end",
      );

      return;
    }

    // Only the next navigation consumes the redirect. Neither a start nor a reader
    // leaving changes which cancellation kept this seed published.
    if (redirected) {
      reached.add(`retired by ${event} after a redirect`);
      if (requestedUrl !== plan.url) {
        reached.add(`retired by ${event} after a redirect to another URL`);
      }
    }
    settle({ kind: "retired" });
    reached.add(`retired by ${event}`);
  }

  /** Every held handle takes its record's current snapshot, as its listener would. */
  function notify(only?: ReadonlySet<Rec>): void {
    for (const r of readers) {
      if (!r.alive || !r.held) {
        continue;
      }

      for (const handle of r.held.handles) {
        if (handle.rec && (!only || only.has(handle.rec))) {
          handle.snap = handle.rec.snap;
        }
      }
    }
  }

  /**
   * The reader now holds `recs`' handles: those of the longest common record prefix with the
   * chain it held, then, with `adopt`, its seeded handles of the longest common declaration
   * prefix with the seed, then new ones. Every other handle it held departs.
   */
  function reconcile(r: ReaderModel, recs: readonly Rec[], adopt: boolean): void {
    const before = r.held;
    const seeded = adopt ? r.seeded : undefined;
    let kept = 0;

    while (before && kept < recs.length && before.recs[kept] === recs[kept]) {
      kept += 1;
    }

    let adoptable = 0;

    while (seeded && adoptable < recs.length && seeded[adoptable]?.dest === recs[adoptable].dest) {
      adoptable += 1;
    }

    const next: HandleModel[] = [];

    recs.forEach((rec, depth) => {
      const parent = next.at(-1);

      if (depth < kept) {
        next.push(before!.handles[depth]);
      } else if (seeded && depth < adoptable) {
        const handle = seeded[depth];

        handle.rec = rec;
        handle.snap = rec.snap;
        next.push(handle);
      } else {
        next.push(newHandle(r.name, rec.dest, parent, rec.snap, rec));
      }

      if (before && depth >= kept && before.recs[depth] === rec) {
        reached.add("a record reused under a new parent");
      }
    });

    if (before && before.handles.length > kept) {
      reached.add("a live handle departed");
    }

    if (seeded) {
      reached.add(
        adoptable === seeded.length
          ? `${r.name === "A" ? "" : "quiet reader "}adopted the whole chain`
          : adoptable === 0
            ? "adopted nothing at a handover"
            : "adopted a prefix",
      );

      if (adoptable < seeded.length) {
        reached.add("a seeded handle departed");
      }
    }

    r.held = { recs, handles: next };
    r.shown = next.at(-1);
  }

  /** A read: SPEC §7 "Hydrated pages" and "Active route values", in order. */
  function select(r: ReaderModel): void {
    if (!r.alive) {
      return;
    }

    // Before any success, a published seed is what every reader reads.
    if (success === null && seed.kind === "published") {
      r.seeded ??= plan.main.reduce<HandleModel[]>((chain, dest, depth) => {
        chain.push(newHandle(r.name, dest, chain.at(-1), seededSnap(depth), undefined));

        return chain;
      }, []);
      r.shown = r.seeded.at(-1);

      return;
    }

    // A reader that followed the last commit, or read a committed chain since, keeps it.
    if (r.keeps) {
      return;
    }

    if (activation !== null) {
      // A navigation to the last success's URL looks committed during its activation.
      if (success !== null && activation.url === success.url) {
        reconcile(r, activation.recs, false);
        r.keeps = true;
        reached.add("an activating chain looked committed");
      } else {
        r.shown = undefined;
      }

      return;
    }

    if (matches) {
      reconcile(r, live, false);
      r.keeps = true;
    } else {
      r.shown = undefined;
      reached.add("a reader read nothing from a mismatched live tree");
    }
  }

  function label(handle: HandleModel): string {
    let name = labels.get(handle.id);

    if (name === undefined) {
      const count = (counters.get(handle.reader) ?? 0) + 1;

      counters.set(handle.reader, count);
      name = labelOf(handle.reader, count);
      labels.set(handle.id, name);
    }

    return name;
  }

  function handleView(handle: HandleModel): HandleView {
    const chain = handle.chain.map((id) => label(handles.get(id)!));

    return {
      label: label(handle),
      foreign: [genuineOnly, genuineOnly],
      chain,
      frozen: true,
      ...valuesOf(handle.snap),
      is: plan.all.map((dest) => dest === handle.dest),
      contains: plan.all.map((dest) => handle.dest.ancestry.includes(dest.name)),
      member: handle.member,
    };
  }

  function read(r: ReaderModel): ReaderView {
    select(r);

    const selected = r.shown;

    if (!selected) {
      return { leaf: null, chain: [] };
    }

    // Labels go top-level first, as the driver meets the handles.
    const chain = selected.chain.map((id) => handleView(handles.get(id)!));

    return { leaf: label(selected), chain };
  }

  function subscriptions(): { events: number; records: number[] } {
    let events = seed.kind === "published" ? 1 : 0;

    for (const r of readers) {
      if (r.alive) {
        events += 1 + (r.held?.handles.length ?? 0);
      }
    }

    const records = Array.from(seen, (rec) => {
      let count = 0;

      for (const r of readers) {
        if (r.alive && r.held?.recs.includes(rec)) {
          count += 5;
        }
      }

      return count;
    });

    return { events, records };
  }

  const seedView = (): unknown =>
    seed.kind === "none"
      ? { kind: "no provider" }
      : seed.kind === "handedOver"
        ? { kind: seed.kind, navigation: seed.navigation }
        : { kind: seed.kind };

  /** The records a target installs, reusing the last of a declaration at a depth when asked. */
  function install(target: Target, tag: string): { recs: Rec[]; reused: Set<Rec> } {
    const recs: Rec[] = [];
    const reused = new Set<Rec>();

    target.dests.forEach((dest, depth) => {
      const owners: Owner[] = target.dests
        .slice(0, depth + 1)
        .map((owner, at) => ({ dest: owner, raw: target.raws[at], tag }));
      const snap: Snap = { owners, query: target.query };
      // A reuse strategy may hand back the last committed record of this declaration at this
      // depth, whether or not the state that left holds it.
      const before = latest.get(`${depth} ${dest.name}`);
      let rec: Rec;

      if (target.keep[depth] && before) {
        before.snap = snap;
        rec = before;
        reused.add(before);
        reached.add(
          live.includes(before) ? "a kept record advanced" : "a departed record reattached",
        );
      } else {
        rec = { id: nextRec, dest, snap };
        nextRec += 1;
      }

      recs.push(rec);
      seen.add(rec);
    });

    return { recs, reused };
  }

  function destroyReader(r: ReaderModel): void {
    if (!r.alive) {
      return;
    }
    r.alive = false;
    r.held = undefined;
    if (seed.kind === "published") {
      reached.add("a reader destroyed while seeded");
    } else {
      reached.add("a reader destroyed after the seed settled");
    }
  }

  observations.push(["readers", readers.map((r) => r.name)]);
  observations.push(["start reader A", read(reader("A"))]);

  if (plan.quiet === "start") {
    observations.push(["start reader Q", read(reader("Q"))]);
  }

  if (plan.start !== "after publication") {
    observations.push(["initial seed", seedView()]);
    observations.push(["initial subscriptions", subscriptions()]);
    reached.add(`started ${plan.start}`);
    for (const step of plan.steps) {
      if (step.kind === "destroy") {
        reached.add("a reader destroyed while the initial navigation is pending");
        continue;
      }

      if (step.kind === "commit" && plan.production && seed.kind === "published") {
        reached.add("production commit pending through publication");
      }
      if (step.kind === "outcome") {
        reached.add(`pending through publication until ${step.event}`);
      } else {
        reached.add(`pending through publication until ${step.kind}`);
      }
      break;
    }
  }

  let firstRecognition = true;
  plan.steps.forEach((step, index) => {
    const name = `step ${index + 1}`;

    if (recognizes(step)) {
      observations.push([`${name} recognition seed`, seedView()]);
      observations.push([`${name} recognition subscriptions`, subscriptions()]);
      const active = reader("A");
      if (active.alive) {
        observations.push([`${name} recognition reader A`, read(active)]);
        if (seed.kind === "published") {
          reached.add("read the published chain at recognition");
        }
      }
      const creating = firstRecognition && plan.quiet === "create at recognition";
      if (creating) {
        readers.push(newReader("Q"));
        observations.push([`${name} new reader subscriptions`, subscriptions()]);
      }
      const quiet = reader("Q");
      if (firstRecognition && quiet.alive && (creating || plan.quiet === "recognition")) {
        observations.push([`${name} recognition reader Q`, read(quiet)]);
        if (seed.kind === "published") {
          if (creating) {
            reached.add("quiet reader created at recognition while seeded");
          } else if (nextNavigation === 1 && plan.start === "after publication") {
            reached.add("quiet reader first read at recognition after injection");
          } else if (nextNavigation === 1) {
            reached.add("quiet reader first read at recognition of a pending request");
          } else if (nextNavigation === 2 && plan.start === "during loading") {
            // Only an early redirect or supersession can keep the seed to this first recognition.
            const replacement = redirected ? "redirect" : "supersession";
            reached.add(`unread reader crossed an early ${replacement}`);
          }
        }
      }
      firstRecognition = false;
    }

    if (step.kind === "outcome") {
      nextNavigation += 1;
      if (seed.kind === "published") {
        const state = requestState(step.event, step.beforeRecognition, step.request, plan.url);
        if (state) {
          reached.add(`${state} while seeded`);
        }
        for (const timing of recognitionCases()) {
          if (step.event === timing.event && step.beforeRecognition === timing.early) {
            reached.add(`${timing.name} while seeded`);
          }
        }
        if (
          plan.production &&
          (step.event === "reject" || step.event === "skip" || step.event === "noData")
        ) {
          reached.add(`production ${step.event} while seeded`);
        }
      } else if (plan.production && success !== null && step.event === "skip") {
        reached.add("production skip after success");
      }
      if (step.event !== "skip") {
        seedHears("start");
        notify();
      }
      seedHears(step.event, step.request.initialUrl);
      notify();
    } else if (step.kind === "commit" || step.kind === "fail") {
      const id = nextNavigation;

      nextNavigation += 1;
      seedHears("start");
      notify();

      const target = step.target;
      const { recs, reused } = install(target, `c${index + 1}`);

      activation = { url: target.url, recs };

      if (step.leave !== undefined) {
        const leaving = reader(step.leave);
        if (leaving.alive) {
          reached.add("a reader destroyed during activation");
          if (leaving.held?.recs.length) {
            reached.add("a reader released live records during activation");
          }
        }
        destroyReader(leaving);
        observations.push([`${name} activation subscriptions`, subscriptions()]);
      }

      if (step.notify && reused.size > 0) {
        notify(reused);
        reached.add("notified during activation");
      }

      if (step.activationRead) {
        const active = reader("A");
        observations.push([`${name} activation reader A`, read(active)]);
        if (active.alive) {
          if (step.kind === "fail") {
            reached.add("read during a failed activation");
          } else {
            reached.add("read during activation");
          }
        }
      }

      if (step.kind === "commit" && plan.quiet === "activation" && firstCommit) {
        const quiet = reader("Q");
        observations.push([`${name} activation reader Q`, read(quiet)]);
        if (quiet.alive) {
          reached.add("quiet reader first read during activation");
        }
      }

      if (step.fresh) {
        const fresh = newReader(freshName(index));

        readers.push(fresh);
        observations.push([`${name} activation reader ${fresh.name}`, read(fresh)]);
        reached.add(
          fresh.shown === undefined
            ? "a fresh reader read nothing during activation"
            : success === null
              ? "a fresh reader read the seed during activation"
              : "a fresh reader read an activating chain",
        );
      }

      activation = null;

      if (step.kind === "fail") {
        // Angular restores the state from before the navigation; a route it advanced keeps the
        // failed snapshot, so the restored tree no longer matches its state.
        const advanced = live.some((rec) => reused.has(rec));

        reached.add(
          success === null
            ? "the first navigation failed its activation"
            : advanced
              ? "a failed activation left the live tree mismatched"
              : "a failed activation restored the committed chain",
        );
        matches &&= !advanced;
        seedHears("error");
        notify();
      } else {
        if (seed.kind === "retired" && success === null) {
          reached.add("a later success after retirement");
        }

        if (!matches) {
          reached.add("a commit after a mismatched failure");
        }

        if (
          seed.kind === "published" &&
          step.shape === "native" &&
          step.initialUrl !== target.url &&
          !step.early
        ) {
          reached.add("native commit after redirectTo while seeded");
        }
        success = { id, url: target.url, recs };

        if (step.early) {
          if (plan.production && seed.kind === "published") {
            reached.add("production skip before the first end");
          }
          nextNavigation += 1;
          seedHears("skip");
          notify();
          observations.push([`${name} early skip seed`, seedView()]);
          observations.push([`${name} early skip subscriptions`, subscriptions()]);
        }

        if (step.shape === "native") {
          if (firstCommit) {
            reached.add("native at the first commit");
          } else if (live.length > 0) {
            reached.add("native after a generated commit");
          }
        } else if (!firstCommit && live.length === 0) {
          reached.add("generated after native");
        }

        recs.forEach((rec, depth) => latest.set(`${depth} ${rec.dest.name}`, rec));
        live = recs;
        matches = true;
        seedHears("end");

        // Every reader's listener reconciles at the commit; the seed's holders adopt at its handover.
        const handover = seed.kind === "handedOver" && seed.navigation === id;

        for (const r of readers) {
          if (r.alive) {
            reconcile(r, recs, handover && r.seeded !== undefined);
            r.keeps = true;
          }
        }

        notify();
        firstCommit = false;

        if (step.shape !== "same") {
          reached.add(`committed ${step.shape}`);
        }
      }

      if (step.fresh) {
        observations.push([`${name} reader ${freshName(index)}`, read(reader(freshName(index)))]);

        if (step.kind === "fail") {
          reached.add(
            reader(freshName(index)).shown === undefined
              ? "a fresh reader read nothing after a failure"
              : "a fresh reader read a chain after a failure",
          );
        }
      }
    } else if (step.kind === "destroy") {
      destroyReader(reader(step.reader));
    }

    observations.push([`${name} reader A`, read(reader("A"))]);
    observations.push([`${name} seed`, seedView()]);
    observations.push([`${name} subscriptions`, subscriptions()]);
  });

  for (const r of readers.slice(2)) {
    observations.push([`end reader ${r.name}`, read(r)]);
  }

  observations.push(["end reader Q", read(reader("Q"))]);
  observations.push(["end reader A", read(reader("A"))]);
  observations.push(["retained", [...labels.keys()].map((id) => handleView(handles.get(id)!))]);
  observations.push(["extension injectors", injectors]);
  observations.push(["after destroy", { events: 0, records: Array.from(seen, () => 0) }]);
  observations.push(["destroy errors", []]);

  if (plan.quiet === "never" && plan.steps.some((step) => step.kind === "commit")) {
    reached.add("quiet reader never read before a commit");
  }

  if (plan.side) {
    reached.add("a named outlet beside the chain");
  }

  if (plan.extended) {
    reached.add("extended handles");
  }

  if (!plan.provider) {
    reached.add("without the provider");
  }

  if (
    plan.steps.some(
      (step, at) =>
        step.kind === "commit" && plan.steps.slice(0, at).some((s) => s.kind === "fail"),
    )
  ) {
    reached.add("a retry committed after a failed activation");
  }

  return { observations, reached };
}

function reached(plan: Plan): string[] {
  return [...model(plan).reached];
}

// ---------------------------------------------------------------------------------------------
// The driver.

async function driver(plan: Plan, observe: (checkpoint: string, value: unknown) => void) {
  using _capture = captureWarnings(plan.production);
  const log: string[] = [];
  const extensionLog: ExtensionLog = { builds: 0, injectors: [] };
  const count = plan.levels.length;
  const main = declareChain(
    plan.levels.map(asLevel),
    plan.levels.map((level, depth) => ({
      keys: level.data,
      title: level.title,
      extended: depth === 0 && plan.extended,
    })),
    log,
    extensionLog,
  );
  const altRoot = declareChain(
    [plainLevel("7")],
    [{ keys: ["a"], title: "static", searchless: true }],
    log,
    extensionLog,
    "alt-",
  );
  const altLeaf =
    count >= 2
      ? declareChain(
          [plainLevel("7")],
          [{ keys: ["shared"], title: "none" }],
          log,
          extensionLog,
          "leaf-",
          {
            destination: main.destinations[count - 2],
            route: main.routes[count - 2],
            index: count - 1,
          },
        )
      : undefined;
  const configs = new Map<string, Route>();

  main.configs.forEach((config, depth) => configs.set(`main${depth}`, { ...config }));
  configs.set("altRoot", altRoot.configs[0]);

  if (altLeaf) {
    configs.set("altLeaf", altLeaf.configs[0]);
  }

  const placed = (depth: number): Route => {
    const config = configs.get(`main${depth}`)!;
    const wrapper = plan.main[depth].wrapper;

    return wrapper === "none"
      ? config
      : { path: wrapper === "segment" ? `w${depth}` : "", children: [config] };
  };

  const router = controlledRouter();
  const firstNavigation = plan.steps.findIndex((step) => step.kind !== "destroy");
  const startFirst = () => {
    const first = plan.steps[firstNavigation];
    if (first.kind === "destroy") {
      return;
    }
    const url = first.kind === "outcome" ? first.request.initialUrl : first.initialUrl;
    startNavigation(router, 1, url);
  };

  // Each main record's generated loader returns the table holding the next.
  for (let depth = 0; depth < count - 1; depth += 1) {
    (configs.get(`main${depth}`) as { loadChildren?: unknown }).loadChildren = async () => {
      if (depth === 0 && plan.start === "during loading") {
        startFirst();
      }
      return [placed(depth + 1)];
    };
  }

  const destinations = new Map<object, string>();

  plan.all.forEach((dest) => {
    const declared =
      dest.name === "altRoot"
        ? altRoot.destinations[0]
        : dest.name === "altLeaf"
          ? altLeaf!.destinations[0]
          : main.destinations[dest.depth];

    destinations.set(declared, dest.name);
  });

  const location = controlledLocation(plan.url);
  const transfer = new TransferState();

  router.config = [placed(0)];
  transfer.set(seedKey, structuredClone(plan.seed));

  let root: EnvironmentInjector | undefined;
  const tracked = new Set<Activated>();
  const injectors = new Map<string, EnvironmentInjector>();
  const subscriptions = () => ({
    events: router.events.observers.length,
    records: Array.from(tracked, recordObservers),
  });

  const destroyErrors: string[] = [];
  const destroy = (injector: EnvironmentInjector): void => {
    try {
      injector.destroy();
    } catch (error) {
      destroyErrors.push(errorClass(error));
    }
  };
  const destroyed = new Set<string>();
  const destroyReader = (name: string): void => {
    if (!destroyed.has(name)) {
      destroyed.add(name);
      destroy(injectors.get(name)!);
    }
  };
  const listenerErrors: string[] = [];
  const onUnhandled = rxjsConfig.onUnhandledError;

  rxjsConfig.onUnhandledError = (error) => {
    listenerErrors.push(errorClass(error));
  };

  try {
    let app: Application;
    const readers = new Map<string, Signal<unknown>>();
    const create = (name: string): void => {
      const injector = createEnvironmentInjector([], app.injector);

      injectors.set(name, injector);
      readers.set(
        name,
        runInInjectionContext(injector, () => injectGeneratedActiveRoute()),
      );
    };

    try {
      app = application("browser", router, location, transfer, plan.provider);
      root = app.injector;
      if (plan.start === "before initialization") {
        startFirst();
      }
      await app.start();
      create("A");
      if (plan.quiet !== "create at recognition") {
        create("Q");
      }
    } catch (error) {
      observe("readers", `threw ${errorClass(error)} while starting`);

      return;
    }

    observe("readers", [...readers.keys()]);

    const labels = new Map<object, string>();
    const counters = new Map<string, number>();

    const label = (handle: object, reader: string): string => {
      let name = labels.get(handle);

      if (name === undefined) {
        const count = (counters.get(reader) ?? 0) + 1;

        counters.set(reader, count);
        name = labelOf(reader, count);
        labels.set(handle, name);
      }

      return name;
    };

    const handleView = (handle: Record<string, unknown>, reader: string): unknown => {
      const read = <T>(name: string): T => (handle[name] as () => T)();
      const chain = handle.chain as readonly Record<string, unknown>[];

      const foreign = (name: string): string => {
        try {
          (handle[name] as (d: unknown) => boolean)({});

          return "returned";
        } catch (error) {
          return `${errorClass(error)}: ${(error as Error).message}`;
        }
      };

      return {
        label: label(handle, reader),
        foreign: [foreign("is"), foreign("contains")],
        chain: chain.map((other) => label(other, readerOf(other) ?? reader)),
        frozen: Object.isFrozen(chain),
        params: { ...read<object>("params") },
        search: { ...read<object>("search") },
        data: { ...read<object>("data") },
        title: read<string | undefined>("title"),
        localeUrls: read<readonly { locale: string; url: string }[]>("localeUrls").map(
          ({ locale, url }) => ({ locale, url }),
        ),
        is: plan.all.map((dest) => (handle.is as (d: unknown) => boolean)(declaredOf(dest.name))),
        contains: plan.all.map((dest) =>
          (handle.contains as (d: unknown) => boolean)(declaredOf(dest.name)),
        ),
        member: Object.hasOwn(handle, "member") ? (handle.member as number) : null,
      };
    };

    // Which reader made a handle: the one whose view first showed it.
    const made = new Map<object, string>();
    const readerOf = (handle: object): string | undefined => made.get(handle);
    const declaredOf = (name: string): object =>
      [...destinations].find(([, dest]) => dest === name)![0];

    const view = (reader: string): unknown => {
      try {
        const selected = readers.get(reader)!() as Record<string, unknown> | undefined;

        if (selected === undefined) {
          return { leaf: null, chain: [] };
        }

        const chain = selected.chain as readonly Record<string, unknown>[];

        for (const handle of chain) {
          if (!made.has(handle)) {
            made.set(handle, reader);
          }
        }

        // Labels go top-level first, the leaf's last.
        const views = chain.map((handle) => handleView(handle, reader));

        return { leaf: label(selected, reader), chain: views };
      } catch (error) {
        return `threw ${errorClass(error)}`;
      }
    };

    // The last record of each declaration at each depth, which a reuse strategy may hand back.
    const latest = new Map<string, Activated>();
    let nextNavigation = 1;
    let firstCommit = true;

    const seedView = (): unknown => {
      const state = app.injector.get(SEED, null)?.state();

      if (state === undefined) {
        return { kind: "no provider" };
      }

      return state.kind === "handedOver"
        ? { kind: state.kind, navigation: state.navigation }
        : { kind: state.kind };
    };
    observe("start reader A", view("A"));

    if (plan.quiet === "start") {
      observe("start reader Q", view("Q"));
    }

    if (plan.start !== "after publication") {
      observe("initial seed", seedView());
      observe("initial subscriptions", subscriptions());
    }

    let redirectPending = false;
    let firstRecognition = true;
    for (const [index, step] of plan.steps.entries()) {
      const alreadyStarted = index === firstNavigation && plan.start !== "after publication";
      const name = `step ${index + 1}`;
      const recognized = () => {
        observe(`${name} recognition seed`, seedView());
        observe(`${name} recognition subscriptions`, subscriptions());
        if (!destroyed.has("A")) {
          observe(`${name} recognition reader A`, view("A"));
        }
        if (firstRecognition && plan.quiet === "create at recognition") {
          create("Q");
          observe(`${name} new reader subscriptions`, subscriptions());
        }
        const readsHere = plan.quiet === "recognition" || plan.quiet === "create at recognition";
        if (readsHere && firstRecognition && !destroyed.has("Q")) {
          observe(`${name} recognition reader Q`, view("Q"));
        }
        firstRecognition = false;
      };
      const afterRedirect = redirectPending;
      if (step.kind !== "destroy") {
        redirectPending = step.kind === "outcome" && step.event === "redirect";
      }

      if (step.kind === "outcome") {
        const id = nextNavigation;

        nextNavigation += 1;
        if (!alreadyStarted && step.event !== "skip") {
          startNavigation(router, id, step.request.initialUrl, afterRedirect);
        }
        if (step.event === "skip" && !firstCommit) {
          skipCommittedUrl(router, id, afterRedirect);
        } else {
          deliverOutcome(
            router,
            step.event,
            id,
            step.request,
            step.beforeRecognition,
            () =>
              guardTarget(step.request.targetUrl, plan.url, plan.levels, (depth) =>
                configs.get(`main${depth}`)!,
              ),
            recognized,
            afterRedirect,
          );
        }
      } else if (step.kind === "commit" || step.kind === "fail") {
        const id = nextNavigation;
        const target = step.target;
        const tag = `c${index + 1}`;

        nextNavigation += 1;
        if (!alreadyStarted) {
          startNavigation(router, id, step.initialUrl, afterRedirect);
        }

        const nodes: StateNode[] = [];
        const depthOf: number[] = [];
        if (step.shape === "native") {
          nodes.push({ config: { path: "native" }, segments: 1, data: {}, title: undefined });
        }

        target.dests.forEach((dest, depth) => {
          if (dest.wrapper !== "none") {
            nodes.push({
              config: { path: dest.wrapper === "segment" ? `w${depth}` : "" },
              segments: dest.wrapper === "segment" ? 1 : 0,
              data: { wrapper: depth },
              title: undefined,
            });
          }

          const data: Record<PropertyKey, unknown> = { native: tag };

          for (const key of dest.keys) {
            data[key] = `${tag} ${dest.name} ${key}`;
          }

          const config = configs.get(dest.name)!;
          const reuse = target.keep[depth] ? latest.get(`${depth} ${dest.name}`) : undefined;

          depthOf.push(nodes.length);
          nodes.push({
            config,
            segments: dest.pathless ? 0 : 2,
            data,
            title: dest.title === "none" ? "inherited title" : `${tag} ${dest.name} title`,
            reuse,
          });
        });

        const reused = new Set(
          nodes.map((node) => node.reuse).filter((node) => node !== undefined),
        );
        const previous = router.routerState;
        const records = installState(
          router,
          target.url,
          nodes,
          plan.side
            ? { config: configs.get("altRoot")!, segments: 0, data: {}, title: undefined }
            : undefined,
          (snapshot) => {
            recognizeNavigation(router, step.initialUrl, snapshot);
            recognized();
          },
        );

        const generated = depthOf.map((at) => records[at + 1]);
        generated.forEach((record) => tracked.add(record));

        if (step.leave !== undefined) {
          destroyReader(step.leave);
          observe(`${name} activation subscriptions`, subscriptions());
        }

        if (step.notify) {
          for (const record of reused) {
            record.params.next(record.snapshot.params);
          }
        }

        if (step.activationRead) {
          observe(`${name} activation reader A`, view("A"));
        }

        if (step.kind === "commit" && plan.quiet === "activation" && firstCommit) {
          observe(`${name} activation reader Q`, view("Q"));
        }

        const fresh = freshName(index);

        if (step.fresh) {
          create(fresh);
          observe(`${name} activation reader ${fresh}`, view(fresh));
        }

        if (step.kind === "fail") {
          // Angular's default canceledNavigationResolution ("replace") restores the state it
          // replaced before it emits NavigationError, and records no success.
          const attempted = router.routerState.snapshot;
          router.routerState = previous;
          router.events.next(navigationEvent("error", id, target.url, attempted));
          router.currentNavigation.set(null);
        } else {
          generated.forEach((record, depth) => {
            latest.set(`${depth} ${target.dests[depth].name}`, record);
          });
          router.lastSuccessfulNavigation.set(router.currentNavigation());

          if (step.early) {
            // An earlier end listener navigates again. The skip owns current until it
            // returns, while the outer navigation remains the last successful one.
            skipCommittedUrl(router, nextNavigation);
            observe(`${name} early skip seed`, seedView());
            observe(`${name} early skip subscriptions`, subscriptions());
            nextNavigation += 1;
          }

          endNavigation(router, id, step.initialUrl, target.url);
          firstCommit = false;
        }

        if (step.fresh) {
          observe(`${name} reader ${fresh}`, view(fresh));
        }
      } else if (step.kind === "destroy") {
        destroyReader(step.reader);
      }

      observe(`${name} reader A`, view("A"));
      observe(`${name} seed`, seedView());
      observe(`${name} subscriptions`, subscriptions());
    }

    for (const reader of [...readers.keys()].slice(2)) {
      observe(`end reader ${reader}`, view(reader));
    }

    observe("end reader Q", view("Q"));
    observe("end reader A", view("A"));
    observe(
      "retained",
      [...labels.keys()].map((handle) =>
        handleView(handle as Record<string, unknown>, readerOf(handle) ?? "A"),
      ),
    );
    observe(
      "extension injectors",
      extensionLog.injectors.map(
        (injector) =>
          [...injectors].find(([, owner]) => owner === injector)?.[0] ?? "another injector",
      ),
    );
  } finally {
    try {
      for (const reader of injectors.keys()) {
        destroyReader(reader);
      }
      if (root) {
        destroy(root);
      }

      // A microtask that unsubscribes later must not mask a leak at destruction.
      observe("after destroy", subscriptions());
    } finally {
      try {
        // Drain RxJS reports from this history even if cleanup or its observation failed.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      } finally {
        rxjsConfig.onUnhandledError = onUnhandled;
      }
    }
    observe("destroy errors", destroyErrors);
    observe("listener errors", listenerErrors);
  }
}

// ---------------------------------------------------------------------------------------------
// The check.

function check(_plan: Plan, trace: ReadonlyArray<Observation>, expected: Expected) {
  for (const [checkpoint, value] of expected.observations) {
    const actual = trace.find((observation) => observation.checkpoint === checkpoint);
    const violation = differs(checkpoint, law, actual?.value, value);

    if (violation) {
      return violation;
    }
  }

  return (
    differs(
      "listener errors",
      law,
      trace.find((observation) => observation.checkpoint === "listener errors")?.value,
      [],
      "a router-event listener threw",
    ) ?? pass
  );
}

// ---------------------------------------------------------------------------------------------
// Constructed histories.

const level = (overrides: Partial<LevelDraw> = {}): LevelDraw => ({
  wrapper: "none",
  pathless: false,
  raw: "7",
  data: [],
  title: "none",
  ...overrides,
});
const outcome = (event: OutcomeEvent, early = false): OutcomeDraw => ({
  path: "direct",
  failure: "Error",
  kind: "outcome",
  event,
  early,
});
const commit = (overrides: Partial<CommitDraw> = {}): CommitDraw => ({
  kind: "commit",
  rewrite: false,
  shape: "same",
  keep: [true, true, true],
  raws: ["7", "v8", "ab"],
  query: [["s1", "v1"]],
  notify: false,
  early: false,
  activationRead: false,
  fresh: false,
  leave: undefined,
  ...overrides,
});
const fail = (overrides: Partial<FailDraw> = {}): FailDraw => ({
  kind: "fail",
  shape: "same",
  keep: [true, true, true],
  raws: ["ab", "7", "v8"],
  query: [["s1", "v1"]],
  notify: false,
  activationRead: false,
  fresh: false,
  leave: undefined,
  ...overrides,
});
// Keep the event sequence and declaration identities while varying the values a reader can retain.
const base =
  (steps: StepDraw[], overrides: Partial<History> = {}): ((h: History) => History) =>
  (h) => ({
    ...h,
    levels: [
      level({ wrapper: "segment", data: ["a", "shared"], title: "static", raw: h.levels[0].raw }),
      level({ data: ["shared"], raw: "v8" }),
    ],
    extended: true,
    quiet: "start",
    side: true,
    start: "after publication",
    provider: true,
    production: false,
    steps,
    ...overrides,
  });

oracleProperty({
  id: "hydration handover",
  law: {
    statement:
      "For every sequence of navigation outcomes, commits and reads after a seed is published, the seed is kept through redirects and supersession, handed to the first successful commit (even when another navigation's skip arrives before its NavigationEnd) or retired at any other terminal outcome; each reader shows the seeded chain until the first success and then the committed chain, adopting at the handover commit only the seeded handles of the matching declaration prefix under kept parents, and only if it read the seed; it reuses each live handle while its record and parent handle stay; handles show their record's values, departed ones keep their last values; and every subscription ends when its handle departs, its reader's injector is destroyed or the seed is settled.",
    authority:
      'SPEC §7 "Hydrated pages" (outcome table, seeded handles) and "Active route values"; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-17: rule C of the hydration design.',
    limits:
      "A controlled router delivers Angular's real event classes and success signals in a fixed order: the provider's listener first, then the readers' in creation order, then the handles'. A starts at publication. Q joins then or at the first recognition, before any activation. Each activation can create one more reader. Histories can omit the provider; the seed published through the real provider. A navigation can cross publication only with a provider and a first navigation step other than a skip. Skips have no start and use the URL handling strategy before success and the same URL after success. Readers may leave before that step. During each successful or failed activation, at most one reader can leave before notifications: A, Q or the most recent reader created in an earlier activation. The driver has already assigned all target snapshots when the reader leaves. Angular destroys outgoing pages before advancing route snapshots. Only live readers count toward activation reads. A single level has no load. Reads happen between events and during an activation; a reader isn't read from inside a listener. A failed activation advances every reused route before it throws, then Angular's default replace resolution restores the previous state; partial activation and computed resolution aren't drawn, and a kept route then shows the snapshot it was advanced to. Link, navigate and retained-key owners are other oracles' and the SSR suite's, as are Angular's own event scheduling, reuse strategies and hydration.",
  },
  owns: [
    "_generated/src/hydration.ts#SeedControl.settle",
    "_generated/src/hydration.ts#SeedControl.observe",
    "_generated/src/hydration.ts#SeedControl.#outcome",
    "_generated/src/active.ts#injectGeneratedActiveRoute",
    "_generated/src/active.ts#currentValues",
  ],
  resolve,
  histories: {
    arbitrary: historyDraw,
    runs: 60,
    fixedSeeds: [1],
    states: [
      ...requestCases.map(({ name }) => `${name} while seeded`),
      ...recognitionCases().map(({ name }) => `${name} while seeded`),
      "production commit pending through publication",
      "production skip before the first end",
      "production skip after success",
      "production reject while seeded",
      "production noData while seeded",
      "production skip while seeded",
      "started before initialization",
      "started during loading",
      "a reader destroyed while the initial navigation is pending",
      "pending through publication until commit",
      "pending through publication until fail",
      "pending through publication until reject",
      "pending through publication until canLoad",
      "pending through publication until error",
      "pending through publication until redirect",
      "pending through publication until supersede",
      "pending through publication until abort",
      "pending through publication until noData",
      "handed over at the first commit",
      "handed over by a skip before the success's end",
      "kept through a redirect",
      "read the published chain at recognition",
      "quiet reader first read at recognition after injection",
      "quiet reader first read at recognition of a pending request",
      "quiet reader created at recognition while seeded",
      "unread reader crossed an early redirect",
      "unread reader crossed an early supersession",
      ...terminalOutcomes.map((event) => `retired by ${event} after a redirect`),
      ...terminalOutcomes.map((event) => `retired by ${event} after a redirect to another URL`),
      "kept through a supersession",
      ...["reject", "noData", "abort", "skip", "error", "canLoad"].map(
        (event) => `retired by ${event}`,
      ),
      "a later success after retirement",
      "adopted the whole chain",
      "quiet reader adopted the whole chain",
      "adopted a prefix",
      "adopted nothing at a handover",
      "a seeded handle departed",
      "a live handle departed",
      "committed native",
      "native at the first commit",
      "native after a generated commit",
      "generated after native",
      "a kept record advanced",
      "a record reused under a new parent",
      "notified during activation",
      "read during activation",
      "quiet reader first read during activation",
      "quiet reader never read before a commit",
      "a reader destroyed while seeded",
      "a reader destroyed during activation",
      "a reader released live records during activation",
      "a reader destroyed after the seed settled",
      "committed altLeaf",
      "committed altRoot",
      "committed shorter",
      "a named outlet beside the chain",
      "extended handles",
      "without the provider",
      "a departed record reattached",
      "read during a failed activation",
      "a fresh reader read nothing during activation",
      "a fresh reader read the seed during activation",
      "a fresh reader read an activating chain",
      "an activating chain looked committed",
      "the first navigation failed its activation",
      "a failed activation restored the committed chain",
      "a failed activation left the live tree mismatched",
      "a reader read nothing from a mismatched live tree",
      "a fresh reader read nothing after a failure",
      "a fresh reader read a chain after a failure",
      "a commit after a mismatched failure",
      "a retry committed after a failed activation",
    ],
    measured: ["retired by noData", "retired by abort"],
    constructed: [
      ...recognitionCases().map(({ event, early, name }) => ({
        name: `${name} with a published production seed`,
        enters: [`${name} while seeded`, `pending through publication until ${event}`],
        build: base([outcome(event, early), commit()], {
          production: true,
          start: "during loading",
        }),
      })),
      ...(["reject", "noData", "skip"] as const).map((event) => ({
        name: `${event} with a published production seed`,
        enters: [`production ${event} while seeded`],
        build: base([outcome(event), commit()], {
          production: true,
          start: "before initialization",
        }),
      })),
      {
        name: "production readers through a pending commit and both same-URL skips",
        enters: [
          "production commit pending through publication",
          "production skip before the first end",
          "production skip after success",
        ],
        build: base(
          [
            commit({ early: true, activationRead: true }),
            outcome("skip"),
            commit({ shape: "altRoot" }),
          ],
          { production: true, start: "during loading" },
        ),
      },
      ...(["before initialization", "during loading"] as const).flatMap((start) => [
        {
          name: `a navigation started ${start} commits after publication`,
          enters: [
            `started ${start}`,
            "pending through publication until commit",
            "handed over at the first commit",
          ],
          build: base([commit()], { start }),
        },
        {
          name: `a navigation started ${start} fails activation after publication`,
          enters: [
            `started ${start}`,
            "pending through publication until fail",
            "the first navigation failed its activation",
          ],
          build: base([fail()], { start }),
        },
        ...(
          ["reject", "error", "redirect", "supersede", "abort", "noData", "canLoad"] as const
        ).map((event) => ({
          name: `a navigation started ${start} reaches ${event} after publication`,
          enters: [`started ${start}`, `pending through publication until ${event}`],
          build: base([outcome(event), commit()], { start }),
        })),
      ]),
      {
        name: "a redirect, then a commit that keeps the chain",
        enters: [
          "kept through a redirect",
          "handed over at the first commit",
          "adopted the whole chain",
          "quiet reader adopted the whole chain",
          "a named outlet beside the chain",
          "extended handles",
        ],
        build: base([outcome("redirect"), commit()]),
      },
      {
        name: "a supersession, then a commit to a sibling leaf",
        enters: [
          "kept through a supersession",
          "adopted a prefix",
          "a seeded handle departed",
          "committed altLeaf",
        ],
        build: base([outcome("supersede"), commit({ shape: "altLeaf" })]),
      },
      {
        name: "a native page at the first success, then a generated page",
        enters: ["committed native", "native at the first commit", "generated after native"],
        build: base([commit({ shape: "native" }), commit()], { side: false }),
      },
      {
        name: "leave a generated chain for a native page and return",
        enters: [
          "native after a generated commit",
          "a live handle departed",
          "generated after native",
        ],
        build: base([commit(), commit({ shape: "native" }), commit()], { side: false }),
      },
      {
        name: "a commit to another root",
        enters: ["adopted nothing at a handover", "committed altRoot"],
        build: base([commit({ shape: "altRoot" })]),
      },
      {
        name: "a commit, the parent page, then back",
        enters: ["committed shorter", "a live handle departed"],
        build: base([
          commit(),
          commit({ shape: "shorter" }),
          commit({ keep: [true, false, false] }),
        ]),
      },
      {
        name: "a departed record reattached",
        enters: ["a departed record reattached", "a live handle departed"],
        build: base([commit(), commit({ shape: "shorter" }), commit()]),
      },
      {
        name: "without the provider",
        enters: ["without the provider"],
        build: base([outcome("reject"), commit(), commit({ shape: "altRoot" })], {
          provider: false,
        }),
      },
      {
        name: "a skip before the success's end",
        enters: ["handed over by a skip before the success's end"],
        build: base([commit({ early: true })]),
      },
      ...(["reject", "noData", "abort", "skip", "error", "canLoad"] as const).map((event) => ({
        name: `retired by ${event}, then a commit`,
        enters: [`retired by ${event}`, "a later success after retirement"],
        build: base([outcome(event), commit()]),
      })),
      {
        name: "a reused child under a new parent, notified during activation",
        enters: [
          "a record reused under a new parent",
          "a kept record advanced",
          "notified during activation",
          "read during activation",
        ],
        build: base([
          commit(),
          commit({
            keep: [false, true, true],
            raws: ["ab", "7", "7"],
            notify: true,
            activationRead: true,
          }),
        ]),
      },
      {
        name: "the quiet reader first read during activation",
        enters: ["quiet reader first read during activation"],
        build: base([commit()], { quiet: "activation" }),
      },
      {
        name: "the quiet reader never read",
        enters: ["quiet reader never read before a commit"],
        build: base([commit({ shape: "altLeaf" }), commit()], { quiet: "never" }),
      },
      {
        name: "a failed activation restores the committed chain",
        enters: [
          "a failed activation restored the committed chain",
          "read during a failed activation",
          "a fresh reader read nothing during activation",
          "a fresh reader read a chain after a failure",
        ],
        build: base([
          commit(),
          fail({ keep: [false, false, false], activationRead: true, fresh: true }),
        ]),
      },
      {
        name: "a failed activation advances the kept routes, then a retry",
        enters: [
          "a failed activation left the live tree mismatched",
          "notified during activation",
          "a fresh reader read nothing after a failure",
          "a reader read nothing from a mismatched live tree",
          "a commit after a mismatched failure",
          "a retry committed after a failed activation",
        ],
        build: base([
          commit(),
          fail({ notify: true, activationRead: true, fresh: true }),
          commit(),
        ]),
      },
      {
        name: "a failed navigation to the committed URL",
        enters: [
          "an activating chain looked committed",
          "a fresh reader read an activating chain",
          "a fresh reader read a chain after a failure",
        ],
        build: base([
          commit(),
          fail({ raws: ["7", "v8", "ab"], keep: [false, false, false], fresh: true }),
        ]),
      },
      {
        name: "the first navigation fails its activation, then a retry",
        enters: [
          "the first navigation failed its activation",
          "retired by error",
          "a fresh reader read the seed during activation",
          "a later success after retirement",
          "a retry committed after a failed activation",
        ],
        build: base([fail({ activationRead: true, fresh: true }), commit()]),
      },
      {
        name: "a reader leaves before the initial navigation commits",
        enters: [
          "started before initialization",
          "a reader destroyed while the initial navigation is pending",
          "pending through publication until commit",
          "handed over at the first commit",
        ],
        build: base([{ kind: "destroy", reader: "A" }, commit()], {
          start: "before initialization",
        }),
      },
      {
        name: "the quiet reader leaves before the navigation started during loading is rejected",
        enters: [
          "started during loading",
          "a reader destroyed while the initial navigation is pending",
          "pending through publication until reject",
          "retired by reject",
        ],
        build: base([{ kind: "destroy", reader: "Q" }, outcome("reject"), commit()], {
          start: "during loading",
          quiet: "never",
        }),
      },
      {
        name: "the quiet reader leaves during the initial activation",
        enters: [
          "a reader destroyed during activation",
          "pending through publication until commit",
        ],
        build: base([commit({ leave: "Q" })], { start: "during loading", quiet: "never" }),
      },
      {
        name: "a routed reader leaves as a different page activates",
        enters: ["a reader released live records during activation"],
        build: base([commit({ fresh: true }), commit({ shape: "altRoot", leave: "latest" })], {
          start: "before initialization",
        }),
      },
      {
        name: "a reader leaves before reused records emit during a failed activation",
        enters: ["a reader released live records during activation", "notified during activation"],
        build: base([commit(), fail({ leave: "A", notify: true }), commit()]),
      },
      {
        name: "readers destroyed before and after the commit",
        enters: ["a reader destroyed while seeded", "a reader destroyed after the seed settled"],
        build: base([
          { kind: "destroy", reader: "Q" },
          commit(),
          { kind: "destroy", reader: "A" },
          commit({ shape: "altRoot" }),
        ]),
      },
      ...requestCases.flatMap(({ name, event, path, failure, early }) =>
        [false, true].map((production) => ({
          name: `${name} with a published ${production ? "production" : "development"} seed`,
          enters: [`${name} while seeded`],
          build: base(
            [
              event === "success"
                ? commit({ shape: "native", rewrite: true })
                : { kind: "outcome", event, path, failure, early },
              commit(),
            ],
            { production },
          ),
        })),
      ),
      ...terminalOutcomes.map((event) => ({
        name: `a redirect followed by ${event}`,
        enters: ["read the published chain at recognition", `retired by ${event} after a redirect`],
        build: base([outcome("redirect"), outcome(event)], { production: true }),
      })),
      {
        name: "a quiet reader leaves between redirect and refusal",
        enters: ["retired by reject after a redirect", "a reader destroyed while seeded"],
        build: base(
          [outcome("redirect", true), { kind: "destroy", reader: "Q" }, outcome("reject")],
          { quiet: "never" },
        ),
      },
      {
        name: "an idle reader first reads while the guard waits",
        enters: ["quiet reader first read at recognition after injection", "retired by reject"],
        build: base([outcome("reject")], { quiet: "recognition" }),
      },
      {
        name: "a reader injected during navigation first reads while the guard waits",
        enters: [
          "quiet reader first read at recognition of a pending request",
          "retired by reject",
        ],
        build: base([outcome("reject")], {
          quiet: "recognition",
          start: "during loading",
          production: true,
        }),
      },
      ...terminalOutcomes.map((event) => ({
        name: `a redirect to another URL followed by ${event}`,
        enters: [`retired by ${event} after a redirect to another URL`],
        build: base([outcome("redirect"), { ...outcome(event), path: "elsewhere" }], {
          production: true,
        }),
      })),
      {
        name: "a reader created while the guard waits loses the seed on denial",
        enters: ["quiet reader created at recognition while seeded", "retired by reject"],
        build: base([{ ...outcome("reject"), path: "elsewhere" }], {
          quiet: "create at recognition",
        }),
      },
      {
        name: "a reader created while the guard waits keeps the chain through a redirect",
        enters: [
          "quiet reader created at recognition while seeded",
          "kept through a redirect",
          "quiet reader adopted the whole chain",
        ],
        build: base([outcome("redirect"), commit()], {
          quiet: "create at recognition",
          start: "during loading",
          production: true,
        }),
      },
      ...(["redirect", "supersede"] as const).map((event) => ({
        name: `first read on the request following an early ${event}`,
        enters: [
          `unread reader crossed an early ${event === "redirect" ? "redirect" : "supersession"}`,
          "retired by reject",
        ],
        build: base([outcome(event, true), { ...outcome("reject"), path: "elsewhere" }], {
          quiet: "recognition",
          start: "during loading",
        }),
      })),
    ],
  },
  model,
  reached,
  driver,
  check,
  calibrations: [
    {
      name: "the reader created at recognition still shows the seed after denial",
      law,
      history: { constructed: "a reader created while the guard waits loses the seed on denial" },
      corrupt: (trace) => {
        const held = trace.find((o) => o.checkpoint === "step 1 recognition reader Q")!;
        return trace.map((o) =>
          o.checkpoint === "end reader Q" ? { ...o, value: held.value } : o,
        );
      },
    },
    {
      name: "the first read waits for the guard to finish",
      law,
      history: { constructed: "an idle reader first reads while the guard waits" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "step 1 recognition reader Q"
            ? { ...o, value: { leaf: null, chain: [] } }
            : o,
        ),
    },
    {
      name: "reader A goes blank before the redirected request settles",
      law,
      history: { constructed: "a redirect followed by reject" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "step 2 recognition reader A"
            ? { ...o, value: { leaf: null, chain: [] } }
            : o,
        ),
    },
    {
      name: "recognition hands over before the redirected commit",
      law,
      history: { constructed: "a redirect, then a commit that keeps the chain" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "step 2 recognition seed"
            ? { ...o, value: { kind: "handedOver", navigation: 2 } }
            : o,
        ),
    },
    {
      name: "a rejection leaves the pending seed published",
      law,
      history: {
        constructed: "a navigation started before initialization reaches reject after publication",
      },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint === "step 1 seed") {
            return { ...o, value: { kind: "published" } };
          }

          return o;
        }),
    },
    {
      name: "a redirect retires the seed",
      law,
      history: { constructed: "a redirect, then a commit that keeps the chain" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "step 1 reader A" ? { ...o, value: { leaf: null, chain: [] } } : o,
        ),
    },
    {
      name: "a sibling leaf adopts the seeded leaf",
      law,
      history: { constructed: "a supersession, then a commit to a sibling leaf" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "step 2 reader A"
            ? { ...o, value: { ...(o.value as object), leaf: "A2" } }
            : o,
        ),
    },
    {
      name: "a departed handle follows its record",
      law,
      history: { constructed: "a commit, the parent page, then back" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "retained"
            ? {
                ...o,
                value: (o.value as { params: object }[]).map((view) => ({
                  ...view,
                  params: { p0: "p0:moved" },
                })),
              }
            : o,
        ),
    },
    {
      name: "a subscription outlives its reader",
      law,
      history: { constructed: "readers destroyed before and after the commit" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "after destroy" ? { ...o, value: { events: 1, records: [0] } } : o,
        ),
    },
    {
      name: "a fresh reader stays empty after the failure restores the chain",
      law,
      history: { constructed: "a failed activation restores the committed chain" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "step 2 reader R2" ? { ...o, value: { leaf: null, chain: [] } } : o,
        ),
    },
    {
      name: "a failed activation records a success for the seed",
      law,
      history: { constructed: "the first navigation fails its activation, then a retry" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "step 1 seed"
            ? { ...o, value: { kind: "handedOver", navigation: 1 } }
            : o,
        ),
    },
    {
      name: "a listener throws after handing over on the early skip",
      law,
      history: { constructed: "a skip before the success's end" },
      corrupt: (trace) =>
        trace.map((o) => (o.checkpoint === "listener errors" ? { ...o, value: ["Error"] } : o)),
    },
    {
      name: "the seed waits for the end after a skip already handed it over",
      law,
      history: { constructed: "a skip before the success's end" },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint === "step 1 early skip seed") {
            return { ...o, value: { kind: "published" } };
          }

          return o;
        }),
    },
    {
      name: "the provider keeps listening after the skip hands over the seed",
      law,
      history: { constructed: "a skip before the success's end" },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint === "step 1 early skip subscriptions") {
            const counts = o.value as { events: number; records: number[] };

            return { ...o, value: { ...counts, events: counts.events + 1 } };
          }

          return o;
        }),
    },
    {
      name: "the seed stays published after its success",
      law,
      history: { constructed: "a skip before the success's end" },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint === "step 1 seed") {
            return { ...o, value: { kind: "published" } };
          }

          return o;
        }),
    },
  ],
});
