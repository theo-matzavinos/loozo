---
name: audit-oracle-campaign
description: Audit a completed @tanstack/oracles oracle-gaps results.json during review or sign-off, compare a replay with an earlier campaign or check how a diagnostic reader changed between revisions. Use the project's oracle skills for designing laws, running tests and evaluating proposed fixes.
---

# Audit an oracle campaign

Set `skill` to the absolute path of this skill's directory.

Identify the revision, source selection, seed and authored controls from the run record. Keep the original result file. Run the reader on a saved result, optionally comparing it against another saved result.

```sh
python3 "$skill/scripts/audit.py" "$result" \
  --authored --compare "$earlier"
```

- Verify that the expected baseline files and mutants ran. If the reader warns about an empty selection, check the source paths and the exact IDs passed to `--only` (including the `authored:` prefix) and rerun before claiming coverage.
- Check baseline failures, skips, exclusions, nondeterminism, provisional status and evidence counters before relying on counts. Inspect every cut and budget event in the logs. A zero gap count alone cannot show whether a surviving change would have reached a comparison.
- Read each authored row against its intended law. An accurate alternative may be expected to survive. Look at the first failing test and restore the original to verify a negative control.
- Distinguish an explicit property `work bound` from the runner's `bounded work` and `no progress`. A named observation alongside a cost verdict can still supply evidence. A row without a named law needs its test or log. The script prints those rows even without `--authored`. Use `--gaps` to see individual gaps and inspect unowned sites separately.
- When a fix changes an oracle, replay the complete authored panel against both the parent and candidate oracles with the same production sources, seed and selection. Compare every ID, including new controls. Record edits that cannot apply and explain every lost kill, including accurate alternatives the parent rejected. Keep the parent’s original campaign separate when production changed too.
- Compare by the report's stable `key`. Check for changed mutation text, changed verdicts, missing keys and new keys. Repeated anchors can be renumbered after edits. Counts alone do not establish that the same tests ran, that a law is independent, or that its result is correct.

## Compare diagnostic readers

For a test that interprets free text, keep one labelled panel of messages for both revisions. Export `cases` from a local adapter as an array of `{ id, message, expected, ...inputs }`, where `expected` is the boolean verdict under the adopted rule. Include accurate advice, missing and extra facts, and the exact production wording. Export `before(row)` and `after(row)` using the respective revision’s actual reader and comparison. Return a boolean, with true meaning accepted. Keep extraction and fixture details in the adapter.

```sh
node "$skill/scripts/diagnostics.mjs" ./adapter.mjs
```

Check changed verdicts and persistent disagreements separately. A candidate disagreement gives exit 1. Replay each discovered class through the real driver and oracle-gaps before claiming coverage.

## Campaign report format

The reader expects the results format with stable keys, baseline counts and cut and budget counters. It reads files only. Exit zero means the report was read. Check the installed runner's report and classification code if the format or built-in law names change.
