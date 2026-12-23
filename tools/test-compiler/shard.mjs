import { readdirSync } from "node:fs";
import { test as nodeTest } from "node:test";
import { basename, dirname } from "node:path";
import { fileURLToPath } from "node:url";

/** The number of each `<name>-<n>.test.mjs` beside `<name>-cases.mjs`, in order. */
export function entryIndexes(cases) {
  const entry = entryPattern(cases);

  return readdirSync(dirname(cases))
    .map((file) => Number(entry.exec(file)?.[1]))
    .filter((index) => !Number.isNaN(index))
    .toSorted((a, b) => a - b);
}

/**
 * node:test's `test` for a cases file that several entry files share, so `node --test` runs its
 * tests in several processes. `<name>-cases.mjs` passes its own URL; `<name>-1.test.mjs` to
 * `<name>-<count>.test.mjs` beside it each only import it, which entries.mjs checks. The entry a
 * process started from decides its share, so a copied entry can't repeat another's. Every
 * top-level test, with its subtests, runs in exactly one entry, by its position in the file.
 */
export function shardedTest(url) {
  const cases = fileURLToPath(url);
  const indexes = entryIndexes(cases);
  const own = Number(entryPattern(cases).exec(basename(process.argv[1]))?.[1]);

  if (!indexes.includes(own)) {
    throw new Error(`Run ${basename(cases)} through its <name>-<n>.test.mjs entries.`);
  }

  let declared = 0;

  return (...args) => {
    const isOwn = declared % indexes.length === own - 1;

    declared += 1;

    if (isOwn) {
      void nodeTest(...args);
    }
  };
}

function entryPattern(cases) {
  return new RegExp(`^${basename(cases, "-cases.mjs")}-(\\d+)\\.test\\.mjs$`);
}
