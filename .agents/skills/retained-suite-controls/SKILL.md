---
name: retained-suite-controls
description: Replay selected authored oracle-gaps mutations against ordinary Node test suites during review or sign-off to see which retained tests still catch them. Use audit-oracle-campaign for an existing report and the project's oracle tooling for the oracle tests themselves.
---

# Replay controls against retained Node tests

Set `skill` to the absolute path of this skill's directory.

When a campaign leaves a gap or reports zero ordinary test files, determine whether the retained suite guards that behavior. Use this for new probes. If verifying an existing red-control recipe, keep the exact steps required by verify-work.

1. Prepare a disposable archive outside any checkout at the exact revision under review. Include the relevant working diff if reviewing an uncommitted candidate. Install from the frozen lockfile and build any dependencies. Use a separate evidence directory. Keep source and dependency files independent of the original checkout.
2. Inspect the authored JSON array. Each entry supplies `id`, a package-relative `source`, a unique literal `find` and a literal `replace`. Read the change and its expected failing observation. Select only controls that are safe to execute in this environment.
3. Identify the source or output the retained suite actually loads. Provide build commands that recreate that output, respecting any project gates. Supply commands as argument strings without shell expansion. Repeat `--case` for independent faults. Join ids by comma only when one fault requires several edits. Repeat `--suite` for multiple suites.

```sh
python3 "$skill/scripts/replay.py" "$mutants" \
  --scratch-package "$archive/packages/example" --out "$evidence/replay" \
  --case forget-input --case skip-at-arrival,skip-after-read \
  --build 'pnpm run build' \
  --suite 'node --test --test-reporter=spec tests/config.test.mjs'
```

Check for builds started inside a suite. In loozo's `packages/angular-router`, `test:conditions` starts Angular builds and a dev server, and `snippets:check` runs `ngc`. Put each invocation under the project gate, including the baseline and restore.

```sh
--build 'sh ../origami-ui/tests/acceptance/gate-lock.sh pnpm run build' \
--suite 'sh ../origami-ui/tests/acceptance/gate-lock.sh pnpm run test:conditions' \
--suite 'sh ../origami-ui/tests/acceptance/gate-lock.sh pnpm run snippets:check'
```

For a suite that creates its own evidence directory, pass a wrapper as the suite command. On each invocation, create a fresh absolute parent directory with `mktemp -d` under the evidence root, log its path and pass an absent child path to the suite. This keeps the baseline, each mutation and the restored run separate. Keep the project's gate lock and headless settings in the wrapper.

The runner insists on a green baseline, applies each case independently, rebuilds, runs the suites, restores source bytes, rebuilds and checks green again. Build errors stop the replay. A nonzero test exit is recorded for inspection. After interruption discard the archive. Keep the evidence and remove only the scratch copy you created.

For slow independent cases, repeat `--scratch-package` with a separate prepared archive per worker. Use identical revisions and relative commands that build and test each worker's own copy. Keep a single copy for shared outputs or fixed ports. Respect project locks. The runner checks the source bytes across copies, distributes whole cases in order, and runs each copy's cases serially. A completed run combines the per-copy records in `results.jsonl` with the original case numbers. If a worker fails, inspect the individual `copy-*/results.jsonl` files.

Read `results.jsonl` and the referenced logs. `diagnostic_codes` lists TypeScript codes seen in each test log. Inspect assertions directly when it is empty. Verify test counts, the failing name and the exact assertion, including the expected reason. A build failure, crash, timeout, skipped case, unrelated failure or zero matching tests supplies no proof of the intended behavior. Report the accepting controls too. A retained test catching a fault does not close an oracle gap.
