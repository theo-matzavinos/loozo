/**
 * This oracle owns which of `ng serve`'s watcher events run a regeneration pass, checked on the
 * pass starts of the serve builder run through Architect after a burst of events for described
 * files. It owns the event handling in `src/builders/serve.ts` (`changed`, `echo`, `unchanged`, and
 * the echo judgement in `settle`), `isInertFileEvent` and `ownedBy`.
 *
 * ```ts
 * // the last pass wrote src/routes/a/route.ts; the watcher reports it
 * ng serve // → no pass when it still holds those bytes 150 ms after the burst's last event
 * // an editor changes it 100 ms later, and chokidar drops that event
 * ng serve // → one pass, at the end of the same delay
 * // src/routes/view.HTML changes between passes; src/routes/a/route.generated.ts gets its marker
 * ng serve // → no pass, and neither moves the delay of a save in the same burst
 * // the watcher reports a/route.ts, then b/route.ts; a/route.ts changes with no event before the end
 * ng serve // → one pass: each echo of the burst is judged, not only the latest
 * // a later burst reports only b/route.ts, after a/route.ts changed once its own burst had settled
 * ng serve // → no pass: an earlier burst's echoes are never judged again
 * ```
 *
 * Why read bytes at the end of the delay and not when the event arrives? The watcher's report of
 * generation's own write and an editor's save a moment later can merge into one event: judged on
 * arrival, the echo would hide the save.
 *
 * Three kinds of event meet in a burst. A skip (a marked per-route copy, or an asset nothing
 * reads, met while no pass runs or is owed after a successful one) changes nothing, not even the
 * delay. An echo (an event for a filesystem definition the latest pass wrote) restarts the delay
 * and asks for a pass only if the file no longer holds those bytes when the delay ends. Every
 * other event is a signal: it restarts the delay and asks for a pass.
 *
 * The law, only exempt events are ignored: for every burst of watcher events and file states,
 * between passes after a write, a pass that wrote nothing, a failed pass, or during a pass, a pass
 * starts 150 ms after the burst's last signal or echo (or once the running pass ends, if later)
 * exactly when the burst holds a signal or an echoed file that's no longer a regular file holding
 * the bytes written, and none otherwise (SPEC §13 item 5, §11's markers; decision by Theophilos
 * Matzavinos (GitHub theo-matzavinos), 16 December 2026: the three watcher laws). An asset is
 * exempt only for `add`, `change` or `unlink`, a lower-cased extension on the list, not a catalog
 * or the file one resolves to (compared without case), a regular file now (or nothing on
 * `unlink`), while no pass runs or is owed, on arrival and after `lstat`, and after a successful
 * pass. `route.generated.ts` and `destination.generated.ts` are exempt when their last non-empty
 * line is the marker, LF or CRLF, `children.generated.ts` when its first line is; a route copy
 * with the marker on its first line is 0.0.x's retired facade and runs a pass.
 *
 * How the oracle knows: the model reads only the plan's labels, the documented extension list and
 * markers, and the instants of the burst; it predicts every pass start. The driver builds each file
 * state on disk, emits the event, can hold `lstat` while a pass starts, fails or serve stops, and
 * can rewrite the definition with no event; it observes every pass start and every logged error.
 *
 * Limits: native watcher delivery and its throttling (`serve-echoes.test.mjs`); Windows' native
 * rename hint, judged in its own property below; a definition replaced by bytes that decode alike,
 * permission errors from `lstat` and a failed echo read (`serve.test.mjs`); config inputs, judged
 * by `serve-config.oracle.test.ts`; when passes start beyond one burst, judged by
 * `serve-schedule.oracle.test.ts`; an event chokidar reports after serve stopped, which its closed
 * watcher never delivers; two definitions across bursts, judged in their own property below. The
 * model reads whether the filesystem tells names apart by case, so an upper-cased catalog spelling
 * is the catalog itself on macOS and Windows.
 */
import { differs, oracleProperty, pass, type Observation } from "@tanstack/oracles";
import fc from "fast-check";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import {
  caseSensitive,
  closeServe,
  flush,
  openServe,
  serveEvents,
  Stuck,
  until,
  inWorkspace,
  type Pass,
  type Session,
} from "./serve-oracle.js";

const law = "only exempt events are ignored";

// SPEC §13 item 5.
const quiet = 150;
const assetExtensions = [
  ".html",
  ".css",
  ".scss",
  ".sass",
  ".less",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".avif",
  ".svg",
  ".ico",
  ".woff",
  ".woff2",
  ".ttf",
  ".otf",
  ".md",
];
// Extensions a pass may read, or that the list leaves out.
const otherExtensions = [".ts", ".json", ".txt", ".mts", ""];
// SPEC §11: generation's marker for a file it owns.
const markerOf = (name: string) => `// @loozo/angular-router routegen: owned ${name}`;

// The harness starts serve 300 ms before `ready` at 0; the config check runs at 200, 700, 1200.
// Setup passes run before the burst, which starts at `burst` and can't reach the 1200 check.
const startup = -300;
const burst = 760;
const stopAt = burst + 430;
const written = "export default defineRoute('', {});\n// synchronized\n";

type EventKind = "add" | "change" | "unlink" | "addDir" | "unlinkDir";
type GeneratedName = "route.generated.ts" | "destination.generated.ts" | "children.generated.ts";
type Placement = "last" | "last crlf" | "last then blank lines" | "first" | "unmarked" | "absent";
type AssetState = "file" | "link" | "directory" | "absent";
type DefinitionState = "written" | "edited" | "link" | "directory" | "absent";
/** How an event spells the catalog's path: as configured, upper-cased, or through a linked directory. */
type Spelling = "exact" | "upper" | "through a link";
/** The catalog: a link to its target, a regular file, or a link that doesn't resolve. */
type CatalogKind = "link" | "file" | "dangling";

type Target =
  | { slot: "page" }
  | { slot: "asset"; extension: string; upper: boolean; state: AssetState }
  | { slot: "generated"; name: GeneratedName; placement: Placement }
  | { slot: "definition"; state: DefinitionState }
  | { slot: "catalog"; spelling: Spelling }
  | { slot: "catalog target" };

interface Event {
  offset: number;
  kind: EventKind;
  target: Target;
}

/** The builder before the burst: what the latest pass did, or a pass still running. */
type Before = "wrote" | "wrote nothing" | "failed" | "running";
/** What happens while `lstat` inspects the burst's one event. */
type Race = "none" | "a pass starts" | "a pass fails" | "serve stops";

interface EventsHistory {
  before: Before;
  catalogs: boolean;
  catalog: CatalogKind;
  race: Race;
  events: Event[];
  /** When the definition's bytes change with no event, from the burst's start, or never. */
  late: number | null;
}

/** The history, and whether the filesystem tells names apart by case. */
type Plan = EventsHistory & { caseSensitive: boolean };

interface Expected {
  starts: number[];
  errors: { at: number; message: string }[];
  notes: Set<string>;
}

// The pass a "wrote nothing" or "failed" history runs before the burst, for an edit at
// `burst - 400`.
const setupStart = burst - 250;
const setupEnd = burst - 200;
// The race's own pass: an edit at `burst - 140` settles at `burst + 10`, while `lstat` is held.
const raceStart = burst + 10;
const raceFails = burst + 20;
const released = burst + 30;
// The pass a "running" history starts before the burst, and when it ends.
const runningStart = burst - 50;
const runningEnd = burst + 200;
// A pass after the burst returns this long after it starts.
const followUp = 10;

/** Whether this target, as it stands, carries generation's own marker where §11 puts it. */
function isMarked(target: Target): boolean {
  if (target.slot !== "generated") {
    return false;
  }

  const { name, placement } = target;

  if (name === "children.generated.ts") {
    return placement === "first";
  }

  return placement === "last" || placement === "last crlf" || placement === "last then blank lines";
}

/** Whether the path could be an asset nothing reads: an extension on the list, in any case. */
function hasAssetExtension(target: Target): boolean {
  if (target.slot === "asset") {
    return assetExtensions.includes(target.extension);
  }

  // The catalog and its target are named `.svg`.
  return target.slot === "catalog" || target.slot === "catalog target";
}

function isCatalog(plan: Plan, target: Target): boolean {
  const resolvesTo = target.slot === "catalog target" && plan.catalog === "link";

  return plan.catalogs && (target.slot === "catalog" || resolvesTo);
}

/**
 * Whether `lstat` finds a regular file at the event's path, or nothing for an `unlink`. The
 * catalog's upper-cased spelling names nothing on a case-sensitive filesystem, and its spelling
 * through a linked directory names the catalog itself.
 */
function inspectsAsAsset(plan: Plan, event: Event): boolean {
  const { target, kind } = event;
  let state: AssetState = "file";

  if (target.slot === "asset") {
    state = target.state;
  } else if (target.slot === "catalog") {
    if (target.spelling === "upper" && plan.caseSensitive) {
      state = "absent";
    } else {
      state = plan.catalog === "file" ? "file" : "link";
    }
  } else if (target.slot === "catalog target" && plan.catalog === "dangling") {
    state = "absent";
  }

  return state === "file" || (state === "absent" && kind === "unlink");
}

function model(plan: Plan): Expected {
  const expected: Expected = { starts: [0], errors: [], notes: new Set() };
  // The latest completed pass's writes and success, as the burst finds them.
  const echoes = plan.before === "wrote";
  let succeeded = plan.before !== "failed";
  // When the generator is free for the burst's pass.
  let free = burst;
  let stopped = false;

  if (plan.before === "wrote nothing" || plan.before === "failed") {
    expected.starts.push(setupStart);
  }

  if (plan.before === "failed") {
    expected.errors.push({ at: setupEnd, message: "setup pass failed" });
  }

  if (plan.before === "running") {
    expected.starts.push(runningStart);
    free = runningEnd;
  }

  // Whether a pass runs or is owed when an event arrives, and again after `lstat`.
  const busyOnArrival = plan.before === "running";
  let busyAfterInspection = busyOnArrival;

  if (plan.race !== "none") {
    expected.notes.add(`${plan.race.replace("a pass", "a pass that")} while lstat inspects`);
  }

  if (plan.race === "a pass starts") {
    expected.starts.push(raceStart);
    busyAfterInspection = true;
    free = runningEnd;
  }

  if (plan.race === "a pass fails") {
    expected.starts.push(raceStart);
    expected.errors.push({ at: raceFails, message: "race pass failed" });
    succeeded = false;
  }

  if (plan.race === "serve stops") {
    stopped = true;
  }

  let latest: number | undefined;
  let signalled = false;
  let echoed = false;
  // The definition's state over time: each event's state at its instant, then the late edit
  // (after the events at its instant).
  const definition: { at: number; state: DefinitionState }[] = [];

  for (const event of plan.events) {
    const { target, kind } = event;
    // An event that waits on `lstat` while the race runs is handled once it's released.
    const at = plan.race === "none" ? burst + event.offset : released;

    if (target.slot === "definition") {
      definition.push({ at: burst + event.offset, state: target.state });
      if (plan.before === "failed" && target.state === "written") {
        expected.notes.add("an event for a previous write after failure");
      }
    }

    if (stopped) {
      continue;
    }

    if (target.slot === "generated" && isMarked(target)) {
      expected.notes.add(
        target.name === "children.generated.ts" ? "a marked children table" : "a marked route copy",
      );

      if (latest !== undefined) {
        expected.notes.add("a marked write after a signal or echo");
      }

      continue;
    }

    if (target.slot === "generated") {
      expected.notes.add(
        target.placement === "first" && target.name !== "children.generated.ts"
          ? "a retired route facade"
          : "an unmarked or misplaced generated file",
      );
    }

    if (target.slot === "definition" && echoes) {
      echoed = true;
      latest = at;
      continue;
    }

    // While a catalog doesn't resolve, any asset event could be for it.
    const unresolved = plan.catalogs && plan.catalog === "dangling";
    const exempt =
      (kind === "add" || kind === "change" || kind === "unlink") &&
      hasAssetExtension(target) &&
      !unresolved &&
      !isCatalog(plan, target) &&
      inspectsAsAsset(plan, event) &&
      !busyOnArrival &&
      !busyAfterInspection &&
      succeeded;

    if (exempt) {
      expected.notes.add(
        target.slot === "asset" ? "an exempt asset event" : "a catalog's file without catalogs",
      );
      continue;
    }

    if (hasAssetExtension(target) && (kind === "add" || kind === "change" || kind === "unlink")) {
      expected.notes.add(
        isCatalog(plan, target)
          ? target.slot === "catalog" && target.spelling !== "exact"
            ? `a catalog spelled ${target.spelling === "upper" ? "in upper case" : "through a linked directory"}`
            : "a catalog event"
          : unresolved
            ? "an asset event while the catalog doesn't resolve"
            : !inspectsAsAsset(plan, event)
              ? "an asset event lstat can't clear"
              : "an asset event while a pass runs, is owed or after a failure",
      );
    }

    if (kind === "addDir" || kind === "unlinkDir") {
      expected.notes.add("a directory event");
    }

    signalled = true;
    latest = at;
  }

  if (latest === undefined || stopped) {
    if (!stopped) {
      expected.notes.add("a burst of skipped events");
    }

    return expected;
  }

  if (plan.late !== null) {
    definition.push({ at: burst + plan.late, state: "edited" });
  }

  const deadline = latest + quiet;
  let current: DefinitionState = "written";

  // Changes at the deadline come after its check.
  for (const change of [...definition].sort((a, b) => a.at - b.at)) {
    if (change.at < deadline) {
      current = change.state;
    }
  }

  const echoChanged = echoed && current !== "written";

  if (echoed) {
    expected.notes.add(
      signalled
        ? "an echo in a burst with a signal"
        : echoChanged
          ? plan.late !== null && plan.late + burst < deadline
            ? "an echo whose file changed with no event"
            : "an echo whose file is no longer the write"
          : "an echo of unchanged bytes",
    );
  }

  if (signalled || echoChanged) {
    expected.starts.push(Math.max(free, deadline));
  }

  return expected;
}

// Every event within 150 ms of the first, so the burst is one: none arrives once a delay it
// started has ended, and a running pass outlasts it.
const offset = fc.integer({ min: 0, max: quiet - 1 });
const kind = fc.oneof(
  { arbitrary: fc.constantFrom<EventKind>("add", "change", "unlink"), weight: 6 },
  { arbitrary: fc.constantFrom<EventKind>("addDir", "unlinkDir"), weight: 1 },
);
const assetTarget = (states: readonly AssetState[]) =>
  fc.record({
    slot: fc.constant("asset" as const),
    extension: fc.constantFrom(...assetExtensions, ...otherExtensions),
    upper: fc.boolean(),
    state: fc.constantFrom(...states),
  });
const target: fc.Arbitrary<Target> = fc.oneof(
  fc.record({ slot: fc.constant("page" as const) }),
  { arbitrary: assetTarget(["file", "file", "link", "directory", "absent"]), weight: 3 },
  {
    arbitrary: fc.record({
      slot: fc.constant("generated" as const),
      name: fc.constantFrom<GeneratedName>(
        "route.generated.ts",
        "destination.generated.ts",
        "children.generated.ts",
      ),
      placement: fc.constantFrom<Placement>(
        "last",
        "last crlf",
        "last then blank lines",
        "first",
        "unmarked",
        "absent",
      ),
    }),
    weight: 2,
  },
  {
    arbitrary: fc.record({
      slot: fc.constant("definition" as const),
      state: fc.constantFrom<DefinitionState>("written", "edited", "link", "directory", "absent"),
    }),
    weight: 2,
  },
  fc.record({
    slot: fc.constant("catalog" as const),
    spelling: fc.constantFrom<Spelling>("exact", "upper", "through a link"),
  }),
  fc.record({ slot: fc.constant("catalog target" as const) }),
);

// A burst of watcher events between passes or during one; no inspection race.
const burstHistory = fc.record({
  before: fc.constantFrom<Before>("wrote", "wrote nothing", "failed", "running"),
  catalogs: fc.boolean(),
  catalog: fc.constantFrom<CatalogKind>("link", "file", "dangling"),
  race: fc.constant<Race>("none"),
  events: fc.array(fc.record({ offset, kind, target }), { minLength: 1, maxLength: 4 }),
  late: fc.option(fc.integer({ min: 0, max: 420 }), { nil: null }),
});

// One event `lstat` inspects while something else happens: an asset event between passes.
const raceHistory = fc.record({
  before: fc.constantFrom<Before>("wrote", "wrote nothing", "failed"),
  catalogs: fc.boolean(),
  // A catalog that doesn't resolve settles every asset event before `lstat`.
  catalog: fc.constantFrom<CatalogKind>("link", "file"),
  race: fc.constantFrom<Race>("a pass starts", "a pass fails", "serve stops"),
  events: fc.array(
    fc.record({
      offset: fc.constant(0),
      kind: fc.constantFrom<EventKind>("add", "change", "unlink"),
      target: fc.record({
        slot: fc.constant("asset" as const),
        extension: fc.constantFrom(...assetExtensions),
        upper: fc.boolean(),
        state: fc.constantFrom<AssetState>("file", "absent"),
      }),
    }),
    { minLength: 1, maxLength: 1 },
  ),
  late: fc.constant(null),
});

const arbitrary: fc.Arbitrary<EventsHistory> = fc.oneof(
  { arbitrary: burstHistory, weight: 5 },
  { arbitrary: raceHistory, weight: 1 },
);

/** The burst in time order; events at one instant keep the history's order. */
function resolveHistory(history: EventsHistory): Plan {
  const events = history.events
    .map((event, order) => ({ event, order }))
    .sort((a, b) => a.event.offset - b.event.offset || a.order - b.order)
    .map(({ event }) => event);

  return { ...history, events, caseSensitive: caseSensitive() };
}

const definitionPath = (root: string) => resolve(root, "src/routes/a/route.ts");
const catalogPaths: Record<Spelling, string> = {
  exact: "src/routes/messages.svg",
  upper: "src/ROUTES/MESSAGES.svg",
  "through a link": "src/routes/via/messages.svg",
};
const catalogPath = (root: string, spelling: Spelling) => resolve(root, catalogPaths[spelling]);
const catalogTargetPath = (root: string) => resolve(root, "src/routes/messages-target.svg");

/** Replaces whatever is at `path` with `state`: a file of `bytes`, a link, a directory or nothing. */
function place(path: string, state: AssetState, bytes: string): void {
  rmSync(path, { recursive: true, force: true });

  if (state === "file") {
    writeFileSync(path, bytes);
  } else if (state === "link") {
    symlinkSync(join(dirname(path), "..", "page.ts"), path);
  } else if (state === "directory") {
    mkdirSync(path);
  }
}

function placeDefinition(root: string, state: DefinitionState): void {
  const path = definitionPath(root);

  if (state === "written" || state === "edited") {
    place(path, "file", state === "written" ? written : "export default 'edited';\n");
  } else if (state === "link") {
    // A link to the very bytes the pass wrote: still not the regular file it wrote.
    rmSync(path, { recursive: true, force: true });
    writeFileSync(`${path}.real`, written);
    symlinkSync(`${path}.real`, path);
  } else {
    place(path, state === "directory" ? "directory" : "absent", "");
  }
}

function generatedBytes(name: GeneratedName, placement: Placement): string {
  const marker = markerOf(name);
  const body = "export const route = 1;";

  switch (placement) {
    case "last":
      return `${body}\n${marker}\n`;
    case "last crlf":
      return `${body}\r\n${marker}\r\n`;
    case "last then blank lines":
      return `${body}\n${marker}\n\n\r\n`;
    case "first":
      return `${marker}\n${body}\n`;
    default:
      return `${body}\n`;
  }
}

/** Builds the event's file on disk as the history describes it and returns its path. */
function prepare(root: string, event: Event, index: number): string {
  const { target } = event;

  switch (target.slot) {
    case "page":
      return resolve(root, "src/routes/page.ts");
    case "asset": {
      const extension = target.upper ? target.extension.toUpperCase() : target.extension;
      const path = resolve(root, `src/routes/asset${index}${extension}`);

      place(path, target.state, "asset\n");

      return path;
    }
    case "generated": {
      const path = resolve(root, "src/routes/a", target.name);

      place(
        path,
        target.placement === "absent" ? "absent" : "file",
        generatedBytes(target.name, target.placement),
      );

      return path;
    }
    case "definition":
      placeDefinition(root, target.state);

      return definitionPath(root);
    case "catalog":
      return catalogPath(root, target.spelling);
    default:
      return catalogTargetPath(root);
  }
}

/** How long each pass runs and how it ends, by its place in the plan. */
function passRole(plan: Plan, index: number): { duration: number; failure?: string } {
  const setup = plan.before === "wrote nothing" || plan.before === "failed";
  const raceIndex = (setup ? 1 : 0) + 1;

  if (index === 0) {
    return { duration: 1 };
  }

  if (index === 1 && setup) {
    return {
      duration: setupEnd - setupStart,
      failure: plan.before === "failed" ? "setup pass failed" : undefined,
    };
  }

  if (index === 1 && plan.before === "running") {
    return { duration: runningEnd - runningStart };
  }

  if (index === raceIndex && plan.race === "a pass starts") {
    return { duration: runningEnd - raceStart };
  }

  if (index === raceIndex && plan.race === "a pass fails") {
    return { duration: raceFails - raceStart, failure: "race pass failed" };
  }

  return { duration: followUp };
}

/**
 * Runs the plan through the real builder: setup edits before the burst, the burst's events with
 * their files built just before each one, the late rewrite, the inspection race and the stop. At
 * one instant timers fire first, then passes end, then the plan's actions in order.
 */
async function drive(
  root: string,
  plan: Plan,
  observe: (checkpoint: string, value: unknown) => void,
) {
  const page = resolve(root, "src/routes/page.ts");

  if (plan.catalog === "file") {
    writeFileSync(catalogPath(root, "exact"), "<svg/>\n");
  }

  if (plan.catalog !== "dangling") {
    writeFileSync(catalogTargetPath(root), "<svg/>\n");
  }

  if (plan.catalog !== "file") {
    symlinkSync(catalogTargetPath(root), catalogPath(root, "exact"));
  }

  symlinkSync(resolve(root, "src/routes"), resolve(root, "src/routes/via"), "junction");
  placeDefinition(root, "written");

  let session: Session;

  try {
    session = await openServe(root, {
      start: startup,
      build: plan.catalogs ? { translateSegments: true } : {},
      metadata: plan.catalogs ? { i18n: { locales: { el: "src/routes/messages.svg" } } } : {},
    });
  } catch (error) {
    if (!(error instanceof Stuck)) {
      throw error;
    }

    observe("stuck", error.state);

    return;
  }

  const { clock, scenario } = session;
  const ends = new Map<Pass, number>();
  const actions: { at: number; run: () => void }[] = [];
  let release: (() => void) | undefined;
  let stopping: Promise<void> | undefined;
  let tornDown = false;

  let teardownError: string | undefined;
  const stop = () => {
    stopping ??= session.stop().then(
      () => {
        tornDown = true;
      },
      (error: unknown) => {
        teardownError = String(error);
        tornDown = true;
      },
    );
  };
  const edit = () => session.watcher().emit("all", "change", page);

  if (plan.before === "wrote nothing" || plan.before === "failed") {
    actions.push({ at: setupStart - quiet, run: edit });
  }

  if (plan.before === "running") {
    actions.push({ at: runningStart - quiet, run: edit });
  }

  if (plan.race === "a pass starts" || plan.race === "a pass fails") {
    actions.push({ at: raceStart - quiet, run: edit });
  }

  for (const [index, event] of plan.events.entries()) {
    actions.push({
      at: burst + event.offset,
      run: () => {
        const path = prepare(root, event, index);

        if (plan.race !== "none") {
          scenario.inspectionGate = new Promise((done) => (release = done));
        }

        session.watcher().emit("all", event.kind, path);
      },
    });
  }

  if (plan.late !== null) {
    actions.push({ at: burst + plan.late, run: () => placeDefinition(root, "edited") });
  }

  if (plan.race === "serve stops") {
    actions.push({ at: raceStart, run: stop });
  }

  if (plan.race !== "none") {
    actions.push({
      at: released,
      run: () => {
        scenario.inspectionGate = undefined;
        release?.();
      },
    });
  }

  actions.push({ at: stopAt, run: stop });
  // Stable: actions at one instant keep the order above, the burst's events in their order and
  // the late rewrite after them.
  actions.sort((a, b) => a.at - b.at);

  async function advanceTo(at: number): Promise<void> {
    while (clock.next() <= at) {
      clock.fire();
      await flush();
    }

    clock.now = at;
  }

  try {
    await advanceTo(0);
    session.watcher().emit("ready");
    await until(() => scenario.passes.length === 1, "the initial pass");

    let nextAction = 0;

    for (;;) {
      for (const started of scenario.passes) {
        if (!ends.has(started)) {
          ends.set(started, started.startedAt + passRole(plan, started.index).duration);
        }
      }

      if (scenario.passes.length > 20) {
        throw new Stuck("rest within 20 passes");
      }

      let nextEnd: Pass | undefined;

      for (const [started, end] of ends) {
        if (!started.settled && (nextEnd === undefined || end < ends.get(nextEnd)!)) {
          nextEnd = started;
        }
      }

      const endAt = nextEnd === undefined ? Infinity : ends.get(nextEnd)!;
      const actionAt = actions[nextAction]?.at ?? Infinity;
      const at = Math.min(clock.next(), endAt, actionAt);

      if (at === Infinity) {
        break;
      }

      if (at > stopAt + 1000) {
        throw new Stuck(`rest after its stop: work was due at ${at}`);
      }

      if (clock.next() === at) {
        clock.fire();
      } else if (endAt === at) {
        clock.now = at;

        const ending = nextEnd!;
        const { failure } = passRole(plan, ending.index);

        if (failure !== undefined && stopping === undefined) {
          ending.reject(new Error(failure));
        } else if (ending.index === 0) {
          ending.publish(new Map([[definitionPath(root), written]]));
        } else {
          ending.publish();
        }
      } else {
        clock.now = at;
        actions[nextAction].run();
        nextAction++;
      }

      await flush();
    }

    await until(() => tornDown, "the end of its teardown");
    observe(
      "starts",
      scenario.passes.map((started) => started.startedAt),
    );
    observe("errors", scenario.errors);
    observe("failures", { teardown: teardownError, timers: clock.thrown });
  } catch (error) {
    if (!(error instanceof Stuck)) {
      throw error;
    }

    observe("stuck", error.state);
  } finally {
    await closeServe(session);
  }
}

const valueAt = (trace: readonly Observation[], checkpoint: string) =>
  trace.find((observation) => observation.checkpoint === checkpoint)?.value;

function check(_plan: unknown, trace: readonly Observation[], expected: Expected) {
  return (
    differs("stuck", law, valueAt(trace, "stuck"), undefined, "serve reaching each state") ??
    differs(
      "failures",
      law,
      valueAt(trace, "failures"),
      { teardown: undefined, timers: [] },
      "a teardown and timers that don't throw",
    ) ??
    differs(
      "starts",
      law,
      valueAt(trace, "starts"),
      expected.starts,
      "each pass's start instant",
    ) ??
    differs("errors", law, valueAt(trace, "errors"), expected.errors, "each logged error") ??
    pass
  );
}

const replace = (trace: readonly Observation[], checkpoint: string, value: unknown) =>
  trace.map((observation) =>
    observation.checkpoint === checkpoint ? { ...observation, value } : observation,
  );

const at = (offset: number, eventKind: EventKind, eventTarget: Target): Event => ({
  offset,
  kind: eventKind,
  target: eventTarget,
});
const page: Target = { slot: "page" };
const definition = (state: DefinitionState): Target => ({ slot: "definition", state });
const asset = (extension: string, state: AssetState = "file", upper = false): Target => ({
  slot: "asset",
  extension,
  upper,
  state,
});
const generated = (name: GeneratedName, placement: Placement): Target => ({
  slot: "generated",
  name,
  placement,
});
const history = (change: Partial<EventsHistory>): EventsHistory => ({
  before: "wrote",
  catalogs: false,
  catalog: "link",
  race: "none",
  events: [],
  late: null,
  ...change,
});
const race = (kindOfRace: Race, before: Before = "wrote"): EventsHistory =>
  history({ before, race: kindOfRace, events: [at(0, "change", asset(".css"))] });

oracleProperty({
  id: "serve ignores only exempt watcher events",
  law: {
    statement:
      "For every burst of watcher events and file states, between passes after a write, a pass that wrote nothing or a failed pass, or during a pass, a pass starts 150 ms after the burst's last signal or echo (or once the running pass ends, if later) exactly when the burst holds a signal or an echoed file that's no longer a regular file holding the bytes written, and none otherwise; skipped events (a marked per-route file, or an exempt asset) never move that instant.",
    authority:
      "SPEC §13 item 5 and §11's markers; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 16 December 2026: the three watcher laws, of which this is the first (which events count).",
    limits:
      "Native watcher delivery and throttling (serve-echoes.test.mjs); a definition replaced by bytes that decode alike, permission errors from lstat and a failed echo read (serve.test.mjs); config inputs (serve-config.oracle.test.ts); passes beyond one burst (serve-schedule.oracle.test.ts); an event delivered after serve stopped, which chokidar's closed watcher never sends; two definitions across bursts, judged by the property below.",
  },
  owns: [
    "src/builders/serve.ts#changed",
    "src/builders/serve.ts#echo",
    "src/builders/serve.ts#unchanged",
    "src/builders/serve-events.ts#isInertFileEvent",
    "src/generation/files.ts#ownedBy",
    "src/generation/files.ts#marked",
  ],
  histories: {
    arbitrary,
    runs: 40,
    fixedSeeds: [1],
    bases: 1,
    states: [
      "a marked route copy",
      "a marked children table",
      "a marked write after a signal or echo",
      "a retired route facade",
      "an unmarked or misplaced generated file",
      "an exempt asset event",
      "a catalog's file without catalogs",
      "a catalog event",
      "a catalog spelled in upper case",
      "a catalog spelled through a linked directory",
      "an asset event while the catalog doesn't resolve",
      "an asset event lstat can't clear",
      "an asset event while a pass runs, is owed or after a failure",
      "a directory event",
      "an echo in a burst with a signal",
      "an echo whose file changed with no event",
      "an echo whose file is no longer the write",
      "an echo of unchanged bytes",
      "an event for a previous write after failure",
      "a burst of skipped events",
      "a pass that starts while lstat inspects",
      "a pass that fails while lstat inspects",
      "serve stops while lstat inspects",
    ],
    constructed: [
      {
        name: "an echo of unchanged bytes",
        enters: ["an echo of unchanged bytes"],
        build: () => history({ events: [at(0, "change", definition("written"))] }),
      },
      {
        name: "a failed pass clears the previous write",
        enters: ["an event for a previous write after failure"],
        build: () =>
          history({ before: "failed", events: [at(0, "change", definition("written"))] }),
      },
      {
        name: "an echo whose file changed with no event",
        enters: ["an echo whose file changed with no event"],
        build: () => history({ events: [at(0, "change", definition("written"))], late: 100 }),
      },
      {
        name: "an echo whose file changes once the delay ended",
        enters: ["an echo of unchanged bytes"],
        build: () => history({ events: [at(0, "change", definition("written"))], late: 150 }),
      },
      {
        name: "an echo of a link to the written bytes",
        enters: ["an echo whose file is no longer the write"],
        build: () => history({ events: [at(0, "change", definition("link"))] }),
      },
      {
        name: "an echo after a signal moves the delay",
        enters: ["an echo in a burst with a signal"],
        build: () =>
          history({ events: [at(0, "change", page), at(100, "change", definition("written"))] }),
      },
      {
        name: "a marked route copy alone after a pass that wrote nothing",
        enters: ["a burst of skipped events"],
        build: () =>
          history({
            before: "wrote nothing",
            events: [at(0, "change", generated("route.generated.ts", "last"))],
          }),
      },
      {
        name: "a marked route copy after a signal",
        enters: ["a marked route copy", "a marked write after a signal or echo"],
        build: () =>
          history({
            events: [
              at(0, "change", page),
              at(100, "change", generated("route.generated.ts", "last crlf")),
            ],
          }),
      },
      {
        name: "a marked children table",
        enters: ["a marked children table"],
        build: () =>
          history({ events: [at(0, "add", generated("children.generated.ts", "first"))] }),
      },
      {
        name: "a route copy marked on its first line",
        enters: ["a retired route facade"],
        build: () =>
          history({ events: [at(0, "change", generated("destination.generated.ts", "first"))] }),
      },
      {
        name: "a children table marked on its last line",
        enters: ["an unmarked or misplaced generated file"],
        build: () =>
          history({ events: [at(0, "change", generated("children.generated.ts", "last"))] }),
      },
      {
        name: "a removed route copy",
        enters: ["an unmarked or misplaced generated file"],
        build: () =>
          history({ events: [at(0, "unlink", generated("route.generated.ts", "absent"))] }),
      },
      {
        name: "an exempt asset after a signal",
        enters: ["an exempt asset event"],
        build: () =>
          history({
            events: [at(0, "change", page), at(100, "change", asset(".scss", "file", true))],
          }),
      },
      {
        name: "an asset after a failed pass",
        enters: ["an asset event while a pass runs, is owed or after a failure"],
        build: () => history({ before: "failed", events: [at(0, "change", asset(".png"))] }),
      },
      {
        name: "an asset while a pass runs",
        enters: ["an asset event while a pass runs, is owed or after a failure"],
        build: () => history({ before: "running", events: [at(100, "add", asset(".md"))] }),
      },
      {
        name: "an asset that is a link",
        enters: ["an asset event lstat can't clear"],
        build: () => history({ events: [at(0, "change", asset(".html", "link"))] }),
      },
      {
        name: "an asset missing by the time its add event is inspected",
        enters: ["an asset event lstat can't clear"],
        build: () => history({ events: [at(0, "add", asset(".css", "absent"))] }),
      },
      {
        name: "an asset missing by the time its change event is inspected",
        enters: ["an asset event lstat can't clear"],
        build: () => history({ events: [at(0, "change", asset(".css", "absent"))] }),
      },
      {
        name: "a removed asset",
        enters: ["an exempt asset event"],
        build: () => history({ events: [at(0, "unlink", asset(".woff2", "absent"))] }),
      },
      {
        name: "an asset directory",
        enters: ["a directory event"],
        build: () => history({ events: [at(0, "addDir", asset(".svg", "directory"))] }),
      },
      {
        name: "a catalog's target",
        enters: ["a catalog event"],
        build: () =>
          history({ catalogs: true, events: [at(0, "change", { slot: "catalog target" })] }),
      },
      {
        name: "an upper-cased catalog",
        enters: ["a catalog spelled in upper case"],
        build: () =>
          history({
            catalogs: true,
            events: [at(0, "unlink", { slot: "catalog", spelling: "upper" })],
          }),
      },
      {
        name: "a catalog file through a linked directory",
        enters: ["a catalog spelled through a linked directory"],
        build: () =>
          history({
            catalogs: true,
            catalog: "file",
            events: [at(0, "change", { slot: "catalog", spelling: "through a link" })],
          }),
      },
      {
        name: "an asset while the catalog doesn't resolve",
        enters: ["an asset event while the catalog doesn't resolve"],
        build: () =>
          history({
            catalogs: true,
            catalog: "dangling",
            events: [at(0, "change", asset(".css"))],
          }),
      },
      {
        name: "an echo of a removed definition",
        enters: ["an echo whose file is no longer the write"],
        build: () => history({ events: [at(0, "unlink", definition("absent"))] }),
      },
      {
        name: "the catalog's target without catalogs",
        enters: ["a catalog's file without catalogs"],
        build: () => history({ events: [at(0, "change", { slot: "catalog target" })] }),
      },
      {
        name: "a pass starts while an asset is inspected",
        enters: ["a pass that starts while lstat inspects"],
        build: () => race("a pass starts"),
      },
      {
        name: "a pass fails while an asset is inspected",
        enters: ["a pass that fails while lstat inspects"],
        build: () => race("a pass fails", "wrote nothing"),
      },
      {
        name: "serve stops while an asset is inspected",
        enters: ["serve stops while lstat inspects"],
        build: () => race("serve stops"),
      },
    ],
  },
  resolve: resolveHistory,
  model,
  reached: (_plan, _trace, expected) => expected.notes,
  driver: inWorkspace(drive),
  check,
  calibrations: [
    {
      name: "an echo of unchanged bytes that runs a pass",
      law,
      history: { constructed: "an echo of unchanged bytes" },
      corrupt: (trace) => replace(trace, "starts", [0, burst + quiet]),
    },
    {
      name: "an echo judged on arrival",
      law,
      history: { constructed: "an echo whose file changed with no event" },
      corrupt: (trace) => replace(trace, "starts", [0]),
    },
    {
      name: "an echo of a link that runs no pass",
      law,
      history: { constructed: "an echo of a link to the written bytes" },
      corrupt: (trace) => replace(trace, "starts", [0]),
    },
    {
      name: "an echo that doesn't move the delay",
      law,
      history: { constructed: "an echo after a signal moves the delay" },
      corrupt: (trace) => replace(trace, "starts", [0, burst + quiet]),
    },
    {
      name: "a marked route copy that moves the delay",
      law,
      history: { constructed: "a marked route copy after a signal" },
      corrupt: (trace) => replace(trace, "starts", [0, burst + 100 + quiet]),
    },
    {
      name: "a marked children table that runs a pass",
      law,
      history: { constructed: "a marked children table" },
      corrupt: (trace) => replace(trace, "starts", [0, burst + quiet]),
    },
    {
      name: "a retired facade taken for a route copy",
      law,
      history: { constructed: "a route copy marked on its first line" },
      corrupt: (trace) => replace(trace, "starts", [0]),
    },
    {
      name: "an exempt asset that moves the delay",
      law,
      history: { constructed: "an exempt asset after a signal" },
      corrupt: (trace) => replace(trace, "starts", [0, burst + 100 + quiet]),
    },
    {
      name: "an asset skipped after a failed pass",
      law,
      history: { constructed: "an asset after a failed pass" },
      corrupt: (trace) => replace(trace, "starts", [0, setupStart]),
    },
    {
      name: "a catalog's target skipped",
      law,
      history: { constructed: "a catalog's target" },
      corrupt: (trace) => replace(trace, "starts", [0]),
    },
    {
      name: "an asset skipped though a pass started during its inspection",
      law,
      history: { constructed: "a pass starts while an asset is inspected" },
      corrupt: (trace) => replace(trace, "starts", [0, raceStart]),
    },
    {
      name: "a failed pass whose error is lost",
      law,
      history: { constructed: "a pass fails while an asset is inspected" },
      corrupt: (trace) => replace(trace, "errors", []),
    },
    {
      name: "a pass after serve stopped",
      law,
      history: { constructed: "serve stops while an asset is inspected" },
      corrupt: (trace) => replace(trace, "starts", [0, released + quiet]),
    },
    {
      name: "an upper-cased catalog removal skipped",
      law,
      history: { constructed: "an upper-cased catalog" },
      corrupt: (trace) => replace(trace, "starts", [0]),
    },
    {
      name: "a catalog reached through a linked directory skipped",
      law,
      history: { constructed: "a catalog file through a linked directory" },
      corrupt: (trace) => replace(trace, "starts", [0]),
    },
    {
      name: "an asset skipped while the catalog doesn't resolve",
      law,
      history: { constructed: "an asset while the catalog doesn't resolve" },
      corrupt: (trace) => replace(trace, "starts", [0]),
    },
    {
      name: "an echo of a removed definition that runs no pass",
      law,
      history: { constructed: "an echo of a removed definition" },
      corrupt: (trace) => replace(trace, "starts", [0]),
    },
    {
      name: "a timer callback that throws",
      law,
      history: { constructed: "an echo of unchanged bytes" },
      corrupt: (trace) => replace(trace, "failures", { teardown: undefined, timers: ["thrown"] }),
    },
    {
      name: "a builder that never reaches its teardown",
      law,
      history: { constructed: "an echo of unchanged bytes" },
      corrupt: (trace) => [...trace, { checkpoint: "stuck", value: "the end of its teardown" }],
    },
  ],
});

// Two definitions across bursts (the first law's two paths): each pass replaces the record of what
// the latest pass wrote, and each burst judges its own echoes at its own deadline, never an earlier
// burst's.
type DefinitionFile = "a" | "b";
/** What a later pass does: writes both definitions, one of them, nothing, or fails. */
type PassOutcome = "writes both" | "writes a" | "writes b" | "writes nothing" | "fails";

interface SequenceEvent {
  offset: number;
  target: DefinitionFile | "page";
}

/** A change to a definition with no watcher event, such as a save whose event chokidar dropped. */
interface SilentChange {
  offset: number;
  file: DefinitionFile;
  /** New bytes, or back to the bytes of the latest pass that wrote the file. */
  to: "edited" | "restored";
}

interface SequenceBurst {
  /** From the burst's start, each within 150 ms of the one before: one burst. */
  events: SequenceEvent[];
  /** From the burst's start, before the next burst's. */
  changes: SilentChange[];
}

interface SequenceHistory {
  /** The later passes' outcomes, in start order; a pass past the list writes both. */
  passes: PassOutcome[];
  bursts: SequenceBurst[];
}

// Each burst starts this long after the one before, after any pass it starts has ended.
const slot = 400;
const firstBurst = burst;
const sequenceStop = (history: SequenceHistory) => firstBurst + history.bursts.length * slot;
const definitionFiles: DefinitionFile[] = ["a", "b"];
const writtenBy: Record<Exclude<PassOutcome, "fails">, DefinitionFile[]> = {
  "writes both": ["a", "b"],
  "writes a": ["a"],
  "writes b": ["b"],
  "writes nothing": [],
};
const passBytes = (path: string, index: number) =>
  `export default defineRoute('${path}', {});\n// pass ${index}\n`;

function sequenceModel(history: SequenceHistory): Expected {
  const expected: Expected = { starts: [0], errors: [], notes: new Set() };
  // The pass whose bytes each file holds, or an edit, and the latest pass that wrote each one.
  const disk: Record<DefinitionFile, number | "edited"> = { a: 0, b: 0 };
  const lastWrite: Record<DefinitionFile, number> = { a: 0, b: 0 };
  // What the latest pass wrote: each definition and the pass whose bytes it holds.
  let record = new Map<DefinitionFile, number>([
    ["a", 0],
    ["b", 0],
  ]);
  let failed = false;
  let recovered = false;
  // Definitions an earlier burst echoed: since the latest pass, and at all.
  const echoedSincePass = new Set<DefinitionFile>();
  const echoedBefore = new Set<DefinitionFile>();
  let passes = 0;

  for (const [index, { events, changes }] of history.bursts.entries()) {
    const base = firstBurst + index * slot;
    const echoed: DefinitionFile[] = [];
    let signalled = false;
    let page = false;

    for (const { target } of events) {
      if (target === "page") {
        signalled = true;
        page = true;
      } else if (record.has(target)) {
        if (!echoed.includes(target)) {
          echoed.push(target);
        }
      } else {
        signalled = true;
        expected.notes.add(
          failed
            ? "an event for a definition after a failed pass"
            : "an event for a definition the latest pass didn't write",
        );
      }
    }

    const deadline = Math.max(...events.map((event) => event.offset)) + quiet;
    let next = 0;
    const restored = new Set<DefinitionFile>();
    const applyUntil = (until: number) => {
      for (; next < changes.length && changes[next].offset < until; next++) {
        const { file, to } = changes[next];

        if (to === "restored" && disk[file] === "edited") {
          restored.add(file);
        }

        disk[file] = to === "edited" ? "edited" : lastWrite[file];
      }
    };

    // Changes at the deadline come after its check.
    applyUntil(deadline);

    const holdsWrite = (file: DefinitionFile) => disk[file] === record.get(file);
    const changed = echoed.filter((file) => !holdsWrite(file));

    if (page && echoed.length > 0) {
      expected.notes.add("echoes with a page edit");
    } else if (!signalled && echoed.length === 2) {
      expected.notes.add(
        changed.length === 0
          ? "two echoes, neither changed"
          : changed.length === 2
            ? "two echoes, both changed"
            : changed[0] === echoed[0]
              ? "two echoes, only the first changed"
              : "two echoes, only the later changed",
      );
    } else if (!signalled && echoed.length === 1) {
      const [other] = definitionFiles.filter((file) => file !== echoed[0]);

      if (echoedSincePass.has(other) && record.has(other) && !holdsWrite(other)) {
        expected.notes.add("one echo after an earlier burst's echo changed");
      }

      if (echoedBefore.has(other) && !record.has(other)) {
        expected.notes.add("one echo after a pass stopped recording an earlier echo");
      }
    }

    if (!signalled && echoed.some((file) => restored.has(file) && holdsWrite(file))) {
      expected.notes.add("an echoed definition changed and restored before the deadline");
    }

    if (recovered && echoed.length > 0) {
      expected.notes.add("an echo after a failed pass and a later write");
    }

    for (const file of echoed) {
      echoedSincePass.add(file);
      echoedBefore.add(file);
    }

    if (signalled || changed.length > 0) {
      passes++;

      const outcome = history.passes[passes - 1] ?? "writes both";
      const end = deadline + followUp;

      expected.starts.push(base + deadline);
      // The record is discarded when the pass starts.
      record = new Map();
      echoedSincePass.clear();
      applyUntil(end);

      if (outcome === "fails") {
        expected.errors.push({ at: base + end, message: `pass ${passes} failed` });
        failed = true;
        recovered = false;
      } else {
        recovered = failed;
        failed = false;

        for (const file of writtenBy[outcome]) {
          disk[file] = passes;
          lastWrite[file] = passes;
          record.set(file, passes);
        }
      }
    }

    applyUntil(Infinity);
  }

  return expected;
}

const sequenceArbitrary: fc.Arbitrary<SequenceHistory> = fc.record({
  passes: fc.array(
    fc.constantFrom<PassOutcome>("writes both", "writes a", "writes b", "writes nothing", "fails"),
    { maxLength: 3 },
  ),
  bursts: fc.array(
    fc.record({
      events: fc.array(
        fc.record({
          offset,
          target: fc.oneof(
            { arbitrary: fc.constantFrom<DefinitionFile>("a", "b"), weight: 4 },
            { arbitrary: fc.constant("page" as const), weight: 1 },
          ),
        }),
        { minLength: 1, maxLength: 3 },
      ),
      changes: fc.array(
        fc.record({
          offset: fc.integer({ min: 0, max: slot - 1 }),
          file: fc.constantFrom<DefinitionFile>("a", "b"),
          to: fc.constantFrom<SilentChange["to"]>("edited", "edited", "restored"),
        }),
        { maxLength: 2 },
      ),
    }),
    { minLength: 1, maxLength: 3 },
  ),
});

/** Each burst's events and changes in time order; those at one instant keep the history's order. */
function resolveSequence(history: SequenceHistory): SequenceHistory {
  const inOrder = <T extends { offset: number }>(list: T[]) =>
    list
      .map((item, order) => ({ item, order }))
      .sort((a, b) => a.item.offset - b.item.offset || a.order - b.order)
      .map(({ item }) => item);

  return {
    passes: history.passes,
    bursts: history.bursts.map(({ events, changes }) => ({
      events: inOrder(events),
      changes: inOrder(changes),
    })),
  };
}

/**
 * Runs the sequence through the real builder. The initial pass writes both definitions; each later
 * pass writes what its outcome says, on disk and in what it returns, or fails. At one instant
 * timers fire first, then passes end, then each burst's changes and events in order.
 */
async function driveSequence(
  root: string,
  history: SequenceHistory,
  observe: (checkpoint: string, value: unknown) => void,
) {
  const pathOf = (file: DefinitionFile) => resolve(root, `src/routes/${file}/route.ts`);
  const lastWrite: Record<DefinitionFile, number> = { a: 0, b: 0 };
  const stopAt = sequenceStop(history);

  mkdirSync(resolve(root, "src/routes/b"), { recursive: true });

  for (const file of definitionFiles) {
    writeFileSync(pathOf(file), passBytes(file, 0));
  }

  let session: Session;

  try {
    session = await openServe(root, { start: startup });
  } catch (error) {
    if (!(error instanceof Stuck)) {
      throw error;
    }

    observe("stuck", error.state);

    return;
  }

  const { clock, scenario } = session;
  const actions: { at: number; run: () => void }[] = [];
  let tornDown = false;
  let teardownError: string | undefined;
  let stopping: Promise<void> | undefined;
  const stop = () => {
    stopping ??= session.stop().then(
      () => {
        tornDown = true;
      },
      (error: unknown) => {
        teardownError = String(error);
        tornDown = true;
      },
    );
  };

  for (const [index, { events, changes }] of history.bursts.entries()) {
    const base = firstBurst + index * slot;

    for (const { offset: at, file, to } of changes) {
      actions.push({
        at: base + at,
        run: () => {
          // Changing only the route's case keeps the byte count of the last write.
          const path = to === "edited" ? file.toUpperCase() : file;

          writeFileSync(pathOf(file), passBytes(path, lastWrite[file]));
        },
      });
    }

    for (const { offset: at, target } of events) {
      actions.push({
        at: base + at,
        run: () =>
          session
            .watcher()
            .emit(
              "all",
              "change",
              target === "page" ? resolve(root, "src/routes/page.ts") : pathOf(target),
            ),
      });
    }
  }

  actions.push({ at: stopAt, run: stop });
  // Stable: at one instant a burst's changes come before its events.
  actions.sort((a, b) => a.at - b.at);

  try {
    while (clock.next() <= 0) {
      clock.fire();
      await flush();
    }

    clock.now = 0;
    session.watcher().emit("ready");
    await until(() => scenario.passes.length === 1, "the initial pass");

    let nextAction = 0;

    for (;;) {
      if (scenario.passes.length > 20) {
        throw new Stuck("rest within 20 passes");
      }

      const running = scenario.passes.find((started) => !started.settled);
      const endAt =
        running === undefined ? Infinity : running.startedAt + (running.index === 0 ? 1 : followUp);
      const actionAt = actions[nextAction]?.at ?? Infinity;
      const at = Math.min(clock.next(), endAt, actionAt);

      if (at === Infinity) {
        break;
      }

      if (at > stopAt + 1000) {
        throw new Stuck(`rest after its stop: work was due at ${at}`);
      }

      if (clock.next() === at) {
        clock.fire();
      } else if (endAt === at) {
        clock.now = at;

        const ending = running!;
        const outcome =
          ending.index === 0 ? "writes both" : (history.passes[ending.index - 1] ?? "writes both");

        if (outcome === "fails" && stopping === undefined) {
          ending.reject(new Error(`pass ${ending.index} failed`));
        } else if (outcome === "fails" || stopping !== undefined) {
          ending.publish();
        } else {
          const authored = new Map<string, string>();

          for (const file of writtenBy[outcome]) {
            writeFileSync(pathOf(file), passBytes(file, ending.index));
            lastWrite[file] = ending.index;
            authored.set(pathOf(file), passBytes(file, ending.index));
          }

          ending.publish(authored);
        }
      } else {
        clock.now = at;
        actions[nextAction].run();
        nextAction++;
      }

      await flush();
    }

    await until(() => tornDown, "the end of its teardown");
    observe(
      "starts",
      scenario.passes.map((started) => started.startedAt),
    );
    observe("errors", scenario.errors);
    observe("failures", { teardown: teardownError, timers: clock.thrown });
  } catch (error) {
    if (!(error instanceof Stuck)) {
      throw error;
    }

    observe("stuck", error.state);
  } finally {
    await closeServe(session);
  }
}

const sequence = (passes: PassOutcome[], ...bursts: SequenceBurst[]): SequenceHistory => ({
  passes,
  bursts,
});
const echoBurst = (
  events: [number, DefinitionFile | "page"][],
  changes: [number, DefinitionFile, SilentChange["to"]][] = [],
): SequenceBurst => ({
  events: events.map(([at, target]) => ({ offset: at, target })),
  changes: changes.map(([at, file, to]) => ({ offset: at, file, to })),
});

oracleProperty({
  id: "serve judges each burst's echoes of two definitions against the latest pass's writes",
  law: {
    statement:
      "For every sequence of bursts of watcher events for two filesystem definitions and a page, changes to the definitions that no event reports, and later passes that write both definitions, one, none or fail, a pass starts 150 ms after a burst's last event exactly when the burst holds a signal (a page event, or an event for a definition the latest pass didn't write, as after a failed pass) or an echo of its own whose file then no longer holds the bytes the latest pass wrote, and none otherwise; an earlier burst's echoes are never judged again, and no timer throws.",
    authority:
      "SPEC §13 item 5; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 16 December 2026: the three watcher laws, of which this is the first (which events count), with its two paths, changes no event reports and changes undone before the deadline.",
    limits:
      "Events while a pass runs and passes that overlap a burst, judged by the burst property above and by serve-schedule.oracle.test.ts; skipped and exempt events, judged by the burst property above; native watcher delivery (serve-echoes.test.mjs).",
  },
  owns: ["src/builders/serve.ts#settle"],
  histories: {
    arbitrary: sequenceArbitrary,
    runs: 40,
    fixedSeeds: [1],
    bases: 1,
    states: [
      "two echoes, neither changed",
      "two echoes, only the first changed",
      "two echoes, only the later changed",
      "two echoes, both changed",
      "an echoed definition changed and restored before the deadline",
      "echoes with a page edit",
      "one echo after an earlier burst's echo changed",
      "one echo after a pass stopped recording an earlier echo",
      "an event for a definition after a failed pass",
      "an event for a definition the latest pass didn't write",
      "an echo after a failed pass and a later write",
    ],
    constructed: [
      {
        name: "two echoes of unchanged definitions",
        enters: ["two echoes, neither changed"],
        build: () =>
          sequence(
            [],
            echoBurst([
              [0, "a"],
              [50, "b"],
            ]),
          ),
      },
      {
        name: "the first of two echoes changed with no event",
        enters: ["two echoes, only the first changed"],
        build: () =>
          sequence(
            [],
            echoBurst(
              [
                [0, "a"],
                [50, "b"],
              ],
              [[100, "a", "edited"]],
            ),
          ),
      },
      {
        name: "the first of two echoes changed with no event, in the other order",
        enters: ["two echoes, only the first changed"],
        build: () =>
          sequence(
            [],
            echoBurst(
              [
                [0, "b"],
                [50, "a"],
              ],
              [[100, "b", "edited"]],
            ),
          ),
      },
      {
        name: "the later of two echoes changed with no event",
        enters: ["two echoes, only the later changed"],
        build: () =>
          sequence(
            [],
            echoBurst(
              [
                [0, "a"],
                [50, "b"],
              ],
              [[100, "b", "edited"]],
            ),
          ),
      },
      {
        name: "both echoes changed with no event",
        enters: ["two echoes, both changed"],
        build: () =>
          sequence(
            [],
            echoBurst(
              [
                [0, "a"],
                [50, "b"],
              ],
              [
                [60, "a", "edited"],
                [120, "b", "edited"],
              ],
            ),
          ),
      },
      {
        name: "an echoed change undone before the deadline",
        enters: [
          "two echoes, neither changed",
          "an echoed definition changed and restored before the deadline",
        ],
        build: () =>
          sequence(
            [],
            echoBurst(
              [
                [0, "a"],
                [50, "b"],
              ],
              [
                [60, "a", "edited"],
                [120, "a", "restored"],
              ],
            ),
          ),
      },
      {
        name: "two echoes and a page edit",
        enters: ["echoes with a page edit"],
        build: () =>
          sequence(
            [],
            echoBurst([
              [0, "a"],
              [50, "page"],
              [100, "b"],
            ]),
          ),
      },
      {
        name: "an earlier echo changed once its delay ended",
        enters: ["one echo after an earlier burst's echo changed"],
        build: () =>
          sequence([], echoBurst([[0, "a"]], [[300, "a", "edited"]]), echoBurst([[0, "b"]])),
      },
      {
        name: "an earlier echo changed once its delay ended, in the other order",
        enters: ["one echo after an earlier burst's echo changed"],
        build: () =>
          sequence([], echoBurst([[0, "b"]], [[300, "b", "edited"]]), echoBurst([[0, "a"]])),
      },
      {
        name: "one echo after a pass wrote only it",
        enters: ["one echo after a pass stopped recording an earlier echo"],
        build: () =>
          sequence(
            ["writes b"],
            echoBurst([[0, "a"]]),
            echoBurst([[0, "page"]]),
            echoBurst([[0, "b"]]),
          ),
      },
      {
        name: "echoes after a failed pass and its recovery",
        enters: [
          "an event for a definition after a failed pass",
          "an echo after a failed pass and a later write",
        ],
        build: () =>
          sequence(
            ["fails"],
            echoBurst([[0, "page"]]),
            echoBurst([[0, "a"]]),
            echoBurst([
              [0, "a"],
              [50, "b"],
            ]),
          ),
      },
      {
        name: "an event for the definition the latest pass didn't write",
        enters: ["an event for a definition the latest pass didn't write"],
        build: () => sequence(["writes a"], echoBurst([[0, "page"]]), echoBurst([[0, "b"]])),
      },
    ],
  },
  resolve: resolveSequence,
  model: sequenceModel,
  reached: (_history, _trace, expected) => expected.notes,
  driver: inWorkspace(driveSequence),
  check,
  calibrations: [
    {
      name: "only the latest of two echoes judged",
      law,
      history: { constructed: "the first of two echoes changed with no event" },
      corrupt: (trace) => replace(trace, "starts", [0]),
    },
    {
      name: "a change undone before the deadline that runs a pass",
      law,
      history: { constructed: "an echoed change undone before the deadline" },
      corrupt: (trace) => replace(trace, "starts", [0, firstBurst + 50 + quiet]),
    },
    {
      name: "an earlier burst's echo judged again",
      law,
      history: { constructed: "an earlier echo changed once its delay ended" },
      corrupt: (trace) => replace(trace, "starts", [0, firstBurst + slot + quiet]),
    },
    {
      name: "a settle delay that throws on a stale echo",
      law,
      history: { constructed: "one echo after a pass wrote only it" },
      corrupt: (trace) => replace(trace, "failures", { teardown: undefined, timers: ["thrown"] }),
    },
    {
      name: "a failed pass that keeps the record before it",
      law,
      history: { constructed: "echoes after a failed pass and its recovery" },
      corrupt: (trace) => replace(trace, "starts", [0, firstBurst + quiet]),
    },
    {
      name: "a record kept for a definition the latest pass didn't write",
      law,
      history: { constructed: "an event for the definition the latest pass didn't write" },
      corrupt: (trace) => replace(trace, "starts", [0, firstBurst + quiet]),
    },
  ],
});

// Windows' native rename hint (SPEC §13 item 5), judged on `renamedDirectory` itself: the builder
// listens for it only on win32.
const renameLaw = "a native rename counts only for a directory directly inside the scan root";

type RenameName = "entry" | "." | ".." | "" | "nested" | "not a string";
type Watched =
  | "root"
  | "inside"
  | "outside"
  | "relative"
  | "missing"
  | "not a string"
  | "no details";
type Entry = "directory" | "file" | "link to a directory" | "absent";

interface RenameHistory {
  event: "rename" | "change";
  name: RenameName;
  watched: Watched;
  entry: Entry;
}

const renameArbitrary: fc.Arbitrary<RenameHistory> = fc.record({
  event: fc.constantFrom<RenameHistory["event"]>("rename", "change"),
  name: fc.constantFrom<RenameName>("entry", ".", "..", "", "nested", "not a string"),
  watched: fc.constantFrom<Watched>(
    "root",
    "inside",
    "outside",
    "relative",
    "missing",
    "not a string",
    "no details",
  ),
  entry: fc.constantFrom<Entry>("directory", "file", "link to a directory", "absent"),
});

function renameModel(history: RenameHistory): { counts: boolean; notes: Set<string> } {
  const counts =
    history.event === "rename" &&
    history.name === "entry" &&
    (history.watched === "root" || history.watched === "inside") &&
    history.entry === "directory";
  const notes = new Set<string>();

  if (counts) {
    notes.add(`a directory renamed ${history.watched === "root" ? "in the root" : "below it"}`);
  } else if (history.event === "rename" && history.name === "entry") {
    notes.add(
      history.watched === "root" || history.watched === "inside"
        ? `a renamed ${history.entry === "absent" ? "missing entry" : history.entry}`
        : "a rename outside the root or without its path",
    );
  } else if (history.event === "rename") {
    notes.add("a name that isn't one child segment");
  }

  return { counts, notes };
}

async function renameDriver(
  directoryRoot: string,
  history: RenameHistory,
  observe: (checkpoint: string, value: unknown) => void,
) {
  const root = resolve(directoryRoot, "src/routes");
  const outside = dirname(root);
  const directory =
    history.watched === "inside"
      ? resolve(root, "a")
      : history.watched === "outside"
        ? outside
        : root;
  const entry = join(directory, "moved");
  const names: Record<RenameName, unknown> = {
    entry: "moved",
    ".": ".",
    "..": "..",
    "": "",
    nested: join("nested", "moved"),
    "not a string": 7,
  };
  const watchedPaths: Record<Watched, unknown> = {
    root,
    inside: directory,
    outside,
    relative: basename(root),
    missing: undefined,
    "not a string": 7,
    "no details": undefined,
  };

  // Every spelling that names a directory once resolved does, so only the rule tells them apart.
  mkdirSync(join(directory, "nested", "moved"), { recursive: true });

  if (history.entry === "directory") {
    mkdirSync(entry);
  } else if (history.entry === "file") {
    writeFileSync(entry, "");
  } else if (history.entry === "link to a directory") {
    symlinkSync(join(directory, "nested"), entry, "junction");
  }

  const { renamedDirectory } = await serveEvents();
  const details =
    history.watched === "no details" ? undefined : { watchedPath: watchedPaths[history.watched] };
  let counts: unknown;

  // A notification serve can't read must not throw: it would reject the watcher's listener.
  try {
    counts = await renamedDirectory({ event: history.event, name: names[history.name], details }, [
      root,
    ]);
  } catch (error) {
    counts = `threw ${error instanceof Error ? error.message : String(error)}`;
  }

  observe("counts", counts);
}

oracleProperty({
  id: "serve counts a native rename only for a directory inside the scan root",
  law: {
    statement:
      "For every native watcher notification, it is an accepted signal exactly when it is a rename whose name is one child segment other than . or .., whose absolute watched path lies inside the scan root (the root included), and whose entry lstat finds a directory.",
    authority: "SPEC §13 item 5 (Windows' native rename notifications).",
    limits:
      "Whether the builder listens for it, only on win32, and drops it after a stop (serve.test.mjs); lstat errors other than a missing entry.",
  },
  owns: ["src/builders/serve-events.ts#renamedDirectory"],
  histories: {
    arbitrary: renameArbitrary,
    runs: 60,
    fixedSeeds: [1],
    bases: 1,
    states: [
      "a directory renamed in the root",
      "a directory renamed below it",
      "a renamed file",
      "a renamed link to a directory",
      "a renamed missing entry",
      "a rename outside the root or without its path",
      "a name that isn't one child segment",
    ],
    constructed: [
      {
        name: "a directory renamed below the root",
        enters: ["a directory renamed below it"],
        build: (): RenameHistory => ({
          event: "rename",
          name: "entry",
          watched: "inside",
          entry: "directory",
        }),
      },
      {
        name: "a directory renamed in the root",
        enters: ["a directory renamed in the root"],
        build: (): RenameHistory => ({
          event: "rename",
          name: "entry",
          watched: "root",
          entry: "directory",
        }),
      },
      {
        name: "a file renamed in the root",
        enters: ["a renamed file"],
        build: (): RenameHistory => ({
          event: "rename",
          name: "entry",
          watched: "root",
          entry: "file",
        }),
      },
      {
        name: "a rename whose entry is gone",
        enters: ["a renamed missing entry"],
        build: (): RenameHistory => ({
          event: "rename",
          name: "entry",
          watched: "inside",
          entry: "absent",
        }),
      },
      {
        name: "a rename without details",
        enters: ["a rename outside the root or without its path"],
        build: (): RenameHistory => ({
          event: "rename",
          name: "entry",
          watched: "no details",
          entry: "directory",
        }),
      },
      {
        name: "a link to a directory renamed in the root",
        enters: ["a renamed link to a directory"],
        build: (): RenameHistory => ({
          event: "rename",
          name: "entry",
          watched: "root",
          entry: "link to a directory",
        }),
      },
      {
        name: "a directory renamed outside the root",
        enters: ["a rename outside the root or without its path"],
        build: (): RenameHistory => ({
          event: "rename",
          name: "entry",
          watched: "outside",
          entry: "directory",
        }),
      },
      {
        name: "a rename of the parent segment",
        enters: ["a name that isn't one child segment"],
        build: (): RenameHistory => ({
          event: "rename",
          name: "..",
          watched: "root",
          entry: "directory",
        }),
      },
    ],
  },
  model: renameModel,
  reached: (_history, _trace, expected) => expected.notes,
  driver: inWorkspace(renameDriver),
  check: (_history, trace, expected) =>
    differs("counts", renameLaw, valueAt(trace, "counts"), expected.counts, "whether it counts") ??
    pass,
  calibrations: [
    {
      name: "a renamed directory below the root that doesn't count",
      law: renameLaw,
      history: { constructed: "a directory renamed below the root" },
      corrupt: (trace) => replace(trace, "counts", false),
    },
    {
      name: "a link that counts",
      law: renameLaw,
      history: { constructed: "a link to a directory renamed in the root" },
      corrupt: (trace) => replace(trace, "counts", true),
    },
    {
      name: "a rename outside the root that counts",
      law: renameLaw,
      history: { constructed: "a directory renamed outside the root" },
      corrupt: (trace) => replace(trace, "counts", true),
    },
    {
      name: "the parent segment that counts",
      law: renameLaw,
      history: { constructed: "a rename of the parent segment" },
      corrupt: (trace) => replace(trace, "counts", true),
    },
  ],
});
