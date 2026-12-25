import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [file, first, batches, size] = process.argv.slice(2);
const start = Number(first);
const count = Number(batches);
const runs = Number(size);
if (
  !file ||
  !Number.isSafeInteger(start) ||
  start < -2147483648 ||
  !Number.isSafeInteger(count) ||
  count < 1 ||
  start + count - 1 > 2147483647 ||
  !Number.isSafeInteger(runs) ||
  runs < 1
) {
  throw new Error("Expected an adapter path, first seed, batch count and draws per batch");
}

const url = pathToFileURL(resolve(file));
const { fc, arbitrary, classify, declaredStates } = await import(url.href);
if (typeof fc?.sample !== "function" || !arbitrary || typeof classify !== "function") {
  throw new Error("Export fc, arbitrary and a synchronous classify function from the adapter");
}

let declared;
if (declaredStates !== undefined) {
  if (!Array.isArray(declaredStates) || !declaredStates.every((s) => typeof s === "string")) {
    throw new Error("declaredStates must be an array of labels");
  }
  declared = new Set(declaredStates);
}
const undeclared = new Map();
const states = new Map();
const failures = new Map();
let invalid = 0;
let affectedBatches = 0;
for (let seed = start; seed < start + count; seed++) {
  const values = fc.sample(arbitrary, { seed, numRuns: runs });
  if (values.length !== runs) {
    throw new Error("The number of draws differs from the requested batch size");
  }

  let affected = false;
  for (const [index, value] of values.entries()) {
    let labels;
    try {
      labels = classify(value);
    } catch (error) {
      const kind = error instanceof Error ? error.name : typeof error;
      let group = failures.get(kind);
      if (!group) {
        group = { kind, firstSeed: seed, firstIndex: index, draws: 0 };
        failures.set(kind, group);
      }

      group.draws++;
      invalid++;
      affected = true;
      continue;
    }

    if (!Array.isArray(labels) || !labels.every((label) => typeof label === "string")) {
      throw new Error("classify must return an array of state names");
    }

    let invalidReach = false;
    for (const label of new Set(labels)) {
      if (declared && !declared.has(label)) {
        const group = undeclared.get(label) ?? {
          label,
          firstSeed: seed,
          firstIndex: index,
          draws: 0,
        };
        group.draws++;
        undeclared.set(label, group);
        invalidReach = true;
      }
      states.set(label, (states.get(label) ?? 0) + 1);
    }
    if (invalidReach) {
      invalid++;
      affected = true;
    }
  }

  if (affected) {
    affectedBatches++;
  }
}

const draws = count * runs;
const report = {
  firstSeed: start,
  batches: count,
  drawsPerBatch: runs,
  draws,
  invalid,
  affectedBatches,
  affectedShare: affectedBatches / count,
  failures: [...failures.values()],
  undeclared: [...undeclared.values()],
  states: Object.fromEntries(states),
};
console.log(JSON.stringify(report, null, 2));
if (invalid > 0) {
  process.exitCode = 1;
}
