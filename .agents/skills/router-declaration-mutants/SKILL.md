---
name: router-declaration-mutants
description: See which existing angular-router compiler cases detect a proposed change to a built declaration during a review or repair. Use ts-config-probe for new consumer expressions and oracle-gaps for runtime changes.
---

# Replay declaration changes

Set `skill` to the absolute path of this skill's directory.

Use this for the angular-router package with a built entry point and a consumer harness in `tests/compiler.mjs`. Verify which revision produced `dist/types` and that the harness and declarations belong together. Work on a private copy if testing a different revision. Never edit the installed dependencies or the review checkout.

1. Read the relevant emitted declaration. Describe each intentional change with a unique id, one file basename, a unique substring and its replacement. Save a JSON array outside the checkout. For example, on a build that has this alias, the following change drops dictionary entries named like Object methods.

```json
[
  {
    "id": "discard Object names",
    "file": "loozo-angular-router-_generated.d.ts",
    "find": "type ApparentEntries<Data> = Exclude<keyof Data & keyof ObjectConstructor[\"prototype\"], Names<Data>>;",
    "replace": "type ApparentEntries<Data> = never;"
  }
]
```

2. From the repository root, run

```sh
node "$skill/scripts/replay.mjs" packages/angular-router "$changes" > "$log"
```

3. Check the exit status and read `mutation ` lines as JSON after the prefix. Each reports the id, `exactOptional` and every case that noticed the change. Omit `exactOptional` to test both modes. Supply an optional `catches` array of exact case ids to require the named witnesses. An empty `noticed` array with no required witnesses is a successful measurement of a survivor. A missing or ambiguous anchor, a broken baseline, an invalid declaration, a change that breaks the shared consumer code or a missed required witness fails the run. Report those separately.

The script copies the built types and consumer inputs to a temporary directory, links the package's dependencies and uses the checkout's compiler and diagnostic comparison. It retains the unmodified baseline under both module resolutions. Each substitution runs individually through the harness's NodeNext calibration path, in memory. It omits built-in calibrations and forgeries. Run the normal package checks separately for the final candidate. If the harness structure changes, inspect its current implementation before adapting the script.
