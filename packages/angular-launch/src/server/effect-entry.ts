import { Cause, Context, Effect, Exit } from "effect";
import { executionFor } from "./effect-adapter.js";

/** Binds the generated server to the application's runtime. */
export function createEffectExecution(runtime: unknown) {
  return executionFor(runtime, { Cause, Context, Effect, Exit });
}
