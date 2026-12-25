import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

const [file, first, size] = process.argv.slice(2);
const seed = Number(first);
const bases = Number(size);
if (!file || !Number.isSafeInteger(seed) || !Number.isSafeInteger(bases) || bases < 2) {
  throw new Error("Expected an adapter path, integer seed and at least two bases");
}

const url = pathToFileURL(resolve(file));
const { fc, arbitrary, constructed, planOf, project = (plan) => plan } = await import(url.href);
const distinct = new Map();
for (const [index, construction] of constructed.entries()) {
  const { name } = construction;
  if (distinct.has(name)) {
    throw new Error(`Duplicate construction name: ${name}`);
  }
  const stream = fc.sample(arbitrary, { seed: seed + index, numRuns: bases });
  const plans = [];
  for (const base of stream) {
    const history = construction.build(base);
    const plan = project(planOf(history));
    if (!plans.some((other) => isDeepStrictEqual(other, plan))) {
      plans.push(plan);
    }
  }
  distinct.set(name, plans.length);
}

const single = [];
for (const [name, count] of distinct) {
  if (count === 1) {
    single.push(name);
  }
}
const report = { constructions: distinct.size, distinct: Object.fromEntries(distinct), single };
console.log(JSON.stringify(report, null, 2));
