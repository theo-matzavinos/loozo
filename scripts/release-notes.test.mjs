// Runs the real release-notes.mjs against throwaway git repositories, one per test, so it
// never reads this checkout's history.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { devNull, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("release-notes.mjs", import.meta.url));

// The fixture's commits and the script's git reads ignore the machine's git config.
const env = {
  ...process.env,
  GIT_CONFIG_GLOBAL: devNull,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "fixture",
  GIT_AUTHOR_EMAIL: "fixture@example.com",
  GIT_COMMITTER_NAME: "fixture",
  GIT_COMMITTER_EMAIL: "fixture@example.com",
};

function run(cwd, command, args) {
  const result = spawnSync(command, args, { cwd, env, encoding: "utf8" });

  assert.equal(result.status, 0, result.stderr);

  return result.stdout;
}

// A repository with a second package, packages/other with a src/ directory, then one
// commit per subject touching packages/demo, tagged demo@0.0.1 after the first
// `tagAfter` subjects when given.
async function fixture(t, subjects, tagAfter) {
  const root = await mkdtemp(join(tmpdir(), "release-notes-"));

  t.after(() => rm(root, { recursive: true, force: true }));
  run(root, "git", ["init", "--quiet", "--initial-branch=main"]);
  await mkdir(join(root, "packages", "other", "src"), { recursive: true });
  await writeFile(join(root, "packages", "other", "src", "index.ts"), "export {};\n");
  run(root, "git", ["add", "."]);
  run(root, "git", ["commit", "--quiet", "-m", "chore: add other"]);
  await mkdir(join(root, "packages", "demo"), { recursive: true });

  for (const [index, subject] of subjects.entries()) {
    await writeFile(join(root, "packages", "demo", `change-${index}.txt`), subject);
    run(root, "git", ["add", "."]);
    run(root, "git", ["commit", "--quiet", "-m", subject]);

    if (index + 1 === tagAfter) {
      run(root, "git", ["tag", "demo@0.0.1"]);
    }
  }

  return root;
}

const subjects = [
  "feat(demo): add a button",
  "build(demo)!: require core 2",
  "feat(demo)!: rename the button's input",
  "fix(demo): keep focus on press",
  "docs: describe the button",
  "an unconventional subject",
];

test("a first release lists only its features, breaking ones included", async (t) => {
  const root = await fixture(t, [...subjects, "feat(other): add uploads"]);

  assert.equal(
    run(root, process.execPath, [script, "demo"]),
    [
      "## Features",
      "",
      "- rename the button's input",
      "- add a button",
      "",
      "First release.",
      "",
    ].join("\n"),
  );
});

test("a first release without features says only that it's the first", async (t) => {
  const root = await fixture(t, [
    "build(demo): import the package",
    "fix(demo): keep focus on press",
  ]);

  assert.equal(run(root, process.execPath, [script, "demo"]), "First release.\n");
});

test("a later release groups every change since its last tag", async (t) => {
  const root = await fixture(t, subjects, 1);

  assert.equal(
    run(root, process.execPath, [script, "demo"]),
    [
      "## Breaking changes",
      "",
      "- rename the button's input",
      "- require core 2",
      "",
      "## Fixes",
      "",
      "- keep focus on press",
      "",
      "## Other changes",
      "",
      "- an unconventional subject",
      "- docs: describe the button",
      "",
      "Changes since demo@0.0.1.",
      "",
    ].join("\n"),
  );
});

test("a commit scoped to another package is left out, even when it touches this one", async (t) => {
  const root = await fixture(
    t,
    [
      "feat(demo): add a button",
      "fix(other)!: move the body into the request scope",
      "feat(other): add uploads",
      "fix(demo): keep focus on press",
      "ci: test on the next Node",
      "docs(docs)!: rename the guide's anchors",
      "build(ci): cache the store",
      "fix(): keep the hash",
      "fix(other/src)!: rename the entry point",
    ],
    1,
  );

  // Untracked directories named like scopes aren't packages at the ref being described.
  for (const scope of ["docs", "ci"]) {
    await mkdir(join(root, "packages", scope), { recursive: true });
    await writeFile(join(root, "packages", scope, "README.md"), "untracked\n");
  }

  assert.equal(
    run(root, process.execPath, [script, "demo"]),
    [
      "## Breaking changes",
      "",
      "- rename the entry point",
      "- rename the guide's anchors",
      "",
      "## Fixes",
      "",
      "- keep the hash",
      "- keep focus on press",
      "",
      "## Other changes",
      "",
      "- build: cache the store",
      "- ci: test on the next Node",
      "",
      "Changes since demo@0.0.1.",
      "",
    ].join("\n"),
  );
});
