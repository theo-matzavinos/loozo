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
 * Three parts decide. The seed's outcome: a redirect or a superseding navigation keeps it, the
 * first success it sees hands it over to that success's navigation, even when another
 * navigation's skip arrives before the success's `NavigationEnd`, and any other terminal outcome
 * retires it for good. The reader: before any success, a published seed is what it reads;
 * afterwards it reads the committed chain, reconciling at each `NavigationEnd` whether read or
 * not, and keeps a handle while its record and the handle above it stay. The handles: live ones
 * follow their records, every router event and record emission bringing in the record's current
 * snapshot; departed and destroyed ones keep their last values and hold no subscription.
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
  controlledLocation,
  controlledRouter,
  declareChain,
  installState,
  navigationEvent,
  recordObservers,
  seedKey,
  type Activated,
  type Application,
  type ExtensionLog,
  type StateNode,
} from "./hydration-oracle-driver.js";
import {
  chainSegments,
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
const outcomeEvents = ["redirect", "supersede", "reject", "noData", "abort", "skip", "error"] as const;
type OutcomeEvent = (typeof outcomeEvents)[number];
const shapes = ["same", "altLeaf", "altRoot", "shorter"] as const;
type Shape = (typeof shapes)[number];
const stepDraw = fc.oneof(
  fc.record({ kind: fc.constant("outcome" as const), event: fc.constantFrom(...outcomeEvents) }),
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant("commit" as const),
      shape: fc.constantFrom(...shapes),
      // Per generated depth: reuse the previous state's ActivatedRoute when it has the same record.
      keep: fc.tuple(fc.boolean(), fc.boolean(), fc.boolean()),
      raws: fc.tuple(rawDraw, rawDraw, rawDraw),
      query: queryDraw,
      // Angular emits a reused record's observables while it activates the navigation.
      notify: fc.boolean(),
      // Another navigation's skip reaches listeners after the success is recorded, before its end.
      early: fc.boolean(),
      activationRead: fc.boolean(),
    }),
  },
  fc.record({ kind: fc.constant("destroy" as const), reader: fc.constantFrom("A" as const, "Q" as const) }),
);
const historyDraw = fc.record({
  levels: fc.array(levelDraw, { minLength: 1, maxLength: 3 }),
  extended: fc.boolean(),
  query: queryDraw,
  quiet: fc.constantFrom("start" as const, "never" as const, "activation" as const),
  side: fc.boolean(),
  // Mostly with provideActiveRouteHydration(); without it there is no seed at all.
  provider: fc.oneof({ weight: 5, arbitrary: fc.constant(true) }, fc.constant(false)),
  steps: fc.array(stepDraw, { minLength: 1, maxLength: 5 }),
});
type History = typeof historyDraw extends fc.Arbitrary<infer H> ? H : never;
type LevelDraw = History["levels"][number];
type StepDraw = History["steps"][number];
type CommitDraw = Extract<StepDraw, { kind: "commit" }>;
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
  | { readonly kind: "outcome"; readonly event: OutcomeEvent }
  | {
      readonly kind: "commit";
      readonly shape: Shape;
      readonly target: Target;
      readonly notify: boolean;
      readonly early: boolean;
      readonly activationRead: boolean;
    }
  | { readonly kind: "destroy"; readonly reader: ReaderName };

interface Plan {
  readonly levels: readonly LevelDraw[];
  readonly extended: boolean;
  readonly query: readonly QueryEntry[];
  readonly quiet: "start" | "never" | "activation";
  readonly side: boolean;
  readonly provider: boolean;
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
const plainLevel = (raw: string): Level => ({ wrapper: "none", pathless: false, raw, matrix: false });

/** What `is` and `contains` throw for anything but a genuine destination (SPEC §6 "Active route"). */
const genuineOnly = "TypeError: Expected a genuine destination";

/** A record's resolver result and resolved title under a snapshot tag ("server", "c1", …). */
const dataValue = (tag: string, dest: DestInfo, key: string): string => `${tag} ${dest.name} ${key}`;
const titleValue = (tag: string, dest: DestInfo): string => `${tag} ${dest.name} title`;

/** The URL a live state of `dests` spells with `levels`' raw texts, wrappers included. */
function stateUrl(dests: readonly DestInfo[], levels: readonly Level[], query: readonly QueryEntry[]): string {
  const segments = levels.flatMap((level, index) => [
    ...(dests[index].wrapper === "segment" ? [`w${index}`] : []),
    ...(level.pathless ? [] : [`l${index}`, level.raw]),
  ]);

  return spellUrl(segments, query, undefined);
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

  const steps: Step[] = history.steps.map((step: StepDraw): Step => {
    if (step.kind !== "commit") {
      return step;
    }

    let shape: Shape = step.shape;

    if (count < 2 && (shape === "altLeaf" || shape === "shorter")) {
      shape = shape === "altLeaf" ? "altRoot" : "same";
    }

    const dests =
      shape === "same"
        ? main
        : shape === "shorter"
          ? main.slice(0, count - 1)
          : shape === "altLeaf"
            ? [...main.slice(0, count - 1), altLeaf!]
            : [altRoot];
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
      kind: "commit",
      shape,
      target,
      notify: step.notify,
      early: step.early,
      activationRead: step.activationRead,
    };
  });
  const levels = history.levels.map(asLevel);
  const url = spellUrl(chainSegments(levels, 0), history.query, undefined);
  const spans = ranges(levels);
  const seed: Seed = {
    url,
    routes: main.map((dest, depth) => ({
      id: levelId(depth),
      ...spans[depth],
      ...(dest.keys.length > 0
        ? { data: Object.fromEntries(dest.keys.map((key) => [key, dataValue("server", dest, key)])) }
        : {}),
      ...(dest.title !== "none" ? { title: titleValue("server", dest) } : {}),
    })),
  };

  return {
    levels: history.levels,
    extended: history.extended,
    query: history.query,
    quiet: history.quiet,
    side: history.side,
    provider: history.provider,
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
  const levels = snap.owners.map(
    (owner): Level => ({ wrapper: "none", pathless: owner.dest.pathless, raw: owner.raw, matrix: false }),
  );
  const index = levels.length - 1;
  // A chain without search declarations reads none, and its locale URLs carry no query.
  const searchless = snap.owners.every((owner) => owner.dest.searchless);
  const query = searchless ? [] : snap.query;
  const results = snap.owners.map((owner) =>
    owner.dest.keys.map((key): readonly [string, string] => [key, dataValue(owner.tag, owner.dest, key)]),
  );
  const titles = snap.owners.map((owner) =>
    owner.dest.title === "none" ? undefined : titleValue(owner.tag, owner.dest),
  );

  return {
    params: expectedParams(levels, index),
    search: searchless ? {} : expectedSearch(levels, index, query),
    data: mergedData(results, index),
    title: nearestTitle(titles, snap.owners.map((owner) => owner.dest.title), index),
    localeUrls: expectedLocaleUrls(levels, index, query),
  };
}

/** A live record: one ActivatedRoute of a committed state. */
interface Rec {
  readonly id: number;
  readonly dest: DestInfo;
  snap: Snap;
}

interface HandleModel {
  readonly id: number;
  readonly reader: ReaderName;
  readonly dest: DestInfo;
  readonly chain: readonly number[];
  /** The snapshot it shows: the record's as of the last notification, or the seed's. */
  snap: Snap;
  readonly member: number | null;
}

interface EntryModel {
  readonly handle: HandleModel;
  readonly parent: EntryModel | undefined;
  /** The record it follows; none for a seeded entry not yet adopted. */
  rec: Rec | undefined;
}

interface ReaderModel {
  readonly name: ReaderName;
  alive: boolean;
  /** The reactive dependencies of its last computation, or undefined before the first. */
  deps: { success: number | null; seed: number; navigation: number | null | "untracked" } | undefined;
  seeded: EntryModel[] | undefined;
  readonly entries: Map<number, EntryModel>;
  selected: EntryModel | undefined;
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

/**
 * Replays the plan against the rules: the seed's outcome table, the reader's selection and
 * reconciliation, the handles' notifications. Each record, handle and reader is a value here;
 * the driver's objects are compared through the labels and values they show.
 */
function model(plan: Plan): Expected {
  const observations: [string, unknown][] = [];
  const reached = new Set<string>();
  let seed: SeedModel = plan.provider ? { kind: "published" } : { kind: "none" };
  let seedVersion = 0;
  let success: { id: number; url: string; recs: Rec[] } | null = null;
  let pending: { id: number; url: string; recs: Rec[] } | null = null;
  let builds = 0;
  const injectors: ReaderName[] = [];
  let nextRec = 0;
  let nextHandle = 0;
  let nextNavigation = 1;
  let firstCommit = true;
  const handles = new Map<number, HandleModel>();
  const labels = new Map<number, string>();
  const counters: Record<ReaderName, number> = { A: 0, Q: 0 };
  // The committed generated records: Angular's initial state has none.
  let live: Rec[] = [];
  const latest = new Map<string, Rec>();
  const readers: Record<ReaderName, ReaderModel> = {
    A: { name: "A", alive: true, deps: undefined, seeded: undefined, entries: new Map(), selected: undefined },
    Q: { name: "Q", alive: true, deps: undefined, seeded: undefined, entries: new Map(), selected: undefined },
  };

  const seededSnap = (depth: number): Snap => ({
    owners: plan.main.slice(0, depth + 1).map((dest) => ({ dest, raw: plan.levels[dest.depth].raw, tag: "server" })),
    query: plan.query,
  });

  function newHandle(reader: ReaderName, dest: DestInfo, parent: EntryModel | undefined, snap: Snap): HandleModel {
    let member: number | null = null;

    if (plan.extended && dest.name === "main0") {
      builds += 1;
      member = builds;
      injectors.push(reader);
    }

    const id = nextHandle;
    const handle: HandleModel = { id, reader, dest, chain: [...(parent?.handle.chain ?? []), id], snap, member };

    nextHandle += 1;
    handles.set(id, handle);

    return handle;
  }

  // Only a published seed changes: no provider means no seed.
  function settle(next: SeedModel): void {
    if (seed.kind !== "published") {
      return;
    }

    seed = next;
    seedVersion += 1;
  }

  /** SPEC §7's outcome table, for the provider's listener, which subscribed first. */
  function seedHears(event: "start" | OutcomeEvent | "end"): void {
    if (seed.kind !== "published" || event === "start" || event === "redirect" || event === "supersede") {
      if (seed.kind === "published" && (event === "redirect" || event === "supersede")) {
        reached.add(`kept through a ${event === "redirect" ? "redirect" : "supersession"}`);
      }

      return;
    }

    if (success !== null) {
      settle({ kind: "handedOver", navigation: success.id });
      reached.add(event === "end" ? "handed over at the first commit" : "handed over by a skip before the success's end");

      return;
    }

    settle({ kind: "retired" });
    reached.add(`retired by ${event}`);
  }

  /** Every live handle takes its record's current snapshot, as its listener would. */
  function notify(only?: ReadonlySet<Rec>): void {
    for (const reader of [readers.A, readers.Q]) {
      if (!reader.alive) {
        continue;
      }

      for (const entry of reader.entries.values()) {
        if (entry.rec && (!only || only.has(entry.rec))) {
          entry.handle.snap = entry.rec.snap;
        }
      }
    }
  }

  // A released entry's handle keeps the snapshot it last showed.
  function release(reader: ReaderModel, key: number): void {
    reader.entries.delete(key);
    reached.add("a live handle departed");
  }

  // Reuses each entry whose record and parent entry stay; a new entry at depth k adopts seeded
  // entry k when its parent is the entry just kept and it is of the live record's declaration.
  function reconcile(reader: ReaderModel, recs: readonly Rec[], adoptable: readonly EntryModel[]): EntryModel | undefined {
    const kept = new Set<number>();
    let parent: EntryModel | undefined;

    recs.forEach((rec, depth) => {
      let entry = reader.entries.get(rec.id);

      if (entry && entry.parent !== parent) {
        release(reader, rec.id);
        reached.add("a record reused under a new parent");
        entry = undefined;
      }

      if (!entry) {
        const candidate = adoptable.at(depth);

        if (candidate && candidate.parent === parent && candidate.handle.dest === rec.dest) {
          candidate.rec = rec;
          candidate.handle.snap = rec.snap;
          entry = candidate;
        } else {
          entry = { handle: newHandle(reader.name, rec.dest, parent, rec.snap), parent, rec };
        }

        reader.entries.set(rec.id, entry);
      }

      kept.add(rec.id);
      parent = entry;
    });

    for (const key of [...reader.entries.keys()]) {
      if (!kept.has(key)) {
        release(reader, key);
      }
    }

    return parent;
  }

  /** The committed chain a reader reads, or undefined while a navigation is under way past it. */
  function committed(): readonly Rec[] | undefined {
    if (pending === null) {
      return live;
    }

    if (success === null) {
      return undefined;
    }

    return success.url === pending.url ? pending.recs : undefined;
  }

  function compute(reader: ReaderModel): void {
    if (!reader.alive) {
      return;
    }

    const deps = reader.deps;
    const unchanged =
      deps !== undefined &&
      deps.success === (success?.id ?? null) &&
      deps.seed === seedVersion &&
      (deps.navigation === "untracked" || deps.navigation === (pending?.id ?? null));

    if (unchanged) {
      return;
    }

    reader.deps = { success: success?.id ?? null, seed: seedVersion, navigation: "untracked" };

    if (success === null && seed.kind === "published") {
      if (!reader.seeded) {
        const created: EntryModel[] = [];

        plan.main.forEach((dest, depth) => {
          const parent = created.at(-1);

          created.push({ handle: newHandle(reader.name, dest, parent, seededSnap(depth)), parent, rec: undefined });
        });
        reader.seeded = created;
      }

      reader.selected = reader.seeded.at(-1);

      return;
    }

    const recs = committed();

    if (!recs) {
      reader.deps = { ...reader.deps, navigation: pending?.id ?? null };

      if (success === null) {
        reader.seeded = undefined;
      }

      reader.selected = undefined;

      return;
    }

    let adoptable: readonly EntryModel[] = [];
    const settled: SeedModel = seed;

    if (
      reader.seeded &&
      success !== null &&
      (settled.kind === "published" || (settled.kind === "handedOver" && settled.navigation === success.id))
    ) {
      adoptable = reader.seeded;
    }

    const seeded = reader.seeded;

    reader.seeded = undefined;
    reader.selected = reconcile(reader, recs, adoptable);

    if (seeded && adoptable.length > 0) {
      const adopted = seeded.filter((entry) => entry.rec !== undefined).length;

      reached.add(
        adopted === seeded.length
          ? `${reader.name === "A" ? "" : "quiet reader "}adopted the whole chain`
          : adopted === 0
            ? "adopted nothing at a handover"
            : "adopted a prefix",
      );
    }

    if (seeded && seeded.some((entry) => entry.rec === undefined)) {
      reached.add("a seeded handle departed");
    }
  }

  function label(handle: HandleModel): string {
    let name = labels.get(handle.id);

    if (name === undefined) {
      counters[handle.reader] += 1;
      name = `${handle.reader}${counters[handle.reader]}`;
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

  function read(reader: ReaderModel): ReaderView {
    compute(reader);

    const selected = reader.selected?.handle;

    if (!selected) {
      return { leaf: null, chain: [] };
    }

    // Labels go top-level first, as the driver meets the handles.
    const chain = selected.chain.map((id) => handleView(handles.get(id)!));

    return { leaf: label(selected), chain };
  }

  function subscriptions(): { events: number; records: number[] } {
    let events = seed.kind === "published" ? 1 : 0;

    for (const reader of [readers.A, readers.Q]) {
      if (reader.alive) {
        events += 1 + reader.entries.size;
      }
    }

    const records = live.map((rec) => {
      let count = 0;

      for (const reader of [readers.A, readers.Q]) {
        if (reader.alive && reader.entries.get(rec.id)?.rec === rec) {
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

  // The start: the seed is published, then both readers exist; A is read, Q maybe.
  observations.push(["readers", "created"]);
  observations.push(["start reader A", read(readers.A)]);

  if (plan.quiet === "start") {
    observations.push(["start reader Q", read(readers.Q)]);
  }

  plan.steps.forEach((step, index) => {
    const name = `step ${index + 1}`;

    if (step.kind === "outcome") {
      const id = nextNavigation;

      nextNavigation += 1;
      seedHears("start");
      notify();
      pending = { id, url: "", recs: [] };
      seedHears(step.event);
      notify();
      pending = null;

      if (seed.kind === "retired" && success === null) {
        // Nothing to adopt any more, whoever reads.
      }
    } else if (step.kind === "commit") {
      const id = nextNavigation;

      nextNavigation += 1;
      seedHears("start");
      notify();

      const tag = `c${index + 1}`;
      const recs: Rec[] = [];
      const reused = new Set<Rec>();
      const target = step.target;

      target.dests.forEach((dest, depth) => {
        const owners: Owner[] = target.dests
          .slice(0, depth + 1)
          .map((owner, at) => ({ dest: owner, raw: target.raws[at], tag }));
        const snap: Snap = { owners, query: target.query };
        // A reuse strategy may hand back the last record of this declaration at this depth,
        // whether or not the state that left holds it.
        const before = latest.get(`${depth} ${dest.name}`);
        let rec: Rec;

        if (target.keep[depth] && before) {
          before.snap = snap;
          rec = before;
          reused.add(before);
          reached.add(live.includes(before) ? "a kept record advanced" : "a departed record reattached");
        } else {
          rec = { id: nextRec, dest, snap };
          nextRec += 1;
        }

        recs.push(rec);
        latest.set(`${depth} ${dest.name}`, rec);
      });

      pending = { id, url: target.url, recs };

      if (step.notify && reused.size > 0) {
        notify(reused);
        reached.add("notified during activation");
      }

      if (step.activationRead) {
        observations.push([`${name} activation reader A`, read(readers.A)]);
        reached.add("read during activation");
      }

      if (plan.quiet === "activation" && firstCommit) {
        observations.push([`${name} activation reader Q`, read(readers.Q)]);
        reached.add("quiet reader first read during activation");
      }

      if (seed.kind === "retired" && success === null) {
        reached.add("a later success after retirement");
      }

      success = { id, url: target.url, recs };

      if (step.early) {
        nextNavigation += 1;
        seedHears("skip");
        notify();
      }

      live = recs;
      seedHears("end");
      compute(readers.A);
      compute(readers.Q);
      notify();
      pending = null;
      firstCommit = false;

      if (step.shape !== "same") {
        reached.add(`committed ${step.shape}`);
      }
    } else {
      const reader = readers[step.reader];

      if (reader.alive) {
        reader.alive = false;
        reader.entries.clear();
        reached.add(seed.kind === "published" ? "a reader destroyed while seeded" : "a reader destroyed after the seed settled");
      }
    }

    observations.push([`${name} reader A`, read(readers.A)]);
    observations.push([`${name} seed`, seedView()]);
    observations.push([`${name} subscriptions`, subscriptions()]);
  });

  observations.push(["end reader Q", read(readers.Q)]);
  observations.push(["end reader A", read(readers.A)]);
  observations.push(["retained", [...labels.keys()].map((id) => handleView(handles.get(id)!))]);
  observations.push(["extension injectors", injectors]);
  observations.push(["after destroy", { events: 0, records: live.map(() => 0) }]);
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

  return { observations, reached };
}

function reached(plan: Plan): string[] {
  return [...model(plan).reached];
}

// ---------------------------------------------------------------------------------------------
// The driver.

async function driver(plan: Plan, observe: (checkpoint: string, value: unknown) => void) {
  const log: string[] = [];
  const extensionLog: ExtensionLog = { builds: 0, injectors: [] };
  const count = plan.levels.length;
  const main = declareChain(
    plan.levels.map(asLevel),
    plan.levels.map((level, depth) => ({ keys: level.data, title: level.title, extended: depth === 0 && plan.extended })),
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
      ? declareChain([plainLevel("7")], [{ keys: ["shared"], title: "none" }], log, extensionLog, "leaf-", {
          destination: main.destinations[count - 2],
          route: main.routes[count - 2],
          index: count - 1,
        })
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

    return wrapper === "none" ? config : { path: wrapper === "segment" ? `w${depth}` : "", children: [config] };
  };

  // Each main record's generated loader returns the table holding the next.
  for (let depth = 0; depth < count - 1; depth += 1) {
    (configs.get(`main${depth}`) as { loadChildren?: unknown }).loadChildren = async () => [placed(depth + 1)];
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

  const router = controlledRouter();
  const location = controlledLocation(plan.url);
  const transfer = new TransferState();

  router.config = [placed(0)];
  transfer.set(seedKey, structuredClone(plan.seed));

  const listenerErrors: string[] = [];
  const onUnhandled = rxjsConfig.onUnhandledError;

  rxjsConfig.onUnhandledError = (error) => {
    listenerErrors.push(errorClass(error));
  };

  try {
    let app: Application;
    let injectors: Record<ReaderName, EnvironmentInjector>;
    let readers: Record<ReaderName, Signal<unknown>>;

    try {
      app = application("browser", router, location, transfer, plan.provider);
      await app.start();
      injectors = {
        A: createEnvironmentInjector([], app.injector),
        Q: createEnvironmentInjector([], app.injector),
      };
      readers = {
        A: runInInjectionContext(injectors.A, () => injectGeneratedActiveRoute()),
        Q: runInInjectionContext(injectors.Q, () => injectGeneratedActiveRoute()),
      };
    } catch (error) {
      observe("readers", `threw ${errorClass(error)} while starting`);

      return;
    }

    observe("readers", "created");

    const destroyErrors: string[] = [];
    const destroy = (injector: EnvironmentInjector): void => {
      try {
        injector.destroy();
      } catch (error) {
        destroyErrors.push(errorClass(error));
      }
    };
    const destroyed = new Set<ReaderName>();
    const labels = new Map<object, string>();
    const counters: Record<ReaderName, number> = { A: 0, Q: 0 };
    const owners = new Map<object, ReaderName>();

    owners.set(injectors.A, "A");
    owners.set(injectors.Q, "Q");

    const label = (handle: object, reader: ReaderName): string => {
      let name = labels.get(handle);

      if (name === undefined) {
        counters[reader] += 1;
        name = `${reader}${counters[reader]}`;
        labels.set(handle, name);
      }

      return name;
    };

    const handleView = (handle: Record<string, unknown>, reader: ReaderName): unknown => {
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
        localeUrls: read<readonly { locale: string; url: string }[]>("localeUrls").map(({ locale, url }) => ({ locale, url })),
        is: plan.all.map((dest) => (handle.is as (d: unknown) => boolean)(declaredOf(dest.name))),
        contains: plan.all.map((dest) => (handle.contains as (d: unknown) => boolean)(declaredOf(dest.name))),
        member: Object.hasOwn(handle, "member") ? (handle.member as number) : null,
      };
    };

    // Which reader made a handle: the one whose view first showed it.
    const made = new Map<object, ReaderName>();
    const readerOf = (handle: object): ReaderName | undefined => made.get(handle);
    const declaredOf = (name: string): object => [...destinations].find(([, dest]) => dest === name)![0];

    const view = (reader: ReaderName): unknown => {
      try {
        const selected = readers[reader]() as Record<string, unknown> | undefined;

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
    let generated: Activated[] = [];
    let nextNavigation = 1;
    let firstCommit = true;

    const seedView = (): unknown => {
      const state = app.injector.get(SEED, null)?.state();

      if (state === undefined) {
        return { kind: "no provider" };
      }

      return state.kind === "handedOver" ? { kind: state.kind, navigation: state.navigation } : { kind: state.kind };
    };
    const subscriptions = () => ({
      events: router.events.observers.length,
      records: generated.map(recordObservers),
    });

    observe("start reader A", view("A"));

    if (plan.quiet === "start") {
      observe("start reader Q", view("Q"));
    }

    for (const [index, step] of plan.steps.entries()) {
      const name = `step ${index + 1}`;

      if (step.kind === "outcome") {
        const id = nextNavigation;

        nextNavigation += 1;
        router.events.next(navigationEvent("start", id, plan.url));
        router.currentNavigation.set({ id });
        router.events.next(navigationEvent(step.event, id, plan.url));
        router.currentNavigation.set(null);
      } else if (step.kind === "commit") {
        const id = nextNavigation;
        const target = step.target;
        const tag = `c${index + 1}`;

        nextNavigation += 1;
        router.events.next(navigationEvent("start", id, target.url));

        const navigation = { id, finalUrl: router.parseUrl(target.url) };

        router.currentNavigation.set(navigation);

        const nodes: StateNode[] = [];
        const depthOf: number[] = [];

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

        const reused = new Set(nodes.map((node) => node.reuse).filter((node) => node !== undefined));
        const records = installState(
          router,
          target.url,
          nodes,
          plan.side ? { config: configs.get("altRoot")!, segments: 0, data: {}, title: undefined } : undefined,
        );

        generated = depthOf.map((at) => records[at + 1]);
        generated.forEach((record, depth) => latest.set(`${depth} ${target.dests[depth].name}`, record));

        if (step.notify) {
          for (const record of reused) {
            record.params.next(record.snapshot.params);
          }
        }

        if (step.activationRead) {
          observe(`${name} activation reader A`, view("A"));
        }

        if (plan.quiet === "activation" && firstCommit) {
          observe(`${name} activation reader Q`, view("Q"));
        }

        router.lastSuccessfulNavigation.set(navigation);

        if (step.early) {
          router.events.next(navigationEvent("skip", nextNavigation, target.url));
          nextNavigation += 1;
        }

        router.events.next(navigationEvent("end", id, target.url));
        router.currentNavigation.set(null);
        firstCommit = false;
      } else if (!destroyed.has(step.reader)) {
        destroyed.add(step.reader);
        destroy(injectors[step.reader]);
      }

      observe(`${name} reader A`, view("A"));
      observe(`${name} seed`, seedView());
      observe(`${name} subscriptions`, subscriptions());
    }

    observe("end reader Q", view("Q"));
    observe("end reader A", view("A"));
    observe(
      "retained",
      [...labels.keys()].map((handle) => handleView(handle as Record<string, unknown>, readerOf(handle) ?? "A")),
    );
    observe(
      "extension injectors",
      extensionLog.injectors.map((injector) => owners.get(injector as object) ?? "another injector"),
    );

    for (const reader of ["A", "Q"] as const) {
      if (!destroyed.has(reader)) {
        destroy(injectors[reader]);
      }
    }

    destroy(app.injector);
    observe("after destroy", subscriptions());
    observe("destroy errors", destroyErrors);
  } finally {
    rxjsConfig.onUnhandledError = onUnhandled;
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
const commit = (overrides: Partial<CommitDraw> = {}): CommitDraw => ({
  kind: "commit",
  shape: "same",
  keep: [true, true, true],
  raws: ["7", "v8", "ab"],
  query: [["s1", "v1"]],
  notify: false,
  early: false,
  activationRead: false,
  ...overrides,
});
const base = (steps: StepDraw[], overrides: Partial<History> = {}): ((h: History) => History) => (h) => ({
  ...h,
  levels: [
    level({ wrapper: "segment", data: ["a", "shared"], title: "static" }),
    level({ data: ["shared"], raw: "v8" }),
  ],
  extended: true,
  query: [["s1", "v1"], ["f", "home"]],
  quiet: "start",
  side: true,
  provider: true,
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
      "A controlled router delivers Angular's real event classes and success signals in a fixed order: the provider's listener first, then the readers' in creation order, then the handles'. Two readers on one application, or none of the provider; the seed published through the real provider. Reads happen between events and during a commit's activation; a reader isn't read from inside a listener, and no activation fails. Link, navigate and retained-key owners are other oracles' and the SSR suite's, as are Angular's own event scheduling, reuse strategies and hydration.",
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
      "handed over at the first commit",
      "handed over by a skip before the success's end",
      "kept through a redirect",
      "kept through a supersession",
      ...["reject", "noData", "abort", "skip", "error"].map((event) => `retired by ${event}`),
      "a later success after retirement",
      "adopted the whole chain",
      "quiet reader adopted the whole chain",
      "adopted a prefix",
      "adopted nothing at a handover",
      "a seeded handle departed",
      "a live handle departed",
      "a kept record advanced",
      "a record reused under a new parent",
      "notified during activation",
      "read during activation",
      "quiet reader first read during activation",
      "quiet reader never read before a commit",
      "a reader destroyed while seeded",
      "a reader destroyed after the seed settled",
      "committed altLeaf",
      "committed altRoot",
      "committed shorter",
      "a named outlet beside the chain",
      "extended handles",
      "without the provider",
      "a departed record reattached",
    ],
    measured: ["retired by noData", "retired by abort"],
    constructed: [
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
        build: base([{ kind: "outcome", event: "redirect" }, commit()]),
      },
      {
        name: "a supersession, then a commit to a sibling leaf",
        enters: ["kept through a supersession", "adopted a prefix", "a seeded handle departed", "committed altLeaf"],
        build: base([{ kind: "outcome", event: "supersede" }, commit({ shape: "altLeaf" })]),
      },
      {
        name: "a commit to another root",
        enters: ["adopted nothing at a handover", "committed altRoot"],
        build: base([commit({ shape: "altRoot" })]),
      },
      {
        name: "a commit, the parent page, then back",
        enters: ["committed shorter", "a live handle departed"],
        build: base([commit(), commit({ shape: "shorter" }), commit({ keep: [true, false, false] })]),
      },
      {
        name: "a departed record reattached",
        enters: ["a departed record reattached", "a live handle departed"],
        build: base([commit(), commit({ shape: "shorter" }), commit()]),
      },
      {
        name: "without the provider",
        enters: ["without the provider"],
        build: base([{ kind: "outcome", event: "reject" }, commit(), commit({ shape: "altRoot" })], { provider: false }),
      },
      {
        name: "a skip before the success's end",
        enters: ["handed over by a skip before the success's end"],
        build: base([commit({ early: true })]),
      },
      ...(["reject", "noData", "abort", "skip", "error"] as const).map((event) => ({
        name: `retired by ${event}, then a commit`,
        enters: [`retired by ${event}`, "a later success after retirement"],
        build: base([{ kind: "outcome", event }, commit()]),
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
          commit({ keep: [false, true, true], raws: ["ab", "7", "7"], notify: true, activationRead: true }),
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
        name: "readers destroyed before and after the commit",
        enters: ["a reader destroyed while seeded", "a reader destroyed after the seed settled"],
        build: base([{ kind: "destroy", reader: "Q" }, commit(), { kind: "destroy", reader: "A" }, commit({ shape: "altRoot" })]),
      },
    ],
  },
  model,
  reached,
  driver,
  check,
  calibrations: [
    {
      name: "a redirect retires the seed",
      law,
      history: { constructed: "a redirect, then a commit that keeps the chain" },
      corrupt: (trace) =>
        trace.map((o) => (o.checkpoint === "step 1 reader A" ? { ...o, value: { leaf: null, chain: [] } } : o)),
    },
    {
      name: "a sibling leaf adopts the seeded leaf",
      law,
      history: { constructed: "a supersession, then a commit to a sibling leaf" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "step 2 reader A" ? { ...o, value: { ...(o.value as object), leaf: "A2" } } : o,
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
                value: (o.value as { params: object }[]).map((view) => ({ ...view, params: { p0: "p0:moved" } })),
              }
            : o,
        ),
    },
    {
      name: "a subscription outlives its reader",
      law,
      history: { constructed: "readers destroyed before and after the commit" },
      corrupt: (trace) =>
        trace.map((o) => (o.checkpoint === "after destroy" ? { ...o, value: { events: 1, records: [0] } } : o)),
    },
    {
      name: "the seed stays published after its success",
      law,
      history: { constructed: "a skip before the success's end" },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === "step 1 seed" ? { ...o, value: { kind: "published" } } : o)),
    },
  ],
});
