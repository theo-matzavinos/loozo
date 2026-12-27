// The server and testing entry can dispatch ordinary calls without loading Effect.
export type ExpectedFailure = (error: unknown) => boolean;

export interface EffectExecution {
  isInterruption(error: unknown): boolean;
  middleware(
    callback: (args: object) => unknown,
    args: object,
    next: (execution: EffectExecution) => Promise<object>,
    expected: ExpectedFailure,
    signal: AbortSignal | undefined,
    carried: (error: unknown) => void,
  ): Promise<unknown>;
  run(
    value: unknown,
    expected: ExpectedFailure,
    mode: "stage" | "query" | "mutation",
    signal: AbortSignal,
  ): Promise<unknown>;
}
