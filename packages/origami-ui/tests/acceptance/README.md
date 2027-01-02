# Origami UI acceptance suite

Authority: the product specifications ([SPEC.md](../../SPEC.md), [SPEC-POPOVER.md](../../SPEC-POPOVER.md)). This directory holds independent public-package checks and browser assertions; it never imports library source. The only product under test is the real built APF package, packed with `npm pack` and installed into the one consumer application.

The consumer's authored sources are the workspace example [`examples/origami-ui`](../../../../examples/origami-ui). Acceptance never installs into the example: every sync stages its authored files into the ignored scratch consumer `packages/origami-ui/.scratch/consumer`, which has its own strict npm installation of the packed tarball. The scratch manifest is the example's with only the library reference replaced by the tarball and the workspace-only `devDependencies` and `scripts` removed.

## Layout

| Path                                                                                   | Role                                                                                                                                                                                         |
| -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `examples/origami-ui/` → `.scratch/consumer/`                                          | The one Angular SSR consumer: lazy fixture routes (`src/fixtures/*`), eager/incremental hydration configurations and the SSR-only fixtures (`server-*.ts`) that only the Node checks compile |
| `playwright.config.ts`                                                                 | The one browser configuration: the 24 product projects and, with `ORIGAMI_SUITE=calibration`, the observer calibration                                                                       |
| `*.spec.ts`                                                                            | Product cases, one file per primitive or shared behavior; `reduce` projects run the Presence specs, and the commit tier's other targets the hydration and error cases                        |
| `boolean-controls.ts`                                                                  | The case bodies `checkbox.spec.ts` and `switch.spec.ts` share                                                                                                                                |
| `co-applied-description.ts`                                                            | The case bodies `tooltip.spec.ts`, `field.spec.ts`, `checkbox.spec.ts`, `switch.spec.ts` and `toggle.spec.ts` share for a Tooltip Trigger co-applied with a Field control                    |
| `page.ts`                                                                              | The page reads, waits and actions most specs share: two-frame and scheduler waits, script clicks, attribute readers, boxes, native popover state                                             |
| `date-field-segments.ts`, `date-picker-parts.ts`                                       | What the three date-field specs and the two date-picker specs share                                                                                                                          |
| `roving.ts`                                                                            | The tab-stop check, the prevented-mousedown helper and the same-task `tabindex` recorder the Button, Toggle Group, Toolbar and Radio Group specs share                                       |
| `contract-test.ts`, `observation.ts`, `geometry.ts`                                    | Central runtime-error capture, SSR/hydration retention observer, independent geometry oracle                                                                                                 |
| `observer-calibration.test.ts`                                                         | Native calibration of `observation.ts`; no product imports or servers                                                                                                                        |
| `prepare-consumer.mjs`, `consumer-install.mjs`                                         | Pack the build; stage the example; warm-refresh the installed APF or install the consumer from clean                                                                                         |
| `type-checks.mjs`                                                                      | P2: public declaration positives/negatives and strict AOT template checks                                                                                                                    |
| `*-checks.mjs` not named below                                                         | Node checks: package-private rules through their framework-free sources, and real AOT + `renderApplication` SSR cases (`ssr-checks.mjs`)                                                     |
| `package-checks.mjs`, `inventory.mjs`                                                  | P1: entrypoint, declaration and runtime export inventories; both provider helpers of every exported Options class                                                                            |
| `docs-checks.mjs`                                                                      | D1 machine check: public subject inventory and authored TSDoc retention                                                                                                                      |
| `bundle-checks.mjs`, `bundle-context-audit.mjs`, `bundle-context-calibration.mjs`      | P1 bundle identity over the four AOT outputs, and its graph calibration                                                                                                                      |
| `browser-readiness.mjs`, `webkit-launch.ts`, `setup-webkit.py`, `webkit-packages.json` | Engine launch check and the optional private WebKit library setup                                                                                                                            |
| `matrix-summary.mjs`                                                                   | Completeness check and release record for the full product matrix                                                                                                                            |
| `skip-checks.mjs`                                                                      | Source check that no spec outside `hydration.spec.ts` skips, focuses or expects failure                                                                                                      |
| `warm-servers.mjs`                                                                     | Global setup: one sequential request per fixture route on every started server before the parallel workers begin                                                                             |
| `controls.mjs`, `controls.playwright.config.ts`                                        | `test:controls`: replays a file of red controls on live servers of its own (see [Red controls](#red-controls-pnpm-run-testcontrols))                                                         |
| `gate-lock.sh`                                                                         | Runs one browser or AOT build step under the machine-wide lock (see [One run at a time](#one-run-at-a-time))                                                                                 |
| `fonts.conf`                                                                           | CI fontconfig: the reference host's Liberation fonts for `system-ui`, `sans-serif`, `serif` and `monospace`                                                                                  |

## Prerequisites

Run everything from `packages/origami-ui`, or from the repository root as `pnpm --filter @loozo/origami-ui run <script>`.

```sh
pnpm install --frozen-lockfile   # at the repository root
# Genuine Playwright 1.63 engines; no --with-deps or host package installation:
pnpm exec playwright install chromium firefox webkit
```

WebKit 26.6 (revision 2359) needs Ubuntu 24.04 libraries that many hosts lack. Without them, provide private copies once, outside the repository, and export their location for every later command:

```sh
export ORIGAMI_WEBKIT_DEPS_ROOT="$HOME/.cache/origami-webkit-deps"
pnpm run acceptance:webkit-setup --runtime-root "$ORIGAMI_WEBKIT_DEPS_ROOT" \
  --webkit-bundle "$HOME/.cache/ms-playwright/webkit-2359"
```

pnpm 12 passes arguments after the script name straight through; do not insert `--`. See [Private WebKit libraries](#private-webkit-libraries).

Whenever `examples/origami-ui/package.json` or the library's version or dependencies change, install the consumer from clean:

```sh
pnpm run acceptance:prepare
```

On a fresh checkout there is no installation yet, so the first `acceptance:sync` (and with it `pnpm test`, `test:fast` and `test:focus`) runs this clean installation itself, says so in one line, and then continues.

On small hosts, set `NG_BUILD_MAX_WORKERS=2` for builds; servers started for one matrix group always receive it.

## One run at a time

Every step that launches browsers or runs the four AOT builds (`acceptance:aot`, `acceptance:browser-readiness`, `acceptance:observer-calibration`, `acceptance:test` and their `:fast` variants, and `test:controls` for its whole batch) runs under `gate-lock.sh`. It holds a machine-wide `flock` on `$XDG_RUNTIME_DIR/origami-gate.lock` (`/tmp/origami-gate.lock` without it), so a step started from another checkout waits and names the holder:

```text
origami gate: waiting for 12:19:46 /path/to/checkout/packages/origami-ui: playwright test --config tests/acceptance/playwright.config.ts
```

One run already uses the reference host's cores, so a concurrent second run gains no throughput: it stretches real-time windows until timing-sensitive cases fail, and every product run serves on the same fixed ports. A composite gate takes the lock per step, so a short focused run waits for the current step, not the whole gate. The step holds it until it exits, so a cancelled run keeps it through Playwright's teardown. A killed run (`SIGKILL`) can leave its servers running; the next run on that target then fails with Playwright's `is already used` port error until they are stopped. Builds, type checks and Node checks don't take it. Two runs in one checkout also share `.scratch/consumer` and `.acceptance-evidence`, which the lock doesn't cover; don't overlap them.

## Browser-free checks: `pnpm test`

The package's `test`, which the repository root `pnpm test` also runs:

1. `acceptance:skips`: no `skip`, `fixme`, `fail` or `only` call in a spec other than `hydration.spec.ts`, the only file whose skips `matrix-summary.mjs` can accept. It fails in seconds what the matrix summary would reject only after the matrix.
2. `acceptance:sync`: build the library, stage the example into the scratch consumer and refresh only the installed APF from the new tarball. Without a verified installation, it runs the clean strict installation instead.
3. `typecheck`: the library sources and the runner sources.
4. `snippets:check`: the README's code examples in `snippets/`, against the built package.
5. `acceptance:typecheck`: the staged consumer, against the installed package.
6. `acceptance:types`: P2.
7. `acceptance:node`: utility and SSR checks.

## Fast loop: `pnpm run test:fast`

`pnpm test`, then:

1. `acceptance:browser-readiness:fast`: Chromium launch.
2. `acceptance:observer-calibration:fast`: observer calibration in Chromium.
3. `acceptance:test:fast`: every product case in one project, `chromium-development-eager-no-preference`, against one development server.

Both need the clean installation above. A missing one is created by the sync; an outdated one fails with the command to run. Neither builds production outputs, reinstalls dependencies or runs the release checks. A green `test` or `test:fast` is developer feedback, not qualification.

Staging copies changed authored files from the example and removes staged files the example no longer has; the scratch consumer's `node_modules`, `dist`, `.angular` and `.runtime` are kept. The warm refresh then replaces only `.scratch/consumer/node_modules/@loozo/origami-ui` with the tarball's bytes and records the tarball integrity in npm's hidden lockfile. The dev server's dependency pre-bundling is keyed on that lockfile, so it rebuilds the library chunk instead of serving the previous build. A library change to `dependencies`/`peerDependencies` or the version fails the refresh and needs `acceptance:prepare`. After the refresh, every installed file must equal the current build.

## Focused loop: `pnpm run test:focus`

`acceptance:sync`, then `acceptance:test:fast` with your arguments passed to Playwright. Positional arguments filter spec files by regular expression; `-g` filters titles:

```sh
pnpm run test:focus popover
pnpm run test:focus core.spec.ts -g "A1"
```

The project is `chromium-development-eager-no-preference`, so incremental-only hydration cases skip. To focus one of those, run the incremental project directly after a sync:

```sh
ORIGAMI_MATRIX_TARGET=development-incremental pnpm run acceptance:test --project=chromium-development-incremental-no-preference hydration
```

It skips every static and calibration step, so it is iteration feedback only.

## Case ids

A browser test's title starts with its case ids, such as `N10`: the primitive's letters, then a number. Several tests can share an id, and a test can prove several. Select a primitive's browser cases across every spec with `-g`:

```sh
pnpm run test:focus -g '\bN\d+\b'
```

The letters are the ones in [SPEC.md](../../SPEC.md)'s section headings, plus `SW`, `CM` and `SI`: `O` Options and `hostDirectives` composition, `I` Utilities and identity, `C` Collection, `R` Presence, `L` Collapsible, `A` Accordion, `V` Popover, `G` Toggle, `S` Tabs, `U` ToggleGroup, `K` Toolbar, `Q` RadioGroup, `SI` Selection indicator, `F` Button, `N` Tooltip, `M` Field, `J` Checkbox, `W` Switch, `Y` Dialog, `SW` Swipe handle, `Z` Select, `CA` Calendar, `DF` Date field, `MN` Menu, `CM` Context menu, `DP` Date picker, `TO` Toast, `SL` Slider, `NF` Number field, `CB` Combobox, `OT` OTP field, `FF` File field, `PR` Progress, `AV` Avatar, `SA` Scroll area, `ME` Meter, `QF` Query field, `PG` Pagination, `MB` Menubar, `SP` Stepper, `TC` Table of contents, `SH` Sort, `FS` Fieldset, `CG` Checkbox group, `PW` Password field, `RT` Rating, `HC` Hover card, `TR` Tree, `AC` Autocomplete, `NV` Navigation menu, `CP` Color, `SR` Splitter, `CR` Carousel, `DN` Reorder list, `H` SSR and hydration.

`-g` doesn't reach the Node checks (see [Layout](#layout)), which run whole and name their ids in comments and output: `P1` the package inventory, `P2` the public types, `D1` the TSDoc, and some primitives' own, such as `K9`.

`docs-checks.mjs` rejects a public declaration or member whose comment is missing, only repeats its name, or was lost in packaging, and a compiler-required export without `@internal`. Before a release, a person also checks that each comment says what the name and type don't.

## Red controls: `pnpm run test:controls`

A red control breaks the code on purpose to prove that a case catches it. This command replays a file of them without rebuilding the package for each one:

```json
[
  {
    "name": "SW1 offset not written",
    "cases": "\\bSW1\\b",
    "edits": [
      [
        "packages/origami-ui/dialog/src/dialog-session.ts",
        "this.#element.style.setProperty(\"--og-dialog-swipe-x\", `${x}px`);",
        "void x;"
      ]
    ]
  }
]
```

```sh
pnpm run test:controls ~/evidence/controls.json
```

`cases` is a pattern for Playwright's `-g`, without the `/pattern/` form or backreferences. An edit is `[file, old text, new text]`: it names a file under `packages/origami-ui/<entry point>/src` or `examples/origami-ui/src`, and its old text must occur there exactly once. `browsers` (default `["chromium"]`) and `hydration` (`"eager"`, or `"incremental"`) are optional. The whole file is checked before a server starts.

After an `acceptance:sync`, the command starts one to three development servers, one per 6 GB of available memory. Each compiles its own copy of the library and example source, so your checkout is only read. The cases run unmodified once per server, then once under each control's edits. Starting takes a few minutes, so use it for several controls at once; for a single one, edit the source, sync, and run `acceptance:test` with that control's own project and cases, as [Focused runs](#focused-runs) shows.

| Verdict       | Meaning                                                                                               |
| ------------- | ----------------------------------------------------------------------------------------------------- |
| `red`         | A case that passed unmodified failed. Confirm that the printed line is the behavior the edit removed. |
| `survived`    | Every case still passes: nothing catches the edit.                                                    |
| `build error` | The edited copy doesn't compile.                                                                      |
| `no baseline` | No case ran, or one didn't pass unmodified. Run that control again, or fix its pattern.               |

It exits 0 only when every control is red in every browser it names. The reports, traces and server logs stay in `.acceptance-evidence/controls` until the next run.

This is the one place that compiles library source instead of the packed package, so its result counts only as the red half of a control. The other half is the restored check, which the command prints at the end: the same cases on the packed package that its own sync installed. Every gate runs on the packed package.

## Commit gate: `pnpm run test:commit`

`test:full` with `ORIGAMI_TIER=commit`: the same static steps, with readiness and observer calibration (steps 7 and 8) in chromium only, then each matrix axis only where it reaches the library.

| Group                                                                   | `no-preference`                                                                                                                                                                                              | `reduce`                                                                                 |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| `development-eager`                                                     | every case                                                                                                                                                                                                   | the Presence specs: `core`, `composition`, `popover`, `tooltip`, `carousel`, `hydration` |
| `development-incremental`, `production-eager`, `production-incremental` | the cases `hydrationAndErrorCases` in [`playwright.config.ts`](playwright.config.ts) matches: hydration, Angular's production errors, the Checkbox's leak check, and the Splitter's and Reorder's core cases | not run                                                                                  |

Only chromium runs: the release gate covers Firefox and WebKit, and a focused run checks them while iterating when focus, pointer or geometry behavior changes. Both tiers run reduced motion only on the Presence specs (see [Release gate](#release-gate-pnpm-run-testfull)). Incremental hydration changes how a fixture is created, which the hydration cases check primitive by primitive. Production changes the build, the server and the shape of Angular's DI errors, which the hydration and error cases cover. `matrix-summary.mjs` certifies the tier's own selection and records `"tier": "commit"`. A commit-tier summary is not release evidence.

## Release gate: `pnpm run test:full`

`matrix-summary.mjs --reset`, then `acceptance:gate-checks` (steps 1–8), then step 9:

1. `acceptance:skips`: the source skip check.
2. `acceptance:prepare`: build the library, stage the example and run a clean, strict npm installation (`--strict-peer-deps`, no legacy/force resolution, no lifecycle scripts) of the whole pinned closure, then verify it.
3. `typecheck`, `snippets:check` (the README's code examples, against the built package) and `acceptance:typecheck`.
4. `acceptance:check`: P1 package inventory, P2 types, D1 docs, Node checks.
5. `acceptance:aot`: the four genuine AOT/SSR builds (development/production × eager/incremental).
6. `acceptance:bundles`: P1 bundle identity over those builds, from each build's separate browser and server metafiles (`browser-stats.json`, `server-stats.json`).
7. `acceptance:browser-readiness`: all three engines.
8. `acceptance:observer-calibration`: all three engines.
9. `acceptance:matrix`: the 24 product projects as four sequential runtime-hydration groups, one server each, with test files spread over workers on half the logical cores, serving the production outputs from step 5 (`ORIGAMI_PREBUILT=1`). Then `matrix-summary.mjs`.

The 12 `reduce` projects run only the Presence specs (`core`, `composition`, `popover`, `tooltip`, `carousel`, `hydration`), as in the commit tier: the cases that need the project's reduced-motion preference to cover Presence and its composers, because consumer CSS removes the animations Presence would wait for. Other specs aren't selected for it: their cases exercise nothing the preference changes (a shared fixture such as `core` has reduced-motion rules, but only for its Presence elements); ScrollArea's hide transition reacts to the preference (a press during it reaches the content instead of the Scrollbar) but no case covers that; cases that need the preference elsewhere set it themselves in every project: Toast's TO5, the Navigation menu's NV5, the Autocomplete's AC12, the Swipe handle's SW16 and the Context menu's CM9.

Both `test:full` and `acceptance:matrix` start with `matrix-summary.mjs --reset`. It refuses an inherited `ORIGAMI_SUITE`, `ORIGAMI_BROWSER`, `ORIGAMI_MATRIX_TARGET` or `ORIGAMI_SHARD`, so calibration and the matrix always cover every engine and group of their tier, and it deletes the result files the summary reads and the summary from earlier runs; traces and other diagnostics stay. The summary takes no arguments; pnpm appends extra `test:full` arguments to it, so they fail the gate instead of focusing it.

It stops at the first failing step. Use `NG_BUILD_MAX_WORKERS=2 pnpm run test:full` on small hosts. Every product run warms its servers first (`warm-servers.mjs`): under concurrent first requests, a cold development server can render a deferred route without its content. On the reference host (16 logical cores), `test:full` takes about 40 minutes and `test:commit` about 15.

`matrix-summary.mjs` lists the complete product inventory from the configuration and requires that:

- it reads every `product/*/playwright-results.json`: in `test:full` the four group results, written after its reset; in CI the shards' results, which `origami-commit-gate` or the Release gate's `summary` downloads from that run into a fresh checkout (no reset runs there);
- every discovered row in the tier's projects (all 24 for `test:full`, 5 for `test:commit`) was executed exactly once;
- every row passed or is a known hydration applicability skip: one of the listed `hydration.spec.ts` tests (by title), skipped by an authored `test.skip(condition, reason)` in a project whose `hydration` metadata it does not apply to. Any other skip fails, so a new applicability skip must be added to that list;
- there were no unexpected, flaky or interrupted results and no top-level errors.

It writes `.acceptance-evidence/product/matrix-summary.json`, which records:

- the commit and any uncommitted paths;
- per-project counts and the skip reasons.

## Gates in CI

The repository's workflows run both gates on GitHub-hosted `ubuntu-latest` runners (4 vCPU), with `NG_BUILD_MAX_WORKERS=2` wherever they build: the **CI** workflow runs `test:commit` for every pull request that reaches Origami, and the **Release gate** workflow runs the release gate on `main` every night and on demand, both split across parallel jobs (below). A pull request reaches Origami when it changes `packages/origami-ui`, its example under `examples/origami-ui`, or anything outside every workspace package (`scripts/`, `.github/`; a lockfile change alone reaches no package); otherwise the gate's jobs are skipped, which passes the required check, `origami-commit-gate`. The runner is disposable, so it installs the engines with `playwright install --with-deps` instead of private WebKit libraries. The geometry cases measure text-sized boxes calibrated on the reference host, where the fixtures' `system-ui` and `sans-serif` resolve to Liberation Sans; each job that runs a browser installs [`fonts.conf`](fonts.conf) as the user's fontconfig so the runner measures that font instead of DejaVu Sans. Each job uploads its evidence as an artifact, also when it fails.

CI runs `test:commit`'s steps as 10 jobs, about 11 minutes when runners are free:

- `origami-gate-checks`: `acceptance:prepare`, package, docs, AOT, bundle, chromium readiness and observer calibration. The skip, type, snippet, template and Node checks aren't repeated here: `test-origami` runs them on every pull request, under the required `checks`. Artifact `origami-commit-checks`.
- `origami-gate-shard`, 8 entries: `development-eager` in five parts (`ORIGAMI_SHARD`) and one entry for each other group, each on its own `acceptance:prepare`; a production entry builds, P1-checks and serves its own output. Artifact `origami-commit-shard-<group>-<part>`.
- `origami-commit-gate`: fails unless all of them passed, then runs `matrix-summary.mjs` over the shards' results, so a case that no shard ran fails the gate. Artifact `origami-commit-summary`.

The Release gate runs `test:full`'s steps as 14 jobs, about 30 minutes when runners are free:

- `checks`: `acceptance:gate-checks`, every step but the product matrix; artifact `origami-release-checks`.
- `shard`, 12 entries, one per runtime-hydration group × engine (`ORIGAMI_MATRIX_TARGET`, `ORIGAMI_BROWSER`): `acceptance:prepare`, that engine's readiness, then `acceptance:test`. A production shard first builds its group's output and runs P1's bundle identity on it (`bundle-checks.mjs --output`), then serves exactly that build (`ORIGAMI_PREBUILT=1`), as `test:full` serves the builds `acceptance:bundles` checked. Artifact `origami-release-shard-<group>-<engine>`: its `product/<group>-<engine>/` results and diagnostics. Every shard runs to the end, so a red run shows every failing group and engine.
- `summary`, after all of them pass: `matrix-summary.mjs` over the shards' results; artifact `origami-release-summary`.

To recover from a failed shard, use **Re-run failed jobs**: it reruns that shard and the summary on the same commit, and the summary reads the rerun's results with the other shards' from the first attempt. A new `workflow_dispatch` run also works. Nightly and dispatched runs on `main` share one concurrency group, so the newer of two waiting runs replaces the other.

## Focused runs

```sh
# One group's server and its six projects:
ORIGAMI_MATRIX_TARGET=development-incremental pnpm run acceptance:test
# One project, selected cases:
ORIGAMI_MATRIX_TARGET=development-incremental pnpm run acceptance:test \
  --project=chromium-development-incremental-no-preference --grep 'H1 H2 H3'
# One engine's calibration:
ORIGAMI_SUITE=calibration ORIGAMI_BROWSER=firefox pnpm run acceptance:observer-calibration
```

Always set `ORIGAMI_MATRIX_TARGET` for focused product runs. `--project`/`--grep` alone do not select a server, so every group's server would start. Plain `acceptance:test` without a target starts all four servers at once; use it only on a host that can afford that. Add `--workers=1` to run tests one at a time, for example to rule out load-dependent timing. Focused runs are diagnostics, never qualification.

A `reduce` project runs only the Presence specs in both tiers, and `--grep` can't widen a project's own selection: `--project=chromium-development-eager-reduce -g '\bSA5\b'` finds no tests. To check another case under reduced motion, emulate the preference in the test (`page.emulateMedia({ reducedMotion: "reduce" })`, as TO5 does).

| Variable                   | Effect                                                                                                                                                                                                                                                         |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ORIGAMI_SUITE`            | `product` (default) or `calibration`                                                                                                                                                                                                                           |
| `ORIGAMI_MATRIX_TARGET`    | `development-eager`, `development-incremental`, `production-eager` or `production-incremental`: one server and its projects: six in the release tier (two with `ORIGAMI_BROWSER`), two for `development-eager` and one for the other groups in the commit tier |
| `ORIGAMI_BROWSER`          | `chromium`, `firefox` or `webkit`: restrict projects; other engines' setup is not evaluated; the commit tier accepts only `chromium`                                                                                                                           |
| `ORIGAMI_SHARD`            | `<current>/<total>`: run one of `<total>` parts of the selected product rows, cut by spec file and project; CI's gates set it                                                                                                                                  |
| `ORIGAMI_PREBUILT=1`       | Production servers serve existing `.scratch/consumer/dist/consumer-{eager,incremental}` instead of building first; `test:full` sets it right after `acceptance:aot`, a Release gate production shard after building and P1-checking its own output             |
| `ORIGAMI_TIER`             | `release` (default) or `commit`: the commit gate's selection (see [Commit gate](#commit-gate-pnpm-run-testcommit)); both run `reduce` projects on the Presence specs only, and `commit` runs chromium only                                                     |
| `ORIGAMI_WEBKIT_DEPS_ROOT` | Private WebKit libraries; when set, a missing or stale setup is an error                                                                                                                                                                                       |

## Optional checks

| Command                                   | Use                                                                                                                                                                                                                   |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm run acceptance:bundles:audit`       | P1 plus byte pins of the reviewed SDK/builder/host sources, the exact SSR engine-manifest shape and classification of every emitted output. Run after an Angular SDK or `server.ts` change, and review any pin change |
| `pnpm run acceptance:bundles:calibration` | Seven native esbuild pass/rejection controls for the bundle graph collector, including split browser/server metafiles. Run whenever `bundle-context-audit.mjs` changes                                                |

## Evidence

Results go to `packages/origami-ui/.acceptance-evidence/` (ignored). Each selection has a fixed directory, and rerunning that selection replaces it:

- product runs: `product/<group>/`, or `product/all/` without a target, plus `-<browser>` with `ORIGAMI_BROWSER`, or `-commit` in the commit tier, then `-<current>-of-<total>` with `ORIGAMI_SHARD`;
- calibration: `calibration/all/`, with the same suffixes;
- each directory holds `playwright-results.json` and `browser-results/` (traces and screenshots of failures, case attachments).

Copy a run elsewhere to keep it.

Release qualification is:

- in CI, which Publish requires: a green Release gate run on the released commit or on any commit from it back to its nearest non-release ancestor (release commits only move versions), whose `summary` job certified it, with its `origami-release-summary`, `origami-release-shard-*` and `origami-release-checks` artifacts as the summary, the results, and the package, bundle and engine readiness evidence;
- elsewhere: `test:full` green from a clean checkout of an identified commit, with that summary, the result files it read and the receipts in `.acceptance-evidence/`;
- either way, `tier` `release` and `uncommitted` empty in `matrix-summary.json`.

A run from an uncommitted tree needs a saved patch; a commit SHA does not identify unrecorded edits.

Further rules:

- Before a release, every required case's assertions have been independently reviewed. The gate proves that they ran, not that they prove enough.
- **B2** runs real development and production servers, eager and incremental hydration, both motion preferences (reduced motion on the Presence specs only) and all three engines. WebKit automation is not Safari, iOS or physical-device certification.
- Discovery (`--list`), readiness, calibration and focused or fast runs are not product qualification.

## Fixture and observation rules

- Fixtures use public package imports only: no source aliases (except in [`test:controls`](#red-controls-pnpm-run-testcontrols), whose copy resolves them to library source), private Context access or guessed IDs. Generated IDs and values are compared for equality, uniqueness and stability, never for spelling.
- `observation.ts` holds the real main response to capture raw SSR HTML and pre-bootstrap node, parent, ID, association and value references, then passively records transient removal, duplicate IDs/labels and unexpected entrances while hydration proceeds. It does not replace DOM constructors, HTML, annotations or Angular hydration metadata. Its `holdDependency` and `actBeforeHydration` hold a block's genuine lazy response while a case acts, to prove deferred replay.
- Replay readiness is established from genuine listener registration before the trusted action. `data-shell-attached` and `data-client-render-seen` are ordinary owner callbacks, not hydration-complete barriers.
- `contract-test.ts` captures every page error and console error with structured arguments and fails a test on any it did not explicitly expect. Expected native errors are declared exactly (`expectExactly`). `consoleMessage` matches an `ErrorHandler` report by its message and `runtimeErrors.reported(count)` waits until that many errors of any kind are recorded; `expectExactly` checks which ones at teardown.
- `geometry.ts` derives expected placement from measured DOM edges and independent logical-axis arithmetic, never Floating UI.
- Waits are bounded observable predicates or real animation/frame observations, not fixed sleeps. Trusted input comes from Playwright; synthetic events are labelled as handler checks, never as trusted evidence.
- A fixture's native event listeners may observe or cancel an opening, never show or hide the element or change its Popover mode themselves.
- An action outside an open Popover can dismiss it: change placement and bindings, and close it by script, from controls inside its Content. Test an outside press apart from moving focus by script.
- Managed-lifetime cases use genuine `ViewContainerRef`/`ComponentRef` and `ApplicationRef` destruction.
- `injectUniqueId` SSR identity matching is guaranteed only for an ID rendered as its host element's `id`. Other allocations, and every `injectUniqueValue` allocation, are checked for validity, uniqueness and stability, never for server/client correspondence.

## Observer calibration

`observer-calibration.test.ts` runs 15 native DOM cases per engine against the real `observation.ts` collector and its `assertReferences` assertion. The cases cover duplicates, wrappers, same-turn moves, relabeling, entrance markers, ancestor removal and the record flush on stop. It proves the collector detects what the product cases rely on it to detect; it is not product acceptance. Keep it green in all three engines whenever `observation.ts` changes.

## Known evidence limits

These stay open and must be reported as such, not as passes:

- **L4/A3:** native find-in-page is unproven where not observed. Trusted fragment navigation is asserted wherever `onbeforematch` exists; disabled-native enhancement is unproven.
- **V6:** trusted mismatched-pointer and injected pointercancel gestures are unproven: browser drivers can't send them across engines. The pointercancel of a native drag is asserted in Chromium and Firefox; WebKit's completed drag emits none.
- **V13:** out-of-order asynchronous geometry resolution is unproven without recorded interleaving.
- **V10:** the browser paint probe is a real frame sample, not universal physical-display certification.

## Private WebKit libraries

`setup-webkit.py` authenticates the signed Ubuntu noble/security/updates indices and exactly the 13 pinned packages (versions, SHA-256 and sizes) in `webkit-packages.json`. It extracts only their data archives, without package scripts, verifies the native relocation closure, and writes a success receipt under the runtime root's `metadata/`. Pins that are missing from later indices, changed hashes, failed signatures or unresolved symbols stop the setup; a pin refresh needs review. The runtime root must be private and outside the repository and system directories.

Prerequisites: Linux x86_64, Python 3, curl, gpg/gpgv, ar, tar with xz/zstd, and ldd.

`webkit-launch.ts` checks that receipt against `webkit-packages.json` and the installed `webkit-2359` bundle. It then launches the unchanged bundled MiniBrowser with the private library path, applied to WebKit projects only. Without `ORIGAMI_WEBKIT_DEPS_ROOT`, Playwright's ordinary WebKit launch is used.
