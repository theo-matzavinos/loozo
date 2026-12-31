import type { Effect, Exit, ManagedRuntime, Cause } from "effect";
import type { EffectExecution, ExpectedFailure } from "./effect-execution.js";

type Program = Effect.Effect<unknown, unknown, unknown>;
type Runner = (
  program: Program,
  options: { signal?: AbortSignal },
) => Promise<Exit.Exit<unknown, unknown>>;
type Modules = Pick<typeof import("effect"), "Effect" | "Exit" | "Cause" | "Context">;

// Keep defects and initialization errors outside Launch's outcome handling,
// even if their values happen to be errors created by Launch.
class ExecutionFailure extends Error {
  constructor(
    readonly failure: Cause.Cause<unknown>,
    cause: unknown,
  ) {
    super("Launch Effect failed", { cause });
  }
}

export function executionFor(
  runtime: unknown,
  { Effect, Exit, Cause, Context }: Modules,
): EffectExecution {
  const origin = Context.Service<symbol>("@loozo/angular-launch/next");

  async function execute(
    run: Runner,
    program: Program,
    options: {
      expected: ExpectedFailure;
      signal?: AbortSignal;
      mutation?: boolean;
      restore?: (cause: Cause.Cause<unknown>) => void;
    },
  ): Promise<unknown> {
    const { expected } = options;
    let entered = false;
    const guarded = Effect.suspend(() => {
      // Service initialization may have outlived the caller. Check again
      // before even a synchronous first instruction can write anything.
      if (options.signal?.aborted) {
        return Effect.interrupt;
      }
      entered = true;
      return program;
    });

    const exit = await run(guarded, options.mutation ? {} : { signal: options.signal });
    if (Exit.isSuccess(exit)) {
      return exit.value;
    }

    if (entered) {
      options.restore?.(exit.cause);
    }
    const [reason] = exit.cause.reasons;
    if (
      entered &&
      exit.cause.reasons.length === 1 &&
      Cause.isFailReason(reason) &&
      expected(reason.error)
    ) {
      throw reason.error;
    }
    // Never present a layer error or an unrecognized failure as a typed
    // refusal to a surrounding middleware, even across a promise boundary.
    const reasons = exit.cause.reasons.map((item) => {
      if (Cause.isFailReason(item) && (!entered || !expected(item.error))) {
        return Cause.makeDieReason(item.error).annotate(Context.makeUnsafe(item.annotations));
      }
      return item;
    });
    throw new ExecutionFailure(Cause.fromReasons(reasons), Cause.squash(exit.cause));
  }

  function isInterruption(error: unknown): boolean {
    return error instanceof ExecutionFailure && Cause.hasInterruptsOnly(error.failure);
  }

  function execution(run: Runner): EffectExecution {
    return {
      isInterruption,
      run(value, { expected, mode, signal }) {
        // Effect.isEffect alone accepts a JSON record with a "~effect/Effect" key.
        if (!Effect.isEffect(value) || typeof value[Symbol.iterator] !== "function") {
          return Promise.resolve(value);
        }

        return execute(run, value, { expected, signal, mutation: mode === "mutation" });
      },

      middleware(callback, args, { next, expected, signal, carried }) {
        let rejection: { error: unknown; reasons: readonly Cause.Reason<unknown>[] } | undefined;

        function reject(error: unknown) {
          let cause: Cause.Cause<unknown>;
          if (error instanceof ExecutionFailure) {
            cause = error.failure;
          } else if (expected(error)) {
            cause = Cause.fail(error);
          } else {
            cause = Cause.die(error);
          }

          // A span can annotate a reason, changing its identity. Mark each
          // reason so a fresh die(error) cannot stand in for a rethrow.
          const reasons = cause.reasons.map((reason) =>
            reason.annotate(Context.make(origin, Symbol()), { overwrite: true }),
          );
          rejection = { error, reasons };
          return Effect.failCause(Cause.fromReasons(reasons));
        }

        function restore(cause: Cause.Cause<unknown>) {
          if (!rejection) {
            return;
          }
          const { error, reasons } = rejection;
          // Effect can promote a Fail to a Die when cleanup also dies.
          // It remains accounted for, but no longer represents a typed refusal.
          let unchanged = cause.reasons.length === reasons.length;
          for (const reason of reasons) {
            const id = reason.annotations.get(origin.key);
            const forwarded = cause.reasons.find((item) => item.annotations.get(origin.key) === id);
            if (!forwarded || !Object.is(valueOfReason(forwarded), valueOfReason(reason))) {
              return;
            }
            unchanged &&= forwarded._tag === reason._tag;
          }
          if (unchanged) {
            throw error;
          }
          // A finalizer added a failure. Keep the whole cause, but don't
          // report the original rejection again as swallowed by middleware.
          carried(error);
        }

        const continuation = () =>
          Effect.gen(function* () {
            // Capture at execution, inside any tracing or logging scopes. Promise
            // middleware between this point and the handler forwards the runner.
            const context = yield* Effect.context<unknown>();
            const downstream = execution(Effect.runPromiseExitWith(context));
            const pending = next(downstream);
            return yield* Effect.tryPromise({
              try: () => pending,
              catch: (error) => error,
            }).pipe(
              Effect.catch(reject),
              Effect.onInterrupt(() => {
                // Both fibers receive the disconnect. Keep this scope alive until
                // downstream finalizers finish using its resources. A middleware's
                // own timeout still controls how long it waits on a live request.
                if (!signal?.aborted) {
                  return Effect.void;
                }
                return Effect.promise(() =>
                  pending.catch((error: unknown) => {
                    // Leave cleanup defects visible to the dispatcher.
                    if (isInterruption(error)) {
                      carried(error);
                    }
                  }),
                );
              }),
            );
          });
        const program = Effect.suspend(() => {
          try {
            return callback({ ...args, next: continuation }) as Program;
          } catch (error) {
            // Only construction throws follow Launch's ordinary middleware rules.
            // A defect in the returned program remains a defect.
            return expected(error) ? Effect.fail(error) : Effect.die(error);
          }
        });
        return execute(run, program, { expected, signal, restore });
      },
    };
  }

  const managed = runtime as ManagedRuntime.ManagedRuntime<unknown, unknown>;
  return execution(managed.runPromiseExit);
}

function valueOfReason(reason: Cause.Reason<unknown>): unknown {
  switch (reason._tag) {
    case "Fail":
      return reason.error;
    case "Die":
      return reason.defect;
    case "Interrupt":
      return reason.fiberId;
  }
}
