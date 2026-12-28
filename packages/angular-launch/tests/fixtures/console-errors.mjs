/** Runs `run` with console.error captured, returning its result and what it logged. */
export async function logged(run) {
  const entries = [];
  const previous = console.error;

  console.error = (...args) => entries.push(args);

  try {
    return { value: await run(), entries };
  } finally {
    console.error = previous;
  }
}
