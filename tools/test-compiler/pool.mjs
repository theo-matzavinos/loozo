import { availableParallelism } from "node:os";
import { Worker } from "node:worker_threads";

// Each worker holds a compiler's programs, a few hundred MB.
const mostWorkers = 8;

/**
 * Runs every job once in worker threads and returns the results in the jobs' order. `serve` in
 * the worker module answers the jobs. A worker that throws or stops early rejects the whole run,
 * so no job can go missing.
 */
export async function runInWorkers(url, jobs) {
  const results = new Array(jobs.length);
  const count = Math.min(availableParallelism(), mostWorkers, jobs.length);
  let next = 0;

  function runWorker() {
    return new Promise((resolve, reject) => {
      const worker = new Worker(url);
      let current;

      function sendNext() {
        if (next === jobs.length) {
          current = undefined;
          worker.postMessage({ done: true });

          return;
        }

        current = next;
        next += 1;
        worker.postMessage({ job: jobs[current] });
      }

      worker.on("message", (result) => {
        results[current] = result;
        sendNext();
      });
      worker.on("error", reject);
      worker.on("exit", (code) => {
        if (code === 0 && current === undefined) {
          resolve();
        } else {
          reject(new Error(`A worker stopped with code ${code} on job ${current}.`));
        }
      });
      sendNext();
    });
  }

  await Promise.all(Array.from({ length: count }, runWorker));

  return results;
}

/** The worker's side: answers each job with what `run` returns for it. */
export function serve(port, run) {
  port.on("message", async (message) => {
    if (message.done) {
      port.close();

      return;
    }

    port.postMessage(await run(message.job));
  });
}
