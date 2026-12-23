import { readdirSync, readFileSync } from "node:fs";
import { test as nodeTest } from "node:test";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * node:test's `test` for a cases file that several entry files share, so `node --test` runs its
 * tests in several processes. `<name>-cases.mjs` passes its own URL; `<name>-1.test.mjs` to
 * `<name>-<count>.test.mjs` beside it each only import it. The entry a process started from
 * decides its share, so a copied entry can't repeat another's. Every top-level test, with its
 * subtests, runs in exactly one entry, by its position in the file.
 */
export function shardedTest(url) {
  const cases = fileURLToPath(url);
  const name = basename(cases, "-cases.mjs");
  const entry = new RegExp(`^${name}-(\\d+)\\.test\\.mjs$`);
  const entries = readdirSync(dirname(cases))
    .map((file) => Number(entry.exec(file)?.[1]))
    .filter((index) => !Number.isNaN(index))
    .toSorted((a, b) => a - b);
  const own = Number(entry.exec(basename(process.argv[1]))?.[1]);

  // A gap would leave its share of the tests unrun.
  if (entries.some((index, position) => index !== position + 1)) {
    throw new Error(`${name}'s entries must count up from 1: ${entries.join(", ")}`);
  }

  // So would an entry that doesn't import the cases: node --test passes a file without tests. An
  // entry holds that import and line comments only.
  for (const index of entries) {
    const file = resolve(dirname(cases), `${name}-${index}.test.mjs`);

    const code = readFileSync(file, "utf8")
      .split(/\r?\n/)
      .filter((line) => line !== "" && !line.startsWith("//"));

    if (code.join("\n") !== `import "./${name}-cases.mjs";`) {
      throw new Error(`${file} must only import ./${name}-cases.mjs.`);
    }
  }

  if (!entries.includes(own)) {
    throw new Error(`Run ${name}'s tests through its ${name}-<n>.test.mjs entries.`);
  }

  let declared = 0;

  return (...args) => {
    const isOwn = declared % entries.length === own - 1;

    declared += 1;

    if (isOwn) {
      void nodeTest(...args);
    }
  };
}
