/**
 * This oracle owns serve's config check, `watchConfigInputs` in `src/builders/serve-events.ts`,
 * checked on when it reports a change, with real files and the harness's clock.
 *
 * ```ts
 * // tsconfig.json extends ./base.json and pkg/base.json, which the package's exports map
 * edit node_modules/pkg/configs/base.json // → reported at the next 500 ms check, once
 * refresh() before a pass, then the check   // → nothing: the pass read it
 * delete node_modules/pkg/package.json; refresh(); recreate it // → reported: kept while absent
 * // tsconfig.json extends ./base, which resolves to base.json while no file named base exists
 * create base                            // → reported: TypeScript probed it, and now prefers it
 * ```
 *
 * Why poll and not watch? An input may live outside the scan directory, behind a link, or be
 * deleted and recreated, and a rewrite can keep its modification time; `stat` sees each the same
 * way, and the watcher sees none of them reliably.
 *
 * The law, a config check reports each change once: for every sequence of edits, same-size
 * rewrites that keep the modification time, deletions and returns of the config inputs and of
 * other files, refreshes and a close, the check calls back at a 500 ms tick exactly when an input's
 * state changed since the later of the previous tick and the latest refresh, once per tick, and
 * never after close. The inputs are what the latest refresh listed: the tsconfig, the configs its
 * `extends` chain resolves to (a package base where the package's `exports` maps it, through its
 * manifest), every other path the parse probed outside `node_modules`, the workspace's
 * `package.json` and the catalogs, plus every input the refresh before listed that's absent now
 * (SPEC §13 item 5; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 16 December 2026:
 * the three watcher laws, of which this is the second).
 *
 * How the oracle knows: the model reads which files the history touched and when, and lists the
 * inputs from which of the graph's files exist; it never reads a file's state. The driver builds
 * the graph on disk, runs the check with the harness's clock, and applies each step at its instant,
 * waiting past the filesystem's timestamp granularity before a rewrite that keeps the size; it
 * observes the instant of every callback.
 *
 * Limits: probed candidates other than the extensionless base, links along a path, entries
 * that are neither files nor directories and permission errors (`serve-config.test.mjs`); a change
 * during a refresh's parse, which the steps never make; a step at a tick's instant, whose order the
 * contract doesn't fix, which the grammar excludes; how serve schedules a reported change
 * (`serve-schedule.oracle.test.ts`).
 */
import { differs, oracleProperty, pass, type Observation } from "@tanstack/oracles";
import fc from "fast-check";
import { mkdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { Clock, serveEvents, inWorkspace } from "./serve-oracle.js";

const law = "a config check reports each change once";
// Windows' change time doesn't show a same-size rewrite that keeps the modification time, which
// `serve-config.test.mjs` skips there too.
const posix = process.platform !== "win32";

// `watchConfigInputs`: the interval of its check.
const checkEvery = 500;
const latestStep = 1700;
const horizon = 2000;

const files = {
  tsconfig: "tsconfig.json",
  base: "base.json",
  "package manifest": "node_modules/pkg/package.json",
  "package base": "node_modules/pkg/configs/base.json",
  manifest: "package.json",
  catalog: "src/messages.xlf",
  other: "src/other.json",
  // Where TypeScript looks for pkg/base.json while the package has no manifest to map it.
  "package fallback": "node_modules/pkg/base.json",
  // What TypeScript probes for `./base` before `./base.json`, and prefers once it's a file.
  candidate: "base",
} as const;

type Input = keyof typeof files;
type Operation = "edit" | "rewrite" | "delete" | "restore" | "directory";
/**
 * What the tsconfig extends: nothing, a relative base, that and a package base, or `./base`, which
 * resolves to the extensionless candidate once it's a file and to `base.json` until then.
 */
type Graph = "none" | "relative" | "relative and package" | "candidate";
/** A file of the graph: a regular file, nothing, or a directory in its place. */
type State = "file" | "absent" | "directory";

type Step =
  | { at: number; kind: Operation; file: Input }
  | { at: number; kind: "refresh" }
  | { at: number; kind: "close" };

interface ConfigHistory {
  graph: Graph;
  steps: Step[];
}

const extendsOf: Record<Graph, string> = {
  none: "",
  relative: '"extends": "./base.json", ',
  "relative and package": '"extends": ["./base.json", "pkg/base.json"], ',
  candidate: '"extends": "./base", ',
};
const original: Record<Exclude<Input, "tsconfig">, string> = {
  base: '{ "compilerOptions": {} }\n',
  "package manifest": '{ "name": "pkg", "exports": { "./base.json": "./configs/base.json" } }\n',
  "package base": '{ "compilerOptions": {} }\n',
  manifest: '{ "name": "proof" }\n',
  catalog: "<xliff/>\n",
  other: "{}\n",
  "package fallback": '{ "compilerOptions": {} }\n',
  candidate: '{ "compilerOptions": {} }\n',
};
const bytesOf = (graph: Graph, input: Input) =>
  input === "tsconfig" ? `{ ${extendsOf[graph]}"compilerOptions": {} }\n` : original[input];
// The graph's files before the history: everything but the fallback and the candidate, which only
// a step creates.
const initial = (Object.keys(files) as Input[]).filter(
  (input) => input !== "package fallback" && input !== "candidate",
);

interface Expected {
  reports: number[];
  notes: Set<string>;
}

/**
 * The inputs a refresh lists, from which of the graph's files are regular files (SPEC §13 item 5):
 * TypeScript reads only those, and a path under `node_modules` counts only once it's read.
 */
function listed(graph: Graph, present: ReadonlySet<Input>): Set<Input> {
  const inputs = new Set<Input>(["tsconfig", "manifest", "catalog"]);

  if (present.has("tsconfig") && graph === "candidate") {
    // `./base` is probed first, whether or not it's there; `./base.json` only while it isn't a file.
    inputs.add("candidate");

    if (!present.has("candidate")) {
      inputs.add("base");
    }
  } else if (present.has("tsconfig") && graph !== "none") {
    // A relative base is looked for whether or not it's there.
    inputs.add("base");
  }

  if (present.has("tsconfig") && graph === "relative and package") {
    if (!present.has("package manifest")) {
      // Without a manifest to map it, the base is looked for at the package's root.
      if (present.has("package fallback")) {
        inputs.add("package fallback");
      }
    } else {
      inputs.add("package manifest");

      if (present.has("package base")) {
        inputs.add("package base");
      }
    }
  }

  return inputs;
}

function model(plan: ConfigHistory): Expected {
  const expected: Expected = { reports: [], notes: new Set() };
  const state = new Map<Input, State>(
    (Object.keys(files) as Input[]).map((input) => [input, "absent"]),
  );

  for (const input of initial) {
    state.set(input, "file");
  }

  const present = () =>
    new Set([...state].filter(([, now]) => now === "file").map(([input]) => input));
  let inputs = listed(plan.graph, present());
  // Keep the state at the first change after the latest tick or refresh. Two missing
  // entries or two directories look the same, even if a file came and went in between.
  const changed = new Map<Input, State>();
  let closed = false;
  let next = 0;

  for (let tick = checkEvery; tick <= horizon; tick += checkEvery) {
    for (; next < plan.steps.length && plan.steps[next].at < tick; next++) {
      const step = plan.steps[next];

      if (closed) {
        continue;
      }

      if (step.kind === "close") {
        closed = true;
        if (changed.size > 0) {
          expected.notes.add("a close with a change unreported");
        }

        continue;
      }

      if (step.kind === "refresh") {
        // A directory isn't missing: TypeScript can't read it, so it's no longer listed.
        const kept = [...inputs].filter((input) => state.get(input) === "absent");
        const before = inputs;

        inputs = listed(plan.graph, present());

        for (const input of kept) {
          if (!inputs.has(input)) {
            expected.notes.add("a refresh that keeps a missing input");
          }

          inputs.add(input);
        }

        for (const input of before) {
          if (!inputs.has(input)) {
            expected.notes.add("a refresh that drops an input");
          }
        }

        if (changed.size > 0) {
          expected.notes.add("a refresh that takes a change");
        }

        changed.clear();
        continue;
      }

      const { file, kind } = step;
      const now = state.get(file)!;

      // Steps that leave the path as it was: an edit or a rewrite needs a file, and a deletion
      // or a directory needs something else there.
      if (
        (kind === "delete" && now === "absent") ||
        (kind === "directory" && now === "directory") ||
        ((kind === "edit" || kind === "rewrite") && now !== "file")
      ) {
        continue;
      }

      if (kind === "restore" && now === "absent" && !listed(plan.graph, present()).has(file)) {
        expected.notes.add("a deleted file returns");
      }

      if (kind === "directory") {
        expected.notes.add("a directory in an input's place");
      }

      state.set(file, kind === "delete" ? "absent" : kind === "directory" ? "directory" : "file");

      if (inputs.has(file)) {
        const before = changed.get(file) ?? now;

        if (before !== "file" && state.get(file) === before) {
          changed.delete(file);
        } else {
          changed.set(file, before);
        }

        expected.notes.add(
          kind === "rewrite"
            ? "a rewrite that keeps the size and mtime"
            : kind === "directory"
              ? "a directory in an input's place"
              : `an input's ${kind}`,
        );

        if (file === "package base" || file === "package manifest" || file === "package fallback") {
          expected.notes.add("a change behind the package's exports");
        }

        if (file === "candidate") {
          expected.notes.add("a change to a candidate TypeScript probed");
        }
      } else {
        expected.notes.add("a change to a file that isn't an input");
      }
    }

    if (closed) {
      continue;
    }

    if (changed.size > 0) {
      if (changed.size > 1) {
        expected.notes.add("two inputs change before one check");
      }

      expected.reports.push(tick);
      changed.clear();
    }
  }

  return expected;
}

/** An instant in [1, 1700] that isn't a check's, drawn as its rank among them. */
const instant = fc.integer({ min: 1, max: latestStep - Math.floor(latestStep / checkEvery) }).map(
  (rank) => rank + Math.floor((rank - 1) / (checkEvery - 1)),
  (value) => {
    if (typeof value !== "number" || value % checkEvery === 0 || value < 1) {
      throw new Error(`${String(value)} is no instant of the grammar`);
    }

    return value - Math.floor(value / checkEvery);
  },
);

const inputNames = Object.keys(files) as Input[];
const arbitrary: fc.Arbitrary<ConfigHistory> = fc.record({
  graph: fc.constantFrom<Graph>("relative and package", "relative", "none", "candidate"),
  steps: fc.array(
    fc.oneof(
      {
        arbitrary: fc.record({
          at: instant,
          kind: fc.constantFrom<Operation>(
            ...(posix ? ["rewrite" as const] : []),
            "edit",
            "delete",
            "restore",
            "directory",
          ),
          file: fc.constantFrom(...inputNames),
        }),
        weight: 6,
      },
      { arbitrary: fc.record({ at: instant, kind: fc.constant("refresh" as const) }), weight: 2 },
      { arbitrary: fc.record({ at: instant, kind: fc.constant("close" as const) }), weight: 1 },
    ),
    { maxLength: 8 },
  ),
});

/** The steps in time order; steps at one instant keep the history's order. */
function resolveHistory(history: ConfigHistory): ConfigHistory {
  const steps = history.steps
    .map((step, order) => ({ step, order }))
    .sort((a, b) => a.step.at - b.step.at || a.order - b.order)
    .map(({ step }) => step);

  return { graph: history.graph, steps };
}

/** Lets the filesystem's coarse timestamps move on, so a same-size rewrite changes the ctime. */
async function pastTimestampGranularity(): Promise<void> {
  await new Promise((done) => setImmediate(done));

  const start = performance.now();

  while (performance.now() - start < 12) {
    await new Promise((done) => setImmediate(done));
  }
}

async function drive(
  root: string,
  plan: ConfigHistory,
  observe: (checkpoint: string, value: unknown) => void,
) {
  const path = (input: Input) => resolve(root, files[input]);

  // Whole seconds round-trip through utimesSync on every platform. Give regular files
  // that precision before the check sees them, including after a restore or an edit.
  const modified = 1_700_000_000;
  function write(target: string, text: string) {
    writeFileSync(target, text);
    if (posix) {
      utimesSync(target, modified, modified);
    }
  }

  for (const input of initial) {
    mkdirSync(dirname(path(input)), { recursive: true });
    write(path(input), bytesOf(plan.graph, input));
  }

  const { watchConfigInputs } = await serveEvents();
  const clock = new Clock(0);
  const reports: number[] = [];

  let watch: ReturnType<typeof watchConfigInputs> | undefined;

  clock.install();

  // A check that throws would crash serve; recorded, the law rejects it.
  try {
    watch = watchConfigInputs({
      configFile: path("tsconfig"),
      manifest: path("manifest"),
      catalogs: [path("catalog")],
      changed: () => reports.push(clock.now),
    });
    let next = 0;

    for (;;) {
      const at = Math.min(clock.next(), plan.steps[next]?.at ?? Infinity);

      if (at > horizon) {
        break;
      }

      if (clock.next() === at) {
        clock.fire();
        continue;
      }

      clock.now = at;

      const step = plan.steps[next];

      next++;

      if (step.kind === "refresh") {
        watch.refresh();
      } else if (step.kind === "close") {
        watch.close();
      } else {
        const target = path(step.file);
        const entry = statSync(target, { throwIfNoEntry: false });
        const isFile = entry?.isFile() === true;

        if (step.kind === "delete") {
          rmSync(target, { recursive: true, force: true });
        } else if (step.kind === "directory") {
          if (!entry?.isDirectory()) {
            rmSync(target, { force: true });
            mkdirSync(target);
            utimesSync(target, modified + at, modified + at);
          }
        } else if (step.kind === "restore") {
          rmSync(target, { recursive: true, force: true });
          await pastTimestampGranularity();
          write(target, bytesOf(plan.graph, step.file));
        } else if (isFile && step.kind === "edit") {
          write(target, `${readFileSync(target, "utf8")}\n`);
        } else if (isFile) {
          const bytes = readFileSync(target, "utf8");

          for (let attempt = 0; attempt < 20; attempt++) {
            await pastTimestampGranularity();
            write(target, bytes);

            const after = statSync(target);

            if (
              after.dev !== entry.dev ||
              after.ino !== entry.ino ||
              after.size !== entry.size ||
              after.mtimeMs !== entry.mtimeMs
            ) {
              throw new Error("The rewrite changed more than ctime");
            }

            if (after.ctimeMs !== entry.ctimeMs) {
              break;
            }

            if (attempt === 19) {
              throw new Error("The rewrite did not change ctime");
            }
          }
        }
      }
    }

    watch.close();
    observe("reports", reports);
    observe("timers left", clock.pending);
  } catch (error) {
    observe("threw", error instanceof Error ? error.message : String(error));
  } finally {
    // A history that ends early, by a throw, leaves no check behind.
    watch?.close();
    clock.uninstall();
  }
}

const valueAt = (trace: readonly Observation[], checkpoint: string) =>
  trace.find((observation) => observation.checkpoint === checkpoint)?.value;

function check(_plan: ConfigHistory, trace: readonly Observation[], expected: Expected) {
  return (
    differs("threw", law, valueAt(trace, "threw"), undefined, "a check that doesn't throw") ??
    differs("reports", law, valueAt(trace, "reports"), expected.reports, "each callback's tick") ??
    differs("timers left", law, valueAt(trace, "timers left"), 0, "no check after close") ??
    pass
  );
}

const replace = (trace: readonly Observation[], checkpoint: string, value: unknown) =>
  trace.map((observation) =>
    observation.checkpoint === checkpoint ? { ...observation, value } : observation,
  );

const on = (at: number, kind: Operation, file: Input): Step => ({ at, kind, file });
const refresh = (at: number): Step => ({ at, kind: "refresh" });
const close = (at: number): Step => ({ at, kind: "close" });
const steps = (...list: Step[]): ConfigHistory => ({ graph: "relative and package", steps: list });

oracleProperty({
  id: "serve's config check reports each change once",
  law: {
    statement:
      "For every sequence of edits, same-size rewrites that keep the modification time, deletions and returns of config inputs and other files, refreshes and a close, the check calls back at a 500 ms tick exactly when an input's state changed since the later of the previous tick and the latest refresh, once per tick, and never after close; the inputs are what the latest refresh listed (the tsconfig, its extends chain with a package base through the package's exports and manifest, every other path the parse probed outside node_modules, the workspace package.json and the catalogs) plus every input the refresh before listed that's absent now.",
    authority:
      "SPEC §13 item 5; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 16 December 2026: the three watcher laws, of which this is the second (the config check).",
    limits:
      "Probed candidates other than the extensionless base, links along a path, entries that are neither files nor directories and permission errors (serve-config.test.mjs); a change during a refresh's parse; a step at a tick's instant, which the grammar excludes; how serve schedules a report (serve-schedule.oracle.test.ts).",
  },
  owns: ["src/builders/serve-events.ts#watchConfigInputs"],
  histories: {
    arbitrary,
    runs: 30,
    fixedSeeds: [1],
    bases: 1,
    states: [
      "an input's edit",
      ...(posix ? ["a rewrite that keeps the size and mtime"] : []),
      "an input's delete",
      "an input's restore",
      "a change behind the package's exports",
      "a change to a file that isn't an input",
      "two inputs change before one check",
      "a refresh that takes a change",
      "a refresh that keeps a missing input",
      "a refresh that drops an input",
      "a deleted file returns",
      "a close with a change unreported",
      "a directory in an input's place",
      "a change to a candidate TypeScript probed",
    ],
    constructed: [
      {
        name: "an extensionless base created after base.json",
        enters: ["a change to a candidate TypeScript probed", "a refresh that drops an input"],
        build: (): ConfigHistory => ({
          graph: "candidate",
          steps: [on(100, "restore", "candidate"), refresh(600), on(700, "edit", "base")],
        }),
      },
      {
        name: "a catalog absent at both ticks despite a temporary file",
        enters: ["an input's restore"],
        build: () =>
          steps(
            on(100, "delete", "catalog"),
            on(600, "restore", "catalog"),
            on(700, "delete", "catalog"),
          ),
      },
      {
        name: "a catalog path that is a directory at both ticks despite a temporary file",
        enters: ["an input's restore"],
        build: () =>
          steps(
            on(100, "directory", "catalog"),
            on(600, "restore", "catalog"),
            on(700, "directory", "catalog"),
          ),
      },
      {
        name: "a catalog absent at both ticks despite a directory between",
        enters: ["an input's delete", "a directory in an input's place"],
        build: () =>
          steps(
            on(100, "delete", "catalog"),
            on(600, "directory", "catalog"),
            on(700, "delete", "catalog"),
          ),
      },
      {
        name: "an edited package base",
        enters: ["an input's edit", "a change behind the package's exports"],
        build: () => steps(on(100, "edit", "package base")),
      },
      ...(posix
        ? [
            {
              name: "a rewrite of the catalog that keeps its size and mtime",
              enters: ["a rewrite that keeps the size and mtime"],
              build: () => steps(on(600, "rewrite", "catalog")),
            },
          ]
        : []),
      {
        name: "a deleted manifest",
        enters: ["an input's delete"],
        build: () => steps(on(100, "delete", "manifest")),
      },
      {
        name: "an edit of a file that isn't an input",
        enters: ["a change to a file that isn't an input"],
        build: () => steps(on(100, "edit", "other")),
      },
      {
        name: "two inputs before one check",
        enters: ["two inputs change before one check"],
        build: () => steps(on(100, "edit", "tsconfig"), on(300, "edit", "base")),
      },
      {
        name: "a refresh after an edit",
        enters: ["a refresh that takes a change"],
        build: () => steps(on(100, "edit", "tsconfig"), refresh(200)),
      },
      {
        name: "a package manifest deleted and back",
        enters: [
          "a refresh that keeps a missing input",
          "an input's restore",
          "a deleted file returns",
        ],
        build: () =>
          steps(
            on(100, "delete", "package manifest"),
            refresh(600),
            on(700, "restore", "package manifest"),
          ),
      },
      {
        name: "a base no longer listed",
        enters: ["a refresh that drops an input", "a change to a file that isn't an input"],
        build: () => steps(on(100, "delete", "tsconfig"), refresh(600), on(700, "edit", "base")),
      },
      {
        name: "a manifest no base extends",
        enters: ["an input's edit"],
        build: (): ConfigHistory => ({ graph: "none", steps: [on(100, "edit", "manifest")] }),
      },
      {
        name: "a package base at the package's root",
        enters: ["a change behind the package's exports"],
        build: () =>
          steps(
            on(100, "delete", "package manifest"),
            on(200, "restore", "package fallback"),
            refresh(600),
            on(700, "edit", "package fallback"),
          ),
      },
      {
        name: "a package's root candidate that isn't read",
        enters: ["a change to a file that isn't an input"],
        build: () =>
          steps(
            on(100, "delete", "package manifest"),
            refresh(600),
            on(700, "restore", "package fallback"),
          ),
      },
      {
        name: "a directory in the catalog's place",
        enters: ["a directory in an input's place"],
        build: () => steps(on(100, "directory", "catalog")),
      },
      {
        name: "a close before the check",
        enters: ["a close with a change unreported"],
        build: () => steps(on(100, "edit", "catalog"), close(200)),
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
      name: "a change behind the exports that's missed",
      law,
      history: { constructed: "an edited package base" },
      corrupt: (trace) => replace(trace, "reports", []),
    },
    ...(posix
      ? [
          {
            name: "a rewrite judged by size and mtime only",
            law,
            history: { constructed: "a rewrite of the catalog that keeps its size and mtime" },
            corrupt: (trace: readonly Observation[]) => replace(trace, "reports", []),
          },
        ]
      : []),
    {
      name: "two reports for one check",
      law,
      history: { constructed: "two inputs before one check" },
      corrupt: (trace) => replace(trace, "reports", [500, 500]),
    },
    {
      name: "a change the refresh already took",
      law,
      history: { constructed: "a refresh after an edit" },
      corrupt: (trace) => replace(trace, "reports", [500]),
    },
    {
      name: "a missing input dropped by a refresh",
      law,
      history: { constructed: "a package manifest deleted and back" },
      corrupt: (trace) => replace(trace, "reports", [500]),
    },
    {
      name: "a base still checked once no longer listed",
      law,
      history: { constructed: "a base no longer listed" },
      corrupt: (trace) => replace(trace, "reports", [500, 1000]),
    },
    {
      name: "a manifest edit that's missed without extends",
      law,
      history: { constructed: "a manifest no base extends" },
      corrupt: (trace) => replace(trace, "reports", []),
    },
    {
      name: "a package's unread root candidate that's checked",
      law,
      history: { constructed: "a package's root candidate that isn't read" },
      corrupt: (trace) => replace(trace, "reports", [500, 1000]),
    },
    {
      name: "a directory taken for the file it replaced",
      law,
      history: { constructed: "a directory in the catalog's place" },
      corrupt: (trace) => replace(trace, "reports", []),
    },
    {
      name: "a report for an input absent at both ticks",
      law,
      history: { constructed: "a catalog absent at both ticks despite a directory between" },
      corrupt: (trace) => replace(trace, "reports", [500, 1000]),
    },
    {
      name: "a probed candidate whose arrival is missed",
      law,
      history: { constructed: "an extensionless base created after base.json" },
      corrupt: (trace) => replace(trace, "reports", []),
    },
    {
      name: "base.json still checked once the candidate takes precedence",
      law,
      history: { constructed: "an extensionless base created after base.json" },
      corrupt: (trace) => replace(trace, "reports", [500, 1000]),
    },
    {
      name: "a check that throws",
      law,
      history: { constructed: "an edited package base" },
      corrupt: (trace) => [...trace, { checkpoint: "threw", value: "thrown" }],
    },
    {
      name: "a report after close",
      law,
      history: { constructed: "a close before the check" },
      corrupt: (trace) => replace(trace, "reports", [500]),
    },
    {
      name: "a check left running after close",
      law,
      history: { constructed: "a close before the check" },
      corrupt: (trace) => replace(trace, "timers left", 1),
    },
  ],
});
