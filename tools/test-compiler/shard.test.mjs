import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const shard = new URL("./shard.mjs", import.meta.url).href;
const wrapper = 'import "./sample-cases.mjs";\n';

// Runs five cases through the given entry files and returns the exit code and the cases that ran.
async function run(entries) {
  const directory = await mkdtemp(join(tmpdir(), "shard-"));

  try {
    await writeFile(
      join(directory, "sample-cases.mjs"),
      `import { shardedTest } from ${JSON.stringify(shard)};
const test = shardedTest(import.meta.url);
for (const name of ["a", "b", "c", "d", "e"]) test("case " + name, () => {});
`,
    );

    const files = Object.keys(entries);

    await Promise.all(files.map((file) => writeFile(join(directory, file), entries[file])));

    const env = { ...process.env };

    // Set by the runner of this file; a nested `node --test` that inherits it runs nothing.
    delete env.NODE_TEST_CONTEXT;

    const { status, stdout } = spawnSync(
      process.execPath,
      ["--test", "--test-reporter", "tap", ...files],
      { cwd: directory, encoding: "utf8", env },
    );
    const cases = [...stdout.matchAll(/^ *ok \d+ - case (\w)/gm)].map(([, name]) => name);

    return { status, cases: cases.toSorted() };
  } finally {
    await rm(directory, { recursive: true });
  }
}

test("the entries run every case once", async () => {
  const entries = {
    "sample-1.test.mjs": wrapper,
    "sample-2.test.mjs": `// A comment.\n\n${wrapper}`,
    "sample-3.test.mjs": wrapper,
  };

  assert.deepEqual(await run(entries), { status: 0, cases: ["a", "b", "c", "d", "e"] });
});

const incomplete = {
  "a missing entry": { "sample-1.test.mjs": wrapper, "sample-3.test.mjs": wrapper },
  "an empty entry": { "sample-1.test.mjs": wrapper, "sample-2.test.mjs": "" },
  "an entry whose import is commented out": {
    "sample-1.test.mjs": wrapper,
    "sample-2.test.mjs": `/*\n${wrapper}*/\n`,
  },
};

for (const [name, entries] of Object.entries(incomplete)) {
  test(`${name} fails the run`, async () => {
    const { status } = await run(entries);

    assert.equal(status, 1);
  });
}

test("cases without entries fail the check that runs first", async () => {
  const directory = await mkdtemp(join(tmpdir(), "shard-"));
  const check = () =>
    spawnSync(process.execPath, [fileURLToPath(new URL("./entries.mjs", import.meta.url))], {
      cwd: directory,
      encoding: "utf8",
    });

  try {
    await mkdir(join(directory, "tests"));
    await writeFile(join(directory, "tests/sample-cases.mjs"), "shardedTest(import.meta.url);");

    const { status, stderr } = check();

    assert.equal(status, 1);
    assert.match(stderr, /sample-1\.test\.mjs is missing/);

    await writeFile(join(directory, "tests/sample-1.test.mjs"), wrapper);
    assert.equal(check().status, 0);
  } finally {
    await rm(directory, { recursive: true });
  }
});
