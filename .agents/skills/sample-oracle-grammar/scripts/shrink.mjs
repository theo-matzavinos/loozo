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
const state = process.argv[6];
if (!state) {
  throw new Error("Supply a state label after the draw count");
}

const url = pathToFileURL(resolve(file));
const { fc, arbitrary, classify, hasFeature } = await import(url.href);
if (typeof hasFeature !== "function") {
  throw new Error("Export hasFeature(history) to identify the optional feature");
}

const report = {
  state,
  seeds: count,
  runsPerSeed: runs,
  reached: 0,
  retained: 0,
  firstRetained: null,
};
const reached = (history) => classify(history).includes(state);
for (let seed = start; seed < start + count; seed++) {
  // A deliberately false claim makes fast-check minimize a history that reaches this state.
  let adapterError;
  const property = fc.property(arbitrary, (history) => {
    try {
      return !reached(history);
    } catch (error) {
      adapterError = new Error(`Classifier failed at seed ${seed}`, { cause: error });
      throw adapterError;
    }
  });
  const result = fc.check(property, { seed, numRuns: runs });
  if (adapterError) {
    throw adapterError;
  }
  if (!result.failed) {
    continue;
  }

  const history = result.counterexample?.[0];
  if (!result.counterexample || !reached(history)) {
    throw new Error(`Unexpected failure at seed ${seed}`);
  }
  report.reached++;
  const retained = hasFeature(history);
  if (typeof retained !== "boolean") {
    throw new Error("hasFeature must return a boolean");
  }
  if (retained) {
    report.retained++;
    report.firstRetained ??= { seed, path: result.counterexamplePath };
  }
}
console.log(JSON.stringify(report, null, 2));
if (report.reached === 0) {
  process.exitCode = 1;
}
