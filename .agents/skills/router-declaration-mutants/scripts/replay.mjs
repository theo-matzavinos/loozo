import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [pkg, input] = process.argv.slice(2);
if (!pkg || !input || process.argv.length !== 4) {
  throw new Error("Usage: node replay.mjs packages/angular-router changes.json");
}

const changes = JSON.parse(readFileSync(input, "utf8"));
if (!Array.isArray(changes) || changes.length === 0) {
  throw new Error("Expected a nonempty array of declaration changes");
}

const seen = new Set();
const calibrations = [];
for (const { id, file, find, replace, exactOptional, catches = [] } of changes) {
  if (
    typeof id !== "string" ||
    !id.trim() ||
    typeof file !== "string" ||
    !/^[\w.-]+\.d\.ts$/.test(file) ||
    typeof find !== "string" ||
    !find ||
    typeof replace !== "string" ||
    find === replace ||
    !Array.isArray(catches) ||
    catches.some((name) => typeof name !== "string") ||
    (exactOptional !== undefined && typeof exactOptional !== "boolean")
  ) {
    throw new Error("Invalid declaration change " + JSON.stringify(id));
  }
  for (const mode of exactOptional === undefined ? [false, true] : [exactOptional]) {
    const key = JSON.stringify([id, mode]);
    if (seen.has(key)) {
      throw new Error("Duplicate id and exact optional mode " + key);
    }
    seen.add(key);
    calibrations.push({ id, file, find, replace, exactOptional: mode, catches });
  }
}

const root = resolve(pkg);
const source = readFileSync(join(root, "tests/compiler.mjs"), "utf8");
function offset(marker) {
  const at = source.indexOf(marker);
  if (at < 0 || at !== source.lastIndexOf(marker)) {
    throw new Error("Expected one compiler harness anchor " + marker);
  }
  return at;
}

const start = offset("const calibrations = [");
const end = offset("const { text, blocks } = layout();");
const compiled =
  '  const { wrong } = judge(\n    compile("nodenext", exactOptional, text, new Map([[path, changed]])),';
const judged = offset(compiled);
const verdict = offset("  return { failed: missed.length > 0, lines };");
const pool = '"../../../tools/test-compiler/pool.mjs"';
offset(pool);
if (!(start < end && end < judged && judged < verdict)) {
  throw new Error("Unexpected harness order");
}

// Keep the checkout's consumer compilation, neighbourhood checks and declaration diagnostics.
// The only new observation is the list of cases that notice each change.
const driver = [
  source.slice(0, start),
  'const calibrations = JSON.parse(readFileSync(new URL("./changes.json", import.meta.url), "utf8"));\n',
  "const forgeries = [];\n",
  source.slice(end, judged),
  compiled.replace("{ wrong }", "{ wrong, stray }"),
  source.slice(judged + compiled.length, verdict),
  // A change that breaks the shared consumer code would make every case look like a witness.
  "  if (stray.length > 0) {\n",
  '    return { failed: true, lines: [`compiler: change "${calibration.id}" breaks the shared consumer code: ${stray.join("; ")}`] };\n',
  "  }\n",
  '  lines.push("mutation " + JSON.stringify({ id: calibration.id, exactOptional, noticed: [...noticed] }));\n',
  source.slice(verdict),
]
  .join("")
  .replace(pool, () =>
    JSON.stringify(pathToFileURL(resolve(root, "../../tools/test-compiler/pool.mjs")).href),
  );

// The checkout's own variables would drop the changes or run only a share of them.
const { ROUTER_COMPILER_SCOPE: _scope, ROUTER_COMPILER_SHARD: _shard, ...env } = process.env;

const scratch = mkdtempSync(join(tmpdir(), "router-declarations-"));
try {
  for (const path of [
    "package.json",
    "dist/types",
    "tests/compiler-cases.mjs",
    "tests/extension",
    "tests/tsconfig.bundler.json",
    "tests/tsconfig.nodenext.json",
  ]) {
    cpSync(join(root, path), join(scratch, path), { recursive: true });
  }
  symlinkSync(join(root, "node_modules"), join(scratch, "node_modules"), "junction");
  writeFileSync(join(scratch, "tests/changes.json"), JSON.stringify(calibrations));
  writeFileSync(join(scratch, "tests/replay.mjs"), driver);
  const run = spawnSync(process.execPath, ["tests/replay.mjs"], {
    cwd: scratch,
    env,
    stdio: "inherit",
  });
  if (run.error) {
    throw run.error;
  }
  process.exitCode = run.status ?? 1;
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
