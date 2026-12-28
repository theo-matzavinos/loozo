// The private `@loozo/angular-launch/_route` entry (ADR 0006): the types an exported route's
// emitted declaration names. Import nothing from here yourself.
// `route.ts` imports `LaunchSpec` through this file so TypeScript loads the entry whenever it
// loads `defineRoute`.
export type { ContextStep, LaunchSpec, LaunchStep, RemoteStep, UseStep } from "./route-types.js";
// `RemoteStep`'s callback returns a namespace map of `ProcedureDefinition`, which an exported
// helper typed from a route's `.remote` parameter can infer.
export type { EffectMiddlewareDefinition, ProcedureDefinition } from "./server/definitions.js";
export type { OutcomeError } from "./server/outcomes.js";
