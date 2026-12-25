---
name: router-data-app-probe
description: Check a loozo Angular resolver-data typing claim against both generated handles in an AOT build and headless Chromium. Use for a suspected mismatch between inferred and delivered values, including resolver map inheritance and missing keys. Use ts-config-probe for compiler-only questions, router-declaration-mutants for calibration and router-consumer-probe for builder or CLI issues.
---

# Compare resolver types with delivered data

Set `skill` to the absolute path of this skill's directory.

Use an isolated, installed checkout with the router built from the revision you intend to measure. Record the commit and the hashes of the declarations and runtime. Reuse the same scenario across builds. The helper uses router-consumer-probe to prepare a disposable example, runs the real application builder, and reads the child page's data through both `injectRoute()` and `injectActiveRoute()` narrowed with `is(destination)`. Each visit opens a fresh page.

Write a trusted local `case.mjs` outside the checkout. Supply a name, the argument to `.resolve` as TypeScript source, and a function that generates the same read expression for either handle. For example, this consumer must fail at the two calls to `show` when the index signature is visible.

```js
export default {
  name: "optional id over a dictionary",
  maps: `
    const flag = new URLSearchParams(location.search).has("flag");
    export const numbers: Record<string, () => number> = { id: () => 7 };
    export const partial: { id?: () => string } = flag ? { id: () => "text" } : {};
  `,
  imports: "numbers, partial",
  resolve: "Object.assign({}, numbers, partial)",
  prelude: "function show(value: string | undefined) { return value?.toUpperCase(); }",
  read: (data) => `show(${data}.id)`,
  visits: ["/child", "/child?flag"],
};
```

`maps` supplies the shared module. `imports`, `parentImports` and `pageImports` are named imports from it for the child declaration, parent and page. `parent` defaults to `defineRoute("", {})`. `prelude` adds page code. Visit `/child` with optional query or fragment. Set `exact` and `unchecked` explicitly when testing exact optional properties or unchecked index access. Both default to false.

Run through the repository gate. Give each run a fresh evidence directory.

```bash
probe="$skill/scripts/probe.mjs"
gate="$checkout/packages/origami-ui/tests/acceptance/gate-lock.sh"
mkdir "$evidence" || exit 1
cp "$case_file" "$evidence/case.mjs"
rc=0
sh "$gate" node "$probe" "$checkout" "$case_file" > "$evidence/observations.jsonl" 2> "$evidence/build.log" || rc=$?
printf '%s\n' "$rc" > "$evidence/exit"
```

Inspect the build log for the intended diagnostic, arguments and locations. Exit 2 means the build failed, including unrelated build failures. Exit 3 means at least one read, page or navigation failed. Exit 0 means the visits completed cleanly. Compare both values and their types with the expected results even on exit 0. Other exits need investigation. The helper records scalar results as text with their JavaScript type. For objects, project the fields you need in the reader.

Exercise each branch with the unsafe expression first and a guarded neighbour next. Here, accept `number` too and narrow it before calling a string method. Format numbers with `toFixed(2)` and expect `7.00` and `TEXT` on the corresponding visits. A spread can discard the index before the declaration receives the map. Compare the inferred input type if two spellings differ. Keep these probes separate from the retained integration and compiler suites.
