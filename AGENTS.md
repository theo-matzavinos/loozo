# agent instructions

## breaking changes

origami-ui and fold-ui publish `0.0.x` versions and Launch `0.x` versions since 0.1.0; none of them owes compatibility before 1.0. the router and Launch each follow semantic versioning from their own 1.0.0: each one's `SPEC.md` "Stability" section is its public contract.

- change any public API, contract or behavior when it improves the design, the router's and Launch's after their 1.0 included. don't seek approval or flag a change as risky merely because it breaks. the design itself still needs loozo's approval before implementation, like any interface change.
- don't add deprecations, compatibility shims, aliases, fallbacks for old shapes or migration notes, in the router and Launch after their 1.0 too. update every in-repo caller, example, doc and spec in the same change.
- changes don't bump versions; Publish picks the bump. a break in a `0.0.x` package ships in its next `0.0.x`, a break in Launch on `0.x` in its next minor, and a break in the router or Launch from its 1.0.0 in its next major. mark every break with `!`. Publish refuses a bump below what the commit subjects since the last release need: from 1.0, `!` needs a major and `feat` a minor; on `0.x`, `!` needs a minor. a subject counts toward each package it touches, except one whose scope names another package: `fix(angular-launch)!:` doesn't count toward the router, even when it edits the router's docs or bench. scope a change to the package whose behavior it changes, or split it.
- Launch pins the router exactly, so a pin move sets a floor on Launch's next release: while Launch is on `0.x`, a router minor or major makes it a minor; from Launch 1.0.0, a router minor makes it at least a minor, and a router major or a move of its `@tanstack/angular-query` peer range to a new major makes it a major. Publish enforces these floors.

## checks

fast enough to run after every edit; each exits non-zero on failure:

- `vp check --fix <paths>`: format, lint and type check what you changed. `pnpm run check` covers the packages CI lints.
- `pnpm run typecheck`: every package's project types, tests included.
- one suite of what you changed: `pnpm --filter @loozo/angular-router run test:units`, `node --test --experimental-test-module-mocks packages/angular-launch/tests/<name>.test.mjs`, or origami's cases as "origami verification" says. generation cases live in `generation-cases.mjs`, and each `generation-<n>.test.mjs` runs a share of them. from the package's directory, run one with `node --import ../../tools/test-compiler/register.mjs --test --test-name-pattern "<name>" tests/generation-?.test.mjs`, and check that it ran: node passes when no name matches.

before finishing, run the whole `test` script of every package you changed and of the packages that depend on it, or `pnpm test` when unsure.

- after dependencies change, run `pnpm install`.
- `vp run --dry-run --json --filter <package> build` shows why a cached build misses.
- fix lint findings by hand or with one rule at a time (`vp lint --fix -A all -D <rule> <paths>`) and read the diff: a whole-repo `vp lint --fix` rewrites code whose behavior differs, such as the `typeof` guard on the router's build-time locale global.

## origami composition and fringe cases

before designing, changing, testing or reviewing anything in origami, read `packages/origami-ui/AGENTS.md`. it lists the compositions and fringe cases that are out of scope.

## origami verification

the commit and release gates run in CI, not on loozo's machine. match the run to the moment:

- while iterating, in fix rounds and for mutation checks: `pnpm test` plus the changed primitive's cases, selected by their `acceptance/CASES.md` letter across every spec (`pnpm run test:focus -g '\bN\d+\b'` for tooltip). put several mutation checks in one `pnpm run test:controls <file>`, as the acceptance README's "Red controls" describes. add the letters of every primitive that composes it: popover's floating, layer and intent pieces add tooltip, presence adds collapsible, accordion, popover and tooltip, the roving core adds tabs, toggle group, toolbar and radio group, `ogButton` adds every button part, and `/utils` adds everything. run them in the other two engines too when focus, pointer or geometry behavior changed (`ORIGAMI_MATRIX_TARGET=development-eager ORIGAMI_BROWSER=<engine> pnpm run acceptance:test -g …`), and under `development-incremental` when hydration behavior changed.
- at sign-off, after the reviews are clean: push the slice's pull request. its `origami-commit-gate` check certifies `test:commit`'s steps, split across parallel jobs; the slice is signed off when it and `checks` pass. never run `test:commit` or `test:full` locally.
- before a release: the Release gate workflow runs `test:full`'s steps, split across parallel jobs, on `main` every night, and Publish refuses an Origami release unless it passed on a commit from `main`'s head back to its nearest non-release commit. when none of them has a pass or a run under way, run it first with `gh workflow run release-gate.yml --ref main`.

local browser and AOT build steps take a machine-wide lock (`packages/origami-ui/tests/acceptance/gate-lock.sh`), so a run started while another holds it waits instead of contending; never bypass it. don't overlap two runs in one checkout: they share its scratch consumer and evidence.

the Screen reader workflow records what NVDA and VoiceOver are asked to say during Toast's scenarios. dispatch it when an assistive-technology question needs evidence; it's optional, never a gate, and runs only in CI: local screen-reader runs are unsupported.

## pull requests

each signed-off slice ships as its own pull request into `main`; a slice that depends on an unmerged one stacks on its branch and is rebased onto `main` once that one merges. commits on the branch keep their attribution trailers. the pull request title becomes `main`'s commit subject, so it's a conventional commit subject. merge only when loozo says so, and only with `gh pr merge <number> --squash --subject "<title> (#<number>)" --body ""`, which keeps `Co-Authored-By` trailers off `main`.

## macroscope

`.macroscope/correctness/` restates the breaking-change rules above and the Origami composition and fringe-case rules in `packages/origami-ui/AGENTS.md` for Macroscope's review, which reads neither file. update it in the same change when those rules change.

## readmes

each readme documents only its own scope:

- `README.md` (repo root): the monorepo as a whole.
- `packages/angular-router/README.md` and `packages/angular-launch/README.md`: their library.
- `packages/origami-ui/README.md`: origami as a whole.
- `packages/origami-ui/<primitive>/README.md`: that primitive.

put content in the readme that owns it and link to it from a parent readme instead of repeating it.

`packages/origami-ui/<primitive>/DESIGN.md` holds that primitive's design map, as `packages/origami-ui/SPEC.md` "Adding a primitive" describes: ownership and read timing only. Usage belongs in the readme and the contract in the spec. Update the map in the same change whenever ownership or read timing changes.
