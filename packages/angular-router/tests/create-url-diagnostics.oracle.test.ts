/**
 * This oracle owns the facts in the errors a developer acts on for a named outlet: an empty
 * outlet group, and a search or fragment on a destination whose outlet takes params only. It owns
 * `_core/src/url.ts#createUrl`; the grammar, plan, misuses and driver are in
 * `create-url-oracle.ts`.
 *
 * ```ts
 * createUrl(chat, { params: { id: 7 }, fragment: "top" }) // → TypeError naming outlet chat, which takes params only
 * createUrl(detail, { params: { rest: [] } }) // → TypeError naming outlet detail and the destination, whose group needs a segment
 * ```
 *
 * The law. Diagnostic facts: an empty outlet group's error names its outlet and its whole target
 * (the generated id, or an authored route's local path) and says the group needs a segment, and
 * a search or fragment on a named-outlet destination names the outlet and its params-only rule.
 * The wording is free within the phrase forms the check recognizes, and a message that states a
 * listed opposite fails.
 *
 * How the oracle knows: the check finds the target whole, not inside a longer path, then the
 * outlet as a whole name outside the target, then the reason in what's left. A reason holds when
 * one of its affirmative forms is there and none of its opposite forms. A path requirement
 * needs its noun ("needs at least one path segment"). A denial ("doesn't need a segment"),
 * an already sufficient group or a demand for an empty one contradicts the reason.
 * For params, an explicit restriction and a refusal of other fields say the same thing.
 * A nearby negation ("does not take only its params") reverses the restriction. It can span
 * alternatives joined by "or", but stops at "and" or "but" before a separate restriction.
 *
 * Limits: facts, not sentences. A new way to state a reason, or an opposite outside the forms,
 * may need a form added to the vocabulary; a form that reads a correct sentence as an opposite
 * needs its context narrowed. Search-key errors are `search-keys.oracle.test.ts`'s. Other errors'
 * messages are illustrative.
 */
import fc from "fast-check";
import { differs, oracleProperty, pass, violation, type Observation } from "@tanstack/oracles";

import type { caught } from "./create-url-oracle.js";
import {
  at,
  type Decl,
  driver,
  historyDraw,
  type MisusePlan,
  outletFragments,
  outletSearches,
  plainDecl,
  resolveMisuse,
} from "./create-url-oracle.js";

const factMisuses = ["empty outlet group", "search in an outlet", "fragment in an outlet"] as const;

const factDraw = fc.record({
  base: historyDraw,
  misuse: fc.constantFrom(...factMisuses),
  pick: fc.nat(2),
  variant: fc.nat(7),
  site: fc.nat(3),
});

type FactHistory = typeof factDraw extends fc.Arbitrary<infer H> ? H : never;

interface Facts {
  readonly outlet: string;
  /** The target the error names: an authored route's local path, otherwise the generated id. */
  readonly target: string | null;
  readonly reason: "empty group" | "params only";
}

function expectedFacts(plan: MisusePlan): Facts {
  if (plan.misuse !== "empty outlet group") {
    return { outlet: plan.child.outlet!, target: null, reason: "params only" };
  }

  return {
    outlet: plan.child.outlet!,
    target: plan.target === "route" ? plan.child.path : plan.id,
    reason: "empty group",
  };
}

// Bind both a request and its denial to the same noun. A message may require a
// segment and correctly deny any need for a fragment.
const pathNoun = String.raw`(?:(?:path )?segments?\b|path(?=$|[.,:;!?]| (?:and|but|for|in) ))`;
const pathQuantity = String.raw`(?:an?|(?:at least )?(?:one|1)(?: or more)?) (?:non[- ]?empty )?${pathNoun}`;

// Both requests and permissions can name the same forbidden result.
const emptyGroup = String.raw`(?<!\bnon[- ])\bempty (?:outlet )?group\b`;
const emptyResult = String.raw`(?:(?:an? )?${emptyGroup}|(?:no|zero) ${pathNoun})`;

// Use each restriction for both readings. A negation can govern it through a
// verb and its object, as in "doesn't restrict the caller to only its params".
const paramsOnly = [
  /\bparams?[- ](?:only|alone)\b/i,
  /\b(?:only|just|nothing but) (?:its |the |their )?(?:path )?params\b/i,
  /\bparams (?:and (?:nothing else|no other option)|but neither search nor (?:a )?fragment)\b/i,
  /\blimited to (?:its |the |their )?(?:path )?params\b/i,
];
const negation = String.raw`(?:\bnot|n't|\bcannot|\bnever|\bno longer|\bmore than|\bother than|\bbesides|\brather than)\s+(?:(?!(?:and|but)\b)\w+\s+){0,4}?`;

// Both orders of a list can grant another field alongside params.
const join = String.raw`(?:, |,? (?:and|or|with|plus|as well as|besides) )`;
const extraField = String.raw`(?:search|fragments?)\b`;

/**
 * A test-local reading of each reason, as phrase forms that carry the words deciding what they
 * say. A message states the reason when one of its forms is there and none of its opposites. The
 * vocabulary is small on purpose; a new way to state a reason may need a form here, and that is
 * the upkeep the decision accepted.
 */
const reasons: Record<Facts["reason"], { states: RegExp[]; opposites: RegExp[] }> = {
  "empty group": {
    states: [
      // A quantity alone could require something unrelated, such as a fragment.
      new RegExp(
        String.raw`\b(?:needs?|requires?|(?:must|should|has to) (?:have|contain)|is missing|lacks|has fewer than) ${pathQuantity}`,
        "i",
      ),
      /\b(?:must not|mustn't|cannot|can't|can not|may not) (?:be|stay|remain) empty\b/i,
      // The state that breaks the rule.
      /\b(?:is|are) empty\b/i,
      new RegExp(String.raw`\b(?:no|zero|too few) ${pathNoun}`, "i"),
      new RegExp(emptyGroup, "i"),
      /\b(?:doesn't|does not|don't|do not) have (?:enough|any|a|at least (?:one|1)|one or more) (?:path )?segments?\b/i,
    ],
    opposites: [
      // A sufficient or non-empty group.
      /(?<!\b(?:doesn't|does not|don't|do not|must|should|to) )\b(?:has|have) (?:enough|at least (?:one|1)|one or more|too many|more than)\b/i,
      /\b(?:isn't|aren't|is not|are not|is never|are never|is no longer|are no longer) (?:an? )?empty\b(?! is required\b)/i,
      /\b(?:has|contains|is|are) (?:an? )?non[- ]?empty\b/i,
      // Denying the requirement, or requiring the opposite.
      new RegExp(
        String.raw`(?:\bnot|n't|\bnever|\bno longer|\bhardly|\bseldom) (?:needs?|requires?) (?:${pathQuantity}|(?:any )?${pathNoun})`,
        "i",
      ),
      new RegExp(
        String.raw`\b(?:needs?|requires?|expects?|(?:must|should|needs? to|has to|have to) (?:have|contain)) ${emptyResult}`,
        "i",
      ),
      // Refusing an empty group states the rule. Granting it, in either voice, reverses it.
      new RegExp(
        String.raw`(?<!(?:\bnot|n't|\bnever|\bcannot|\bno longer|\bno (?:named )?outlet) )\b(?:allows?|accepts?|(?:can|may) (?:have|contain)) ${emptyResult}`,
        "i",
      ),
      new RegExp(
        String.raw`\b${emptyResult} (?:is|are) (?:required|needed|allowed|accepted)\b`,
        "i",
      ),
      /\bempty,? (?:which )?is allowed\b/i,
      /\b(?:must|should|needs? to|has to|have to) (?:be|stay|remain) empty\b/i,
      /\btoo many\b/i,
    ],
  },
  "params only": {
    states: paramsOnly,
    opposites: [
      /\bsearch params?[- ](?:only|alone)\b/i,
      new RegExp(
        String.raw`(?<!\bnot )\bparams(?:[- ](?:only|alone))?${join}(?:(?:a|the|its|their) )?${extraField}`,
        "i",
      ),
      new RegExp(
        String.raw`\b${extraField}${join}(?:its |the |their )?(?:path )?params?[- ](?:only|alone)\b`,
        "i",
      ),
      new RegExp(String.raw`\b${extraField} (?:is|are) allowed\b`, "i"),
      /\b(?:rejects?|seldom (?:takes?|accepts?)) (?:only )?(?:its |the |their )?(?:path )?params\b/i,
      ...paramsOnly.map((form) => new RegExp(negation + form.source, form.flags)),
      /\b(?:more than|other than|besides) (?:its |the |their )?(?:path )?params\b/i,
      /(?:\bnot|n't|\bnever) (?:takes?|accepts?) (?:its |the |their )?(?:path )?params\b/i,
    ],
  },
};

// Characters a file path or a route path holds: next to a target, they make it another target.
const pathCharacter = /[\w$./~@%[\]-]/;

/**
 * Whether `message` names `target` whole: not as part of a longer path, before or after it. A
 * sentence's closing period after it is punctuation, not a longer path.
 */
function namesTarget(message: string, target: string): boolean {
  for (
    let index = message.indexOf(target);
    index !== -1;
    index = message.indexOf(target, index + 1)
  ) {
    const before = message[index - 1] ?? "";
    const after = message.slice(index + target.length);
    const startsWhole = before === "" || !pathCharacter.test(before);
    const endsWhole = after === "" || !pathCharacter.test(after[0]) || /^\.(?:\s|$)/.test(after);

    if (startsWhole && endsWhole) {
      return true;
    }
  }

  return false;
}

/** Which facts the message carries, each in its own role. */
function factsFound(message: string, facts: Facts): Record<string, boolean> {
  const found: Record<string, boolean> = {};
  let rest = message;

  if (facts.target !== null) {
    found.target = namesTarget(rest, facts.target);
    rest = rest.split(facts.target).join(" ");
  }

  const name = facts.outlet.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&");

  // One occurrence can identify the outlet or state the reason, never both.
  // Either may come first, as in "params only for outlet params".
  const outlet = new RegExp(`(?<![A-Za-z0-9_-])${name}(?![A-Za-z0-9_-])`, "g");
  const matches = [...rest.matchAll(outlet)];
  // Prefer an explicitly named outlet. Otherwise masking a different "params"
  // could hide a contradiction such as "accepts more than params".
  const labelled = matches.find(({ index }) => /\boutlet\s+["']?$/i.test(rest.slice(0, index)));

  function hasSeparateReason({ index }: RegExpExecArray): boolean {
    const otherWords = rest.slice(0, index) + " " + rest.slice(index + facts.outlet.length);

    return statesReason(otherWords, facts.reason);
  }

  found.outlet = matches.length > 0;
  found.reason = labelled ? hasSeparateReason(labelled) : matches.some(hasSeparateReason);

  return found;
}

function statesReason(rest: string, kind: Facts["reason"]): boolean {
  // Denying permission for other fields restates the params-only rule. Read that
  // clause as a whole before checking for permission to take something else.
  if (kind === "params only") {
    rest = rest
      .replace(
        /\b(?:search|fragment)(?: and (?:search|fragment))? (?:is|are) (?:refused|forbidden|not allowed)\b/gi,
        " ",
      )
      .replace(/\bonly (takes|accepts)\b/gi, "$1 only")
      .replace(/\b(?:no more than|nothing other than)\b/gi, "only")
      .replace(
        /\b(?:(?:does not|doesn't|cannot|can't|never) (?:take|accept)|(?:takes|accepts) no) (?:options |fields |anything )?(?:other than|besides)\b/gi,
        "accepts only",
      );
  }

  const reason = reasons[kind];

  return (
    reason.states.some((form) => form.test(rest)) &&
    !reason.opposites.some((form) => form.test(rest))
  );
}

function factStates(plan: MisusePlan): string[] {
  const states: string[] = [plan.misuse, `${plan.target} target`];

  if (plan.form !== undefined) {
    states.push(plan.form);
  }

  if (plan.misuse === "empty outlet group" && plan.child.outlet === "needs") {
    states.push("outlet named needs in an empty group");
  }

  if (plan.misuse !== "empty outlet group" && plan.child.outlet === "params") {
    states.push("outlet named params with a forbidden field");
  }

  if (plan.id.split("/").includes(plan.child.outlet!)) {
    states.push("id names the outlet");
  }

  if ((plan.parent?.segments.length ?? 0) === 0) {
    states.push("root branch");
  } else {
    states.push("branch below an anchor");
  }

  return states;
}

const outletForms = [
  ...outletFragments.map(([form]) => `fragment as ${form}`),
  ...outletSearches.map(([form]) => `search as ${form}`),
];

const anchorDecl: Decl = { ...plainDecl, segments: [{ kind: "static", text: "shop", name: 0 }] };

oracleProperty({
  id: "createUrl diagnostic facts",
  law: {
    statement:
      "For every named-outlet destination, route or route copy whose call createUrl rejects because its outlet group would hold no segment, the error names the outlet and the whole target, the generated id for a destination or a route copy and the local path for an authored route, and says the group is empty or needs a segment; and for every search or fragment option on one, whatever its value, text, undefined or a wrong kind, the error names the outlet and says it takes params only. The wording is free within the phrase forms the check recognizes, and a message that states one of the listed opposite forms fails.",
    authority:
      "Decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: the oracles check which outlet and target produced an empty group and which outlet takes params only; wording may change, and the public error types stay as they are.",
    limits:
      "The whole target, the outlet outside the target, then a reason in the remaining text. The outlet and reason must use separate occurrences even if they share a word. An empty group needs a path or segment, prohibits emptiness or reports a shortage. Denying a need for a different field is allowed. Denials, sufficient groups and demands for an empty group contradict it. A params restriction can also refuse other options. Granting search or a fragment, denying params or negating the restriction within four words of the same clause contradicts it. The phrase lists bound both readings. A new expression or opposite may need a form added or narrowed. Search-key errors belong to search-keys.oracle.test.ts. Other messages are illustrative.",
  },
  owns: ["_core/src/url.ts#createUrl"],
  histories: {
    arbitrary: factDraw,
    runs: 50,
    fixedSeeds: [1],
    states: [
      ...factMisuses,
      "destination target",
      "route target",
      "copy target",
      "id names the outlet",
      "outlet named needs in an empty group",
      "outlet named params with a forbidden field",
      "root branch",
      "branch below an anchor",
      ...outletForms,
    ],
    constructed: [
      // Every other form; the text form is "a fragment alone in an outlet at the root" below.
      ...outletFragments.slice(1).map(([form], at) => ({
        name: `a fragment as ${form} in an outlet`,
        enters: ["fragment in an outlet", `fragment as ${form}`],
        build: (h: FactHistory): FactHistory => ({
          ...h,
          misuse: "fragment in an outlet",
          variant: (at + 1) % 8,
          pick: Math.floor((at + 1) / 8),
        }),
      })),
      ...outletSearches.map(([form], index) => ({
        name: `a search as ${form} in an outlet`,
        enters: ["search in an outlet", `search as ${form}`],
        build: (h: FactHistory): FactHistory => ({
          ...h,
          misuse: "search in an outlet",
          variant: index,
        }),
      })),
      {
        name: "an empty group of a destination at the root",
        enters: ["empty outlet group", "destination target", "root branch"],
        build: (h: FactHistory): FactHistory => ({
          ...h,
          misuse: "empty outlet group",
          base: { ...h.base, target: "destination", parent: null },
        }),
      },
      {
        name: "an empty group of an authored route",
        enters: ["empty outlet group", "route target"],
        build: (h: FactHistory): FactHistory => ({
          ...h,
          misuse: "empty outlet group",
          base: { ...h.base, target: "route" },
        }),
      },
      {
        name: "an empty group of a route copy below an anchor",
        enters: ["empty outlet group", "copy target", "branch below an anchor"],
        build: (h: FactHistory): FactHistory => ({
          ...h,
          misuse: "empty outlet group",
          base: { ...h.base, target: "copy", parent: anchorDecl },
        }),
      },
      {
        name: "a fragment in the params outlet",
        enters: ["fragment in an outlet", "outlet named params with a forbidden field"],
        build: (h: FactHistory): FactHistory => ({
          ...h,
          misuse: "fragment in an outlet",
          base: { ...h.base, outletName: "params" },
        }),
      },
      {
        name: "an empty group in the needs outlet",
        enters: ["empty outlet group", "outlet named needs in an empty group"],
        build: (h: FactHistory): FactHistory => ({
          ...h,
          misuse: "empty outlet group",
          base: { ...h.base, outletName: "needs" },
        }),
      },
      {
        name: "an empty group whose id names its outlet",
        enters: ["empty outlet group", "destination target", "id names the outlet"],
        build: (h: FactHistory): FactHistory => ({
          ...h,
          misuse: "empty outlet group",
          base: {
            ...h.base,
            target: "destination",
            outletName: "detail",
            id: "src/routes/detail/route.ts",
          },
        }),
      },
      {
        name: "a search in an outlet below an anchor",
        enters: ["search in an outlet", "branch below an anchor"],
        build: (h: FactHistory): FactHistory => ({
          ...h,
          misuse: "search in an outlet",
          base: { ...h.base, parent: anchorDecl },
        }),
      },
      {
        name: "a fragment alone in an outlet at the root",
        enters: ["fragment in an outlet", "root branch", "fragment as text"],
        build: (h: FactHistory): FactHistory => ({
          ...h,
          misuse: "fragment in an outlet",
          variant: 0,
          pick: 0,
          base: { ...h.base, parent: null },
        }),
      },
    ],
  },
  resolve: resolveMisuse,
  model: (plan) => expectedFacts(plan),
  reached: (plan) => factStates(plan),
  driver,
  check: (_plan, trace, expected) => {
    const created = at(trace, "createUrl") as
      | ReturnType<typeof caught>
      | { url: string }
      | undefined;

    if (!created || "url" in created) {
      return violation(
        "createUrl",
        `createUrl didn't reject: ${JSON.stringify(created ?? at(trace, "declare"))}`,
        "diagnostic facts",
      );
    }

    const owed: Record<string, boolean> = { outlet: true, reason: true };

    if (expected.target !== null) {
      owed.target = true;
    }

    const found = factsFound(created.message, expected);

    return differs("createUrl", "diagnostic facts", found, owed, created.message) ?? pass;
  },
  calibrations: [
    {
      name: "an empty group's error without its id",
      law: "diagnostic facts",
      history: { constructed: "an empty group of a destination at the root" },
      corrupt: (trace, plan) =>
        rewriteMessage(trace, (message) => message.replaceAll(plan.id, "undefined")),
    },
    {
      name: "an authored route's error without its path",
      law: "diagnostic facts",
      history: { constructed: "an empty group of an authored route" },
      corrupt: (trace, plan) =>
        rewriteMessage(trace, (message) => message.replaceAll(plan.child.path, "undefined")),
    },
    {
      name: "the outlet only inside the id",
      law: "diagnostic facts",
      history: { constructed: "an empty group whose id names its outlet" },
      corrupt: (trace, plan) =>
        rewriteMessage(trace, (message) =>
          message
            .split(plan.id)
            .map((part) => part.replaceAll(plan.child.outlet!, ""))
            .join(plan.id),
        ),
    },
    {
      name: "the params outlet named only by the params rule",
      law: "diagnostic facts",
      history: { constructed: "a fragment in the params outlet" },
      corrupt: (trace) =>
        rewriteMessage(trace, () => "A destination in an outlet takes params only"),
    },
    {
      name: "the needs outlet named only by the path requirement",
      law: "diagnostic facts",
      history: { constructed: "an empty group in the needs outlet" },
      corrupt: (trace, plan) =>
        rewriteMessage(trace, () => {
          const target = expectedFacts(plan).target;

          return `A destination in an outlet needs at least one path segment: ${target}`;
        }),
    },
    {
      name: "a generic outlet error",
      law: "diagnostic facts",
      history: { constructed: "a fragment alone in an outlet at the root" },
      corrupt: (trace, plan) => rewriteMessage(trace, () => `Error in outlet ${plan.child.outlet}`),
    },
    {
      name: "another file named by a longer path",
      law: "diagnostic facts",
      history: { constructed: "an empty group of a destination at the root" },
      corrupt: (trace, plan) =>
        rewriteMessage(trace, (message) => message.replaceAll(plan.id, `${plan.id}.generated`)),
    },
    {
      name: "an empty group said to have too many segments",
      law: "diagnostic facts",
      history: { constructed: "an empty group of a route copy below an anchor" },
      corrupt: (trace, plan) =>
        rewriteMessage(
          trace,
          () => `A destination in outlet ${plan.child.outlet} has too many segments: ${plan.id}`,
        ),
    },
    {
      name: "an empty group said to have enough segments",
      law: "diagnostic facts",
      history: { constructed: "an empty group of an authored route" },
      corrupt: (trace, plan) =>
        rewriteMessage(
          trace,
          () =>
            `A destination in outlet ${plan.child.outlet} has enough path segments: ${JSON.stringify(plan.child.path)}`,
        ),
    },
    {
      name: "an outlet said to take more than just params",
      law: "diagnostic facts",
      history: { constructed: "a search in an outlet below an anchor" },
      corrupt: (trace, plan) =>
        rewriteMessage(
          trace,
          () => `A destination in outlet ${plan.child.outlet} takes more than just params`,
        ),
    },
    {
      name: "an outlet said to take search and fragment, never params",
      law: "diagnostic facts",
      history: { constructed: "a fragment alone in an outlet at the root" },
      corrupt: (trace, plan) =>
        rewriteMessage(
          trace,
          () =>
            `A destination in outlet ${plan.child.outlet} takes search and fragment only, never params`,
        ),
    },
    {
      name: "an outlet said not to take params only",
      law: "diagnostic facts",
      history: { constructed: "a search in an outlet below an anchor" },
      corrupt: (trace, plan) =>
        rewriteMessage(
          trace,
          () => `A destination in outlet ${plan.child.outlet} doesn't take params only`,
        ),
    },
    {
      name: "an unrelated requirement for the same outlet and target",
      law: "diagnostic facts",
      history: { constructed: "an empty group of a destination at the root" },
      corrupt: (trace, plan) =>
        rewriteMessage(trace, () => `Outlet ${plan.child.outlet} needs a fragment: ${plan.id}`),
    },
    {
      name: "a path segment said to be unnecessary",
      law: "diagnostic facts",
      history: { constructed: "an empty group of a destination at the root" },
      corrupt: (trace, plan) =>
        rewriteMessage(
          trace,
          () => `Outlet ${plan.child.outlet} does not need a path segment: ${plan.id}`,
        ),
    },
    {
      name: "a segment requested for a group said to be non-empty",
      law: "diagnostic facts",
      history: { constructed: "an empty group of a destination at the root" },
      corrupt: (trace, plan) =>
        rewriteMessage(
          trace,
          () =>
            `Outlet ${plan.child.outlet} has a non-empty outlet group but needs a path segment: ${plan.id}`,
        ),
    },
    {
      name: "an outlet that also accepts a fragment",
      law: "diagnostic facts",
      history: { constructed: "a fragment alone in an outlet at the root" },
      corrupt: (trace, plan) =>
        rewriteMessage(trace, () => `Outlet ${plan.child.outlet} takes only params and a fragment`),
    },
    ...[
      "needs an empty group",
      "accepts an empty group",
      "says an empty group is required",
      "says no path segment is required",
    ].map((reason) => ({
      name: `an outlet that ${reason}`,
      law: "diagnostic facts",
      history: { constructed: "an empty group of a destination at the root" },
      corrupt: (trace: ReadonlyArray<Observation>, plan: MisusePlan) =>
        rewriteMessage(trace, () => `Outlet ${plan.child.outlet} ${reason}: ${plan.id}`),
    })),
    ...[
      "is not limited to its path params",
      "doesn't allow fragments or take only path params",
      "takes params only, and search",
      "takes a fragment with params only",
      "takes search params only",
      "takes a fragment and params only",
      "takes only its params and its search",
    ].map((reason) => ({
      name: `an outlet that ${reason}`,
      law: "diagnostic facts",
      history: { constructed: "a fragment alone in an outlet at the root" },
      corrupt: (trace: ReadonlyArray<Observation>, plan: MisusePlan) =>
        rewriteMessage(trace, () => `Outlet ${plan.child.outlet} ${reason}`),
    })),
    // The same reversals in words the forms must read in context: a requirement already met, a
    // negated state, a requirement of the opposite, and a negation before a determiner.
    {
      name: "an empty group said to have a segment already",
      law: "diagnostic facts",
      history: { constructed: "an empty group of an authored route" },
      corrupt: (trace, plan) =>
        rewriteMessage(
          trace,
          () =>
            `A destination in outlet ${plan.child.outlet} already has at least one path segment: ${JSON.stringify(plan.child.path)}`,
        ),
    },
    {
      name: "an empty group said not to be empty",
      law: "diagnostic facts",
      history: { constructed: "an empty group of an authored route" },
      corrupt: (trace, plan) =>
        rewriteMessage(
          trace,
          () =>
            `A destination in outlet ${plan.child.outlet} isn't empty: ${JSON.stringify(plan.child.path)}`,
        ),
    },
    {
      name: "an empty group required to have no segments",
      law: "diagnostic facts",
      history: { constructed: "an empty group of an authored route" },
      corrupt: (trace, plan) =>
        rewriteMessage(
          trace,
          () =>
            `A destination in outlet ${plan.child.outlet} must have no path segments: ${JSON.stringify(plan.child.path)}`,
        ),
    },
    {
      name: "an outlet said to take more than just its params",
      law: "diagnostic facts",
      history: { constructed: "a search in an outlet below an anchor" },
      corrupt: (trace, plan) =>
        rewriteMessage(
          trace,
          () => `A destination in outlet ${plan.child.outlet} takes more than just its params`,
        ),
    },
    {
      name: "an outlet said not to take only its params",
      law: "diagnostic facts",
      history: { constructed: "a search in an outlet below an anchor" },
      corrupt: (trace, plan) =>
        rewriteMessage(
          trace,
          () => `A destination in outlet ${plan.child.outlet} does not take only its params`,
        ),
    },
  ],
});

/** A calibration's wrong error: the clean trace's message, rewritten. */
function rewriteMessage(
  trace: ReadonlyArray<Observation>,
  rewrite: (message: string) => string,
): Observation[] {
  return trace.map((o) =>
    o.checkpoint === "createUrl"
      ? {
          ...o,
          value: {
            ...(o.value as object),
            message: rewrite((o.value as { message: string }).message),
          },
        }
      : o,
  );
}
