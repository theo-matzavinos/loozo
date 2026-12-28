let isStock = false;

/**
 * Runs `run` with TypeScript as installed: no program it creates shares a declaration file. For
 * the cold side of a comparison that must not depend on the sharing in typescript.mjs. Calls
 * can't nest or overlap.
 */
export async function withStockCompiler(run) {
  isStock = true;

  try {
    return await run();
  } finally {
    isStock = false;
  }
}

export function usesStockCompiler() {
  return isStock;
}
