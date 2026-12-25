---
name: oracle-control-variant
description: Test the effect of removing an oracle check, breaking its harness or applying a production change to the whole baseline in a disposable archive. Use the project's oracle-gaps --mutants for ordinary mutation checks and retained-suite-controls for Node suites.
---

# Exercise a controlled variant

Set `skill` to the absolute path of this skill's directory.

Apply this when the change itself has to be present before oracle-gaps loads the baseline. Read the relevant project oracle instructions. Choose a real observation to distinguish, record the revision, and run a clean comparison with the same sources, seed and selection first. Keep the candidate checkout untouched.

Prepare a fresh git archive outside all checkouts with its own frozen install. Inspect the edits before running them. Use a JSON array with a unique id, a package-relative source, a unique literal find and a literal replace per edit. Comma-separated ids apply together in order, for example to remove a checkpoint and its calibration. Keep the evidence directory outside the archive. Create the progress log before launching the wrapper so the monitor can read it immediately.

```bash
progress=$(mktemp "$evidence/ablation.XXXXXXXX")
python3 "$skill/scripts/variant.py" \
  "$archive/packages/angular-router" "$edits" drop-check,drop-calibration "$evidence/ablation" \
  --source "$sources" --only "$ids" >"$progress" 2>&1 &
wrapper=$!
while kill -0 "$wrapper" 2>/dev/null; do
  tail -n 2 "$progress"
  sleep 3
done
tail -n 2 "$progress"
wait "$wrapper"
```

Everything after the evidence directory goes to oracle-gaps through this checkout's `packages/angular-router/scripts/gaps.sh`, which sets the config and seed 1 and waits for any other gap check on the machine. To cancel, use the `kill` command it prints. The script sets the package and output paths, saves the originals, diff, command and PID, streams the log and checks restored hashes on exit. If passing a separate --mutants directory to oracle-gaps, include author and intent on each authored edit and use authored: prefixes in --only. After an interruption check the saved PID and discard the disposable archive.

For an observation that reads diagnostic text, first compare labelled messages with audit-oracle-campaign. Then vary one rule at a time in the actual reader. For example, remove the anchors, relax the separator, keep duplicates or drop sorting. Run each variant independently with the same full panel and seed. Record which control IDs change verdict for each rule. If none changes, try a distinguishing input such as a multi-key list with a different separator. Check any new control on the original reader too.

When a check's failure description or the logic choosing it changes, run a failing baseline for each failure class. For a list in an error message, vary the sentence, separator, keys, empty list and error class separately. If timing matters, keep the same error and move the throw past the first forbidden read or dispatch. Pair each input with the checkpoint and description printed in `run.log`. Check that the description stays true when different causes produce the same observation.

Inspect the first baseline failure, crash or changed verdict. A provisional baseline can show a false rejection but gives no mutation credit. Rerun the same selection on the restored files. Compare the three reports with audit-oracle-campaign and record exactly which checks changed and whether the original verdicts returned.
