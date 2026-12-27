// Only the /effect entry augments this interface. The declarations an ordinary
// application reads must resolve even when it has no Effect installation.
export interface EffectIntegration {}

export interface RouteTypes {
  readonly runtime: unknown;
  readonly value: unknown;
  readonly failures: unknown;
  readonly middleware: unknown;
  readonly next: unknown;
  readonly middlewareResult: unknown;
  readonly services: unknown;
  readonly testOptions: unknown;
  readonly handler: unknown;
  readonly stage: unknown;
  readonly success: unknown;
}

export type WithEffect<
  Key extends keyof RouteTypes,
  Ordinary,
  Runtime = never,
  Value = unknown,
  Failures = never,
> = EffectIntegration extends { readonly types: infer Types extends RouteTypes }
  ? (Types & {
      readonly runtime: Runtime;
      readonly value: Value;
      readonly failures: Failures;
    })[Key]
  : Ordinary;

export type ChainRuntime<Chain> = Chain extends readonly [
  { readonly effect: infer Runtime },
  ...unknown[],
]
  ? Runtime
  : never;
