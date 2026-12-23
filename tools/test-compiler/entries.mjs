// Run from a package's directory before its `node --test`, which passes a file without tests and
// a pattern without files: a broken entry of a sharded cases file (shard.mjs) would leave its
// share of the tests unrun.
import { globSync, readFileSync } from "node:fs";
import { basename } from "node:path";

import { entryIndexes } from "./shard.mjs";

for (const cases of globSync("tests/*-cases.mjs")) {
  if (!readFileSync(cases, "utf8").includes("test-compiler/shard.mjs\"")) {
    continue;
  }

  const indexes = entryIndexes(cases);

  if (indexes.length === 0 || indexes.some((index, position) => index !== position + 1)) {
    throw new Error(`${cases}'s entries must count up from 1, not: ${indexes.join(", ")}`);
  }

  for (const index of indexes) {
    const entry = cases.replace(/-cases\.mjs$/, `-${index}.test.mjs`);
    const code = readFileSync(entry, "utf8")
      .split(/\r?\n/)
      .filter((line) => line !== "" && !line.startsWith("//"));

    if (code.join("\n") !== `import "./${basename(cases)}";`) {
      throw new Error(`${entry} must hold only its import of ./${basename(cases)} and comments.`);
    }
  }
}
