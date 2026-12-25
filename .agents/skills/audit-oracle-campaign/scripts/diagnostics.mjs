import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [file] = process.argv.slice(2);
if (!file) {
  throw new Error("Expected a diagnostic panel adapter");
}
const { cases, before, after } = await import(pathToFileURL(resolve(file)).href);
if (
  !Array.isArray(cases) ||
  cases.length === 0 ||
  typeof before !== "function" ||
  typeof after !== "function"
) {
  throw new Error("Export nonempty cases and both readers");
}

const seen = new Set();
const report = { cases: cases.length, changed: 0, beforeErrors: 0, afterErrors: 0, rows: [] };
for (const row of cases) {
  const { id, message, expected } = row;
  if (
    typeof id !== "string" ||
    !id ||
    seen.has(id) ||
    typeof message !== "string" ||
    typeof expected !== "boolean"
  ) {
    throw new Error("Each case needs a unique id, message and boolean expected verdict");
  }
  seen.add(id);
  const previous = await before(structuredClone(row));
  const current = await after(structuredClone(row));
  if (typeof previous !== "boolean" || typeof current !== "boolean") {
    throw new Error(`Both readers must return a boolean for ${id}`);
  }
  if (previous !== current) {
    report.changed++;
  }
  if (previous !== expected) {
    report.beforeErrors++;
  }
  if (current !== expected) {
    report.afterErrors++;
  }
  if (previous !== current || current !== expected) {
    report.rows.push({ id, expected, previous, current });
  }
}
console.log(JSON.stringify(report, null, 2));
if (report.afterErrors > 0) {
  process.exitCode = 1;
}
