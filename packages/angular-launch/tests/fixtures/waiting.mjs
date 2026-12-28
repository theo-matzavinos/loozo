import assert from "node:assert/strict";

/** Resolves once `check` holds, or fails the test after about two seconds. */
export async function until(check, what = "the condition") {
  for (let attempt = 0; attempt < 400; attempt += 1) {
    if (check()) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 5));
  }

  assert.fail(`Timed out waiting for ${what}`);
}

/** Fails instead of hanging when `promise` doesn't settle, as a flow-control fault leaves it. */
export function within(promise, what) {
  const timeout = new Promise((resolve, reject) => {
    setTimeout(() => reject(new Error(`Timed out waiting for ${what}`)), 5000).unref();
  });

  return Promise.race([promise, timeout]);
}
