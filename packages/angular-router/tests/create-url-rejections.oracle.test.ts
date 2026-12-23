/**
 * This oracle owns how `createUrl(target, values)` fails: each misuse's error class, when it is
 * found relative to the application's stringifiers, and the value a failing stringifier threw.
 * It owns `_core/src/url.ts#createUrl`; the grammar, plan, misuses and driver are in
 * `create-url-oracle.ts`.
 *
 * ```ts
 * createUrl(product, { params: { productId: "x" }, fragment: 7 }) // → TypeError, before any stringify runs
 * createUrl(product, { params: { productId: 42 } }) // → throws the very value it threw, when productId's stringify throws
 * createUrl(product, { params: { productId: "\uD800" } }) // → URIError
 * ```
 *
 * An application whose stringifier throws `failure` has to catch `failure` itself, not an `Error`
 * with its name and message.
 *
 * The law. Rejections: every misuse SPEC §5 lists throws exactly the built-in TypeError, by its
 * prototype, not a subclass, and ill-formed Unicode in a param, catchall element, search key or
 * value, or fragment exactly a URIError; every target, record, key, fragment and array-shape
 * check comes before any application stringifier runs, path or search; and a stringifier's own
 * throw reaches the caller as the very value it threw, an Error, a subclass or not, from any
 * path or search position.
 *
 * How the oracle knows: the driver records the error's brand and prototype, whether it is the
 * stringifier's own throw by `Object.is`, and how many application stringifiers ran. Constructed
 * histories add each misuse, a stringifier that throws if it runs before each array-shape and
 * record check, each thrown kind at each codec position, each wrong fragment kind, non-string
 * output and ill-formed Unicode at each position. A route with no required fields gets each
 * malformed options value, an explicit undefined and no second argument. A route declaring
 * search gets each malformed search value with valid params. Treating the bad record as {}
 * would write a URL. A callable used as params supplies every required path value. A route
 * without search, params or fragment names gets that option as an own `undefined`, which still
 * names a forbidden option: reading it as omitted, as a declared optional search record or
 * fragment is, would write a URL.
 *
 * Limits: which error a call with two misuses throws. The message, beyond the facts
 * `create-url-diagnostics` judges. Call counts for output checks, ill-formed Unicode and the
 * empty group: these errors occur while writing, when some stringifiers may already have run.
 * An own `fragment: undefined` or `search: undefined` where the primary destination declares that
 * field is no misuse: it reads as omitted, which `create-url-read-back` and `create-url-spelling`
 * judge.
 */
import { differs, oracleProperty, pass, violation, type Observation } from "@tanstack/oracles";
import type { caught } from "./create-url-oracle.js";
import {
  applicationSites,
  at,
  checkedBeforeStringify,
  driver,
  fragmentKinds,
  illFormedSites,
  malformedRecords,
  type Misuse,
  misuseDraw,
  type MisuseHistory,
  type MisusePlan,
  misuses,
  omittedOptions,
  plainDecl,
  resolveMisuse,
  scriptedValue,
  throwables,
  throwKinds,
} from "./create-url-oracle.js";

// The array-shape checks and the record check whose constructed history adds a codec that throws
// if it runs, so a stringifier called before the check shows as its thrown value.
const throwingBefore: ReadonlySet<Misuse> = new Set<Misuse>([
  "non-array catchall",
  "non-array array key",
  "missing record",
]);

/** What the caller catches: its class, or the codec's own value; and the calls made before it. */
interface Rejection {
  error?: string;
  identical?: true;
  calls?: 0;
}

function expectedRejection(misuse: Misuse): Rejection {
  if (misuse === "application stringify failure") {
    // "Application stringifier failures propagate unchanged": the value itself, Error or not.
    return { identical: true };
  }

  const error = misuse === "ill-formed Unicode" ? "URIError" : "TypeError";

  if (checkedBeforeStringify.has(misuse)) {
    return { error, calls: 0 };
  }

  return { error };
}

/** The trace's rejection, with only the facts the model speaks about. */
function observedRejection(
  trace: ReadonlyArray<Observation>,
  expected: Rejection,
): Rejection | string {
  const created = at(trace, "createUrl") as ReturnType<typeof caught> | { url: string } | undefined;

  if (!created) {
    return `the declaration threw: ${JSON.stringify(at(trace, "declare"))}`;
  }

  if ("url" in created) {
    return `createUrl returned ${created.url}`;
  }

  const observed: Record<string, unknown> = {};

  if (expected.error !== undefined) {
    observed.error = created.error;
  }

  if (expected.identical !== undefined) {
    observed.identical = created.identical;
  }

  if (expected.calls !== undefined) {
    observed.calls = at(trace, "calls");
  }

  return observed as Rejection;
}

const missingOptions = ["explicit undefined options", "omitted options"] as const;

// An own undefined for an option the destination doesn't declare, each misuse's odd variant.
const forbiddenUndefined = [
  "undefined fragment without declarations",
  "undefined search without declarations",
  "undefined params without declarations",
] as const;
const forbiddenUndefinedMisuses: readonly Misuse[] = [
  "undeclared fragment",
  "search without declarations",
  "params without declarations",
];
const recordCases = malformedRecords.flatMap(([label, value], variant) => [
  { name: `${label} as options without path params`, value, variant, pick: 0 },
  { name: `${label} as search`, value, variant, pick: 2 },
]);

function rejectionStates(plan: MisusePlan): string[] {
  const states: string[] = [plan.misuse, ...plan.at];

  const { params, search } = plan.values;

  if (
    plan.values.fragment === "" &&
    plan.child.fragments.length > 0 &&
    !plan.child.fragments.includes("")
  ) {
    states.push("undeclared empty fragment");
  }

  if (plan.misuse === "missing record" && plan.passed && params === undefined) {
    if (plan.passed.value === undefined) {
      states.push(missingOptions[0]);
    } else if (plan.passed.value === omittedOptions) {
      states.push(missingOptions[1]);
    }
  }

  if (plan.misuse === "malformed record") {
    for (const { name, value, pick } of recordCases) {
      if (
        pick === 0
          ? params === undefined && Object.is(plan.passed?.value, value)
          : Object.is(search, value)
      ) {
        states.push(name);
      }
    }

    if (typeof params === "function") {
      const required = Object.keys({ ...plan.parent?.params, ...plan.child.params });

      if (required.length > 0 && required.every((key) => Object.hasOwn(params, key))) {
        states.push("callable params with every path value");
      }
    }
  }

  const scripted = plan.script?.[scriptedValue];

  if (
    plan.misuse === "application stringify failure" &&
    scripted !== undefined &&
    "throws" in scripted &&
    !(throwables[scripted.throws]() instanceof Error)
  ) {
    states.push("non-Error throw");
  }

  const values = plan.values as Record<string, unknown>;
  const key = plan.misuse === "search in an outlet" ? "search" : "fragment";
  const isOutletMisuse =
    plan.misuse === "search in an outlet" || plan.misuse === "fragment in an outlet";

  if (isOutletMisuse && Object.hasOwn(values, key) && values[key] === undefined) {
    states.push("named outlet with undefined");
  }

  return states;
}

const variantStates = [
  ...fragmentKinds.map((kind) => `wrong fragment: ${kind}`),
  ...throwKinds.map((kind) => `throws ${kind}`),
  ...applicationSites.map((site) => `failure in ${site}`),
  ...applicationSites.map((site) => `non-string in ${site}`),
  ...illFormedSites.map((site) => `ill-formed ${site}`),
  "throwing codec before the check",
  "counted search beside the params record",
  ...missingOptions,
  ...recordCases.map(({ name }) => name),
  "callable params with every path value",
  ...forbiddenUndefined,
  "undeclared empty fragment",
];

oracleProperty({
  id: "createUrl rejections",
  law: {
    statement:
      "For every call that breaks one of createUrl's documented rules (a nongenuine target: a spread copy, null or a string; a missing, malformed or inherited options, params or search record, or one with a non-enumerable or symbol key; a params option for a route with no params, a missing or unknown param key, an unknown search key or a search option for a route with no search declarations, either one an own undefined included, a non-array for a catchall or arrayParam key, empty, . or .. path text in a param or catchall element, nonstring codec output, an undeclared or nonstring fragment, an own undefined fragment where the declaration names none, search or fragment on a named-outlet destination, an empty outlet group, an unknown option), createUrl throws a TypeError, and for ill-formed Unicode it has to write, in a param, a catchall element, a search key or value or the fragment, a URIError: exactly that built-in class, by its prototype, not a subclass or an error renamed to match; the target, record, key, fragment and array-shape checks throw before any application stringifier runs, path or search; and an application codec's stringify failure, at any path or search position, reaches the caller as the very value it threw, an Error or not.",
    authority:
      'SPEC §5 "Input typing and runtime boundary" and "Serialization"; SPEC "Stability" (failure timing and the specified error classes are public); createUrl JSDoc @throws (_core/src/url.ts): "Application stringifier failures propagate unchanged."; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: an explicitly undefined search object or fragment counts as omitted only where that slot is declared and optional; forbidden fields still throw.',
    limits:
      "One misuse per history, on an otherwise legal plan; which error a call with two misuses throws is open. Output checks (nonstring output, empty or dot path text), ill-formed Unicode and an empty outlet group are found while writing, when some stringifiers may already have run, so their call counts aren't judged. The error's message, beyond what the diagnostic facts law judges. An own fragment: undefined or search: undefined where the primary destination declares that field is no misuse: the read back and spelling laws judge it as omitted.",
  },
  owns: ["_core/src/url.ts#createUrl"],
  histories: {
    arbitrary: misuseDraw,
    runs: 100,
    fixedSeeds: [1],
    states: [...misuses, "non-Error throw", "named outlet with undefined", ...variantStates],
    constructed: [
      // A codec that throws if it runs sits before each array-shape check and the record check.
      ...misuses.map((misuse) =>
        throwingBefore.has(misuse)
          ? {
              name: misuse,
              enters: [misuse, "throwing codec before the check"],
              build: (h: MisuseHistory): MisuseHistory => ({ ...h, misuse, site: 1 }),
            }
          : {
              name: misuse,
              enters: [misuse],
              build: (h: MisuseHistory): MisuseHistory => ({ ...h, misuse }),
            },
      ),
      // Each thrown kind, at each site in turn: kind i fails at site i mod 4.
      ...throwKinds.map((kind, variant) => ({
        name:
          variant === 3
            ? "a codec that throws a symbol"
            : variant === 6
              ? "a codec that throws undefined"
              : `an application failure throwing ${kind}`,
        enters: [
          "application stringify failure",
          `throws ${kind}`,
          `failure in ${applicationSites[variant % applicationSites.length]}`,
          // Every kind from the plain object on is not an Error.
          ...(variant >= 2 ? ["non-Error throw"] : []),
        ],
        build: (h: MisuseHistory): MisuseHistory => ({
          ...h,
          misuse: "application stringify failure",
          variant,
          site: variant % applicationSites.length,
        }),
      })),
      {
        name: "an own fragment: undefined in an outlet",
        enters: ["fragment in an outlet", "named outlet with undefined"],
        build: (h: MisuseHistory): MisuseHistory => ({
          ...h,
          misuse: "fragment in an outlet",
          // `outletFragments[2]`: `variant + 8 * pick` picks the form.
          variant: 2,
          pick: 0,
        }),
      },
      {
        name: "an own search: undefined in an outlet",
        enters: ["search in an outlet", "named outlet with undefined"],
        build: (h: MisuseHistory): MisuseHistory => ({
          ...h,
          misuse: "search in an outlet",
          variant: 1,
        }),
      },
      {
        name: "an empty fragment where only top is declared",
        enters: ["undeclared fragment", "undeclared empty fragment"],
        build: (h: MisuseHistory): MisuseHistory => ({
          ...h,
          misuse: "undeclared fragment",
          variant: 2,
          site: 1,
        }),
      },
      // Each wrong fragment and each thrown kind, so none depends on a draw.
      ...fragmentKinds.map((kind, variant) => ({
        name: `a fragment of kind ${kind}`,
        enters: ["wrong fragment type", `wrong fragment: ${kind}`],
        build: (h: MisuseHistory): MisuseHistory => ({
          ...h,
          misuse: "wrong fragment type",
          variant,
        }),
      })),
      // Each site of an application codec's non-string output.
      ...applicationSites.map((site, index) => ({
        name: `non-string output in a ${site}`,
        enters: ["nonstring codec output", `non-string in ${site}`],
        build: (h: MisuseHistory): MisuseHistory => ({
          ...h,
          misuse: "nonstring codec output",
          site: index,
        }),
      })),
      ...illFormedSites.map((site, variant) => ({
        name: `ill-formed Unicode in a ${site}`,
        enters: ["ill-formed Unicode", `ill-formed ${site}`],
        build: (h: MisuseHistory): MisuseHistory => ({
          ...h,
          misuse: "ill-formed Unicode",
          variant,
        }),
      })),
      ...missingOptions.map((name, variant) => ({
        name,
        enters: ["missing record", name],
        build: (h: MisuseHistory): MisuseHistory => ({
          ...h,
          misuse: "missing record",
          site: 2,
          pick: 0,
          variant,
        }),
      })),
      ...recordCases.map(({ name, pick, variant }) => ({
        name,
        enters: ["malformed record", name],
        build: (h: MisuseHistory): MisuseHistory => ({
          ...h,
          // For a bad search record, isolate one declared key beside one counted
          // param. The arbitrary histories also exercise full parent and child chains.
          base: pick === 2 ? { ...h.base, parent: null, child: plainDecl } : h.base,
          misuse: "malformed record",
          site: 2,
          pick,
          variant,
        }),
      })),
      ...forbiddenUndefined.map((name, index) => ({
        name: `an own ${name}`,
        enters: [forbiddenUndefinedMisuses[index], name],
        build: (h: MisuseHistory): MisuseHistory => ({
          ...h,
          misuse: forbiddenUndefinedMisuses[index],
          variant: 1,
        }),
      })),
      {
        name: "callable params with every path value",
        enters: ["malformed record", "callable params with every path value"],
        build: (h: MisuseHistory): MisuseHistory => ({
          ...h,
          misuse: "malformed record",
          site: 2,
          pick: 1,
          variant: 8,
        }),
      },
      {
        name: "a malformed params record beside a counted search value",
        enters: ["malformed record", "counted search beside the params record"],
        build: (h: MisuseHistory): MisuseHistory => ({ ...h, misuse: "malformed record", pick: 1 }),
      },
      {
        name: "a missing params record beside a throwing search codec",
        enters: [
          "missing record",
          "counted search beside the params record",
          "throwing codec before the check",
        ],
        build: (h: MisuseHistory): MisuseHistory => ({
          ...h,
          misuse: "missing record",
          pick: 1,
          site: 3,
        }),
      },
    ],
  },
  // A rejection costs no more than today's checks: a primitive target skips the registry lookups.
  work: { ratio: 1 },
  resolve: resolveMisuse,
  model: (plan) => expectedRejection(plan.misuse),
  reached: (plan) => rejectionStates(plan),
  driver,
  check: (_plan, trace, expected) => {
    const observed = observedRejection(trace, expected);

    if (typeof observed === "string") {
      return violation("createUrl", observed, "rejections");
    }

    return differs("createUrl", "rejections", observed, expected) ?? pass;
  },
  calibrations: [
    {
      name: "a missing param that returns a URL",
      law: "rejections",
      history: { constructed: "missing param" },
      corrupt: (trace) =>
        trace.map((o) => (o.checkpoint === "createUrl" ? { ...o, value: { url: "/" } } : o)),
    },
    {
      name: "an Error renamed TypeError",
      law: "rejections",
      history: { constructed: "empty path text" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "createUrl"
            ? { ...o, value: { ...(o.value as object), error: "Error" } }
            : o,
        ),
    },
    {
      name: "a TypeError subclass",
      law: "rejections",
      history: { constructed: "a fragment of kind null" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "createUrl"
            ? { ...o, value: { ...(o.value as object), error: "an Error subclass" } }
            : o,
        ),
    },
    {
      name: "a copy of the codec's error",
      law: "rejections",
      history: { constructed: "application stringify failure" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "createUrl"
            ? { ...o, value: { ...(o.value as object), identical: false } }
            : o,
        ),
    },
    {
      name: "a search failure replaced by a TypeError",
      law: "rejections",
      history: { constructed: "an application failure throwing a string" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "createUrl"
            ? {
                ...o,
                value: { error: "TypeError", message: "Invalid search value", identical: false },
              }
            : o,
        ),
    },
    {
      name: "a non-string search output written",
      law: "rejections",
      history: { constructed: "non-string output in a search value" },
      corrupt: (trace) =>
        trace.map((o) => (o.checkpoint === "createUrl" ? { ...o, value: { url: "/?q=42" } } : o)),
    },
    {
      name: "a stringifier run before the array check",
      law: "rejections",
      history: { constructed: "non-array array key" },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === "calls" ? { ...o, value: 1 } : o)),
    },
    {
      name: "a search stringifier run before the params record's check",
      law: "rejections",
      history: { constructed: "a malformed params record beside a counted search value" },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === "calls" ? { ...o, value: 1 } : o)),
    },
  ],
});
