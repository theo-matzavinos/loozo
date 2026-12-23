let isStock = false;

/**
 * Runs `run` with TypeScript as installed: no program it creates shares a declaration file. For
 * the cold side of a comparison that must not depend on the sharing in typescript.mjs. Calls may
 * nest but not overlap.
 */
export async function withStockCompiler(run) {
  const outer = isStock;

  isStock = true;

  try {
    return await run();
  } finally {
    isStock = outer;
  }
}

export function usesStockCompiler() {
  return isStock;
}
