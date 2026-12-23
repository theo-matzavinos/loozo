// Run from a package's directory before its `node --test`, which passes when it finds no file:
// without entries, a sharded cases file (shard.mjs) would go unrun.
import { existsSync, globSync, readFileSync } from "node:fs";

for (const cases of globSync("tests/*-cases.mjs")) {
  const entry = cases.replace(/-cases\.mjs$/, "-1.test.mjs");

  if (readFileSync(cases, "utf8").includes("shardedTest(import.meta.url)") && !existsSync(entry)) {
    throw new Error(`${cases} has no entries: ${entry} is missing.`);
  }
}
