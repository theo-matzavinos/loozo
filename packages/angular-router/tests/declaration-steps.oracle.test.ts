/**
 * This oracle owns which behavior steps a route declaration offers, stage by stage, and when a
 * step's value is refused. It owns `_core/src/route.ts#stage`, the engine every stage of every
 * chain comes from, with the step validators it dispatches to.
 *
 * ```ts
 * const base = defineRoute("account", {});
 * const named = base.title("Account");                     // named offers redirect
 * const gated = base.canActivate([allow]).title("Account"); // gated doesn't: a guard came first
 * named.redirect(toWelcome);                               // terminal: no step after it
 * base.title(42);                                          // TypeError; base still offers everything
 * ["Team", "Members"].map(base.title);                     // index and array ignored: two stages
 * ```
 *
 * The law. Available operations: for every chain of step calls, each starting from any stage
 * already made, every stage is a new frozen route whose only enumerable own property is its
 * authored `path`, and it offers exactly the router steps still allowed: each step at most once;
 * none after `redirect`; no `redirect` once a guard step (`canMatch`, `canActivate`,
 * `canActivateChild`, `canDeactivate`), `onInvalidParams` or `errorComponent` was used, whatever
 * came after; `onInvalidParams` only when the route's own path has a placeholder. A call to a step
 * the stage doesn't offer finds no method. A call with an invalid value throws a TypeError and
 * leaves the stage it was called on as it was; a valid one returns a new stage, ignoring any
 * surplus argument, and never changes an earlier stage. No callback runs at declaration.
 * (SPEC §2 "Route declarations" and "Immutability and public route type"; surplus arguments,
 * decision by Theophilos Matzavinos, 2026-12-17.)
 *
 * How the oracle knows: the model keeps, for every stage, the ordered list of steps used to
 * reach it, and predicts the offer from that list and the base's facts alone, with the rules
 * above written as set operations; it predicts validity from the value's kind, which the history
 * names. The driver builds the base, makes each call on the stage the plan names and records,
 * per call, whether the method existed and what came back, then, once after the last call, each
 * stage's enumerable keys, own step names, router-step config keys and freezing, so a later call
 * that changed an earlier stage is seen. Values are tracked tokens: a callback records any call.
 *
 * Invalid entries occur alone, alongside callbacks and beside another invalid value, under
 * string, numeric and symbol keys. Functions include ordinary and bound callbacks, async
 * functions, sync and async generators and class constructors.
 * This only checks the declaration step, never whether Angular can call the supplied value.
 *
 * Limits: which stages retain which values is the snapshot oracle's
 * (`declaration-snapshots.oracle.test.ts`); contributed steps and route copies' ancestry are the
 * extension oracle's. Error messages are illustrative (SPEC "Stability"); only the class is
 * judged. A redirect value's own rules (target, params, search and fragment policies) belong to
 * the redirect checks; here a redirect is a valid parameterless one or a value that isn't a
 * record.
 */
import { differs, oracleProperty, pass, violation, type Observation } from "@tanstack/oracles";
import fc from "fast-check";
import {
  defineDestination,
  defineRoute,
  routeMetadata,
  routeOf,
  stringParam,
} from "../_core/src/index.js";

// The router's steps, from SPEC §2. Guards, `onInvalidParams` and `errorComponent` rule a
// redirect out.
const steps = [
  "canMatch",
  "canActivate",
  "canActivateChild",
  "canDeactivate",
  "resolve",
  "title",
  "providers",
  "data",
  "runGuardsAndResolvers",
  "errorComponent",
  "onInvalidParams",
  "redirect",
] as const;
type Step = (typeof steps)[number];
const blockers: ReadonlySet<Step> = new Set([
  "canMatch",
  "canActivate",
  "canActivateChild",
  "canDeactivate",
  "onInvalidParams",
  "errorComponent",
]);

// The four ways a chain starts: whether the route's own path has a placeholder is what the
// offer reads, so an inherited placeholder and a route copy's own one are told apart.
const bases = {
  plain: { path: "home", local: false },
  local: { path: "$id", local: true },
  inherited: { path: "child", local: false },
  copy: { path: "$id", local: true },
} as const;
type Base = keyof typeof bases;

// Retry with each kind of non-function under each kind of property key.
const resolverKeys = ["a", 17, Symbol("s")];
const ordinaryInvalid = [undefined, null, false, true, 0, 0n, 1n, "", "load", Symbol("value"), {}];
const invalidNumbers = [NaN, Infinity, -1];
const invalidValues = [...ordinaryInvalid, ...invalidNumbers];
const firstEntryVariant = 12;
const entryLayouts = ["alone", "between callbacks", "among symbols", "several invalid"] as const;
const valuesPerMap = resolverKeys.length * invalidValues.length;

const callDraw = fc.record({
  // Which earlier stage the call starts from, counted back from the newest.
  back: fc.nat(6),
  step: fc.constantFrom(...steps),
  // Which of the step's valid or invalid values: see `valueOf`.
  valid: fc.boolean(),
  variant: fc.nat(firstEntryVariant + entryLayouts.length * valuesPerMap - 1),
  surplus: fc.boolean(),
});
const chainDraw = fc.record({
  base: fc.constantFrom(...(Object.keys(bases) as Base[])),
  calls: fc.array(callDraw, { maxLength: 12 }),
});
type ChainHistory = typeof chainDraw extends fc.Arbitrary<infer H> ? H : never;
type Call = ChainHistory["calls"][number];

/** A tracked value: callbacks note a call, and the driver maps a reference back to its index. */
class Tokens {
  readonly values: unknown[] = [];
  readonly invoked: number[] = [];

  callback(): (...args: unknown[]) => unknown {
    const index = this.values.length;
    const value = (): unknown => {
      this.invoked.push(index);

      return undefined;
    };

    this.values.push(value);

    return value;
  }

  object(): object {
    const value = { token: this.values.length };

    this.values.push(value);

    return value;
  }
}

// Module-level destinations: a route copy's base and a parameterless redirect target.
const parentDestination = defineDestination(
  "p/$parent",
  { params: { parent: stringParam } },
  { id: "parent" },
);
const childDestination = defineDestination(
  "$id",
  { parent: parentDestination, params: { id: stringParam } },
  { id: "child" },
);
const welcome = defineDestination("welcome", {}, { id: "welcome" });

function baseRoute(base: Base): object {
  switch (base) {
    case "plain":
      return defineRoute("home", {});
    case "local":
      return defineRoute("$id", { params: { id: stringParam } });
    case "inherited":
      return defineRoute("child", {
        parent: defineRoute("$parent", { params: { parent: stringParam } }),
      });
    case "copy":
      return routeOf(defineRoute, childDestination, routeOf(defineRoute, parentDestination));
  }
}

/**
 * A value of the step's kind: valid ones per SPEC §2 and the step's §8 signature, invalid ones
 * the nearest values of another kind: an iterable that isn't an array (a string, a Set) where an
 * array belongs, a list holding a value of another kind. `variant` picks among them.
 */
function valueOf(step: Step, valid: boolean, variant: number, tokens: Tokens): unknown {
  const pick = (values: readonly (() => unknown)[]): unknown => values[variant % values.length]();
  const callbacks = (): unknown[] => [tokens.callback(), tokens.callback()];

  switch (step) {
    case "canMatch":
    case "canActivate":
    case "canActivateChild":
      return valid
        ? pick([() => [], () => [tokens.callback()], callbacks])
        : pick([
            () => tokens.callback(),
            () => [tokens.callback(), null],
            () => [tokens.object()],
            () => "",
            () => new Set([tokens.callback()]),
          ]);
    case "canDeactivate":
      return valid
        ? pick([() => [tokens.callback()], () => [tokens.object(), "token"], () => []])
        : pick([
            () => tokens.callback(),
            () => [null],
            () => [1],
            () => "",
            () => new Set([tokens.callback()]),
          ]);
    case "resolve":
      if (!valid && variant >= firstEntryVariant) {
        const index = (variant - firstEntryVariant) % valuesPerMap;
        const key = resolverKeys[Math.floor(index / invalidValues.length)];
        const bad = invalidValues[index % invalidValues.length];

        const layout = entryLayouts[Math.floor((variant - firstEntryVariant) / valuesPerMap)];
        switch (layout) {
          case "alone":
            return { [key]: bad };
          case "between callbacks":
            return { first: tokens.callback(), [key]: bad, last: tokens.callback() };
          case "among symbols":
            return {
              [Symbol("first")]: tokens.callback(),
              first: tokens.callback(),
              [key]: bad,
              last: tokens.callback(),
              [Symbol("last")]: tokens.callback(),
            };
          case "several invalid":
            return { [key]: bad, valid: tokens.callback(), [Symbol("number")]: NaN };
        }
      }

      return valid
        ? pick([
            () => ({}),
            () => ({ a: tokens.callback() }),
            () => ({ [Symbol("s")]: tokens.callback() }),
            () => ({ __PROTO__: tokens.callback() }),
            () => {
              const callback = tokens.callback();

              return {
                a: async () => {
                  await Promise.resolve(callback());
                },
              };
            },
            // Declaration sees only the function kind. No activation is attempted here.
            () => ({
              prototype: function* () {
                yield tokens.callback()();
              },
              hasOwnProperty: class {
                readonly value = tokens.callback()();
              },
            }),
            () => ({
              valueOf: tokens.callback().bind(null),
              " __proto__ ": async function* () {
                yield await Promise.resolve(tokens.callback()());
              },
            }),
          ])
        : pick([
            () => [tokens.callback()],
            () => ({ a: 42 }),
            () => null,
            () => ({ a: null }),
            () => ({ a: {} }),
            () => ({ a: "load" }),
            () => ({ [Symbol("s")]: false }),
            () => ({ a: [] }),
            () => ({ a: Symbol("value") }),
            () => ({ [Symbol("t")]: null }),
            () => ({ 17: "load" }),
            () => ({ "": 42 }),
          ]);
    case "title":
      return valid
        ? pick([() => "Account", () => tokens.callback()])
        : pick([() => 42, () => null, () => tokens.object()]);
    case "providers":
      return valid
        ? pick([() => [], () => [tokens.object()]])
        : pick([() => tokens.object(), () => null, () => "", () => new Set([tokens.object()])]);
    case "data":
      return valid
        ? pick([() => ({}), () => ({ a: tokens.object() })])
        : pick([() => [], () => null, () => "data"]);
    case "runGuardsAndResolvers":
      return valid
        ? pick([() => "always", () => "paramsChange", () => tokens.callback()])
        : pick([() => "sometimes", () => null, () => 1]);
    case "errorComponent":
      return valid ? tokens.callback() : pick([() => tokens.object(), () => "Panel"]);
    case "onInvalidParams":
      return valid ? tokens.callback() : pick([() => [tokens.callback()], () => "drop"]);
    case "redirect":
      return valid
        ? pick([
            () => ({ to: welcome, search: { mode: "drop" }, fragment: { mode: "drop" } }),
            () => ({ to: welcome, search: { mode: "preserve" }, fragment: { mode: "preserve" } }),
          ])
        : pick([() => null, () => welcome, () => [welcome]]);
  }
}

type Outcome = "absent" | "stage" | "TypeError" | "other";
interface Expected {
  readonly calls: readonly Outcome[];
  readonly stages: readonly StageView[];
}
interface StageView {
  readonly keys: readonly string[];
  readonly path: string;
  readonly frozen: boolean;
  readonly offered: readonly string[];
  readonly config: readonly string[];
}

// The stage a call starts from: `back` stages before the newest, wrapping. The model and the
// driver both apply it to their own stage lists, so a stage production failed to make shifts
// what later calls see.
function origin(count: number, back: number): number {
  return count - 1 - (back % count);
}

/**
 * The model. A stage is the ordered list of steps used to reach it. What it offers is every step
 * not used yet, minus `redirect` once a blocker is among them, minus `onInvalidParams` without an
 * own placeholder, and nothing once `redirect` is among them.
 */
function offer(used: readonly Step[], local: boolean): Step[] {
  if (used.includes("redirect")) {
    return [];
  }

  const blocked = used.some((step) => blockers.has(step));

  return steps.filter(
    (step) =>
      !used.includes(step) &&
      !(step === "redirect" && blocked) &&
      !(step === "onInvalidParams" && !local),
  );
}

const sorted = (names: Iterable<string>): string[] => [...names].sort();

function model(plan: ChainHistory): Expected {
  const { path, local } = bases[plan.base];
  const stages: Step[][] = [[]];
  const calls: Outcome[] = [];

  for (const call of plan.calls) {
    const used = stages[origin(stages.length, call.back)];

    if (!offer(used, local).includes(call.step)) {
      calls.push("absent");
    } else if (!call.valid) {
      calls.push("TypeError");
    } else {
      calls.push("stage");
      stages.push([...used, call.step]);
    }
  }

  return {
    calls,
    stages: stages.map((used) => ({
      keys: ["path"],
      path,
      frozen: true,
      offered: sorted(offer(used, local)),
      config: sorted(used),
    })),
  };
}

function view(route: object): StageView {
  const config = routeMetadata(route).config;

  return {
    keys: Object.keys(route),
    path: (route as { path: string }).path,
    frozen: Object.isFrozen(route) && Object.isFrozen(config),
    offered: sorted(
      Object.getOwnPropertyNames(route).filter(
        (name) => name !== "path" && typeof (route as Record<string, unknown>)[name] === "function",
      ),
    ),
    config: sorted(Object.keys(config).filter((key) => (steps as readonly string[]).includes(key))),
  };
}

function at(trace: ReadonlyArray<Observation>, checkpoint: string): unknown {
  return trace.find((o) => o.checkpoint === checkpoint)?.value;
}

/**
 * An error production threw where the law owes a result, kept as data so the check judges it
 * instead of the history crashing.
 */
function thrown(error: unknown): { readonly name: string; readonly message: string } {
  return error instanceof Error
    ? { name: error.constructor.name, message: error.message }
    : { name: typeof error, message: String(error) };
}

/** The states the laws depend on, read from the model's own simulation of the plan. */
function reachedStates(plan: ChainHistory): string[] {
  const { local } = bases[plan.base];
  const states = new Set<string>();
  const stages: Step[][] = [[]];

  states.add(`${plan.base} base`);

  for (const call of plan.calls) {
    const from = origin(stages.length, call.back);
    const used = stages[from];
    const offered = offer(used, local).includes(call.step);

    if (!offered) {
      states.add("step not offered");

      continue;
    }

    if (!call.valid) {
      states.add("invalid value");

      continue;
    }

    if (from !== stages.length - 1) {
      states.add("branch from an earlier stage");
    }

    if (call.surplus) {
      states.add("surplus argument");
    }

    const next = [...used, call.step];

    stages.push(next);

    if (call.step === "redirect") {
      states.add(used.length > 0 ? "redirect after other steps" : "redirect");
    }

    // A blocker followed by a step that isn't one: only the whole list keeps redirect out.
    const lastBlocker = next.reduce(
      (found, step, index) => (blockers.has(step) ? index : found),
      -1,
    );

    if (lastBlocker >= 0 && lastBlocker < next.length - 1 && !next.includes("redirect")) {
      states.add("blocker before a later step");
    }

    if (next.includes("title") && next.length > 2) {
      states.add("title among several steps");
    }
  }

  return [...states];
}

const call = (step: Step, back = 0, valid = true, surplus = false): Call => ({
  back,
  step,
  valid,
  variant: 0,
  surplus,
});

/** The driver: builds the base, makes each call on the stage the plan names and records it all. */
function drive(plan: ChainHistory, observe: (checkpoint: string, value: unknown) => void): void {
  const tokens = new Tokens();
  const stages: object[] = [baseRoute(plan.base)];
  const outcomes: Outcome[] = [];
  let fresh = true;

  for (const { back, step, valid, variant, surplus } of plan.calls) {
    const from = stages[origin(stages.length, back)] as Record<string, unknown>;
    const method = from[step];

    if (typeof method !== "function") {
      outcomes.push("absent");

      continue;
    }

    const value = valueOf(step, valid, variant, tokens);
    // `Array.prototype.map` passes an index and the array after the value.
    const args = surplus ? [value, 1, [value]] : [value];

    try {
      // Called detached, as `titles.map(base.title)` calls it.
      const next = (method as (...args: unknown[]) => unknown)(...args);

      fresh &&= typeof next === "object" && next !== null && !stages.includes(next);
      stages.push(next as object);
      outcomes.push("stage");
    } catch (error) {
      outcomes.push(error instanceof TypeError ? "TypeError" : "other");
    }
  }

  observe("calls", outcomes);
  observe("fresh", fresh);
  observe(
    "stages",
    stages.map((stage) => view(stage)),
  );
  observe("invoked", tokens.invoked);
}

oracleProperty({
  id: "declaration offers its remaining steps",
  law: {
    statement:
      "For every chain of step calls, each starting from any stage already made, every stage is a new frozen route whose only enumerable own property is its path and which offers exactly the router steps still allowed: each at most once, none after redirect, no redirect once a guard step, onInvalidParams or errorComponent was used, onInvalidParams only with an own placeholder. A step not offered has no method; an invalid value throws a TypeError and leaves the stage as it was; a valid one returns a new stage, ignoring surplus arguments, and never changes an earlier stage. No callback runs.",
    authority:
      'SPEC §2 "Route declarations" (steps, order, redirect blockers, onInvalidParams) and "Immutability and public route type" (frozen stages, path the only enumerable property, earlier values unchanged); decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-17: a step validates its one argument and ignores surplus ones.',
    limits:
      "Which values a stage retains belongs to the snapshot oracle, contributed steps and copies' ancestry to the extension oracle; a redirect is a parameterless valid one or not a record, its policies belong to the redirect checks; only the error class is judged. Chains hold up to twelve calls on four bases (a plain path, an own placeholder, an inherited one, a route copy with its own), so an offer that changes only after thirteen calls isn't seen.",
  },
  owns: ["_core/src/route.ts#stage"],
  histories: {
    arbitrary: chainDraw,
    runs: 100,
    fixedSeeds: [1],
    states: [
      "plain base",
      "local base",
      "inherited base",
      "copy base",
      "step not offered",
      "invalid value",
      "branch from an earlier stage",
      "surplus argument",
      "redirect",
      "redirect after other steps",
      "blocker before a later step",
      "title among several steps",
    ],
    constructed: [
      {
        name: "every step once on an own placeholder, redirect last",
        enters: ["local base", "redirect after other steps", "title among several steps"],
        build: (h: ChainHistory): ChainHistory => ({
          ...h,
          base: "local",
          calls: [
            call("title"),
            call("data"),
            call("resolve"),
            call("providers"),
            call("runGuardsAndResolvers"),
            call("redirect"),
            call("title"),
          ],
        }),
      },
      {
        name: "each guard, then a later step, then redirect",
        enters: ["plain base", "blocker before a later step", "step not offered"],
        build: (h: ChainHistory): ChainHistory => ({
          ...h,
          base: "plain",
          calls: [
            call("canActivateChild"),
            call("data"),
            call("redirect"),
            call("canDeactivate", 2),
            call("title"),
            call("redirect"),
            call("errorComponent", 4),
            call("resolve"),
            call("redirect"),
          ],
        }),
      },
      {
        name: "onInvalidParams on an inherited placeholder, then again after title",
        enters: ["inherited base", "step not offered"],
        build: (h: ChainHistory): ChainHistory => ({
          ...h,
          base: "inherited",
          calls: [call("onInvalidParams"), call("title"), call("onInvalidParams")],
        }),
      },
      {
        name: "a copy with its own placeholder, onInvalidParams then redirect",
        enters: ["copy base", "blocker before a later step", "step not offered"],
        build: (h: ChainHistory): ChainHistory => ({
          ...h,
          base: "copy",
          calls: [call("onInvalidParams"), call("canMatch"), call("data"), call("redirect")],
        }),
      },
      {
        name: "branches from the first stage, one invalid",
        enters: ["branch from an earlier stage", "invalid value", "redirect"],
        build: (h: ChainHistory): ChainHistory => ({
          ...h,
          calls: [
            call("title"),
            call("data", 0, false),
            call("redirect", 1),
            call("canActivate", 2),
            call("redirect", 3),
            call("data", 0, false),
          ],
        }),
      },
      {
        name: "invalid resolver maps leave resolve available",
        enters: ["invalid value"],
        build: (h: ChainHistory): ChainHistory => ({
          ...h,
          calls: [
            ...[0, 1, 2, 3, 4, 5, 6].map((variant) => ({ ...call("resolve", 0, false), variant })),
            call("resolve"),
          ],
        }),
      },
      {
        name: "invalid resolver entries under string, numeric and symbol keys allow a retry",
        enters: ["invalid value"],
        build: (h: ChainHistory): ChainHistory => ({
          ...h,
          calls: [
            ...[7, 8, 9, 10, 11].map((variant) => ({ ...call("resolve", 0, false), variant })),
            call("resolve"),
          ],
        }),
      },
      ...resolverKeys.map((key, index) => ({
        name: `invalid resolver values under a ${typeof key} key allow a retry`,
        enters: ["invalid value"],
        build: (h: ChainHistory): ChainHistory => ({
          ...h,
          calls: [
            ...ordinaryInvalid.map((_, offset) => ({
              ...call("resolve", 0, false),
              variant: firstEntryVariant + index * invalidValues.length + offset,
            })),
            { ...call("resolve"), variant: [3, 4, 2][index] },
          ],
        }),
      })),
      {
        name: "bad entries among valid callbacks leave resolve available",
        enters: ["invalid value"],
        build: (h: ChainHistory): ChainHistory => ({
          ...h,
          calls: [
            ...resolverKeys.map((_, index) => ({
              ...call("resolve", 0, false),
              variant: firstEntryVariant + valuesPerMap + index * invalidValues.length + index,
            })),
            { ...call("resolve"), variant: 5 },
          ],
        }),
      },
      ...resolverKeys.map((key, index) => ({
        name: `invalid numbers and mixed entries under a ${typeof key} key leave the stage intact`,
        enters: ["invalid value"],
        build: (h: ChainHistory): ChainHistory => ({
          ...h,
          calls: entryLayouts.flatMap((_, layout) =>
            invalidNumbers.map((_, offset) => ({
              ...call("resolve", 0, false),
              variant:
                firstEntryVariant +
                layout * valuesPerMap +
                index * invalidValues.length +
                ordinaryInvalid.length +
                offset,
            })),
          ),
        }),
      })),
      {
        name: "bound and async generator resolvers accept ordinary and padded names",
        enters: ["local base"],
        build: (h: ChainHistory): ChainHistory => ({
          ...h,
          base: "local",
          calls: [{ ...call("resolve"), variant: 6 }],
        }),
      },
      {
        name: "surplus arguments on every step",
        enters: ["surplus argument", "local base"],
        build: (h: ChainHistory): ChainHistory => ({
          ...h,
          base: "local",
          calls: steps.map((step) => call(step, 0, true, true)),
        }),
      },
    ],
  },
  model,
  reached: (plan) => reachedStates(plan),
  driver: (plan, observe) => {
    try {
      drive(plan, observe);
    } catch (error) {
      observe("threw", thrown(error));
    }
  },
  check: (_plan, trace, expected) =>
    differs("threw", "available operations", at(trace, "threw"), undefined, "production threw") ??
    differs("calls", "available operations", at(trace, "calls"), expected.calls) ??
    (at(trace, "fresh") === true
      ? undefined
      : violation(
          "fresh",
          "a call returned an earlier stage or no route",
          "available operations",
        )) ??
    differs("stages", "available operations", at(trace, "stages"), expected.stages) ??
    differs("invoked", "available operations", at(trace, "invoked"), []) ??
    pass,
  calibrations: [
    {
      name: "redirect offered after a guard and a later step",
      law: "available operations",
      history: { constructed: "each guard, then a later step, then redirect" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "stages"
            ? {
                ...o,
                value: (o.value as StageView[]).map((stage, index) =>
                  index === 2
                    ? { ...stage, offered: sorted([...stage.offered, "redirect"]) }
                    : stage,
                ),
              }
            : o,
        ),
    },
    {
      name: "an earlier stage changed by a later call",
      law: "available operations",
      history: { constructed: "branches from the first stage, one invalid" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "stages"
            ? {
                ...o,
                value: (o.value as StageView[]).map((stage, index) =>
                  index === 0 ? { ...stage, config: ["title"] } : stage,
                ),
              }
            : o,
        ),
    },
    {
      name: "an invalid title accepted",
      law: "available operations",
      history: { constructed: "branches from the first stage, one invalid" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "calls"
            ? { ...o, value: (o.value as Outcome[]).map((c, i) => (i === 1 ? "stage" : c)) }
            : o,
        ),
    },
    {
      name: "a title callback run at declaration",
      law: "available operations",
      history: { constructed: "surplus arguments on every step" },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === "invoked" ? { ...o, value: [0] } : o)),
    },
    {
      name: "a stage handed back twice",
      law: "available operations",
      history: { constructed: "surplus arguments on every step" },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === "fresh" ? { ...o, value: false } : o)),
    },
  ],
});
