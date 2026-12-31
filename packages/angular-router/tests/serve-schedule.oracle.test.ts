/**
 * This oracle owns when `ng serve`'s regeneration passes start, checked on the start instants,
 * stop checks, compiler state reuse, failure logs, cancellations and teardown of the serve builder run through Architect. It owns the
 * pass scheduling in `src/builders/serve.ts`: `startPass`, `passEnded`, `edited`, `schedule`,
 * `settle` and `stop`, and the effect of a regular stylesheet in `changed` on a queued pass.
 *
 * ```ts
 * // a pass runs from 152 to 330; page.ts is saved at 160 and again at 320
 * ng serve // → the next pass starts at 470: free, and 150 ms after the latest accepted save
 * // the same history without the save at 320
 * ng serve // → the next pass starts at 330, as the generator frees up
 * // a later pass fails, or serve stops while a pass runs
 * ng serve // → its error is logged once and the queued pass still runs; after a stop, none starts
 * ```
 *
 * Why does a pass that has already waited long enough wait again? An editor can save a route in
 * two writes. If the pass queued behind a busy generator started the moment the generator freed
 * up, it could read the first half of a save whose own event arrived 10 ms earlier, log TS1005
 * and only recover on the next pass.
 *
 * Even an ordinary save needs a callable stop check so the generator can publish its edits.
 * Every pass receives the same compiler state within one serve session. Clearing its contents
 * after a failure still lets the next pass start fresh.
 *
 * Three things decide a start. The quiet period: every accepted change restarts a 150 ms wait: a
 * signal (a watcher event serve doesn't skip, or a change the 500 ms config check reports) or an
 * echo (an event for a file the latest pass wrote, which by itself owes no pass). The free
 * generator: one pass at a time, so a signal during a pass needs exactly one more after it. And
 * coverage: a pass covers every signal delivered before it started, so the next one is owed only
 * for signals after that.
 *
 * The law, passes start at the first allowed instant: for every ordered history of accepted
 * signals, echoes, skipped marked writes, pass completions, failures and stops, a later pass
 * starts at the first instant when serve isn't stopped, no pass runs, a signal arrived since the
 * last pass started, and the latest signal or echo is at least 150 ms old; never at another
 * instant, one at a time. A failed later pass logs its error once and serving continues; a failed
 * initial pass logs its error, emits `{ success: false }`, completes and never serves; a stop
 * cancels the running pass, starts nothing more, closes the watcher, the config check and the dev
 * server, and its teardown ends once the cancelled pass has returned (SPEC §13 items 2–9; decision
 * by Theophilos Matzavinos (GitHub theo-matzavinos), 16 December 2026: one follow-up when the
 * current pass has finished and the latest accepted change has been quiet for 150 ms, whichever
 * is later, with no fresh wait after the generator frees up).
 * On 31 December 2026, Theophilos Matzavinos also required all passes in one serve session
 * to receive the same compiler state and each pass to receive a callable stop check.
 *
 * How the oracle knows: the model steps an ideal clock through the plan's instants (each config
 * check, the end of the latest signal's quiet period, each pass's end and each action) and starts
 * a pass whenever the rule holds; it never reads production. The driver runs the real builder with
 * the harness's clock (`serve-oracle.ts`), emits each edit as a watcher event, rewrites the
 * tsconfig with a new size for a config change, writes a marked `route.generated.ts` for a marked
 * write, emits an event for `a/route.ts` for an echo, and returns each pass after the plan's
 * duration. The generator stand-in captures the compiler state at each pass start. After teardown
 * the driver checks that the first pass received state and every later pass received that object.
 * It records any pass missing a callable stop check, even when no stop interrupts the pass.
 * Each success writes `a/route.ts`. A regular stylesheet can be skipped only while
 * idle after a success. The driver observes every start
 * instant, every logged error, which passes saw the stop, the dev server's start and stop, the
 * builder's outputs, what stays open after teardown, how many passes still ran when it ended, and
 * any state serve never reached. At one instant the config check and the end of a quiet
 * period fire before a pass returns, and both before the plan's actions.
 *
 * Limits: real watcher delivery and native timing (`serve-echoes.test.mjs`), Architect validation,
 * locale tables and startup races (`serve.test.mjs`); a pass that fails after a stop, which the
 * driver returns successfully; a config check and a quiet period ending at the same instant, whose
 * order the contract doesn't fix, which the grammar excludes; other event filtering, judged by
 * `serve-events.oracle.test.ts`; Launch's own scheduler and its lock retry, judged by Launch's
 * `serve.test.mjs`.
 */
import { differs, oracleProperty, pass, type Observation } from "@tanstack/oracles";
import fc from "fast-check";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  closeServe,
  flush,
  openServe,
  Stuck,
  until,
  inWorkspace,
  type Pass,
  type Session,
} from "./serve-oracle.js";
const law = "passes start at the first allowed instant";

// SPEC §13 item 5: the quiet period; item 5 and `watchConfigInputs`: the check's interval.
const quiet = 150;
const checkEvery = 500;
// The harness starts serve, and the config check with it, this long before the watcher is ready,
// so the check runs at 200, 700, 1200, ... of the history's clock, where 0 is `ready`.
const startup = -300;
const firstCheck = startup + checkEvery;
// A later pass the plan doesn't describe takes this long and succeeds.
const otherPass = { duration: 100, fails: false };

type Kind = "edit" | "asset" | "config" | "marked" | "echo" | "stop";

interface Action {
  at: number;
  kind: Kind;
}

interface Outcome {
  duration: number;
  fails: boolean;
}

interface ScheduleHistory {
  /** An edit before the watcher is ready, at this instant of the startup, or none. */
  early: number | null;
  initial: Outcome;
  /** The later passes, in start order. */
  later: Outcome[];
  actions: Action[];
}

interface Plan extends ScheduleHistory {
  /** After every action and every pass the actions can cause, serve is stopped here. */
  horizon: number;
}

/** What the law owes, from the plan alone. */
interface Expected {
  starts: number[];
  errors: { at: number; message: string }[];
  cancelled: number[];
  served: number[];
  outputs: { success: boolean }[];
  completedBeforeStop: boolean;
  /** Model-only: how the history met the law, for reach. */
  notes: Set<string>;
}

const failure = (index: number) => `pass ${index} failed`;

function outcome(plan: Plan, index: number): Outcome {
  if (index === 0) {
    return plan.initial;
  }

  return plan.later[index - 1] ?? otherPass;
}

/**
 * Steps an ideal clock through every instant where the law can change its answer: each action,
 * each pass's end, the end of the latest signal's quiet period and each config check. At one
 * instant the check comes first, then a start the quiet period allows, then a pass that ends (and
 * a start that allows), then the plan's actions in order. Nothing that happens at an instant can
 * make something else due at that same instant: a pass lasts at least 1 ms and a signal's quiet
 * period 150.
 */
function model(plan: Plan): Expected {
  const expected: Expected = {
    starts: [0],
    errors: [],
    cancelled: [],
    served: [],
    outputs: [],
    completedBeforeStop: false,
    notes: new Set(),
  };
  // The running pass: its index, when it ends, and the signals delivered while it ran.
  let running: { index: number; end: number; signals: number[] } | undefined = {
    index: 0,
    end: plan.initial.duration,
    signals: [],
  };
  let stopped = false;
  // The instants of the signals since the last pass started.
  let uncovered: number[] = [];
  // The latest accepted change: a signal, or an echo of the latest pass's write. A queued pass
  // waits until it's 150 ms old.
  let latestAccepted = -Infinity;
  // Whether the latest completed pass wrote route.ts and no pass runs: an event for it is an echo.
  let wrote = false;
  // A signal during a pass can finish its quiet period while the generator is busy.
  // Until the owed pass starts, even a stylesheet edit counts as another signal.
  let rerunDue = false;
  // Whether a config input changed after the latest baseline, which each pass's refresh and each
  // check take.
  let configChanged = false;

  if (plan.early !== null) {
    expected.notes.add("an edit before the watcher is ready");
  }

  function startIfAllowed(at: number): void {
    const latest = uncovered.at(-1);

    if (stopped || running !== undefined || latest === undefined || at < latestAccepted + quiet) {
      return;
    }

    const index = expected.starts.length;

    for (let next = 1; next < uncovered.length; next++) {
      const moved = uncovered[next] < uncovered[next - 1] + quiet && at === latestAccepted + quiet;

      if (moved) {
        expected.notes.add("a later signal moves the quiet period");
      }
    }

    if (configChanged) {
      expected.notes.add("a pass reads a config change before the check sees it");
    }

    expected.starts.push(at);
    running = { index, end: at + outcome(plan, index).duration, signals: [] };
    wrote = false;
    rerunDue = false;
    uncovered = [];
    configChanged = false;
  }

  function signal(at: number): void {
    if (stopped) {
      return;
    }

    uncovered.push(at);
    latestAccepted = at;
    running?.signals.push(at);
  }

  function end(at: number): void {
    const ended = running!;
    const { fails } = outcome(plan, ended.index);

    running = undefined;

    if (stopped) {
      expected.cancelled.push(ended.index);

      return;
    }

    wrote = !fails;

    if (uncovered.length > 0) {
      rerunDue = uncovered.some((time, index) => time + quiet <= (uncovered[index + 1] ?? at));
      const latest = latestAccepted;

      if (latest + quiet > at) {
        expected.notes.add(
          rerunDue
            ? "a queued pass waits for a newer change still settling"
            : "a change during a pass goes quiet after it",
        );
      }

      if (latest + quiet === at) {
        expected.notes.add("the latest change goes quiet as the generator frees up");
      }

      if (latest + quiet === at + 1) {
        expected.notes.add(
          "the generator frees up one instant before the latest change goes quiet",
        );
      }

      if (latest + quiet < at) {
        expected.notes.add("the generator frees up after the latest change went quiet");
      }
    }

    if (ended.index === 0) {
      if (fails) {
        expected.errors.push({ at, message: failure(0) });
        expected.outputs.push({ success: false });
        expected.completedBeforeStop = true;
        expected.notes.add("the initial pass fails");
        stopped = true;

        return;
      }

      expected.served.push(at);

      if (ended.signals.length > 0) {
        expected.notes.add("an edit during the initial pass");
      }
    } else if (fails) {
      expected.errors.push({ at, message: failure(ended.index) });
      expected.notes.add(
        uncovered.length > 0
          ? "a later pass fails with a change queued behind it"
          : "a later pass fails",
      );
    }

    startIfAllowed(at);
  }

  function act(action: Action): void {
    if (action.kind === "edit") {
      signal(action.at);

      return;
    }

    if (action.kind === "asset") {
      if (running !== undefined || rerunDue || !wrote) {
        if (rerunDue && !stopped) {
          expected.notes.add("a stylesheet edit while a queued pass waits");
        }

        signal(action.at);
      } else if (!stopped && uncovered.length > 0) {
        expected.notes.add("a stylesheet edit while only an idle burst settles");
      }

      return;
    }

    if (action.kind === "config") {
      configChanged ||= !stopped;

      return;
    }

    if (action.kind === "echo") {
      if (stopped) {
        return;
      }

      // While a pass runs, or after a failed one, no write is on record: the event is a signal.
      if (!wrote) {
        expected.notes.add("an event for route.ts with no write on record");
        signal(action.at);

        return;
      }

      expected.notes.add(
        uncovered.length > 0 ? "an echo moves a queued pass's quiet period" : "an echo alone",
      );
      latestAccepted = action.at;

      return;
    }

    if (action.kind === "marked") {
      if (running !== undefined || uncovered.length > 0) {
        expected.notes.add("a marked write while a pass runs or is owed");
      }

      return;
    }

    if (stopped) {
      return;
    }

    if (running !== undefined) {
      expected.notes.add("stop while a pass runs");
    } else if (uncovered.length > 0) {
      expected.notes.add("stop while a change settles");
    }

    stopped = true;
  }

  let at = -1;
  let nextAction = 0;

  for (;;) {
    const candidates: number[] = [];

    if (nextAction < plan.actions.length) {
      candidates.push(plan.actions[nextAction].at);
    }

    if (running !== undefined) {
      candidates.push(running.end);
    }

    if (!stopped) {
      const checksSoFar = Math.max(0, Math.floor((at - firstCheck) / checkEvery) + 1);

      candidates.push(firstCheck + checksSoFar * checkEvery, plan.horizon);

      if (uncovered.length > 0) {
        candidates.push(latestAccepted + quiet);
      }
    }

    let next = Infinity;

    for (const candidate of candidates) {
      if (candidate > at && candidate < next) {
        next = candidate;
      }
    }

    if (next === Infinity) {
      return expected;
    }

    at = next;

    const isCheck = !stopped && at >= firstCheck && (at - firstCheck) % checkEvery === 0;

    if (isCheck && configChanged) {
      configChanged = false;
      expected.notes.add("a config check reports a change");
      signal(at);
    }

    startIfAllowed(at);

    if (running?.end === at) {
      end(at);
    }

    while (nextAction < plan.actions.length && plan.actions[nextAction].at === at) {
      act(plan.actions[nextAction]);
      nextAction++;
    }

    if (at === plan.horizon) {
      stopped = true;
    }
  }
}

// The instants an edit can't take: its quiet period would end at a config check (200 + 500k), and
// the contract doesn't order the two.
const tied = [50, 550, 1050];
const latestAction = 1500;
// A pass can keep the generator busy this long.
const longestPass = 800;

/** An instant in [0, 1500] other than `tied`, drawn as its rank among them. */
const instant = fc.integer({ min: 0, max: latestAction - tied.length }).map(
  (rank) => {
    let at = rank;

    for (const excluded of tied) {
      if (at >= excluded) {
        at++;
      }
    }

    return at;
  },
  (value) => {
    if (typeof value !== "number" || tied.includes(value)) {
      throw new Error(`${String(value)} is no instant of the grammar`);
    }

    let rank = value;

    for (const excluded of tied) {
      if (value > excluded) {
        rank--;
      }
    }

    return rank;
  },
);

const passOutcome = fc.record({
  duration: fc.integer({ min: 1, max: longestPass }),
  fails: fc.boolean(),
});

const arbitrary: fc.Arbitrary<ScheduleHistory> = fc.record({
  early: fc.option(fc.integer({ min: startup + 1, max: -1 }), { nil: null }),
  initial: passOutcome,
  later: fc.array(passOutcome, { maxLength: 5 }),
  actions: fc.array(
    fc.record({
      at: instant,
      kind: fc.oneof(
        { arbitrary: fc.constant<Kind>("edit"), weight: 6 },
        { arbitrary: fc.constant<Kind>("config"), weight: 2 },
        { arbitrary: fc.constant<Kind>("marked"), weight: 2 },
        { arbitrary: fc.constant<Kind>("echo"), weight: 2 },
        { arbitrary: fc.constant<Kind>("stop"), weight: 1 },
        { arbitrary: fc.constant<Kind>("asset"), weight: 1 },
      ),
    }),
    { maxLength: 8 },
  ),
});

/** The actions in time order (equal instants keep the history's order), and the horizon. */
function resolveHistory(history: ScheduleHistory): Plan {
  const actions = history.actions
    .map((action, order) => ({ action, order }))
    .sort((a, b) => a.action.at - b.action.at || a.order - b.order)
    .map(({ action }) => action);
  let last = 0;

  for (const action of actions) {
    last = Math.max(last, action.at);
  }

  // Past every pass the actions can cause: a config change reported at the next check, its quiet
  // period, and the longest passes before and after it.
  return { ...history, actions, horizon: last + checkEvery + quiet + 6 * longestPass };
}

const marker = "// @loozo/angular-router routegen: owned route.generated.ts";

/**
 * Runs the plan through the real builder: the clock moves to the earliest of the next timer, the
 * next end of a running pass and the next action, in that order at one instant, and serve is
 * stopped at the horizon unless the plan stopped it.
 */
async function drive(
  root: string,
  plan: Plan,
  observe: (checkpoint: string, value: unknown) => void,
) {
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
  const page = resolve(root, "src/routes/page.ts");
  // Every successful pass writes this definition, with its own bytes.
  const definition = resolve(root, "src/routes/a/route.ts");
  const ends = new Map<Pass, number>();
  const cancelled: number[] = [];
  let mostAtOnce = 0;
  let configWrites = 0;
  let stopping: Promise<void> | undefined;
  let completedBeforeStop = false;
  // Passes still running when serve's teardown resolved.
  let runningAtTeardown: number | undefined;
  let teardownError: string | undefined;

  function track(): void {
    for (const started of scenario.passes) {
      if (ends.has(started)) {
        continue;
      }

      if (scenario.passes.length > 40) {
        throw new Stuck("rest within 40 passes");
      }

      let atOnce = 0;

      for (const other of scenario.passes) {
        if (!other.settled) {
          atOnce++;
        }
      }

      mostAtOnce = Math.max(mostAtOnce, atOnce);
      ends.set(started, started.startedAt + outcome(plan, started.index).duration);
    }
  }

  async function advanceTo(at: number): Promise<void> {
    while (clock.next() <= at) {
      clock.fire();
      await flush();
    }

    clock.now = at;
  }

  function stop(): void {
    completedBeforeStop = scenario.done;
    stopping = session.stop();
    void stopping.then(
      () => {
        runningAtTeardown = scenario.passes.filter((started) => !started.settled).length;
      },
      (error: unknown) => {
        teardownError = String(error);
        runningAtTeardown = -1;
      },
    );
  }

  try {
    if (plan.early !== null) {
      await advanceTo(plan.early);
      session.watcher().emit("all", "change", page);
      await flush();
    }

    await advanceTo(0);
    session.watcher().emit("ready");
    await until(() => scenario.passes.length === 1, "the initial pass");

    let nextAction = 0;

    for (;;) {
      track();

      let nextEnd: Pass | undefined;

      for (const [started, end] of ends) {
        const isEarlier = nextEnd === undefined || end < ends.get(nextEnd)!;

        if (!started.settled && isEarlier) {
          nextEnd = started;
        }
      }

      const endAt = nextEnd === undefined ? Infinity : ends.get(nextEnd)!;
      const actionAt = plan.actions[nextAction]?.at ?? Infinity;
      const horizonAt = stopping === undefined ? plan.horizon : Infinity;
      const at = Math.min(clock.next(), endAt, actionAt, horizonAt);

      if (at === Infinity) {
        break;
      }

      if (at > plan.horizon + 10 * checkEvery) {
        throw new Stuck(`rest by its horizon: work was due at ${at}`);
      }

      if (clock.next() === at) {
        clock.fire();
      } else if (endAt === at) {
        clock.now = at;

        const ending = nextEnd!;

        if (typeof ending.isStopped === "function" && ending.isStopped()) {
          cancelled.push(ending.index);
        }

        if (stopping === undefined && outcome(plan, ending.index).fails) {
          ending.reject(new Error(failure(ending.index)));
        } else {
          const bytes = `export const pass = ${ending.index};\n`;

          writeFileSync(definition, bytes);
          ending.publish(new Map([[definition, bytes]]));
        }

        await flush();

        if (ending.index === 0 && stopping === undefined && !outcome(plan, 0).fails) {
          await until(() => scenario.servers.length > 0, "the dev server");
        }
      } else if (actionAt === at) {
        clock.now = at;

        const { kind } = plan.actions[nextAction];

        nextAction++;

        if (kind === "edit") {
          session.watcher().emit("all", "change", page);
        } else if (kind === "asset") {
          const sheet = resolve(root, "src/routes/page.css");

          writeFileSync(sheet, "body {}");
          session.watcher().emit("all", "change", sheet);
        } else if (kind === "config") {
          // A new size, so the config check's signature differs whatever the clock's resolution.
          configWrites++;
          writeFileSync(
            resolve(root, "tsconfig.json"),
            `{ "compilerOptions": {} }${" ".repeat(configWrites)}\n`,
          );
        } else if (kind === "echo") {
          session.watcher().emit("all", "change", definition);
        } else if (kind === "marked") {
          const route = resolve(root, "src/routes/a/route.generated.ts");

          writeFileSync(route, `export const route = ${configWrites};\n${marker}\n`);
          session.watcher().emit("all", "change", route);
        } else if (stopping === undefined) {
          stop();
        }
      } else {
        clock.now = at;
        stop();
      }

      await flush();
    }

    await until(() => runningAtTeardown !== undefined, "the end of its teardown");
    await flush();

    observe(
      "starts",
      scenario.passes.map((started) => started.startedAt),
    );
    const first = scenario.passes[0]?.compilerState;
    observe(
      "shared compiler state",
      first !== undefined && scenario.passes.every((pass) => pass.compilerState === first),
    );
    observe(
      "passes without a stop check",
      scenario.passes
        .filter((pass) => typeof pass.isStopped !== "function")
        .map((pass) => pass.index),
    );
    observe("errors", scenario.errors);
    observe("cancelled", cancelled);
    observe(
      "served",
      scenario.servers.map((server) => server.startedAt),
    );
    observe("dev server stops", scenario.devServerStops);
    observe("outputs", scenario.outputs);
    observe("completed before stop", completedBeforeStop);
    observe("passes at once", mostAtOnce);
    observe("left open", { watcher: !session.watcher().closed, timers: clock.pending });
    observe("running at teardown", runningAtTeardown);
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

function check(_plan: Plan, trace: readonly Observation[], expected: Expected) {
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
    differs("passes at once", law, valueAt(trace, "passes at once"), 1, "one pass at a time") ??
    differs("errors", law, valueAt(trace, "errors"), expected.errors, "each logged error") ??
    differs(
      "shared compiler state",
      law,
      valueAt(trace, "shared compiler state"),
      true,
      "the same compiler state throughout the serve session",
    ) ??
    differs(
      "passes without a stop check",
      law,
      valueAt(trace, "passes without a stop check"),
      [],
      "a callable stop check on every pass",
    ) ??
    differs(
      "cancelled",
      law,
      valueAt(trace, "cancelled"),
      expected.cancelled,
      "the passes the stop cancelled",
    ) ??
    differs(
      "served",
      law,
      valueAt(trace, "served"),
      expected.served,
      "when the dev server started",
    ) ??
    differs(
      "dev server stops",
      law,
      valueAt(trace, "dev server stops"),
      expected.served.length,
      "each dev server stopped once at teardown",
    ) ??
    differs("outputs", law, valueAt(trace, "outputs"), expected.outputs, "the builder's outputs") ??
    differs(
      "completed before stop",
      law,
      valueAt(trace, "completed before stop"),
      expected.completedBeforeStop,
      "whether serve ended on its own",
    ) ??
    differs(
      "left open",
      law,
      valueAt(trace, "left open"),
      { watcher: false, timers: 0 },
      "the watcher, config check and quiet period after teardown",
    ) ??
    differs(
      "running at teardown",
      law,
      valueAt(trace, "running at teardown"),
      0,
      "a teardown that waits for the running pass",
    ) ??
    pass
  );
}

const edits = (...instants: number[]): Action[] =>
  instants.map((at) => ({ at, kind: "edit" as const }));

const history = (change: Partial<ScheduleHistory>): ScheduleHistory => ({
  early: null,
  initial: { duration: 1, fails: false },
  later: [],
  actions: [],
  ...change,
});

// Pass 1 runs from 152; page.ts is saved at 160, during it.
const queued = (duration: number, ...more: Action[]): ScheduleHistory =>
  history({
    later: [{ duration, fails: false }],
    actions: [...edits(2, 160), ...more],
  });

const replace = (trace: readonly Observation[], checkpoint: string, value: unknown) =>
  trace.map((observation) =>
    observation.checkpoint === checkpoint ? { ...observation, value } : observation,
  );

oracleProperty({
  id: "serve passes start at the first allowed instant",
  law: {
    statement:
      "For every ordered history of accepted signals (watcher edits and config check reports), echoes, skipped marked writes, pass completions, failures and stops, a later pass starts at the first instant when serve isn't stopped, no pass runs, a signal arrived since the last pass started and the latest signal or echo of the latest pass's write is at least 150 ms old, and at no other instant, one at a time. Every pass receives a callable stop check and the same compiler state within a serve session. A failed later pass logs its error once and serving continues; a failed initial pass logs its error, emits { success: false }, completes and never serves; a stop cancels the running pass, starts nothing more and closes the watcher, the config check and the dev server, and its teardown ends once the cancelled pass has returned.",
    authority:
      "SPEC §13 items 2–9; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 16 December 2026: one follow-up starts when the current pass has finished and the latest accepted change has been quiet for 150 ms, whichever is later, with no fresh wait once the generator is free. On 31 December 2026, Theophilos Matzavinos required a callable stop check on every pass and the same compiler state across passes in one serve session.",
    limits:
      "Real watcher delivery and native timing (serve-echoes.test.mjs); Architect validation, locale tables and startup races (serve.test.mjs); a pass failing after a stop, which the driver returns successfully; a config check and a quiet period ending at one instant, which the grammar excludes; other event filtering (serve-events.oracle.test.ts); Launch's own scheduler and lock retry (Launch serve.test.mjs).",
  },
  owns: [
    "src/builders/serve.ts#startPass",
    "src/builders/serve.ts#passEnded",
    "src/builders/serve.ts#edited",
    "src/builders/serve.ts#changed",
    "src/builders/serve.ts#schedule",
    "src/builders/serve.ts#settle",
    "src/builders/serve.ts#stop",
  ],
  histories: {
    arbitrary,
    runs: 25,
    fixedSeeds: [1],
    bases: 1,
    states: [
      "a queued pass waits for a newer change still settling",
      "a change during a pass goes quiet after it",
      "the latest change goes quiet as the generator frees up",
      "the generator frees up one instant before the latest change goes quiet",
      "the generator frees up after the latest change went quiet",
      "a later signal moves the quiet period",
      "a config check reports a change",
      "a pass reads a config change before the check sees it",
      "a marked write while a pass runs or is owed",
      "a later pass fails with a change queued behind it",
      "a later pass fails",
      "a stylesheet edit while a queued pass waits",
      "a stylesheet edit while only an idle burst settles",
      "the initial pass fails",
      "an edit during the initial pass",
      "an edit before the watcher is ready",
      "stop while a pass runs",
      "stop while a change settles",
      "an echo moves a queued pass's quiet period",
      "an echo alone",
      "an event for route.ts with no write on record",
    ],
    constructed: [
      {
        name: "a newer save while a queued pass waits",
        enters: ["a queued pass waits for a newer change still settling"],
        build: (): ScheduleHistory => queued(178, ...edits(320)),
      },
      {
        name: "no newer save",
        enters: ["the generator frees up after the latest change went quiet"],
        build: (): ScheduleHistory => queued(178),
      },
      {
        name: "only the newer save",
        enters: ["a change during a pass goes quiet after it"],
        build: (): ScheduleHistory =>
          history({ later: [{ duration: 178, fails: false }], actions: edits(2, 320) }),
      },
      {
        name: "free one instant before the newer save goes quiet",
        enters: ["the generator frees up one instant before the latest change goes quiet"],
        build: (): ScheduleHistory => queued(317, ...edits(320)),
      },
      {
        name: "free as the newer save goes quiet",
        enters: ["the latest change goes quiet as the generator frees up"],
        build: (): ScheduleHistory => queued(318, ...edits(320)),
      },
      {
        name: "free one instant after the newer save goes quiet",
        enters: ["the generator frees up after the latest change went quiet"],
        build: (): ScheduleHistory => queued(319, ...edits(320)),
      },
      {
        name: "a third save moves the quiet period",
        enters: [
          "a later signal moves the quiet period",
          "a queued pass waits for a newer change still settling",
        ],
        build: (): ScheduleHistory => queued(208, ...edits(320, 350)),
      },
      {
        name: "a config check reports the newer change",
        enters: [
          "a config check reports a change",
          "a queued pass waits for a newer change still settling",
        ],
        build: (): ScheduleHistory => queued(600, { at: 560, kind: "config" }),
      },
      {
        name: "a pass reads a config change first",
        enters: ["a pass reads a config change before the check sees it"],
        build: (): ScheduleHistory =>
          history({ actions: [...edits(2), { at: 100, kind: "config" }] }),
      },
      {
        name: "a marked write while a pass is queued",
        enters: ["a marked write while a pass runs or is owed"],
        build: (): ScheduleHistory => queued(178, { at: 320, kind: "marked" }),
      },
      {
        name: "a failed pass with a rerun already due and no newer save",
        enters: ["a later pass fails with a change queued behind it"],
        build: (): ScheduleHistory => ({
          ...queued(178),
          later: [{ duration: 178, fails: true }],
        }),
      },
      {
        name: "a stylesheet edit after recovery is inert again",
        enters: ["a later pass fails"],
        build: (): ScheduleHistory =>
          history({
            later: [{ duration: 50, fails: true }],
            actions: [...edits(2, 220), { at: 500, kind: "asset" }],
          }),
      },
      {
        name: "a stylesheet edit moves a waiting rerun",
        enters: ["a stylesheet edit while a queued pass waits"],
        build: (): ScheduleHistory => queued(178, ...edits(320), { at: 400, kind: "asset" }),
      },
      {
        name: "a stylesheet edit leaves an idle burst alone",
        enters: ["a stylesheet edit while only an idle burst settles"],
        // The extra save at 270 interrupts the delay for the edit at 160. Nothing went
        // quiet before this pass ended, so the stylesheet leaves the deadline at 470.
        build: (): ScheduleHistory => queued(178, ...edits(270, 320), { at: 400, kind: "asset" }),
      },
      {
        name: "a failed pass with a newer save queued behind it",
        enters: ["a later pass fails with a change queued behind it"],
        build: (): ScheduleHistory => ({
          ...queued(178, ...edits(320)),
          later: [{ duration: 178, fails: true }],
        }),
      },
      {
        name: "a failed initial pass",
        enters: ["the initial pass fails"],
        build: (): ScheduleHistory =>
          history({ initial: { duration: 100, fails: true }, actions: edits(40, 200) }),
      },
      {
        name: "an edit during the initial pass",
        enters: ["an edit during the initial pass"],
        build: (): ScheduleHistory =>
          history({ initial: { duration: 300, fails: false }, actions: edits(20) }),
      },
      {
        name: "a newer save delays the rerun after startup and again after that rerun",
        enters: [
          "an edit during the initial pass",
          "a queued pass waits for a newer change still settling",
        ],
        // The initial pass ends at 180 and the next runs from 320 to 620.
        // Each has a settled edit and another save in its last 150 ms.
        build: (): ScheduleHistory =>
          history({
            initial: { duration: 180, fails: false },
            later: [{ duration: 300, fails: false }],
            actions: edits(10, 170, 340, 570),
          }),
      },
      {
        name: "an edit before the watcher is ready",
        enters: ["an edit before the watcher is ready"],
        build: (): ScheduleHistory => history({ early: -100, actions: edits(400) }),
      },
      {
        name: "an echo while a queued pass waits",
        enters: [
          "an echo moves a queued pass's quiet period",
          "a queued pass waits for a newer change still settling",
        ],
        build: (): ScheduleHistory => queued(178, ...edits(320), { at: 400, kind: "echo" }),
      },
      {
        name: "an echo after a pass",
        enters: ["an echo alone"],
        build: (): ScheduleHistory =>
          history({
            later: [{ duration: 100, fails: false }],
            actions: [...edits(2), { at: 400, kind: "echo" }],
          }),
      },
      {
        name: "an event for route.ts while a pass runs",
        enters: ["an event for route.ts with no write on record"],
        build: (): ScheduleHistory =>
          history({
            later: [{ duration: 300, fails: false }],
            actions: [...edits(2), { at: 200, kind: "echo" }],
          }),
      },
      {
        name: "stop before a queued pass",
        enters: ["stop while a pass runs"],
        build: (): ScheduleHistory => queued(178, ...edits(320), { at: 325, kind: "stop" }),
      },
      {
        name: "stop while a save settles",
        enters: ["stop while a change settles"],
        build: (): ScheduleHistory =>
          history({ actions: [...edits(10), { at: 100, kind: "stop" }] }),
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
      name: "an edit pass missing its stop check",
      law,
      history: { constructed: "a newer save while a queued pass waits" },
      corrupt: (trace) => replace(trace, "passes without a stop check", [1]),
    },
    {
      name: "a later pass receiving fresh compiler state",
      law,
      history: { constructed: "a newer save while a queued pass waits" },
      corrupt: (trace) => replace(trace, "shared compiler state", false),
    },
    {
      name: "a queued pass that starts as soon as the generator frees up",
      law,
      history: { constructed: "a newer save while a queued pass waits" },
      corrupt: (trace) => replace(trace, "starts", [0, 152, 330, 470]),
    },
    {
      name: "a queued pass that drops the newer save's quiet period",
      law,
      history: { constructed: "a newer save while a queued pass waits" },
      corrupt: (trace) => replace(trace, "starts", [0, 152, 330]),
    },
    {
      name: "a fresh quiet period once the generator frees up",
      law,
      history: { constructed: "free one instant after the newer save goes quiet" },
      corrupt: (trace) => replace(trace, "starts", [0, 152, 621]),
    },
    {
      name: "a pass that keeps the earlier quiet period",
      law,
      history: { constructed: "a third save moves the quiet period" },
      corrupt: (trace) => replace(trace, "starts", [0, 152, 470]),
    },
    {
      name: "a config check every 499 ms",
      law,
      history: { constructed: "a config check reports the newer change" },
      corrupt: (trace) => replace(trace, "starts", [0, 152, 849]),
    },
    {
      name: "a failed pass that drops the pass queued behind it",
      law,
      history: { constructed: "a failed pass with a rerun already due and no newer save" },
      corrupt: (trace) => replace(trace, "starts", [0, 152]),
    },
    {
      name: "a stylesheet edit ignored while a rerun waits",
      law,
      history: { constructed: "a stylesheet edit moves a waiting rerun" },
      corrupt: (trace) => replace(trace, "starts", [0, 152, 470]),
    },
    {
      name: "a failed pass whose error is lost",
      law,
      history: { constructed: "a failed pass with a newer save queued behind it" },
      corrupt: (trace) => replace(trace, "errors", []),
    },
    {
      name: "a queued pass that ignores the echo's quiet period",
      law,
      history: { constructed: "an echo while a queued pass waits" },
      corrupt: (trace) => replace(trace, "starts", [0, 152, 470]),
    },
    {
      name: "an echo of unchanged bytes that runs a pass",
      law,
      history: { constructed: "an echo after a pass" },
      corrupt: (trace) => replace(trace, "starts", [0, 152, 550]),
    },
    {
      name: "an event while a pass runs taken for an echo",
      law,
      history: { constructed: "an event for route.ts while a pass runs" },
      corrupt: (trace) => replace(trace, "starts", [0, 152]),
    },
    {
      name: "a teardown that never ends",
      law,
      history: { constructed: "stop before a queued pass" },
      corrupt: (trace) => [...trace, { checkpoint: "stuck", value: "the end of its teardown" }],
    },
    {
      name: "a teardown that leaves the running pass behind",
      law,
      history: { constructed: "stop before a queued pass" },
      corrupt: (trace) => replace(trace, "running at teardown", 1),
    },
    {
      name: "a dev server stopped twice",
      law,
      history: { constructed: "stop before a queued pass" },
      corrupt: (trace) => replace(trace, "dev server stops", 2),
    },
    {
      name: "a timer callback that throws",
      law,
      history: { constructed: "an echo after a pass" },
      corrupt: (trace) => replace(trace, "failures", { teardown: undefined, timers: ["thrown"] }),
    },
    {
      name: "a pass after stop",
      law,
      history: { constructed: "stop before a queued pass" },
      corrupt: (trace) => replace(trace, "starts", [0, 152, 470]),
    },
    {
      name: "a stop that doesn't cancel the running pass",
      law,
      history: { constructed: "stop before a queued pass" },
      corrupt: (trace) => replace(trace, "cancelled", []),
    },
    {
      name: "two passes at once",
      law,
      history: { constructed: "a newer save while a queued pass waits" },
      corrupt: (trace) => replace(trace, "passes at once", 2),
    },
    {
      name: "a failed initial pass that serves anyway",
      law,
      history: { constructed: "a failed initial pass" },
      corrupt: (trace) => replace(trace, "served", [100]),
    },
    {
      name: "a config check left running after teardown",
      law,
      history: { constructed: "stop while a save settles" },
      corrupt: (trace) => replace(trace, "left open", { watcher: false, timers: 1 }),
    },
  ],
});
