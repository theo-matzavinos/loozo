---
name: ts-config-probe
description: Compare focused TypeScript consumer calls across tsconfigs, exact optional property modes or built revisions. Use for ad hoc declaration and inference probes. Prefer the project's harness for permanent checks and ordinary typechecking.
---

# Compare TypeScript consumer calls

Set `skill` to the absolute path of this skill's directory.

Use the project's built exports and consumer configs. Check that imports actually resolve to the declarations under review, especially when paths or workspace links redirect them.

Put a disposable snippet outside the project. Give each case one line starting with a unique label like `/*fixed*/` (letters, digits, dot, underscore or hyphen). Leave imports and shared declarations unlabelled. Pair each suspected error with a working call that changes only the offending expression.

```ts
declare function showTitle(options: { title?: string }): void;
/*omitted*/ showTitle({});
/*text*/ showTitle({ title: "News" });
/*undefined*/ showTitle({ title: undefined });
```

From each built checkout, run the same input and save the output separately. Supply the actual config paths in the same order.

```sh
node "$skill/scripts/probe.mjs" "$snippet" \
  tests/tsconfig.nodenext.json tests/tsconfig.bundler.json > "$result"
```

Compare the two outputs with `diff -u`. Check the TypeScript versions, then compare the codes and marked source spans. An overload error on a sibling, an unbound name or a broken import cannot prove the intended restriction. Validate inferred values with an exact type comparison and a concrete operation.

The script uses the installed TypeScript for each config. It serves the snippet in memory beside that config, as the only root file, with exact optional property types off and on. Use consumer configs with strict null checks. Ambient declarations outside the imports and configured types may need explicit references. The script emits no files. Exit zero means the comparison ran, including any rejected cases. Discard results if an unlabelled diagnostic, configuration error or missed virtual input fails the run.
