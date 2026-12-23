import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const shard = new URL("./shard.mjs", import.meta.url).href;
const check = fileURLToPath(new URL("./entries.mjs", import.meta.url));
const wrapper = 'import "./sample-cases.mjs";\n';

// Writes five cases and the given entry files to a package, and calls `use` with a function that
// runs node from its directory.
async function inPackage(entries, use) {
  const directory = await mkdtemp(join(tmpdir(), "shard-"));

  try {
    await mkdir(join(directory, "tests"));
    await writeFile(
      join(directory, "tests/sample-cases.mjs"),
      `import { shardedTest as entryTest } from ${JSON.stringify(shard)};
const test = entryTest(import.meta.url);
for (const name of ["a", "b", "c", "d", "e"]) test("case " + name, () => {});
`,
    );
    await Promise.all(
      Object.entries(entries).map(([file, code]) =>
        writeFile(join(directory, "tests", file), code),
      ),
    );

    const env = { ...process.env };

    // Set by the runner of this file; a nested `node --test` that inherits it runs nothing.
    delete env.NODE_TEST_CONTEXT;

    use((...args) => spawnSync(process.execPath, args, { cwd: directory, encoding: "utf8", env }));
  } finally {
    await rm(directory, { recursive: true });
  }
}

test("the entries pass the check and run every case once", async () => {
  const entries = {
    "sample-1.test.mjs": wrapper,
    "sample-2.test.mjs": `// A comment.\n\n${wrapper}`,
    "sample-3.test.mjs": wrapper,
  };

  await inPackage(entries, (node) => {
    const checked = node(check);

    assert.equal(checked.status, 0, checked.stderr);

    const { status, stdout } = node("--test", "--test-reporter", "tap", "tests/*.test.mjs");
    const cases = [...stdout.matchAll(/^ *ok \d+ - case (\w)/gm)].map(([, name]) => name);

    assert.equal(status, 0);
    assert.deepEqual(cases.toSorted(), ["a", "b", "c", "d", "e"]);
  });
});

const commentedOut = `/*\n${wrapper}*/\n`;
const incomplete = {
  "no entry": [{}, /must count up from 1/],
  "a missing entry": [
    { "sample-1.test.mjs": wrapper, "sample-3.test.mjs": wrapper },
    /must count up from 1, not: 1, 3/,
  ],
  "an empty entry": [
    { "sample-1.test.mjs": wrapper, "sample-2.test.mjs": "" },
    /sample-2\.test\.mjs must hold only/,
  ],
  "an entry whose import is commented out": [
    { "sample-1.test.mjs": wrapper, "sample-2.test.mjs": commentedOut },
    /sample-2\.test\.mjs must hold only/,
  ],
  // Then no entry loads the cases, so nothing after this check could notice.
  "only entries whose import is commented out": [
    { "sample-1.test.mjs": commentedOut, "sample-2.test.mjs": `// ${wrapper}` },
    /sample-1\.test\.mjs must hold only/,
  ],
};

for (const [name, [entries, message]] of Object.entries(incomplete)) {
  test(`${name} fails the check`, async () => {
    await inPackage(entries, (node) => {
      const { status, stderr } = node(check);

      assert.equal(status, 1);
      assert.match(stderr, message);
    });
  });
}
