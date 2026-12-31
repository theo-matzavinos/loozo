/**
 * The shared harness of the serve watcher oracles: `serve-schedule.oracle.test.ts` (when a pass
 * runs and what follows it) and `serve-events.oracle.test.ts` (which events count). It registers no
 * tests and holds no expected result: each oracle file keeps its own model.
 *
 * It runs the real serve builder (`src/builders/serve.ts`) through a real Architect, in a scratch
 * workspace with its own `tsconfig.json` and `package.json`, with four stand-ins: chokidar's watcher,
 * which the driver makes emit events; generation, whose passes the driver holds and then returns,
 * publishes or fails; the dev server, which records that it served and was stopped; and the
 * timers, a clock of the harness's own that only the driver moves. `node:fs/promises` answers
 * `readFile` and `lstat` synchronously, so an event's inspection settles within one flush, and a
 * history can hold `lstat` open. Everything else is real: the config check polls real files every
 * 500 ms, the echo check reads real bytes, and the inert-file check runs `isInertFileEvent`.
 *
 * Nothing here decides what production should do. The clock gives every timer a due time and a
 * creation sequence and fires them in that order, which is the delivery order the oracles' models
 * assume for timers due at the same instant.
 */
import { EventEmitter } from "node:events";
import { existsSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { vi } from "vite-plus/test";

const packageDirectory = resolve(import.meta.dirname, "..");
const require = createRequire(resolve(packageDirectory, "package.json"));
const scratch = resolve(packageDirectory, "../../.scratch/router-serve-oracle");
// The process's own timers, taken before any clock is installed, so uninstalling a clock always
// restores them, even after another clock was left installed.
const realTimers = {
  setTimeout: globalThis.setTimeout,
  clearTimeout: globalThis.clearTimeout,
  setInterval: globalThis.setInterval,
  clearInterval: globalThis.clearInterval,
};

/** A timer of the harness's clock, due at an instant, ordered among equals by creation. */
interface Timer {
  id: number;
  due: number;
  sequence: number;
  callback: (...args: unknown[]) => void;
  args: unknown[];
  every: number | undefined;
}

/**
 * The only time serve sees: `setTimeout` and `setInterval` while installed. Nothing fires until the
 * driver calls `fire`, which runs the earliest timer (by due time, then creation) at its due time.
 */
export class Clock {
  now = 0;
  /** What timer callbacks threw: in Node, each would be an uncaught exception. */
  readonly thrown: string[] = [];
  #sequence = 0;
  readonly #timers = new Map<number, Timer>();

  constructor(start: number) {
    this.now = start;
  }

  #add(callback: (...args: unknown[]) => void, delay: unknown, args: unknown[], every: boolean) {
    const id = ++this.#sequence;
    // Node runs a delay below 1 ms, or one that isn't a number, after 1 ms.
    let wait = Number(delay);

    if (!(wait >= 1)) {
      wait = 1;
    }

    this.#timers.set(id, {
      id,
      due: this.now + wait,
      sequence: id,
      callback,
      args,
      every: every ? wait : undefined,
    });

    return { id, ref: () => undefined, unref: () => undefined, [Symbol.toPrimitive]: () => id };
  }

  #remove(handle: unknown): void {
    if (handle && typeof handle === "object" && "id" in handle) {
      this.#timers.delete(Number(handle.id));
    }
  }

  install(): void {
    Object.assign(globalThis, {
      setTimeout: (callback: (...args: unknown[]) => void, delay?: unknown, ...args: unknown[]) =>
        this.#add(callback, delay, args, false),
      clearTimeout: (handle: unknown) => this.#remove(handle),
      setInterval: (callback: (...args: unknown[]) => void, delay?: unknown, ...args: unknown[]) =>
        this.#add(callback, delay, args, true),
      clearInterval: (handle: unknown) => this.#remove(handle),
    });
  }

  uninstall(): void {
    Object.assign(globalThis, realTimers);
  }

  /** The earliest timer's due time, or Infinity when none is set. */
  next(): number {
    let earliest = Infinity;

    for (const timer of this.#timers.values()) {
      if (timer.due < earliest) {
        earliest = timer.due;
      }
    }

    return earliest;
  }

  /** How many timers are set. */
  get pending(): number {
    return this.#timers.size;
  }

  /** Runs the earliest timer at its due time; an interval is set again for its next instant. */
  fire(): void {
    let first: Timer | undefined;

    for (const timer of this.#timers.values()) {
      const isEarlier =
        first === undefined ||
        timer.due < first.due ||
        (timer.due === first.due && timer.sequence < first.sequence);

      if (isEarlier) {
        first = timer;
      }
    }

    if (first === undefined) {
      return;
    }

    this.now = first.due;

    if (first.every === undefined) {
      this.#timers.delete(first.id);
    } else {
      first.due += first.every;
      first.sequence = ++this.#sequence;
    }

    try {
      first.callback(...first.args);
    } catch (error) {
      this.thrown.push(error instanceof Error ? error.message : String(error));
    }
  }
}

/** One generation pass serve started: when, and how the driver ends it. */
export interface Pass {
  index: number;
  startedAt: number;
  compilerState: object | undefined;
  isStopped: () => boolean;
  settled: boolean;
  /** Returns the pass with these filesystem definitions written, by absolute path. */
  publish: (authored?: Map<string, string>) => void;
  reject: (error: Error) => void;
}

/** What the stand-ins saw of one builder run. */
export interface Scenario {
  watchers: FakeWatcher[];
  passes: Pass[];
  servers: { startedAt: number; stopped: boolean }[];
  devServerStops: number;
  errors: { at: number; message: string }[];
  warnings: { at: number; message: string }[];
  outputs: unknown[];
  done: boolean;
  failure: unknown;
  /** While set, `lstat` waits for it; the driver resolves it. */
  inspectionGate: Promise<void> | undefined;
  inspections: number;
  /** Settles when the harness closes the run, which ends every `lstat` still held. */
  closed: Promise<void>;
}

export class FakeWatcher extends EventEmitter {
  closed = false;

  constructor(
    readonly roots: string[],
    readonly options: unknown,
  ) {
    super();
  }

  close(): Promise<void> {
    this.closed = true;

    return Promise.resolve();
  }
}

// The run whose stand-ins answer serve's calls; one at a time.
let scenario: Scenario | undefined;
let clock: Clock | undefined;

function current(): Scenario {
  if (scenario === undefined) {
    throw new Error("No serve run is open");
  }

  return scenario;
}

function now(): number {
  return clock?.now ?? 0;
}

type Builder = { handler: unknown };
let serveBuilder: Builder | undefined;
let standIns: Promise<void> | undefined;

/**
 * Puts the stand-ins in place before any serve module loads, once per oracle file. An oracle file
 * imports serve's modules only through this harness: one it imported itself would load first, with
 * the real `node:fs/promises`.
 */
function installStandIns(): Promise<void> {
  standIns ??= mockModules();

  return standIns;
}

async function mockModules(): Promise<void> {
  vi.doMock("chokidar", () => ({
    default: {
      watch(roots: string[], options: unknown) {
        const watcher = new FakeWatcher(roots, options);

        current().watchers.push(watcher);

        return watcher;
      },
    },
  }));

  vi.doMock("../src/generation/generate.js", () => ({
    generate(
      _workspace: string,
      _options: unknown,
      { stopped: isStopped, state: compilerState }: { stopped: () => boolean; state?: object },
    ) {
      const state = current();
      let settle!: (value: unknown) => void;
      let reject!: (error: Error) => void;
      const promise = new Promise<unknown>((resolved, rejected) => {
        settle = resolved;
        reject = rejected;
      });
      const pass: Pass = {
        index: state.passes.length,
        startedAt: now(),
        compilerState,
        isStopped,
        settled: false,
        publish: (authored = new Map()) => settle({ words: undefined, authored }),
        reject,
      };

      void promise.then(
        () => (pass.settled = true),
        () => (pass.settled = true),
      );
      state.passes.push(pass);

      return promise;
    },
  }));

  const fsPromises = await import("node:fs/promises");

  vi.doMock("node:fs/promises", () => ({
    ...fsPromises,
    default: fsPromises.default,
    async readFile(path: string, options: unknown) {
      return readFileSync(path, options as BufferEncoding);
    },
    async lstat(path: string) {
      const run = scenario;

      // Outside a serve run, such as a direct call of serve's event helpers, nothing is held.
      if (run !== undefined) {
        run.inspections++;
        await Promise.race([run.inspectionGate, run.closed]);
      }

      return lstatSync(path);
    },
  }));
}

/** Serve's event helpers, loaded with the stand-ins in place. */
export async function serveEvents(): Promise<typeof import("../src/builders/serve-events.js")> {
  await installStandIns();

  return import("../src/builders/serve-events.js");
}

/** Loads the builder with the stand-ins in place, once per oracle file. */
async function loadServe(): Promise<Builder> {
  if (serveBuilder !== undefined) {
    return serveBuilder;
  }

  await installStandIns();

  const loaded = (await import("../src/builders/serve.js")) as { default: Builder };

  serveBuilder = loaded.default;

  return serveBuilder;
}

/** Lets every queued callback and Architect message run, without moving the clock. */
export async function flush(): Promise<void> {
  for (let turn = 0; turn < 20; turn++) {
    await new Promise((done) => setImmediate(done));
  }
}

/**
 * Serve never reached a state the driver waits for. The driver records it as an observation, so a
 * builder that hangs is rejected by the law and not reported as a crashed driver.
 */
export class Stuck extends Error {
  constructor(readonly state: string) {
    super(`Serve never reached ${state}`);
  }
}

/** Waits, by event-loop turns and a wall-clock bound, for a state the driver needs. */
export async function until(
  predicate: () => boolean,
  description: string,
  within = 5000,
): Promise<void> {
  const deadline = performance.now() + within;

  while (!predicate()) {
    if (performance.now() > deadline) {
      throw new Stuck(description);
    }

    await new Promise((done) => setImmediate(done));
  }
}

let caseSensitivity: boolean | undefined;

/**
 * Whether the scratch filesystem tells names apart by case, probed once: on the macOS and Windows
 * hosts the router's tests run on, an upper-cased spelling names the same file.
 */
export function caseSensitive(): boolean {
  if (caseSensitivity === undefined) {
    const probe = resolve(scratch, `case-${process.pid}`);

    mkdirSync(scratch, { recursive: true });
    writeFileSync(probe, "");
    caseSensitivity = !existsSync(resolve(scratch, `CASE-${process.pid}`));
    rmSync(probe, { force: true });
  }

  return caseSensitivity;
}

/** Each history owns one root, including when setup or an observation fails. */
export function inWorkspace<Args extends unknown[]>(
  drive: (root: string, ...args: Args) => Promise<void>,
) {
  return async (...args: Args): Promise<void> => {
    await mkdir(scratch, { recursive: true });

    const root = await mkdtemp(resolve(scratch, `${process.pid}-`));

    try {
      writeFileSync(resolve(root, "package.json"), '{ "name": "proof" }\n');
      writeFileSync(resolve(root, "tsconfig.json"), '{ "compilerOptions": {} }\n');
      mkdirSync(resolve(root, "src/routes/a"), { recursive: true });
      writeFileSync(resolve(root, "src/routes/page.ts"), "export const page = 1;\n");
      await drive(root, ...args);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  };
}

export interface Session {
  root: string;
  clock: Clock;
  scenario: Scenario;
  /** Asks Architect to stop the run; settles once serve has released everything. */
  stop: () => Promise<void>;
  watcher: () => FakeWatcher;
}

interface ArchitectRun {
  stop(): Promise<void>;
  output: {
    subscribe(observer: {
      next(output: Record<string, unknown>): void;
      error(error: unknown): void;
      complete(): void;
    }): void;
  };
}

/**
 * Starts serve at the clock's `start` instant in `root` and waits for its watcher; the driver emits
 * `ready`. `build` adds options to the build target and `metadata` is the project's.
 */
export async function openServe(
  root: string,
  {
    start = 0,
    build = {},
    metadata = {},
  }: { start?: number; build?: Record<string, unknown>; metadata?: Record<string, unknown> } = {},
): Promise<Session> {
  const builder = await loadServe();
  let closeRun!: () => void;
  const state: Scenario = {
    watchers: [],
    passes: [],
    servers: [],
    devServerStops: 0,
    errors: [],
    warnings: [],
    outputs: [],
    done: false,
    failure: undefined,
    inspectionGate: undefined,
    inspections: 0,
    closed: new Promise((done) => (closeRun = done)),
  };
  const time = new Clock(start);
  let run: ArchitectRun | undefined;
  let stopping: Promise<void> | undefined;
  const session: Session = {
    root,
    clock: time,
    scenario: state,
    stop: () => {
      stopping ??= run?.stop() ?? Promise.resolve();

      return stopping;
    },
    watcher: () => state.watchers[0],
  };

  closers.set(session, () => closeRun());
  scenario = state;
  clock = time;
  time.install();

  try {
    run = await scheduleServe(root, builder, state, build, metadata);
    run.output.subscribe({
      next: ({ target: _target, info: _info, ...output }) => state.outputs.push(output),
      error: (error) => {
        state.failure = error instanceof Error ? error.message : String(error);
        state.done = true;
      },
      complete: () => {
        state.done = true;
      },
    });
    await until(() => state.watchers.length === 1, "serve's watcher");
  } catch (error) {
    // Nothing reaches the driver, so nothing else would release what this run took.
    await closeServe(session);

    throw error;
  }

  return session;
}

/** Schedules the serve target in a fresh Architect over `root`. */
async function scheduleServe(
  root: string,
  builder: Builder,
  state: Scenario,
  build: Record<string, unknown>,
  metadata: Record<string, unknown>,
): Promise<ArchitectRun> {
  const { Architect, createBuilder } = require("@angular-devkit/architect");
  const { TestingArchitectHost } = require("@angular-devkit/architect/testing");
  const core = createRequire(require.resolve("@angular-devkit/architect"))("@angular-devkit/core");
  const { Observable } = require("rxjs");

  const host = new TestingArchitectHost(root, root);

  host.addBuilder("@loozo/angular-router:serve", builder);
  host.addBuilder(
    "@loozo/angular-router:application",
    createBuilder(() => ({ success: true })),
  );
  host.addBuilder(
    "@angular/build:dev-server",
    createBuilder(
      () =>
        new Observable(() => {
          const server = { startedAt: now(), stopped: false };

          state.servers.push(server);

          return () => {
            server.stopped = true;
            state.devServerStops++;
          };
        }),
    ),
  );
  host.addTarget({ project: "proof", target: "build" }, "@loozo/angular-router:application", {
    tsconfig: "tsconfig.json",
    scanDirectories: ["src/routes"],
    outDirectory: "src/generated",
    ...build,
  });
  host.getProjectMetadata = async () => metadata;
  host.addTarget({ project: "proof", target: "serve" }, "@loozo/angular-router:serve", {
    buildTarget: "proof:build",
    port: 0,
  });

  const architect = new Architect(host, new core.json.schema.CoreSchemaRegistry());
  const logger = new core.logging.Logger("serve-oracle");

  logger.subscribe((entry: { level: string; message: string }) => {
    if (entry.level === "error") {
      state.errors.push({ at: now(), message: entry.message });
    } else if (entry.level === "warn") {
      state.warnings.push({ at: now(), message: entry.message });
    }
  });

  return architect.scheduleTarget({ project: "proof", target: "serve" }, {}, { logger });
}

// How the harness ends each open run's held inspections.
const closers = new WeakMap<Session, () => void>();

/**
 * Releases what the run took, after a history or a failure at any point, and lets the next run
 * open: once serve has started, or a bounded while has passed, it asks serve to stop, ends every held `lstat` and every pass still running (as failed, once
 * serve is stopping, so none starts another), waits a bounded while for the teardown, then restores
 * the timers. It never throws, so a driver's own failure is the one reported. A history that
 * already stopped serve and saw its teardown finds nothing left to release.
 */
export async function closeServe(session: Session): Promise<void> {
  const { scenario: state, clock: time } = session;
  let tornDown = false;

  try {
    // Architect runs a builder's teardowns only once the builder registered them: a stop that
    // arrives while Architect still validates the builder's input completes the run, and the
    // builder starts anyway. So a run that failed before serve created its watcher waits, briefly,
    // for serve to create it, and its teardown with it.
    await until(() => state.watchers.length > 0 || state.done, "serve's start", 1000).catch(
      () => undefined,
    );
    void session.stop().then(
      () => (tornDown = true),
      () => (tornDown = true),
    );
    await flush();
    closers.get(session)?.();

    for (let turn = 0; turn < 10 && !tornDown; turn++) {
      for (const started of state.passes) {
        if (!started.settled) {
          started.reject(new Error("closed by the harness"));
        }
      }

      await flush();
    }

    await until(() => tornDown, "the harness's teardown", 1000);
  } catch {
    // A teardown that never ends is the history's to observe; the timers are restored regardless.
  } finally {
    time.uninstall();

    if (scenario === state) {
      scenario = undefined;
      clock = undefined;
    }
  }
}
