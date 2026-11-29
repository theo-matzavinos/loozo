# Scale benchmark

Measures how `@loozo/angular-router` scales with the number of routes: first generation, regeneration while serving, `ng build`, type-checking, bundle size and the built app's bootstrap and navigation in Chromium, each on a generated fixture of 100, 300 and 1,000 routes by default. A second workload measures the same routes declared through `@loozo/angular-launch`'s route extension, with SSR and RPC latency in place of the browser; see [Launch workload](#launch-workload). A third adds retained and remembered search keys; see [Remembered workload](#remembered-workload).

It runs on demand only, not in CI. Timings depend on the machine and on whatever else it's running, so compare numbers from one machine under similar load, and read them next to the machine and load averages recorded with them.

## Running

Prerequisites, once per checkout and again after changing the package's source:

```sh
pnpm install --frozen-lockfile                # at the repo root
pnpm --dir packages/angular-router build      # the benchmark runs the built package
pnpm --dir packages/angular-launch build      # the Launch workload also runs built Launch
pnpm --dir packages/angular-router exec playwright install chromium   # the router workload's runtime phase
```

The benchmark checks that the package is built but not that the build is current. From `packages/angular-router`:

```sh
pnpm run bench                                          # 100, 300 and 1,000 routes, every phase
pnpm run bench --scenarios 10,100 --out /tmp/new-directory
pnpm run bench --scenarios 300 --samples boot=20,warm=60
pnpm run bench --check                                  # also compare against bench/budgets.json
pnpm run bench --deterministic --check                  # generate, build, tsc and bundle once each; what CI checks
pnpm run bench --workload launch --check                # the Launch workload, against bench/launch-budgets.json
pnpm run bench --workload remembered --scenarios 100 --check   # the remembered workload, against bench/remembered-budgets.json
```

The script runs under the machine-wide gate lock (`packages/origami-ui/tests/acceptance/gate-lock.sh`): while an acceptance run or another bench holds it, it prints `origami gate: waiting for …` and starts once it's released. A full run holds the lock until it finishes.

The flags, `results.json`, budgets and the `record`/`check` CLI are the shared harness's; see [`tools/bench/README.md`](../../../tools/bench/README.md). The router's own flag and defaults:

| Option                | Default                     | Meaning                                                                                                                                                                                                                                                                                       |
| --------------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--workload <name>`   | `router`                    | `router`, `remembered` (see [Remembered workload](#remembered-workload)) or `launch` (see [Launch workload](#launch-workload)).                                                                                                                                                               |
| `--scenarios <list>`  | `100,300,1000`              | Comma-separated route counts, each a positive multiple of 10. Each gets its own fresh consumer.                                                                                                                                                                                               |
| `--samples <list>`    | by workload, below          | Samples per measurement. Metrics are medians unless their label says p95.                                                                                                                                                                                                                     |
| `--timeout <seconds>` | `1200`                      | Limit for each command and each wait, including each runtime sample's wait for its page. Exceeding one fails the run. A wait checks its limit between polls, so a long synchronous generation pass can overrun it; the serve process as a whole is killed at the limit times (3 + 2 × edits). |
| `--check [file]`      | the workload's budgets file | The router workload reads `bench/budgets.json`, the Launch workload `bench/launch-budgets.json`. Every budgeted route count must be in the run.                                                                                                                                               |

Sample names and defaults:

- router: `generate=3,edits=3,build=1,ngc=3,tsc=1,boot=10,cold=10,warm=30,screens=30,commits=30`;
- remembered: `generate=3,build=1,ngc=3,tsc=1,boot=10,cold=10,warm=30,screens=30,commits=30`;
- Launch: `generate=3,build=1,ngc=3,tsc=1,ssr=1000,rpc=1000,large=100,starts=10,memory=30` (`starts` counts trials of two fresh servers each, `memory` recorded pairs; see [Server memory under a large RPC](#server-memory-under-a-large-rpc)).

A name the workload doesn't have is a usage error.

Route counts run one after another and every heavy step runs alone. The 1,000-route size dominates: expect it to take tens of minutes. Progress goes to stderr; the results table goes to stdout at the end, ready to paste below.

### Recording the timing budgets

The timing budgets are recorded in a container built from `bench/Dockerfile`: Playwright's image for the version the package pins (its Chromium and the libraries it needs) with the repository's Node and pnpm. From the repo root, on the recording machine:

```sh
docker build -t loozo-router-bench -f packages/angular-router/bench/Dockerfile packages/angular-router/bench
mkdir -p "$HOME/bench-home" /tmp/bench-out   # as yourself: a missing bind-mount source is created as root
docker run --rm --cpuset-cpus=3-5,9-11 --ipc=host --user "$(id -u):$(id -g)" \
  -e HOME=/home/bench -v "$HOME/bench-home:/home/bench" \
  -e XDG_RUNTIME_DIR="/run/user/$(id -u)" -v "/run/user/$(id -u):/run/user/$(id -u)" \
  -v "$PWD:/repo" -v /tmp/bench-out:/out loozo-router-bench sh -c \
  'pnpm install --frozen-lockfile && pnpm --dir packages/angular-router build && pnpm --dir packages/angular-launch build \
   && pnpm --dir packages/angular-router run bench -- --out /out/router-1'
```

`--cpuset-cpus` keeps the bench on one 3-core cluster with both of its hyperthreads (check which logical CPUs share a core with `lscpu -e`); `--ipc=host` gives Chromium its shared memory; the `XDG_RUNTIME_DIR` mount shares the host's gate lock, which `gate-lock.sh` keeps in `$XDG_RUNTIME_DIR/origami-gate.lock`, so a container's run queues behind the host's benches and acceptance runs and they behind it. The checkout's `node_modules` and builds are the container's: install and build in it before the first run, and again on the host before running there.

Each run writes `<out>/results.json` and, per route count, `<out>/<routes>/consumer` (the scratch app) and `<out>/<routes>/logs` (every command's output, the serve phase's edit samples and its Architect logs, and the Launch runtime phase's server output). The Launch workload's runtime phase adds `<out>/<routes>/consumer-bare`, the same app without middleware.

## Fixture

The fixture is the repository's `examples/angular-router` app with a generated route tree in place of its routes, a pure function of the size. Route definitions are authored up front (`route.ts` files with paths, parents and config), in filesystem mode. The tree repeats a block of ten declarations, four digits naming each block:

```text
src/routes/gNNNN/            layout page with a RouterOutlet; canMatch, resolve and title,
  guard-helper.ts            whose guard and resolver call these two helper modules
  resolver-helper.ts
  static/l0 … static/l6      seven static leaves; l1 has a title
  $id/                       numberParam id, layout page
    detail/                  leaf, inherited id
```

`static/` is a plain directory without a page, so it contributes a URL segment but no declaration; it keeps the leaves from overlapping `$id`. URLs and declarations are at most three levels deep. Besides each block's root, the fixture has one resolver (`g0000/static/l2`). Each block's helpers read distinct globals, so the bundler can't fold them together.

Block `g0000` also holds the runtime phase's screens and the commit pages' reference, so they're the same size at every route count. Their pages differ from the other leaves', and l4, l5 and l6 also declare one search key, `page: numberParam`, so their `route.ts` files and generated records carry it and a navigation that only changes it commits underneath their mounted readers:

| Page              | Shell link       | What it renders                                                                                                                                                                                                                                                          |
| ----------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `g0000/static/l3` | `screen-links`   | 500 `RouterLink` anchors to `g0000/$id` (ids 0 to 499), their typed `link({ to, params })` values built once in a `computed` and read through `@let`.                                                                                                                    |
| `g0000/static/l4` | `screen-readers` | 1,000 reader components, each with its own `injectRoute()` from l4's `route.generated.ts`, rendering `title()`, and `params()` and `search()` through a local `JSON.stringify`.                                                                                          |
| `g0000/static/l5` | `screen-active`  | 1,000 reader components, each with its own `injectActiveRoute()`, binding `active()?.is(l5)` as an attribute and rendering the active route's `title()`, `params()` and `search()` in the same spans as l4's. Its import moves `routes` out of `main.js` in a dev build. |
| `g0000/static/l6` | none             | The [mounted-reader commits](#commits-under-mounted-readers)' reference: l4's page and reader, with one reader.                                                                                                                                                          |

Each screen, and l6, writes its 500, 1,000 or one item out in the template at generation time, without `@for` (which would pull Angular's repeater runtime into the startup bundle, even from a lazy page) and without `JsonPipe` (whose module also holds eager directives). The items sit in a `[data-bench-content]` element followed by a hidden `<span>` that carries the screen's `data-bench-page` marker; their `h1` has no marker and the page builds no sibling link. A navigation to a screen arrives at its cutoff, not at the marker alone (see [Runtime](#runtime)).

`gNNNN` and `gNNNN/$id` have children, so both are route groups: their children's records load from their `children.generated.ts` (two per block). The root callbacks keep each block's root copy and its two helpers in the startup bundle, the edge that split it into a file per block before route groups.

Every other page's `h1` carries its route id as `data-bench-page` (`g0000/static/l0`, `g0000/$id`, …), the marker the runtime phase waits for. The shell has twelve bench links, `cold` to the last block's `static/l1`, `warm-a`/`warm-b` to `g0000/static/l0` and `static/l1`, one to each screen, and `commit-l4-1` … `commit-l6-2` to l4, l5 and l6 with `?page=1` or `?page=2`, and `src/main.ts` marks `bench:bootstrap` just before `bootstrapApplication`. The shell also subscribes to the router's events for the commits' proof (`window.__benchRouter`: navigation starts, the last success's id and URL, and a later `NavigationEnd` listener the runner subscribes once a commit page's readers have mounted).

Every page other than the screens uses the generated route shape a consumer would: `injectRoute()` from its colocated `route.generated.ts`, `title()` read in its template (and `params().id` or `data()` where it has them), its `params`, `search` and `data` signals, and a typed `link({ to })` to a sibling's `destination` from that sibling's `destination.generated.ts`. The shell uses `injectActiveRoute()` from `generated/routes.generated.ts`, reads the active title and narrows with `is()` to read and navigate with `g0000/$id`'s typed `id`.

## Metrics

Each metric key below is how `results.json` and the budgets file name it. Times are milliseconds, sizes bytes; the table formats them by the shared rule ([How values read](../../../tools/bench/README.md#how-values-read)). The registry in `bench/metrics.mjs` holds each key's class and budget rule: sizes, counts and instantiations are deterministic, so `--deterministic` measures and checks them; timings and memory aren't.

The phases run in this order: `generate`, `serve` (router workload only), `build`, `ngc`, `tsc`, `bundle` and `runtime`. `--deterministic` skips `serve`, `ngc` and `runtime` and takes one sample of the others.

| Key                                                    | What it measures                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `generate.ms`                                          | First generation: the awaited internal `generate()` call in a fresh Node process, with every generated file removed and no persistent compiler state. Excludes Node startup and module loading. The OS file cache is warm, so this isn't a cold-disk number. Every sample must publish identical files and leave the authored files untouched.                                                                                                                                                                                                                                                                                           |
| `generate.processMs`                                   | The same sample's whole process, from spawn to exit.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `serve.startupMs`                                      | Serve: from scheduling the router serve target to its first successful build. Includes its initial generation (which finds nothing to change). Angular's dependency prebundling starts in this window but can finish after it, so the first edit may overlap it.                                                                                                                                                                                                                                                                                                                                                                         |
| `serve.generatedMs`                                    | Serve: from writing an edit to `g0000/static/l0/route.ts` until both files it changes hold their full expected bytes: the route's `route.generated.ts`, whose copy gains or loses the `.title` step, and `src/routes/g0000/children.generated.ts`, whose record gains or loses its callbacks and the import of that copy (`routes.generated.ts` only types the route, so it doesn't change). Edits alternate adding and removing a `title`, a route with no other callbacks. The expected bytes come from the generator itself, run once each way before serving starts; any other content fails the run.                                |
| `serve.servedMs`                                       | Serve: from the same write until the dev server serves the changed record in `g0000`'s children chunk, found by following the `import()` of `g0000`'s loader in `main.js`, or in the chunk `main.js` statically imports `routes` from (the dev build's layout once `g0000/static/l5` imports `injectActiveRoute()`). An unavailable chunk sends the next poll back to `main.js`. Each probe records every file it fetched with its status (`serve.servedProbes` in `results.json`); a file without the expected shape fails the run with the file saved. Includes Angular's rebuild after generation and the dev server's file watching. |
| `serve.templateMs`                                     | Serve: from writing an edit to `g0000/static/l0`'s template until Angular's next build output. Before serving starts, the page's inline template moves to `page.html`; serving ends by moving it back. Each edit appends a paragraph. Serve must start no generation pass for it: each edit waits 1.5 s more and fails the run if serve started one (`templateEdits[].generations` in `results.json`; title edits record theirs too and fail the run without one). Includes the dev server's file watching.                                                                                                                              |
| `build.ms`                                             | `ng build proof` through the router's application builder, whole process, so it includes the generator preflight and CLI startup: a production browser build with scripts and styles optimization (fonts off), stats, no source maps and hashed file names.                                                                                                                                                                                                                                                                                                                                                                              |
| `typecheck.ngcMs`                                      | `ngc -p tsconfig.app.json --noEmit`, whole process: the app's TypeScript plus its Angular templates under `strictTemplates`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `typecheck.tscMs`                                      | `tsc -p tsconfig.app.json --noEmit --extendedDiagnostics --incremental false`, whole process: TypeScript only, no templates.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `typecheck.tscCheckMs`, `.instantiations`, `.memoryKB` | That `tsc` run's own `Check time`, `Instantiations` and `Memory used` (TypeScript's figure, not the process's peak). Every reported diagnostic is kept in `results.json`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `bundle.initial.raw`, `.gzip`, `.brotli`               | Initial bundle: the build's output for `src/main.ts` and every JS/CSS file it reaches through static imports in `browser-stats.json` (dynamic imports, such as lazy pages, excluded), cross-checked against `index.html`. Each file is compressed on its own (gzip level 9, Brotli quality 11) and the sizes summed. The manifest's `routeTables` flag marks the files holding generated route code: `routes.generated.ts`, the children tables and the per-route destinations and route copies.                                                                                                                                         |
| `bundle.initial.files`                                 | Initial bundle: the number of those JS/CSS files. A small constant count relies on Angular's chunk optimizer, which runs in optimized production builds; `results.json` also lists every input module with bytes in them (`bundle.initial.inputs`).                                                                                                                                                                                                                                                                                                                                                                                      |
| `bundle.initial.routeCopies`                           | Initial bundle: the distinct `route.generated.ts` modules with bytes in those initial files, each counted once across them. It guards that `main` loads only the route copies its records' native options, callbacks and redirects read, not every copy. Counted by file name, so a rename of the route copies would need its pattern in `bundle.mjs` updated.                                                                                                                                                                                                                                                                           |
| `bundle.lazy.raw`, `.gzip`, `.brotli`                  | Every other emitted JS/CSS file, summed the same way.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `bundle.server.raw`                                    | Launch workload only: the summed bytes of every `.mjs` file under `dist/proof/server`, the deployed server output. Moving code between eager and lazy server chunks keeps the total; the cold-start timings cover startup.                                                                                                                                                                                                                                                                                                                                                                                                               |
| `runtime.*`, `ssr.*`, `rpc.*`, `server.*`              | The built app's bootstrap and navigation in Chromium, or the Launch server's requests and cold starts; see [Runtime](#runtime).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

Boundaries worth keeping in mind:

- Type-check numbers are absolute: there's no untyped baseline, so they aren't the generated types' cost on their own.
- The serve phase runs Architect in the benchmark's own process, polling every 20 ms. Generation blocks that process's event loop, which can delay an observation; there's no "generation settled" event to wait for. Each edit waits for the served change and 1.5 s more before the next.
- Serve uses Angular's disk cache, on for every environment, in the consumer's fresh `.angular/cache`: a developer's first `ng serve` with dependency prebundling. `ng build` runs with the disk cache off, so every build is cold.
- After the serve phase the edited route is restored, so the build, type-check and bundle measure the same fixture first generation did; the build's generated files must match first generation's.
- The runtime phase loads the app only to time it; correctness stays with the package's own tests.

## Runtime

The `runtime` phase runs last, at each route count, on the production build the `build` phase left. It measures timings and, for Launch, the server's memory, neither deterministic, so `--deterministic` skips it, and it runs inside the bench's one gate lock: it launches Chromium through Playwright's library and the Launch server with Node, never through a `pnpm run` script. `conditions.runtime` in `results.json` restates the setup below.

Router workload, in headless Chromium, one browser process per route count, against a static loopback server for `dist/proof/browser` (no caching, `index.html` for every path that isn't a `.js` or `.css` file):

| Key                                                   | What it measures                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `runtime.bootstrapMs`, `runtime.bootstrapP95Ms`       | A fresh browser context per sample opens `/g0000/static/l0`. From the `bench:bootstrap` mark just before `bootstrapApplication` to the first time a `MutationObserver`, installed before the page's scripts, sees `[data-bench-page="g0000/static/l0"]`. Includes router initialization, the initial navigation and its lazy chunks; excludes fetching and parsing the HTML and JavaScript, kept per sample as `documentToBootstrapMs`. With 10 samples the p95 is their maximum. |
| `runtime.navigateColdMs`                              | The same page then clicks the shell's `cold` link to the last block's `static/l1`, a branch nothing has loaded yet, so its children table and page chunks load. Not sampled or recorded at 10 routes, where the only block is the one bootstrap loaded. From a capture-phase `click` listener's `performance.now()` to the destination's marker first being seen.                                                                                                                 |
| `runtime.navigateWarmMs`, `runtime.navigateWarmP95Ms` | One more fresh context; after 3 discarded round trips (6 navigations), clicks alternate between `warm-b` and `warm-a` (`g0000/static/l0` ↔ `static/l1`, both already loaded). Timed like a cold navigation.                                                                                                                                                                                                                                                                       |
| `runtime.navigateBoundMs`                             | The bound control, on the same page after the warm samples: `g0000/static/l0` → `static/l1` until l1's sibling link has its bound `href`. Same runner path and cutoff kind as the screens, so a screen minus the control is that screen's added end-to-end cost.                                                                                                                                                                                                                  |
| `runtime.linksNavigateMs`                             | `g0000/static/l0` → the 500-link screen (`static/l3`) until the marker, all 500 anchors and the last one's bound `href` are present.                                                                                                                                                                                                                                                                                                                                              |
| `runtime.readersNavigateMs`                           | `g0000/static/l0` → the 1,000 `injectRoute()` readers (`static/l4`) until the marker, all 1,000 readers and the last one's rendered `search()` are present.                                                                                                                                                                                                                                                                                                                       |
| `runtime.activeReadersNavigateMs`                     | `g0000/static/l0` → the 1,000 `injectActiveRoute()` readers (`static/l5`) until the marker and 1,000 true `is(l5)` bindings are present.                                                                                                                                                                                                                                                                                                                                          |

The control and each screen are timed the same way. If the last warm sample left the page at l1, one discarded click returns it to l0. Then, for the control and each screen in turn, 3 discarded round trips and `screens` (30) timed `l0 → target` legs; the way back to l0 isn't timed. A leg's cutoff is checked in the same `MutationObserver` callback as the marker, which also watches character-data changes: Angular updates initialized text nodes through `nodeValue`. The first timed visit to each target stores its proof in `runtime.screens` in `results.json` (counts, three sample `href`s, the readers' values, the l5 matches and title, the click and same-URL click counts), and the run fails unless it holds 500 anchors with `href`s `/g0000/0`, `/g0000/250` and `/g0000/499`, readers with title `g0000`, empty params and the workload's search, 1,000 of 1,000 active readers matching l5 with title `g0000` and the workload's search, and no click on the current URL. That all 500 anchors have an `href` is first-visit evidence, recorded and checked once per run, not a protection of each sample: a timed leg's cutoff checks the anchor count and the last anchor's `href` only, because reading 500 `href`s in every callback would add the reads to the interval.

Launch workload, against the built server `dist/proof/server/server.mjs` (the example's `server.ts`), started with `PORT=0` and ready when it prints `LAUNCH_READY`. On the warm server, each endpoint gets 20 discarded requests, then sequential requests at concurrency 1 over keep-alive loopback, each sending `x-bench-user: bench` and timed from just before `fetch` to the response body read in full; its checks run after the timer stops. Each request, discarded or timed, has `--timeout` to answer in full, body included. A cold-start server gets no discarded requests: it answers exactly one request, then stops (`server.*` below).

| Key                                                | What it measures                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ssr.p50Ms`, `ssr.p95Ms`                           | `GET /g0000/1`, which must answer 200 with `data-bench-page="g0000/$id"` in its HTML. It runs the item namespace's guard, resolver and title, and the block root's query through `.use(timing)`: the fixture's richest page.                                                                                                                                                                                                                                                                                                                 |
| `ssr.bareP50Ms`, `ssr.bareP95Ms`                   | The same, against the same route count built without the block roots' `.use(timing)`: a second, untimed build in `<routes>/consumer-bare`, whose log is `logs/build-bare.log`.                                                                                                                                                                                                                                                                                                                                                               |
| `rpc.queryP50Ms`, `rpc.queryP95Ms`                 | `POST /_rpc/g0000/read` with `{"input":null}`, `content-type: application/json` and `origin` set to the server's origin; the JSON answer must be `{ "user": "bench", "block": "g0000" }`.                                                                                                                                                                                                                                                                                                                                                    |
| `rpc.mutationP50Ms`, `rpc.mutationP95Ms`           | `POST /_rpc/g0000/write` with `{"input":{"text":"bench"}}`, which runs the input schema and the mutation; the answer must be `{ "user": "bench", "text": "bench" }`.                                                                                                                                                                                                                                                                                                                                                                         |
| `rpc.largeQueryP50Ms`, `rpc.largeQueryP95Ms`       | `POST /_rpc/g0000/large` with `{"input":null}`: 14,000 `{ id, name, tags, score }` rows, about 1.0 MB of JSON, built on the server's first call and memoized. The first, discarded response must hold at least 1,000,000 UTF-8 bytes; every timed one must have exactly its length, 14,000 rows, and rows 0, 7,000 and 13,999 as generated.                                                                                                                                                                                                  |
| `rpc.largeMutationP50Ms`, `rpc.largeMutationP95Ms` | `POST /_rpc/g0000/largeWrite` with the same 14,000 rows as input, serialized once before timing and at least 1,000,000 UTF-8 bytes; its schema checks only that `rows` is an array. Every answer must be exactly `{"count":14000}` (15 B).                                                                                                                                                                                                                                                                                                   |
| `server.readyMs`                                   | Cold start: per trial (`starts`, 10), two fresh servers of the middleware build, each from just before `spawn` to its `LAUNCH_READY` line (20 samples). Node's own startup is included.                                                                                                                                                                                                                                                                                                                                                      |
| `server.firstSsrMs`, `server.firstRpcMs`           | From the same `spawn` to the first response's body read in full: one server of each trial sends `GET /g0000/1` first, the other `POST /_rpc/g0000/read` (10 samples each). Before the first trial the runner starts its own `fetch` client against a throwaway loopback listener, so the first trial's SSR doesn't pay for it and no measured server gets an extra request. Each server stops and is joined after that request, also when it fails; `runtime.coldStarts` in `results.json` lists each process's PID, first request and exit. |

The cold starts run first. Then the middleware server runs SSR, query, mutation, the large query and the large mutation, in that order; then it stops and the bare server runs SSR. RPC isn't measured without middleware. Last, a fresh middleware server started with `--expose-gc` takes the [memory pairs](#server-memory-under-a-large-rpc); no timed request runs on it. `runtime.largePayloadBytes` in `results.json` records the large query's response, the large mutation's request and its reply in UTF-8 bytes.

A sample that fails fails the run; none is dropped. A request fails on a status other than 200, an answer without the expected marker or JSON (or, for the large endpoints, the size and rows above), or an answer that doesn't arrive in full within `--timeout`; a failed request stops the server it ran against. A navigation fails on a page error or when its cutoff isn't reached within `--timeout`, which is how a cancelled or failed navigation shows; the message lists each part of the cutoff and whether it held when the wait ended (the marker, the item count, the last item's binding or the `is(l5)` matches).

What these numbers are and aren't:

- The with/without-middleware SSR pair bounds end-to-end latency with and without the middleware chain; it doesn't isolate the middleware's cost. When the runtime phase was designed, the two medians differed by 0.1 ms, inside their run-to-run spread, and the difference changed sign in one of three paired runs. The middleware also writes a `Server-Timing` header, so the pair includes that work.
- The SSR server is the example's real wiring: request scope, RPC dispatch and abort handling. Its proof-only work per page is one pathname comparison and one `String.replace` on the HTML, small next to a render of about 5.5 ms.
- A fresh browser context isn't a cold OS, disk or JIT: the browser process stays warm between samples, and the OS file cache is warm.
- Pages count as arrived when their cutoff is in the DOM, not when they're painted. `runtime.bootstrapMs`, `runtime.navigateColdMs` and `runtime.navigateWarmMs` end at the static marker, which Angular inserts in its creation pass, before bindings run: the bound control arrives about 13 ms later than the warm navigation. Compare a screen with the bound control, not with the warm navigation.
- The screens measure whole-screen work: DOM, bindings, change detection scheduled by Angular, the links or readers, and the cutoff's own checks inside the interval (on l5, all 1,000 `is(l5)` reads). A screen minus the control is descriptive, not a per-link or per-reader API cost; a reader-side change smaller than the run's noise doesn't show.
- Each screen leg mounts the screen's readers and the way back destroys them, so work that a fix saves across later commits, while the same readers stay mounted, doesn't show there; the [mounted-reader commits](#commits-under-mounted-readers) measure that.
- The screens' templates are written out, so Angular's `@for` reconciliation isn't measured.
- The large RPC rows measure the HTTP server path: loopback, Node's `fetch` and text decoding are included, Launch's Angular caller (`remote-client.ts`) and in-process SSR calls aren't, so a client-side JSON change doesn't show. They measure time; the [memory rows](#server-memory-under-a-large-rpc) measure what a large request holds. The checks miss a same-length change to an unsampled row, or a field dropped from the warmup on while the response stays above 1 MB and the sampled rows hold; nothing in the fixture's serialization path produces either.
- A cold start is a fresh process, not a cold disk: the OS file cache is warm.
- Chromium coarsens `performance.now()` to 0.1 ms, so a warm navigation of about 1.2 ms is a dozen ticks.
- Another load profile can move the tails. Read the numbers next to the load averages recorded per phase.
- Launch's browser navigation and hydration aren't measured, and neither is throughput under concurrency.

### Commits under mounted readers

The screens above mount their readers on every leg. These rows keep readers mounted and commit navigations underneath them, so work a router change saves on every later commit shows: after the screens, the router and remembered workloads time search-only commits (`?page=1` ↔ `?page=2` on the same route, so Angular reuses the page) under three pages.

| Key                                                                              | What it measures                                                   |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `runtime.commitReferenceCpuMs`, `runtime.commitReferenceNavigationEndMs`         | One commit on l6, one `injectRoute()` reader: the reference.       |
| `runtime.commitReadersCpuMs`, `runtime.commitReadersNavigationEndMs`             | One commit under l4's 1,000 mounted `injectRoute()` readers.       |
| `runtime.commitActiveReadersCpuMs`, `runtime.commitActiveReadersNavigationEndMs` | One commit under l5's 1,000 mounted `injectActiveRoute()` readers. |

`…CpuMs` is the renderer's main-thread CPU for the commit: the Chrome DevTools Protocol's `Performance.getMetrics` `TaskDuration` in the `threadTicks` time domain, read just before the click and again just after the cutoff. Idle time waiting for the next frame isn't in it, which is why it's CPU and not elapsed time: an elapsed click-to-render time hides reader work behind the frame wait (1,000 route readers measured faster than one when this was designed). `…NavigationEndMs` is the elapsed time from the capture-phase click to a `NavigationEnd` listener the runner subscribes after every reader's own subscription, so it includes the readers' synchronous work on each router event and the rest of the navigation before that listener (`RouterLink`, guards, the remembered workload's storage write).

Per page, in its own fresh context booted at l0: one untimed click to the page's `?page=1` link mounts its readers, and the page saves them once every reader shows page 1 and disconnects the document-wide observer the other rows' cutoffs use, so a commit queues no mutation records for it; then 8 discarded and `commits` (30) timed commits alternate page 2 and page 1, clicked with the mouse at the links' saved coordinates. A commit's cutoff is a `MutationObserver` armed before the first CPU read on the last reader's search span, which resolves when it parses to the new page. After the second CPU read every commit is checked: the same reader nodes as at setup, every reader at the new page, the committed URL (and `pageSize=50` in the remembered workload), exactly one navigation start and one success since the previous commit, and click ≤ late `NavigationEnd` ≤ cutoff for this commit's navigation. `runtime.commits` in `results.json` keeps, per page, the setup and first timed commit's proof, every timed commit's page, CPU, `NavigationEnd` time and both CDP commands' round trips, and the last navigation id. Each commit, from arming to its proof, has `--timeout` to finish; a commit that doesn't fails the run with the page, the commit number, the expected page and the last reader's text. Cleanup waits a bounded time for the context to confirm its close; when it doesn't, a run that otherwise succeeded fails, and the browser's close ends whatever is left.

What these rows are and aren't:

- A row minus the reference is descriptive: l4 − l6 compares one route reader with 1,000 on otherwise equal pages; l5 − l6 also changes the reader kind and adds each active reader's `is(l5)` attribute. Per-reader cost comes from changing the count within one kind: when these rows were designed, 100 → 1,000 readers added about 11.8 µs of CPU per route reader and 17.7 µs per active reader per commit, layout included, on a quiet machine.
- CPU includes the commit's layout and any renderer task that lands before the second read, not only router and Angular code; the `NavigationEnd` time includes non-reader navigation work. Read them together.
- The cutoff watches only the last reader. The proof shows every reader reached the new page, but not that an earlier reader did so before the second CPU read; Angular refreshes the page's views in one pass, so on this fixture they do.
- The rows move with host load more than the screens do (see [Budgets](#budgets)). A small router change shows only in a quiet, back-to-back before/after on one machine.
- One fixture shape: a two-record active chain and a numeric search key. Active-reader cost grows with the committed chain's depth and the URL's size.

### Server memory under a large RPC

The last Launch measurement shows what a 1.0 MB request keeps alive while its handler runs, so a change to how Launch holds request bodies can be judged by bytes. A fresh middleware server of the same build is started with `node --expose-gc` after the bare server stops. After 20 discarded pairs, `memory` (30) pairs follow, each sequential at concurrency 1 over keep-alive loopback:

1. `POST /_rpc/g0000/memory` with `{"input":null}` (14 B).
2. `POST /_rpc/g0000/largeMemory` with the large mutation's 14,000 rows (1,006,980 B), validated by its schema; the answer also carries `count`, which must be 14,000.

Each handler calls `memoryReading()` from `bench.server.ts`: two synchronous major GCs, a `setImmediate` turn, a third, then one `process.memoryUsage()` reading of `arrayBuffers` (backing stores, Node `Buffer`s included) and `heapUsed`, taken while its request, and the request scope Launch made for it, are still live. Every reading must be a non-negative safe integer. One GC isn't enough: in the measurements behind this design, single-GC deltas ranged from −326 B to 3,021,221 B, consistent with backing stores freed earlier still being counted.

| Key                                | What it measures                                                                   |
| ---------------------------------- | ---------------------------------------------------------------------------------- |
| `memory.largeMutationBuffersBytes` | Median over the pairs of the large reading's `arrayBuffers` minus the small one's. |
| `memory.largeMutationHeapBytes`    | Median over the pairs of the large reading's `heapUsed` minus the small one's.     |

`runtime.memory` in `results.json` keeps `discardedPairs`, every recorded pair's small and large readings, and `medians` of those four absolute readings.

What these rows are and aren't:

- Process-wide deltas, not an attribution to any one object: they move with the request body Launch keeps, the parsed input the handler holds, transport buffering, and anything still alive during the small probe. Memory alive during both probes cancels in the deltas and shows only in the absolute medians.
- On Node 24.21.0 the buffer row is byte-exact between pairs, processes and route counts. Before Launch moved an HTTP RPC's body into its request scope ([ADR 0009](../../../docs/adr/0009-launch-moves-an-http-rpc-body-into-its-request-scope.md)) it read 1,006,966 B (the large body minus the small one): the request scope's cloned, unread body branch. Since then it reads 0 B ([Server memory results](#server-memory-results)). A Node or Undici upgrade can move it without a Launch change.
- The heap row includes the parsed rows the handler holds and spreads by tens of kilobytes within one process. How much the absolute heap medians move between unchanged runs depends on the environment: on the laptop more than the paired row, in the bench container less ([Server memory results](#server-memory-results)).
- Serial requests on a warm process: not memory under concurrency, allocation peaks, allocation churn or RSS.
- Recorded, never budgeted: see [Budgets](#budgets).

To judge a change: run the same command (the one under [Server memory results](#server-memory-results)), with a fresh `--out` each time, before and after it, in the same environment, and compare both rows and all four `runtime.memory.medians` every time, not only when a row moves. Before reading a shift in an absolute heap median as an effect, repeat the unchanged run at the same route count in the same environment and compare the shift with the spread between those unchanged runs. A change to how Launch keeps the body still owes its own check of what the body behavior Launch's SPEC promises (§HTTP request checks) still holds.

### Runtime results

Recorded 2026-11-21 on top of `21e455c` with this phase's working-tree changes, default samples, from the full runs the timing budgets were recorded from then (the current ones come from later runs, see [Budgets](#budgets)), each run alone under the gate lock: 13th Gen Intel Core i7-13620H (16 logical cores), 31 GiB RAM, Linux 7.2.15; Node v24.21.0, Angular 22.3.0, Playwright 1.63.0 with Chromium 153.0.8010.12, router 0.1.0, Launch 0.1.0. The one-minute load average stayed between 1.4 and 6.5 during the runtime phases (6.5 at 100 routes, after the serve phase's workers).

| Metric                                 | 100 routes | 300 routes | 1000 routes |
| -------------------------------------- | ---------: | ---------: | ----------: |
| Runtime: bootstrap → first page        |   33.65 ms |   31.65 ms |    30.75 ms |
| Runtime: bootstrap → first page (p95)  |   40.60 ms |   36.40 ms |    34.00 ms |
| Runtime: cold navigation               |   21.65 ms |   22.40 ms |    21.95 ms |
| Runtime: warm navigation               |   1.100 ms |   1.000 ms |    1.000 ms |
| Runtime: warm navigation (p95)         |   1.600 ms |   1.700 ms |    1.500 ms |
| SSR: GET /g0000/1                      |   5.502 ms |   5.470 ms |    5.586 ms |
| SSR: GET /g0000/1 (p95)                |   6.785 ms |   6.679 ms |    6.898 ms |
| SSR: GET /g0000/1, no middleware       |   5.458 ms |   5.579 ms |    5.474 ms |
| SSR: GET /g0000/1, no middleware (p95) |   6.420 ms |   6.954 ms |    6.665 ms |
| RPC: query                             |   0.411 ms |   0.288 ms |    0.414 ms |
| RPC: query (p95)                       |   0.624 ms |   0.475 ms |    0.582 ms |
| RPC: mutation                          |   0.254 ms |   0.262 ms |    0.315 ms |
| RPC: mutation (p95)                    |   0.446 ms |   0.440 ms |    0.514 ms |

What it shows:

- None of them grows with the route count: bootstrap loads one block's chunks, a cold navigation one more block's, and SSR and RPC run one block's steps, whatever the number of blocks.
- With and without middleware, SSR medians differ by about 0.1 ms or less, and not always in the same direction, as expected from the caveat above.
- These runs were quieter than the machine usually is: later runs spread up to 2.27× between runs, which the budget rules now cover (see [Budgets](#budgets)).

### Screens, large RPCs and cold starts

Recorded 2026-11-26 at `6798a2b` with the working tree's bench changes, from 4 default-sample runs per workload, each alone under the gate lock, on the machine above with Angular 22.3.0, Playwright 1.63.0 and Chromium 153.0.8010.12, router 0.1.0 and Launch 0.1.0; one-minute load average 1.1 to 7.0. Each cell is the lowest and highest of the 4 runs' medians, or of their p95s in the rows labelled p95; the budgets come from the fastest run of each workload.

| Metric                                 | 100 routes       | 300 routes       | 1000 routes      |
| -------------------------------------- | ---------------- | ---------------- | ---------------- |
| Runtime: warm navigation (marker)      | 1.10–1.25 ms     | 1.10 ms          | 1.00–1.20 ms     |
| Runtime: → l1, bound content (control) | 14.55–15.30 ms   | 14.95–15.35 ms   | 14.85–15.10 ms   |
| Runtime: → 500 typed links             | 18.75–19.15 ms   | 18.70–19.20 ms   | 18.65–19.15 ms   |
| Runtime: → 100 route readers           | 15.05–15.60 ms   | 15.20–15.50 ms   | 15.10–15.40 ms   |
| Runtime: → 100 active readers          | 15.00–15.25 ms   | 15.00–15.45 ms   | 15.10–15.50 ms   |
| RPC: query (small)                     | 0.43–0.47 ms     | 0.38–0.41 ms     | 0.38–0.52 ms     |
| RPC: query, 1.0 MB response            | 36.88–37.55 ms   | 37.01–37.60 ms   | 37.46–37.97 ms   |
| RPC: query, 1.0 MB response (p95)      | 38.80–39.75 ms   | 38.74–39.38 ms   | 39.15–39.77 ms   |
| RPC: mutation, 1.0 MB request          | 29.75–30.23 ms   | 29.34–29.75 ms   | 29.36–31.96 ms   |
| RPC: mutation, 1.0 MB request (p95)    | 35.55–38.33 ms   | 36.63–38.86 ms   | 36.71–41.05 ms   |
| Server: spawn → ready                  | 64.99–67.13 ms   | 72.01–73.33 ms   | 87.11–88.75 ms   |
| Server: spawn → first SSR body         | 151.30–155.51 ms | 169.29–171.88 ms | 218.93–224.69 ms |
| Server: spawn → first RPC body         | 77.76–80.26 ms   | 84.33–86.93 ms   | 99.65–101.99 ms  |
| Server bundle: raw                     | 1,197,521 B      | 1,634,826 B      | 3,165,373 B      |

The remembered workload at 100 routes: control 14.70–15.20 ms, links 19.30–19.40 ms, route readers 15.10–15.45 ms, active readers 15.10–15.15 ms. The large query answered 1,006,961 B, the large mutation sent 1,006,980 B and got 15 B back, at every route count.

What it shows:

- The 500-link screen takes 3.45 to 4.65 ms more than the bound control in the same run, at every route count and in both router workloads. Building 500 typed links and binding them to `RouterLink` is visible end to end.
- Both reader screens stay within −0.30 to +0.75 ms of the control, the same order as the control's own spread between runs: 100 readers of either kind don't add a cost these screens can tell from noise. A reader-side change needs a profile or a larger screen to show.
- The screens and the control don't grow with the route count; the warm navigation's static marker arrives about 13 to 14 ms before the bound content.
- The large query takes 72 to 99× as long as the small one in the same run, the large mutation 68 to 90×. Both time the whole HTTP path: loopback, Node's `fetch` and decoding the full body on the client, plus the server's work. The ratios show that payload-dependent work dominates the small request's fixed cost; they don't say how much of it is Launch's. Neither grows with the route count.
- Cold start grows with the route count: ready goes from about 65 ms at 100 routes to 88 ms at 1,000, and the first SSR body from about 153 ms to 222 ms, more than the first RPC body (79 to 101 ms). The server output grows from 1.2 MB to 3.2 MB.
- `serve.templateMs` at 1,000 routes measured 2.47 to 2.66 s in these runs, against 1.48 to 1.99 s in four runs at `bf52a7d` before item `4b38b11f`'s rule change. Three runs at `bf52a7d` with only that rule change and the previous fixture measured 2.47 to 2.49 s, so the shift isn't this fixture's; its cause is unresolved. It has no budget. At 100 and 300 routes it stayed at 1.45 to 1.61 s.

### Mounted-reader commit results

Recorded 2026-11-29 at `aeec7b5` with this change's bench, in the bench container on the recording desktop ([Budgets](#budgets)), from 4 default-sample runs per workload, one-minute load average 1.5 to 2.7; Node 24.21.0, Angular 22.3.0, Playwright 1.63.0, router 0.1.0. Each cell is the lowest and highest of the 4 runs' medians. The reader screens now mount 1,000 readers, not the 100 the table above measured.

| Metric                                            | 100 routes     | 300 routes     | 1000 routes    |
| ------------------------------------------------- | -------------- | -------------- | -------------- |
| Runtime: → l1, bound content (control)            | 14.70 ms       | 14.80 ms       | 14.70–14.80 ms |
| Runtime: → 1,000 route readers                    | 24.85–29.10 ms | 26.55–29.15 ms | 26.10–29.75 ms |
| Runtime: → 1,000 active readers                   | 36.20–36.60 ms | 36.25–36.90 ms | 36.70–37.95 ms |
| Commit CPU, 1 route reader (reference)            | 3.45–3.57 ms   | 3.43–3.50 ms   | 3.38–3.56 ms   |
| Commit CPU, 1,000 route readers                   | 16.59–16.96 ms | 16.50–16.81 ms | 16.56–16.95 ms |
| Commit CPU, 1,000 active readers                  | 24.52–25.31 ms | 25.08–25.63 ms | 24.85–25.62 ms |
| Commit → late NavigationEnd, 1 route reader       | 1.40 ms        | 1.40 ms        | 1.30–1.50 ms   |
| Commit → late NavigationEnd, 1,000 route readers  | 2.20–2.50 ms   | 2.10–2.50 ms   | 2.40–2.50 ms   |
| Commit → late NavigationEnd, 1,000 active readers | 8.80–9.50 ms   | 9.10–9.45 ms   | 9.15–9.45 ms   |

The remembered workload at 100 routes: commit CPU 3.64–3.75 ms (reference), 17.65–17.82 ms (route readers), 26.68–27.33 ms (active readers); late `NavigationEnd` 1.50–1.60, 2.40–2.60 and 9.75–10.40 ms.

What it shows:

- A search-only commit under 1,000 mounted readers costs about 13 ms more main-thread CPU than under one route reader, and about 21.6 ms more under 1,000 active readers: roughly 13 µs per route reader and 22 µs per active reader, views and layout included. None of it grows with the route count.
- About a third of the active readers' extra cost lands before `NavigationEnd`: about 7.8 ms per commit, against about 0.9 ms for 1,000 route readers. Each active reader re-runs its committed-chain check, which serializes the successful URL, on every commit; route readers only take the router's events.
- The rows were designed to show such a fix: in a prototype on the laptop, serializing the URL once per navigation instead of once per active reader cut the remembered workload's active-reader commit by about 24 ms CPU and 15 ms to `NavigationEnd`, beyond the run-to-run spread.

### Server memory results

Before and after Launch stopped cloning an HTTP RPC's body ([ADR 0009](../../../docs/adr/0009-launch-moves-an-http-rpc-body-into-its-request-scope.md); its base `a5526a62` and the change on it, measured at the branch's commit `cba8b875` before the squash merge; recorded 2026-11-29 in the bench container on the recording desktop): 2 runs of each, interleaved (before, after, before, after), with the command below and fresh `--out` directories; one-minute load average 0.4 to 2.8 at the runs' starts and ends; Node 24.21.0, Angular 22.3.0, router 0.1.0, Launch 0.1.0. Each cell is the lowest and highest of the 2 runs' medians, before → after.

| Metric                                                | 100 routes                                      | 300 routes                                      | 1000 routes                                     |
| ----------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------- | ----------------------------------------------- |
| Server memory: buffers, 1.0 MB mutation − small query | 1,006,966 → 0 B                                 | 1,006,966 → 0 B                                 | 1,006,966 → 0 B                                 |
| Server memory: V8 heap, 1.0 MB mutation − small query | 4,410,752–4,410,760 → 4,404,500–4,405,568 B     | 4,410,760–4,411,396 → 4,405,368–4,405,608 B     | 4,410,660–4,410,676 → 4,405,632 B               |
| Absolute, small query: `arrayBuffers`                 | 146,573 → 146,559 B                             | 146,573 → 146,559 B                             | 146,573 → 146,559 B                             |
| Absolute, large mutation: `arrayBuffers`              | 1,153,539 → 146,559 B                           | 1,153,539 → 146,559 B                           | 1,153,539 → 146,559 B                           |
| Absolute, small query: `heapUsed`                     | 10,870,632–10,870,648 → 10,754,084–10,762,092 B | 11,091,096–11,091,192 → 10,982,476–10,982,668 B | 11,868,136–11,872,492 → 11,759,756–11,759,804 B |
| Absolute, large mutation: `heapUsed`                  | 15,281,312–15,281,320 → 15,159,880–15,167,872 B | 15,501,768–15,501,856 → 15,388,464–15,388,496 B | 16,278,808–16,278,816 → 16,165,352–16,165,600 B |

- The buffer row is 0 B in every after pair of both runs at every route count, as in the laptop's throwaway clone-free builds, and the large mutation's absolute `arrayBuffers` reading equals the small query's in every pair. The absolute readings fell by exactly 1,006,980 B and 14 B, the two bodies' sizes, which matches the removal of the unread branch in these runs; a process-wide count can't show that no other body bytes stay alive.
- The heap row is 5.0 to 6.3 kB lower (pairs spread from 4,401,776 B to 4,427,248 B after, 4,176,280 B to 4,444,248 B before); the parsed rows are still expected to be most of it, but no run isolates their size.
- Both absolute heap medians are 108 to 122 kB lower after at every route count, while unchanged runs moved by at most 4,356 B before and 8,008 B after; at 100 routes the after runs' absolute medians moved more than their paired heap row (1,068 B), unlike the `c67e9a7` runs below. That shift is beyond this environment's spread, but no run isolates which objects it was.

Recorded 2026-11-29 at `c67e9a7` with this change's bench, in the bench container on the recording desktop ([Budgets](#budgets)), from 2 runs of this command, the default 30 memory pairs with the timing samples cut, which the memory phase doesn't depend on; one-minute load average 0.4 to 3.2 over the runs, 0.9 to 3.2 in their runtime phases; Node 24.21.0, Angular 22.3.0, router 0.1.0, Launch 0.1.0:

```sh
pnpm --dir packages/angular-router run bench -- --workload launch \
  --samples generate=1,ngc=1,ssr=50,rpc=50,large=10,starts=1 --out /out/launch-1
```

The second run used `--out /out/launch-2`. Each cell is the lowest and highest of the 2 runs' medians.

| Metric                                                | 100 routes            | 300 routes              | 1000 routes           |
| ----------------------------------------------------- | --------------------- | ----------------------- | --------------------- |
| Server memory: buffers, 1.0 MB mutation − small query | 1,006,966 B           | 1,006,966 B             | 1,006,966 B           |
| Server memory: V8 heap, 1.0 MB mutation − small query | 4,411,404–4,411,412 B | 4,410,760–4,411,412 B   | 4,410,668–4,411,412 B |
| Absolute, small query: `arrayBuffers`                 | 146,573 B             | 146,573 B               | 146,573 B             |
| Absolute, large mutation: `arrayBuffers`              | 1,153,539 B           | 1,153,539 B             | 1,153,539 B           |
| Absolute, small query: `heapUsed`                     | 10,870,440 B          | 11,090,816–11,090,840 B | 11,867,928 B          |
| Absolute, large mutation: `heapUsed`                  | 15,281,120 B          | 15,501,496–15,501,520 B | 16,278,608 B          |

What it shows:

- The buffer row is the large body minus the small one (1,006,980 − 14 B) in every pair of both runs at every route count, and the absolute buffer readings are the same bytes on the laptop. In throwaway builds whose request scope didn't clone the body, it read 0 B (300 pairs at 10 and 100 routes on the laptop) and the heap row about 5 to 7 kB less: the scope's unread cloned body branch kept the whole request body alive in backing stores while the handler ran (removed since; see the results above). They're the same chunks the original read, not a copy, so removing a byte copy wouldn't change the row.
- The heap row is about 4.41 MB of process heap live in the large handler and not in the small one. The 14,000 parsed rows the handler holds are expected to be most of it, but no run isolates their size. It doesn't grow with the route count; across both runs its pairs spread from 4,404,672 B to 4,443,784 B.
- The absolute heap grows by about 1 MB from 100 to 1,000 routes, with the server bundle. Between unchanged runs it moved by at most 24 B in these two container runs (less than the paired heap row, up to 744 B), but on the laptop by up to 7.4 to 7.7 kB between fresh processes at 100 routes and about 22 kB between two 10-route runs (more than the paired row). That spread is the environment's, so measure it there before reading an absolute heap shift as an effect.

## results.json

The shape is the shared harness's ([results.json](../../../tools/bench/README.md#resultsjson)); scenarios are route counts. What the router adds:

- `options`: the workload, poll interval and settle time next to the shared flags; `conditions`: each phase's setup, including the serve and build cache policies.
- `machine.packages`: the router and Launch versions. `machine.environment` holds inherited `NG_*` variables and `NODE_OPTIONS`, which can change Angular's workers, type checking or output; run without them for comparable numbers.
- `scenarios["<routes>"]`: besides `metrics`, `samples` and `load` (per phase: `generate`, `serve`, `build`, `ngc`, `tsc`, `bundle`, `runtime`), `routes`, `consumer`, `fixture` (declaration counts), `generated` (hash of first generation's files), `serve` (each title edit's timings, before/after hashes and generation passes, and each template edit's build time and generation passes), `tscDiagnostics`, `bundle` (totals plus a per-file manifest: path, initial or lazy, whether it holds the generated route tables, raw, gzip and Brotli bytes; for Launch also `server`, the server output's bytes and file count) and `runtime`: for the router workload the Chromium version, the cold link's destination, each bootstrap sample's `documentToBootstrapMs`, `screens`, the screens' first-visit proof, and `commits`, the commits under mounted readers' per-page proof and per-commit values ([Commits under mounted readers](#commits-under-mounted-readers)); for Launch the bare consumer's path and its build time, `coldStarts` (each process's trial, PID, first request and exit), `largePayloadBytes`, `largeWallMs` and `memory` (its discarded pair count, every recorded pair's readings and their medians; [Server memory under a large RPC](#server-memory-under-a-large-rpc)).

## Budgets

`bench/budgets.json`, `bench/launch-budgets.json` and `bench/remembered-budgets.json` hold regression guards, not targets, keyed by route count. Each names its workload's bench (`"bench": "angular-router-router"` or `"angular-router-launch"`), so `record` and `check` refuse the other workload's results. They're written with the shared CLI from a full run, by each metric's rule in `bench/metrics.mjs`:

```sh
node ../../tools/bench/budgets.mjs record /tmp/new-dir/results.json bench/budgets.json                   # every budgeted metric
node ../../tools/bench/budgets.mjs record /tmp/new-dir/results.json bench/budgets.json --deterministic   # sizes, counts and instantiations only
```

- timings (`generate.ms`, `serve.generatedMs`, `serve.servedMs`, `build.ms`, `typecheck.ngcMs`): median plus 70%, rounded up to the second;
- `typecheck.instantiations`: plus 10%, rounded up to the thousand;
- initial and lazy bytes, and the Launch server's `bundle.server.raw`: plus 2%, rounded up to the thousand;
- `bundle.initial.files` and `bundle.initial.routeCopies`: their measured counts, so a change that adds an initial file or keeps one more copy in `main` re-records them in the same change;
- runtime medians, rounded up to 0.1 ms: `runtime.bootstrapMs`, `runtime.navigateWarmMs`, the bound control and the screens (`runtime.navigateBoundMs`, `runtime.linksNavigateMs`, `runtime.readersNavigateMs`, `runtime.activeReadersNavigateMs`), the [commits under mounted readers](#commits-under-mounted-readers) (`runtime.commit*CpuMs`, `runtime.commit*NavigationEndMs`) and the cold starts (`server.readyMs`, `server.firstSsrMs`, `server.firstRpcMs`) plus 100%, `runtime.navigateColdMs`, `ssr.p50Ms` and `ssr.bareP50Ms` plus 50%, and the RPC medians (`rpc.queryP50Ms`, `rpc.mutationP50Ms`, `rpc.largeQueryP50Ms`, `rpc.largeMutationP50Ms`) plus 150%;
- the Launch server's memory rows (`memory.largeMutationBuffersBytes`, `memory.largeMutationHeapBytes`): recorded, never budgeted. They exist to compare one change's before and after; the deterministic run that CI checks doesn't start a server, and the buffer row's 0 B since ADR 0009 is a result to keep, not a budget.
- p95s: recorded, never budgeted. They spread between runs as much as the medians do (1.26× to 2.29×, below), so a budget on them would need the same wide factors and add a second chance of a false failure per key. The cost: a slowdown confined to the slowest few percent of samples, which raises the p95 but not the median, isn't caught; read the p95 rows next to the medians when judging a change.

The timing budgets are recorded in the bench container ([Recording the timing budgets](#recording-the-timing-budgets)) on a desktop that runs little else: a 6-core AMD Ryzen 5 3600 (12 logical CPUs, one core type), the container pinned to one 3-core cluster with both hyperthreads, Debian 13, Linux 6.12, the image's Chromium. They hold there, not on another machine: a run elsewhere checks its deterministic budgets only (`--deterministic --check`), which is what CI does.

On that desktop, at `aeec7b5` with this change's bench, 4 default-sample runs per workload (router and Launch at 100, 300 and 1,000 routes, remembered at 100; Launch on 2026-11-28, router and remembered again on 2026-11-29 after the commit pages stopped observing the whole document), one-minute load average 1.3 to 2.7, spread this much between the slowest and the fastest run of a route count:

| Metrics                                                                                                          | Slowest / fastest |
| ---------------------------------------------------------------------------------------------------------------- | ----------------: |
| `generate.ms`, `serve.generatedMs`, `serve.servedMs`, `build.ms`, `typecheck.ngcMs`                              |    1.00× to 1.04× |
| `runtime.bootstrapMs`, `runtime.navigateWarmMs`, `runtime.navigateColdMs`, the bound control and the link screen |    1.00× to 1.05× |
| the reader screens                                                                                               |    1.01× to 1.17× |
| the commits under mounted readers                                                                                |    1.00× to 1.19× |
| `ssr.p50Ms`, `ssr.bareP50Ms`, the large RPCs and the cold starts                                                 |    1.00× to 1.05× |
| `rpc.queryP50Ms`, `rpc.mutationP50Ms`                                                                            |    1.01× to 1.89× |
| p95s                                                                                                             |    1.01× to 1.84× |

The factors stay the ones set on the laptop that recorded the budgets before (below), wider than the desktop needs: with them, budgets recorded from any of the 4 runs of a workload passed the other 3 (36 of 36 ordered pairs), and the committed budgets come from the fastest run overall of each workload (router 4, remembered 2, Launch 3). The commits under mounted readers take the screens' plus 100%, far above their desktop spread (at most 1.19×). The `runtime.commitActiveReaders*` budgets were recorded again on that desktop on 2026-11-29, after active readers started sharing one serialization of the committed URL per commit: from the fastest of 3 runs per workload with the change (router 2, remembered 1), interleaved with 3 runs at its base `a5526a62`, the commit rows at their default samples and the other phases at one sample. The laptop (a 13th Gen Intel Core i7-13620H with performance and efficiency cores, which runs other work next to the bench) stopped holding them: 4 runs per workload there on 2026-11-28, at one-minute load 4.5 to 27, spread up to 5.3× on generation, 2.9× on warm navigation and 6.9× on the new commit rows, beyond every factor.

The factors come from the spread between ordinary runs on that laptop, which runs other work next to the bench (the gate lock keeps out only other benches and acceptance runs). On 2026-11-26, at `bf52a7d`, 11 router and 11 Launch runs at 100, 300 and 1,000 routes and 6 remembered runs at 100, one-minute load average 0.9 to 16.4, spread this much between the slowest and the fastest run of a route count (the range over keys and route counts; generation, serve and `ngc` compared only across runs with their default samples):

| Metrics                                                                             | Slowest / fastest |
| ----------------------------------------------------------------------------------- | ----------------: |
| `generate.ms`, `serve.generatedMs`, `serve.servedMs`, `build.ms`, `typecheck.ngcMs` |    1.11× to 1.64× |
| `runtime.bootstrapMs`, `runtime.navigateWarmMs`                                     |    1.26× to 1.86× |
| `runtime.navigateColdMs`, `ssr.p50Ms`, `ssr.bareP50Ms`                              |    1.13× to 1.26× |
| `rpc.queryP50Ms`, `rpc.mutationP50Ms`                                               |    1.54× to 2.27× |
| p95s                                                                                |    1.26× to 2.29× |

Slow periods last from seconds to a whole phase, and the load average doesn't predict them: a server process pinned to the efficiency cores answers RPCs about twice as slowly as on the performance cores, which accounts for most of the RPC spread. More samples per run can't remove that. Each factor covers its key's spread: with the current rules applied to every run's saved results, budgets recorded from any one run passed every other run of its workload (250 of 250 ordered pairs). The committed timing budgets are recorded from one default-sample run per workload, the fastest overall (the lowest geometric mean of its timing medians relative to the fastest run per key), so some keys' maximums are looser than recording each key from its own fastest run would give. They guard against regressions of about the factor's size, not small ones: 2.5× an RPC median, 2× a warm navigation, 1.7× a build. Compare numbers from one session, under similar load, to judge a smaller change.

The keys added on 2026-11-26 (the bound control, the screens, the large RPCs and the cold starts) spread less in their own runs: 4 router and 4 Launch runs at 100, 300 and 1,000 routes and 4 remembered runs at 100, at `6798a2b` with the working tree's bench changes, one-minute load average 1.1 to 7.0, spread 1.00× to 1.05× (screens and control), 1.01× to 1.09× (large RPCs) and 1.02× to 1.03× (cold starts) between the slowest and the fastest run, so any factor would cover them. Their factors are their kind's instead: the screens and the control are Chromium navigations in the warm session, as `runtime.navigateWarmMs` is; the large RPCs run on the server the small ones do, whose spread came from the server landing on efficiency cores; and the cold starts are Node processes doing CPU-bound startup, which that core placement slows the same way. Those runs were quieter than the 0.9 to 16.4 that set the older factors, so their own spread doesn't show what a loaded run does. With these rules, budgets recorded from any of the 12 runs passed every other run of its workload (36 of 36 ordered pairs).

Record only from a run made with the current rules: `record` applies the rules a `results.json` carries, so a run from before this rule change would write p95 budgets back, which the next `--check` rejects.

The timing budgets describe the setup that recorded them. Instantiations and counts don't depend on it, and neither do bytes within one checkout. Chunk file names are content hashes that change with the checkout, though, so the initial bundle's compressed sizes and the lazy chunks' sizes can differ by up to about a hundred bytes between checkouts; the 2% rule absorbs that. A change that makes generation faster tightens them in the same change, from a new recorded run.

## Results

Recorded 2026-11-16 on top of `006bef2`, with route groups (every route with children loads them through `loadChildren`) and the fixture's root callbacks: 13th Gen Intel Core i7-13620H (16 logical cores), 31 GiB RAM, Linux 7.2.15; Node v24.21.0, pnpm 12.9.1, Angular 22.2.6, TypeScript 6.0.3, router 0.0.9. The one-minute load average stayed between 0.7 and 2.5.

| Metric (median)                      | 100 routes | 300 routes | 1000 routes |
| ------------------------------------ | ---------: | ---------: | ----------: |
| First generation: generate()         |     2.30 s |     4.66 s |     11.61 s |
| First generation: fresh process      |     2.50 s |     4.87 s |     11.83 s |
| Serve: startup to first build        |     4.29 s |     8.93 s |     21.72 s |
| Serve: edit → generated files        |     1.27 s |     3.29 s |     10.64 s |
| Serve: edit → served children chunk  |     2.50 s |     4.52 s |     13.11 s |
| ng build (incl. generator preflight) |     5.78 s |     9.88 s |     23.86 s |
| Type-check: ngc --noEmit             |     2.10 s |     3.51 s |      7.86 s |
| Type-check: tsc --noEmit             |     1.07 s |     1.75 s |      3.63 s |
| Type-check: tsc check time           |     0.61 s |     1.17 s |      2.68 s |
| Type-check: tsc instantiations       |    152,157 |    329,197 |     948,837 |
| Type-check: tsc memory used          | 140,029 KB | 226,902 KB |  430,517 KB |
| Initial bundle: raw                  |  230,831 B |  240,655 B |   275,095 B |
| Initial bundle: gzip                 |   70,244 B |   71,936 B |    77,891 B |
| Initial bundle: brotli               |   62,447 B |   63,364 B |    66,050 B |
| Initial bundle: JS/CSS files         |          2 |          2 |           2 |
| Initial bundle: route copies         |         10 |         30 |         100 |
| Lazy chunks: raw                     |  100,355 B |  301,855 B | 1,007,450 B |
| Lazy chunks: gzip                    |   60,493 B |  181,848 B |   607,432 B |
| Lazy chunks: brotli                  |   53,310 B |  160,351 B |   536,115 B |

What it shows:

- Generation grows with the route count: 3.3× the routes from 300 to 1,000 take 2.5× as long.
- Type-checking grows roughly linearly with the route count.
- The initial bundle is `main` plus one framework chunk at every size. It holds the global table, each block root's record with its route copy, its two helpers and its destination, and the shell's `g0000/$id` destination; every children table and every descendant's copy and destination are lazy. Lazy page chunks and children tables grow linearly with the routes.

### Route groups

The same machine on 2026-11-16, at `006bef2` before (no route groups, the previous fixture) and after (route groups, the fixture with root callbacks). Sizes and instantiations are deterministic; the "before" run took one timing sample per metric, so its timings aren't compared. Its initial bundle had 12, 32 and 102 files, `main` plus about one shared chunk per block of ten routes.

| Metric                         | 100 routes          | 300 routes          | 1000 routes                |
| ------------------------------ | ------------------- | ------------------- | -------------------------- |
| Initial bundle: JS/CSS files   | 12 → 2              | 32 → 2              | 102 → 2                    |
| Initial bundle: raw            | 246,941 → 230,831 B | 289,990 → 240,655 B | 441,356 → 275,095 B (−38%) |
| Initial bundle: gzip           | 74,448 → 70,244 B   | 84,451 → 71,936 B   | 118,878 → 77,891 B (−34%)  |
| Initial bundle: brotli         | 65,886 → 62,447 B   | 73,510 → 63,364 B   | 99,990 → 66,050 B (−34%)   |
| Initial bundle: route copies   | 31 → 10             | 91 → 30             | 301 → 100                  |
| Lazy chunks: raw               | 73,351 → 100,355 B  | 220,231 → 301,855 B | 734,311 → 1,007,450 B      |
| Lazy chunks: brotli            | 42,082 → 53,310 B   | 126,056 → 160,351 B | 421,175 → 536,115 B        |
| Type-check: tsc instantiations | 128,809 → 152,157   | 259,529 → 329,197   | 717,049 → 948,837 (+32%)   |

Why the numbers moved:

- `main` no longer reaches any descendant's destination or route copy, so nothing a lazy page imports is shared between `main` and one block's pages, and the per-block chunks are gone. The 1,000-route initial Brotli is under `acff08c`'s 82,179 B, before per-route copies split the bundle.
- The remaining initial copies are the block roots': their `canMatch`, `resolve` and `title` keep each root's copy and two helpers in `main` (a route's own record stays in its parent's table), and Angular's chunk optimizer folds them into it.
- Lazy bytes grow with the fixture's new root callbacks and helpers, and the children tables themselves.
- Instantiations grow mostly with the fixture: without the root callbacks, the route-group tree took 724,455 at 1,000 routes, 1.0% over the "before" run. The rest is the 100 roots' three extra steps.

### Route copies and destination files

The same machine on 2026-11-14 (`acff08c`) and 2026-11-15 (the run recorded then), same fixture and samples:

| Metric (median)                | 100 routes          | 300 routes          | 1000 routes                |
| ------------------------------ | ------------------- | ------------------- | -------------------------- |
| First generation: generate()   | 1.71 → 2.12 s       | 3.74 → 4.61 s       | 8.84 → 11.01 s (+25%)      |
| Serve: edit → generated files  | 1.66 → 1.06 s       | 2.69 → 4.08 s       | 8.86 → 10.54 s (+19%)      |
| Serve: edit → served main.js   | 3.38 → 2.31 s       | 4.49 → 5.63 s       | 14.36 → 14.16 s            |
| ng build                       | 7.10 → 6.07 s       | 10.29 → 10.51 s     | 22.29 → 23.35 s (+5%)      |
| Type-check: ngc --noEmit       | 2.02 → 2.25 s       | 3.47 → 3.59 s       | 9.34 → 7.92 s (−15%)       |
| Type-check: tsc instantiations | 95,470 → 129,629    | 265,590 → 262,049   | 861,010 → 725,519 (−16%)   |
| Initial bundle: raw            | 271,014 → 259,199 B | 365,462 → 330,986 B | 696,638 → 583,382 B (−16%) |
| Initial bundle: brotli         | 63,746 → 66,658 B   | 68,089 → 75,321 B   | 82,179 → 104,684 B (+27%)  |
| Initial bundle: files          | 1 → 12              | 1 → 32              | 1 → 102                    |
| Lazy chunks: brotli            | 42,624 → 38,953 B   | 128,700 → 116,893 B | 428,086 → 390,622 B (−9%)  |

Why the numbers moved:

- Generation takes longer because each route copy is semantic-checked during generation, and type-checking covers each route's chain twice: in its `route.ts`, which stays in the program, and in its copy.
- Instantiations fall at 300 and 1,000 routes and rise at 100, where the router's generic types' one-time cost weighs more. Without the generated `loadComponent` return annotation (`(): ReturnType<NonNullable<Routes[number]["loadComponent"]>> => import(…)`), TypeScript's array subtype reduction in `routes.generated.ts` compares every lazy page module's class, including its route handle's fluent types; that took 3,102,184 instantiations at 1,000 routes, 260% over `acff08c`. The annotation stops the comparison at Angular's declared loader type and still checks each page import against it. It changes no emitted JavaScript.
- The initial bundle's split into per-group chunks was accepted then (2026-11-15) and fixed by route groups (above).

### Records carry their destinations

Each generated record now carries its own destination, and `injectActiveRoute()` reads the active route from the records instead of a table that imported every route copy into `main`. The same machine on 2026-11-15 (`0414b3d`, before) and 2026-11-16 (after), same fixture and samples. Sizes are deterministic; the timings of both runs were taken under unrelated machine load (one-minute load average 4 to 8) and aren't comparable to the recorded run above. Alternating fresh-process `generate()` runs of both versions on the same 1,000-route fixture took a median 21.85 s before and 22.15 s after.

| Metric                         | 100 routes          | 300 routes          | 1000 routes         |
| ------------------------------ | ------------------- | ------------------- | ------------------- |
| Initial bundle: route copies   | 100 → 31            | 300 → 91            | 1,000 → 301         |
| Initial bundle: raw            | 259,199 → 245,520 B | 330,986 → 288,569 B | 583,382 → 439,935 B |
| Initial bundle: gzip           | 75,758 → 74,289 B   | 88,842 → 84,270 B   | 132,900 → 118,605 B |
| Initial bundle: brotli         | 66,635 → 65,748 B   | 75,346 → 73,193 B   | 104,736 → 99,149 B  |
| Initial bundle: files          | 12 → 12             | 32 → 32             | 102 → 102           |
| Lazy chunks: raw               | 67,609 → 73,351 B   | 202,829 → 220,231 B | 676,099 → 734,311 B |
| Type-check: tsc instantiations | 129,629 → 128,809   | 262,049 → 259,529   | 725,519 → 717,049   |

The route copies left in `main` are the ones a record's native options, callbacks or redirect read: at 1,000 routes, the 100 param-bearing copies, the 100 titled leaves, their 100 parent copies and the one resolver leaf. The others moved to the lazy chunks of the pages that import them. Every destination is still initial, and `main` still splits into about one chunk per group of ten routes.

### Directory lookups

The previous recorded run (2026-11-13, `9bd0f30`) found generation growing faster than the route count: 3.3× the routes from 300 to 1,000 took 5.9× as long. About 85% of a 300-route `generate()` went to the validation program's `directoryExists`, which compared every directory the compiler asked about against every generated file; the overlay host for authored route files did the same with those. Both now answer from a precomputed set of the files' directories, with the same answers.

The same machine on 2026-11-14, at `0292b5c` before and after the change:

| Metric (median)                      | 300 routes, before | 300 routes, after | 1000 routes, before | 1000 routes, after |
| ------------------------------------ | -----------------: | ----------------: | ------------------: | -----------------: |
| First generation: generate()         |             7.22 s |            3.38 s |             61.88 s |            11.25 s |
| Serve: edit → routes.generated.ts    |             5.98 s |            2.59 s |             68.39 s |             9.73 s |
| Serve: edit → served main.js         |             7.48 s |            4.35 s |             76.92 s |            16.91 s |
| ng build (incl. generator preflight) |            12.84 s |            8.62 s |            180.05 s |            22.03 s |
| One-minute load average              |          2.5 – 3.4 |         5.9 – 6.9 |          3.3 – 11.4 |          3.1 – 5.2 |

Generated files are byte-identical before and after at every size. At 100 routes the scan was small enough that load differences dominate the comparison.

## Remembered workload

`--workload remembered` is the router workload with [remembered search keys](../README.md#remembered-search-keys) in use. Every block root declares `view: retained(enumParam(["list", "board"]))` and `pageSize: remembered(withFallback(numberParam, 20), "bench.pageSize")`, one id shared by all blocks, and `main.ts` installs `provideSearchStorage("session")`. Every route below a block root therefore has effective search, so each gets the generated matching guard, and the restore's resolver joins each block root's record.

The runtime phase is the router workload's, except that it boots at `/g0000/static/l0?pageSize=50`, so its first commit stores 50; the shell's warm links carry `?pageSize=50`, so each warm round trip stays inside `g0000` and writes the unchanged value to `sessionStorage`; and the cold link enters the last block's root without the key, so the cold navigation reads 50, redirects and runs a second attempt before its page shows. `runtime.navigateColdMs` is therefore a restoring entry, and `runtime.navigateWarmMs` a navigation inside the owner with its commit write. The screen links carry `?pageSize=50` too, so the bound control and the screens are navigations inside the owner as well, and the readers render `{"pageSize":50}` as their search; the commit links carry it next to `page`, so each commit under mounted readers stays inside the owner and writes the unchanged page size. There's no serve phase. `bench/remembered-budgets.json` budgets 100 routes only, by the same rules as `bench/budgets.json`.

## Launch workload

`--workload launch` measures the same block of routes declared through `@loozo/angular-launch`'s route extension: the type cost of the extension's members on every handle, Launch generation, the SSR build and what Launch's record stamps keep in the startup bundle. From `packages/angular-router`, after building both packages:

```sh
pnpm run bench --workload launch                # 100, 300 and 1,000 routes
pnpm run bench --workload launch --check        # also compare against bench/launch-budgets.json
```

The consumer is the repository's `examples/angular-launch` app: its `@loozo/angular-launch:application` build target (generation with `tanstackQuery`, SSR with `outputMode: "server"`), server entry, server config and rendering config, under the project name `proof`, with the router workload's production build options. Its proof routes, verification entry and prerender configurations are left out, and its `config.ts` drops the navigation error handler that names the example's not-found route. The example's installed dependencies are linked in, with `@loozo/angular-router` and `@loozo/angular-launch` linked to the built packages, so the router has no package dependency on Launch.

The fixture repeats the router fixture's block of ten declarations (see [Fixture](#fixture)), each `route.ts` importing `defineRoute` from `@loozo/angular-launch`:

```text
src/routes/gNNNN/            context stage that refuses a call without a user header and narrows the
                             user to a string, .use(timing), and the gNNNN namespace (one query, one
                             mutation; g0000's also has large, largeWrite, memory and
                             largeMemory); then the router
                             fixture's canMatch, resolve and title
  static/l0 … static/l6      no server steps; l1 has a title, as in the router fixture
  $id/                       the gNNNNItem namespace (one query, one mutation), and a canActivate,
                             resolve and title that call its query through remote
    detail/                  no server steps
src/bench.server.ts          the timing middleware, three hand-written Standard Schemas, the large
                             query's rows and the memory procedures' reading
```

The block root is the top-level route, as in the router fixture, so its stage is the first of its chain. Only `g0000` has the large procedures, so they're the same at every route count; SSR pages read `route.queries`, whose metadata for `g0000` carries them too. The router fixture's screens aren't in this fixture. Every page reads its block's query through `injectRoute().queries` with `injectQuery` and calls its block's mutation through `remote`; the pages under `$id` do the same with the item namespace. The shell narrows `injectActiveRoute()` to `g0000/$id` with `is()` and calls that route's mutation through `remote`.

It records every metric above except serve's and the router workload's `runtime.*`: the serve phase drives the router's serve builder, and Launch's serve builder isn't in the harness. Its runtime phase measures cold starts, SSR and RPC instead (see [Runtime](#runtime)), and its bundle phase adds `bundle.server.raw`, which CI checks with the other deterministic budgets. Otherwise the keys mean the same, except that `generate.ms` times Launch's internal `runGeneration()`, the cold run its application builder makes, which writes the router's files with Launch's additions and `server.generated.ts`; `build.ms` builds the browser and the server, including Angular's route extraction; and the bundle metrics read the browser build, whose index is `index.csr.html`. `bench/launch-budgets.json` follows the same rules as `bench/budgets.json`, without serve's.

### Launch results

Recorded 2026-11-17 on top of `08ad644` (L1's unified routes, with the working tree's bench changes): 13th Gen Intel Core i7-13620H (16 logical cores), 31 GiB RAM, Linux 7.2.15; Node v24.21.0, pnpm 12.9.1, Angular 22.2.6, TypeScript 6.0.3, router 0.0.9, Launch 0.0.6; default samples (generate 3, build 1, ngc 3, tsc 1). The one-minute load average stayed between 0.8 and 2.6. An earlier run the same day under an unrelated desktop workload (load average 3.3 to 11.4) measured identical sizes, instantiations and counts. The instantiations were re-recorded later that day, after context stages became whole-context (a route's context is its last stage's value): 170, 510 and 1,700 fewer, with identical sizes and counts. That run's load average was 6.0 to 11.2, so the timings and memory are the earlier run's.

| Metric (median)                      | 100 routes | 300 routes | 1000 routes |
| ------------------------------------ | ---------: | ---------: | ----------: |
| First generation: generate()         |     4.12 s |     9.11 s |     25.59 s |
| First generation: fresh process      |     4.34 s |     9.38 s |     25.92 s |
| ng build (incl. generator preflight) |    10.20 s |    20.36 s |     52.92 s |
| Type-check: ngc --noEmit             |     3.38 s |     6.92 s |     19.14 s |
| Type-check: tsc --noEmit             |     1.88 s |     3.54 s |     11.32 s |
| Type-check: tsc check time           |     1.09 s |     2.64 s |      9.87 s |
| Type-check: tsc instantiations       |    222,093 |    621,773 |   2,045,853 |
| Type-check: tsc memory used          | 255,699 KB | 458,477 KB |  880,459 KB |
| Initial bundle: raw                  |  342,601 B |  355,983 B |   402,803 B |
| Initial bundle: gzip                 |  105,984 B |  108,126 B |   115,627 B |
| Initial bundle: brotli               |   93,568 B |   94,501 B |    97,394 B |
| Initial bundle: JS/CSS files         |          2 |          2 |           2 |
| Initial bundle: route copies         |         10 |         30 |         100 |
| Lazy chunks: raw                     |  135,929 B |  407,867 B | 1,359,757 B |
| Lazy chunks: gzip                    |   74,910 B |  224,621 B |   748,666 B |
| Lazy chunks: brotli                  |   66,741 B |  199,935 B |   666,144 B |

Next to the router workload's [recorded run](#results), which has no server steps, no TanStack Query and no SSR:

| Metric                         | 100 routes          | 300 routes          | 1000 routes                    |
| ------------------------------ | ------------------- | ------------------- | ------------------------------ |
| First generation: generate()   | 2.30 → 4.12 s       | 4.66 → 9.11 s       | 11.61 → 25.59 s (×2.20)        |
| ng build                       | 5.78 → 10.20 s      | 9.88 → 20.36 s      | 23.86 → 52.92 s (×2.22)        |
| Type-check: ngc --noEmit       | 2.10 → 3.38 s       | 3.51 → 6.92 s       | 7.86 → 19.14 s (×2.44)         |
| Type-check: tsc instantiations | 152,157 → 222,093   | 329,197 → 621,773   | 948,837 → 2,045,853 (×2.16)    |
| Initial bundle: raw            | 230,831 → 342,601 B | 240,655 → 355,983 B | 275,095 → 402,803 B            |
| Initial bundle: brotli         | 62,447 → 93,568 B   | 63,364 → 94,501 B   | 66,050 → 97,394 B              |
| Initial bundle: JS/CSS files   | 2 → 2               | 2 → 2               | 2 → 2                          |
| Initial bundle: route copies   | 10 → 10             | 30 → 30             | 100 → 100                      |
| Lazy chunks: raw               | 100,355 → 135,929 B | 301,855 → 407,867 B | 1,007,450 → 1,359,757 B (+35%) |

What it shows:

- Instantiations are 1.46×, 1.89× and 2.16× the router workload's, and the gap widens with the routes: 3.3× the routes from 300 to 1,000 take 3.29× the instantiations, against the router workload's 2.88×. The extra is the Launch types: stages, procedures, the `remote` and `queries` members on every handle in `RouteTypes`, and the pages' and shell's reads of them. The run doesn't break it down further.
- The initial bundle carries about 31 KB of Brotli more at every size: the app's providers (`HttpClient`, hydration, TanStack Query and Launch's client), not the routes. From 100 to 1,000 routes it grows by 3,826 B of Brotli against the router workload's 3,603 B.
- Both runs were taken under similar load (one-minute load average up to 2.5 and 2.6), a day apart on different commits. Generation takes 1.8× to 2.2× as long: Launch generation writes the router's files with Launch's additions, its procedure metadata and `server.generated.ts`, and checks them. The build also builds the server and runs Angular's route extraction, so it isn't the router build's like for like.

### Record stamps

Generation stamps every non-redirect Launch record with `...extension(route_x)`, which value-imports that route's copy into the table holding the record. Since route groups, nested records live in their parent's lazily loaded `children.generated.ts`, so only top-level records' stamps reach `routes.generated.ts` and the startup bundle. The stamps don't make every copy initial:

- Initial route copies are 10, 30 and 100: the top-level block roots' only, as in the router workload, where the roots' callbacks already keep them in `main`. In this fixture the stamps add no initial copy. A top-level Launch route without callbacks, which the fixture doesn't have, would add its copy to `main` through its stamp.
- Each root copy in `main` is larger: 333 B minified at 100 routes and above (with Launch's procedure names, kinds and namespaces), against 130 B for the router workload's root copy in a 10-route run.
- All 900 nested copies at 1,000 routes are in lazy chunks that also hold a children table: the stamp loads each copy with its parent's children, before its page. In the router workload, only the copies whose records read them do; at 10 routes, 3 of its 9 nested copies were in a children table's chunk and 6 only in their pages' chunks. That moves bytes into the lazy children chunks, not into `main`.
