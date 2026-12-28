# Origami bench

Origami's bench runs on the shared harness: its flags, `results.json`, budgets and the `record`/`check` CLI are described in [`tools/bench/README.md`](../../../tools/bench/README.md). This file covers what it measures.

## Build bench

For every code entry point, the initial-bundle bytes a consumer pays for that entry's documented working anatomy; and for one app that uses every entry, `ng build` time, ngc time and `tsc` instantiations. Bytes and instantiations are deterministic.

### Running

Prerequisites, once per checkout and again after changing the library's source:

```sh
pnpm install --frozen-lockfile          # at the repo root
pnpm --dir packages/origami-ui build    # the bench links the built dist/
```

The bench checks that every entry is built but not that the build is current. From `packages/origami-ui`:

```sh
pnpm run bench:build                                    # baseline, every entry and all
pnpm run bench:build --scenarios checkbox,select        # baseline is always measured first
pnpm run bench:build --check                            # also compare against bench/budgets/build.json
pnpm run bench:build --deterministic --check            # bytes and instantiations only; what CI checks
```

The script runs under the machine-wide gate lock (`tests/acceptance/gate-lock.sh`): while an acceptance run or another bench holds it, it prints `origami gate: waiting for …` and starts once it's released.

- **Scenarios.** `baseline`, one per `exports` key of `package.json` except `.` (its public API is empty) and `./package.json`, and `all`. The entries are read from `package.json` at run time, so a new entry is measured as soon as it's exported; without a workload the run fails, and without a budget `--check` fails until one is recorded.
- **Samples.** `build=1,ngc=3,tsc=1`. Each entry builds once, for its bytes. `all`'s builds are `build.ms`'s samples.
- **Time.** A full run takes about a minute on a 16-core laptop: one build per scenario, plus ngc and `tsc` on `all`. `--deterministic` skips ngc.

Each run writes `<out>/results.json`, `<out>/consumer` (the scratch app, with every scenario's build under `dist/<scenario>`) and, per scenario, `<out>/<scenario>/logs` (every command's output).

### The consumer

`bench/consumer.mjs` writes one scratch app per run, outside the repository: one browser application project, `bench`, whose `src/main.ts` bootstraps `Workload` from `src/workload.ts`. Each scenario has a build configuration that replaces `src/workload.ts` with its workload and writes to `dist/<scenario>`.

- **Origami** is `packages/origami-ui/dist`, linked as `node_modules/@loozo/origami-ui`: the same files the package publishes, with the same `exports` and `sideEffects: false`. Angular and the other packages are links to this package's own `node_modules`, so the app has exactly one Angular.
- **Build options**: a production browser build with scripts and styles optimization (fonts off), `statsJson`, no source maps and hashed file names. No server build. Angular's disk cache is off, so every build is cold.
- **Program**: `tsconfig.app.json` includes every file under `src/`, with `strict` and `strictTemplates`. Every build type-checks every workload, and ngc and `tsc` check them all.

### Workloads

`bench/workloads/<entry>.ts` holds one standalone `Workload` component per entry. Its template renders the entry's minimal working anatomy, as the entry's README documents it, with live bindings. A workload imports only:

- `@angular/core`;
- `@angular/forms` where the documented anatomy needs it (Field, whose errors come from Signal Forms);
- `@loozo/origami-ui/<entry>`;
- the entry's declared companions.

Optional wrappers the READMEs' snippets show are left out: Field labels around a control, an `ogButton` opener where the entry has its own Trigger, a Menu opening an AlertDialog, Toolbar groups that take another entry's items. Controls bind their own `value` or `checked` model instead of a form. Styles are left out too.

A **companion** is another entry the README makes part of the entry's working anatomy. `bench/build-workloads.mjs` declares them, each with its reason. For example, Date Picker's popup holds an ordinary Calendar, which the picker binds, so `workloads/date-picker.ts` renders a Calendar with its full grid. The table labels it `date-picker (+ calendar)`. Entries that arrive through another entry, such as Popover and Date Field inside Date Picker, aren't companions.

`baseline.ts` is an empty component, bootstrapped the same way. The bench writes `all` itself, from every other workload in the folder; each workload's selector lists `bench-root`, the element `index.html` hosts, and its own `bench-<entry>`, which `all` uses.

To add an entry: export it, write `workloads/<entry>.ts` from its README's anatomy with `bench-<entry>` as its selector, then record its budgets (see [Budgets](#budgets)). Declare a companion only when the README makes it part of the working anatomy, and give the reason.

Two guards fail the run:

1. **Files and imports**, before anything runs. `bench/workloads` must hold `baseline`, one workload per entry and `combobox-multiple`, since `all` renders every one but `baseline`. Besides Angular, a workload must import exactly its entry and the declared companions, `baseline` none, and no local file.
2. **Tree-shake guard.** The entry's FESM, and each companion's, must ship bytes in the scenario's initial bundle, and in `all` every entry's must. It catches an import left unused. For a companion it proves only that the companion's code is retained, not that its anatomy is rendered: a Date Picker whose Content is empty still keeps about 500 bytes of Calendar. The full grid in the workload and review hold the anatomy.

### Metrics

Sizes are bytes, times milliseconds; the table formats them by the shared rule ([How values read](../../../tools/bench/README.md#how-values-read)). `bench/build-metrics.mjs` holds each key's class and budget rule.

The phases run in this order: `build` and `bundle` for every scenario, then `ngc` and `tsc` for `all`. `--deterministic` skips `ngc` and builds `all` once.

| Key                        | Scenarios      | What it measures                                                                                                                                                                                                                                                                                                                                         |
| -------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bundle.initial.brotli`    | `baseline`     | Initial bundle: the build's output for `src/main.ts` and every JS/CSS file it reaches through static imports in `browser-stats.json`, cross-checked against `index.html`. Each file is compressed on its own (gzip level 9, Brotli quality 11) and the sizes summed. Entries' initial sizes are `baseline`'s plus what they add, so they have no budget. |
| `bundle.added.brotli`      | entries, `all` | The scenario's initial Brotli bytes minus `baseline`'s from the same run: what the workload's working anatomy adds to a consumer's first load, Angular code it pulls in included (Field's Signal Forms, for example). For `date-picker`, that's a usable picker: Date Picker, Calendar and what they compose.                                            |
| `bundle.origami.raw`       | entries, `all` | esbuild's `bytesInOutput` for the Origami FESMs in the initial files: all of Origami's minified code in the first load, before compression. It separates Origami's bytes from the Angular code a primitive pulls in.                                                                                                                                     |
| `build.ms`                 | `all`          | `ng build bench --configuration all`, whole process, disk cache off.                                                                                                                                                                                                                                                                                     |
| `typecheck.ngcMs`          | `all`          | `ngc -p tsconfig.app.json --noEmit`, whole process: every workload's TypeScript and templates under `strictTemplates`. The only number that covers template type-checking.                                                                                                                                                                               |
| `typecheck.instantiations` | `all`          | `tsc -p tsconfig.app.json --noEmit --extendedDiagnostics --incremental false`'s `Instantiations`: the workloads' TypeScript (imports, `inject*` calls, bindings in class bodies), **not** Angular's template type-check, which ngc runs without reporting statistics.                                                                                    |

Entries and `all` are measured in seven sizes: initial and added, each raw, gzip and Brotli, and Origami's raw bytes. `baseline` has the three initial ones. Only the sizes in the table are metrics, with a budget and a column in the printed table: Brotli for what a consumer downloads, Origami's raw bytes for growth that compression hides. The others are in `results.json`, under each scenario's `bundle.initial` and `added`, for looking into a change.

Boundaries worth keeping in mind:

- Compressed `added` values aren't additive across entries: shared code compresses together, and an entry's delta can even be slightly negative. Raw deltas overlap too, since entries compose each other: Select's `added` includes the Popover and Collection code it uses.
- Each workload is a choice: a richer or poorer anatomy changes its bytes.
- `utils`, `collection` and `presence` have no visible anatomy of their own; their workloads use the documented minimal API, so their numbers are small.
- `typecheck.instantiations` doesn't see template typing, so a template-typing regression shows only in the local `typecheck.ngcMs`.
- No browser loads the builds; correctness stays with the package's acceptance tests.

### results.json

The shape is the shared harness's ([results.json](../../../tools/bench/README.md#resultsjson)); scenarios are the names above. What the build bench adds per scenario, besides `metrics`, `samples` and `load` (per phase):

- `buildMs`: every build's whole-process time, also for entries, whose builds aren't a metric;
- `bundle`: the shared manifest: the entry file, initial and lazy totals, the initial input modules and every file's path, inputs and sizes;
- `added` (entries, `all`): the initial raw, gzip and Brotli bytes minus `baseline`'s;
- `origamiInputs`: `[{ input, bytes }]`, the Origami FESMs' bytes in each initial file;
- `origamiByEntry`: those bytes grouped by entry, such as `{ "date-picker": …, "calendar": …, "popover": … }`. It attributes a scenario's Origami bytes to entries and isn't budgeted;
- `tscDiagnostics` (`all` only): every diagnostic `tsc` reported.

### Budgets

`bench/budgets/build.json` holds regression guards, not targets, keyed by scenario and named for its bench (`"bench": "origami-ui-build"`). It's written with the shared CLI from a full run, by each metric's rule in `bench/build-metrics.mjs`:

```sh
node ../../tools/bench/budgets.mjs record /tmp/new-dir/results.json bench/budgets/build.json                   # every budgeted metric
node ../../tools/bench/budgets.mjs record /tmp/new-dir/results.json bench/budgets/build.json --deterministic   # bytes and instantiations only
```

A change that moves bytes re-records them in the same change; one that shrinks them can tighten them. An Angular bump moves every scenario's bytes, so it re-records the whole file. The timing budgets describe the machine that recorded them, a laptop with a 13th Gen Intel Core i7-13620H; bytes and instantiations don't depend on it.
