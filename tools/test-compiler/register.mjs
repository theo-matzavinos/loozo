// Preload for compiler-heavy test files: `node --import <this file> --test …`. It hands every ES
// module that imports "typescript" the one in typescript.mjs beside it, which parses each
// installed declaration file once per process instead of once per program.
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";

const shared = new URL("./typescript.mjs", import.meta.url);

registerHooks({
  resolve(specifier, context, nextResolve) {
    const resolved = nextResolve(specifier, context);
    // CommonJS callers, such as Babel, keep the real module.
    const isImport = context.conditions.includes("import");

    if (specifier !== "typescript" || !isImport) {
      return resolved;
    }

    const url = new URL(shared);

    url.searchParams.set("real", resolved.url);

    return { url: url.href, format: "module", shortCircuit: true };
  },
  load(url, context, nextLoad) {
    if (!url.startsWith(`${shared.href}?`)) {
      return nextLoad(url, context);
    }

    const source = readFileSync(shared, "utf8");
    // Named imports get the real module's exports: they can't be listed in the file itself.
    const named = `export * from ${JSON.stringify(new URL(url).searchParams.get("real"))};\n`;

    return { format: "module", shortCircuit: true, source: source + named };
  },
});
