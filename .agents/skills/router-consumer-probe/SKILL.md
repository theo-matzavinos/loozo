---
name: router-consumer-probe
description: Reproduce an Angular router builder or CLI issue in a disposable copy of a loozo router example against a specific local build. Use for focused ng build or ng serve experiments. Keep the project's retained suites and packed-install checks for their own gates.
---

# Run a router example against a local build

Set `skill` to the absolute path of this skill's directory.

Start with a frozen install and a built router in the checkout under review. Verify the commit and build provenance. The helper links the package directory like the router's localization suite. Its builders resolve through `node/` and runtime exports through `dist/`. Check the package manifest before choosing a mutation site.

Run this in Bash with an absolute checkout path. Use the same example and one fresh directory per revision and case.

```bash
example="$checkout/examples/angular-router/localize-proof"
scratch=$(node "$skill/scripts/prepare.mjs" "$checkout" "$example") || exit 1
cd "$scratch/app" || exit 1
export TMPDIR="$scratch/tmp" NG_CLI_ANALYTICS=false CI=1 NO_COLOR=1
gate="$checkout/packages/origami-ui/tests/acceptance/gate-lock.sh"
ng="$checkout/packages/angular-router/node_modules/@angular/cli/bin/ng.js"
rc=0
sh "$gate" node "$ng" build > "$scratch/build.log" 2>&1 || rc=$?
printf '%s\n' "$rc" > "$scratch/build.exit"
```

Run an unchanged control first. In the next copy, change only the relevant project setting or source before the CLI command. Keep the input diff. For a live server use `sh "$gate" node "$ng" serve --host 127.0.0.1 --port 0`, record its PID, wait for the reported address, exercise the actual page or bundle and stop your process after the probe. Respect any additional checkout rules.

Check the diagnostic, failing phase and actual output alongside the exit status. Save the logs and relevant `$scratch/tmp/ng-*` diagnostics outside scratch. Never write through the dependency links. Remove only the scratch directory you created after all its processes stop.
