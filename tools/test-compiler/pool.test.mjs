import assert from "node:assert/strict";
import { availableParallelism } from "node:os";
import { test } from "node:test";
import { runInWorkers } from "./pool.mjs";

const pool = new URL("./pool.mjs", import.meta.url).href;

function workerOf(body) {
  const source = `import { parentPort } from "node:worker_threads";
import { serve } from ${JSON.stringify(pool)};
serve(parentPort, async (job) => { ${body} });`;

  return new URL(`data:text/javascript,${encodeURIComponent(source)}`);
}

const jobs = Array.from({ length: 20 }, (_, index) => index);
const oneWorker = availableParallelism() < 2 && "one worker can't finish jobs out of order";

test("results come back in the jobs' order", { skip: oneWorker }, async () => {
  const flag = new Int32Array(new SharedArrayBuffer(4));
  // Job 0 waits for the last job. The pool hands that one out only after it has received other
  // results, because there are more jobs than workers.
  const worker = workerOf(`
    const { flag, index, last } = job;
    if (index === 0 && Atomics.wait(flag, 0, 0, 10_000) === "timed-out") {
      throw new Error("no other worker ran the last job");
    }
    if (index === last) {
      Atomics.store(flag, 0, 1);
      Atomics.notify(flag, 0);
    }
    return index;`);
  const waiting = jobs.map((index) => ({ flag, index, last: jobs.length - 1 }));

  assert.deepEqual(await runInWorkers(worker, waiting), jobs);
});

test("a job that throws rejects the run", async () => {
  const worker = workerOf('if (job === 7) throw new Error("job 7"); return job;');

  await assert.rejects(runInWorkers(worker, jobs), /job 7/);
});

test("a worker that stops early rejects the run", async () => {
  const worker = workerOf("if (job === 7) process.exit(0); return job;");

  await assert.rejects(runInWorkers(worker, jobs), /stopped with code 0 on job 7/);
});
