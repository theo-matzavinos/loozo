/**
 * The composition law: the decoded tree `compose` returns for a current URL and a primary
 * destination, a branch or a close, with every named outlet in its place among its siblings. It
 * owns `_generated/src/compose.ts#compose`. `compose-oracle.ts` holds the account of what
 * composition promises, its grammar, model and driver; `compose-oracle-histories.ts` the
 * histories every composition law runs. This file holds the law, the states it needs entered,
 * its check and its calibrations.
 */
import "@angular/compiler";
import { differs, oracleProperty, pass, violation, type Observation } from "@tanstack/oracles";
import { callsOf, driver, eachCall, model, resolve, type FlatView } from "./compose-oracle.js";
import { allStates, authority, histories, limits, reached } from "./compose-oracle-histories.js";

const law = "composition";

// Every state: each one is a row, an order case or a spelling the tree has to come out right in.
const resultStates = [...allStates];

// The first call's returned tree, changed by `change`.
function changeTree(
  trace: ReadonlyArray<Observation>,
  change: (tree: FlatView) => FlatView,
): Observation[] {
  return trace.map((observation) => {
    if (observation.checkpoint !== "call 0") {
      return observation;
    }

    const call = callsOf([observation])[0];

    if (!("returned" in call.outcome) || typeof call.outcome.returned.flat === "string") {
      return observation;
    }

    return {
      ...observation,
      value: {
        ...call,
        outcome: {
          returned: { ...call.outcome.returned, flat: change(call.outcome.returned.flat) },
        },
      },
    };
  });
}

oracleProperty({
  id: "composition",
  law: {
    statement:
      "For every admitted current URL and action, compose returns a UrlTree, without throwing, whose primary segments with their matrix params, named outlets at each anchor in order with their whole subtrees, query with each value's shape, and fragment follow SPEC §6's row for the action: a primary destination takes the target's path, query and fragment and keeps each outlet whose anchor's decoded segments start the target's path; a branch whose anchor is on the current path keeps the current path, matrix params, query and fragment, and replaces that outlet in its place among the siblings at its anchor or appends it after them when it's new; a branch off the current path takes its anchor as the path, keeps the outlets that survive against it, adds the branch and drops the query and fragment; a close whose pattern matches the current path removes that outlet at that anchor and nothing else. Every surviving sibling keeps its relative order, and every call with the same inputs returns that tree.",
    authority,
    limits,
  },
  owns: ["_generated/src/compose.ts#compose"],
  histories: histories(resultStates),
  resolve,
  model: (plan) => model(plan),
  reached,
  driver,
  check: (_plan, trace, expected) =>
    eachCall(trace, expected, law, (observed, at) => {
      if ("threw" in observed.outcome) {
        return violation(at, `compose threw ${observed.outcome.threw}`, law);
      }

      if (!observed.outcome.returned.isTree) {
        return violation(at, "compose returned something other than a UrlTree", law);
      }

      return differs(at, law, observed.outcome.returned.flat, expected.tree);
    }) ?? pass,
  calibrations: [
    {
      name: "the reopened outlet moves after its siblings",
      law,
      history: { constructed: "an identical reopen of the earlier of two root siblings" },
      corrupt: (trace) =>
        changeTree(trace, (tree) => ({
          ...tree,
          named: tree.named.map(([position, siblings]) => {
            if (position !== 0) {
              return [position, siblings];
            }

            return [position, [...siblings.slice(1), siblings[0]]];
          }),
        })),
    },
    {
      name: "a deeper replacement moves after its siblings",
      law,
      history: { constructed: "other content in the earlier sibling's place" },
      corrupt: (trace, plan) =>
        changeTree(trace, (tree) => ({
          ...tree,
          named: tree.named.map(([position, siblings]) => {
            const isAnchor =
              plan.action.kind === "branch" && position === plan.action.anchor.length;

            if (!isAnchor) {
              return [position, siblings];
            }

            return [position, [...siblings.slice(1), siblings[0]]];
          }),
        })),
    },
    {
      name: "an open off the current path keeps the current fragment",
      law,
      history: { constructed: "an open off the current path drops the query and fragment" },
      corrupt: (trace, plan) =>
        changeTree(trace, (tree) => ({ ...tree, fragment: plan.base.fragment })),
    },
    {
      name: "a close removes every sibling at its anchor",
      law,
      history: { constructed: "a close between siblings" },
      corrupt: (trace, plan) =>
        changeTree(trace, (tree) => ({
          ...tree,
          named: tree.named.filter(
            ([position]) => plan.action.kind !== "close" || position !== plan.action.pattern.length,
          ),
        })),
    },
    {
      name: "a close with nothing to close drops the query",
      law,
      history: { constructed: "a repeated close of an outlet that isn't open" },
      corrupt: (trace) => changeTree(trace, (tree) => ({ ...tree, query: [] })),
    },
    {
      name: "compose throws on a longer anchor",
      law,
      history: { constructed: "an anchor longer than the whole path" },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === "call 0"
            ? {
                ...observation,
                value: {
                  ...callsOf([observation])[0],
                  outcome: { threw: "TypeError: x is undefined" },
                },
              }
            : observation,
        ),
    },
  ],
});
