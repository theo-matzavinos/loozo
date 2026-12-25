/**
 * The independence law: `compose` changes neither the current URL's tree nor the destination's,
 * and returns a tree of its own, so editing a link's tree edits nothing else. It owns
 * `_generated/src/compose.ts#compose`. `compose-oracle.ts` holds the account of what composition
 * promises, its grammar, model and driver; `compose-oracle-histories.ts` the histories every
 * composition law runs. This file holds the law, the states it needs entered, its check and its
 * calibrations.
 */
import "@angular/compiler";
import { differs, oracleProperty, pass, violation, type Observation } from "@tanstack/oracles";
import {
  callsOf,
  driver,
  eachCall,
  model,
  resolve,
  targetOf,
  type CallObservation,
} from "./compose-oracle.js";
import {
  authority,
  histories,
  laterInnerActions,
  overlapActions,
  rootActions,
  repeatActions,
  limits,
  reached,
  type State,
} from "./compose-oracle-histories.js";
import { restoreAngularDevMode } from "./native-oracle.js";

// Angular reads this global when warning about multiple outlet lists at the root.
restoreAngularDevMode();

const law = "independence";

// Where an implementation would most easily hand back an input's object: a kept subtree, a
// subtree replaced at the same paths, a repeated query value, a matrix map, a tree with nothing
// to change, a second call.
const independenceStates: State[] = [
  "absent root close above multiple inner siblings",
  "replace the first of multiple inner siblings",
  "close the first of multiple inner siblings",
  "append outside multiple inner siblings",
  "keep multiple inner siblings beside a namesake",
  ...laterInnerActions,
  ...overlapActions,
  ...rootActions,
  "unsorted matrix on an inner outlet beside an outer root list",
  "native subtree kept",
  "primary action with unsorted keys on both inputs",
  "root reopen beside unsorted named matrices",
  "deeper reopen beside unsorted named matrices",
  "absent root close beside unsorted named matrices",
  "absent deeper close beside unsorted named matrices",
  "same-path reopen adding matrix params",
  "same-path reopen adding an inner outlet",
  "same-path reopen changing content under the same inner name",
  "same-path reopen changing the matrix params shown",
  "same-path reopen changing the inner outlet shown",
  "repeated query values kept",
  "repeated target query values",
  "base matrix kept by an open",
  "target matrix",
  "base matrix with a primary target",
  "close of an absent outlet",
  "close before a later sibling",
  "identical reopen of an earlier root sibling",
  "replacement beside the same outlet at another position",
  "open off the current path",
  "repeated call",
  ...repeatActions,
];

// Input order is observable even when the result may write its keys in either order.
const intact = {
  url: true,
  content: true,
  matrixOrder: true,
  objects: true,
  integrity: true,
  parents: true,
};

// The call at `checkpoint`, changed by `change`.
function changeCall(
  trace: ReadonlyArray<Observation>,
  checkpoint: string,
  change: (call: CallObservation) => CallObservation,
): Observation[] {
  return trace.map((observation) =>
    observation.checkpoint === checkpoint
      ? { ...observation, value: change(callsOf([observation])[0]) }
      : observation,
  );
}

oracleProperty({
  id: "independence",
  law: {
    statement:
      "For every admitted current URL and action, a call to compose leaves both input trees as they were, in content, in the objects they hold and in each group's parent; the result shares no tree, group, child map, segment list, segment, matrix map, query map or repeated query array with either input or with an earlier call's result, every group in it has the group that holds it as its parent, and editing any of its parts leaves both inputs as they were.",
    authority,
    limits,
  },
  owns: ["_generated/src/compose.ts#compose"],
  histories: histories(independenceStates),
  resolve,
  model: (plan) => model(plan),
  reached,
  driver,
  check: (plan, trace, expected) => {
    const inputs = targetOf(plan.action) === undefined ? 1 : 2;
    const untouched = Array.from({ length: inputs }, () => intact);

    return (
      eachCall(trace, expected, law, (observed, at) => {
        const afterCall = differs(
          at,
          law,
          observed.afterCall,
          untouched,
          "the call changed an input",
        );

        if (afterCall !== undefined || "threw" in observed.outcome) {
          return afterCall;
        }

        return (
          differs(
            at,
            law,
            observed.shared,
            Array.from({ length: inputs }, () => []),
            "the result shares objects with an input",
          ) ??
          (observed.parents === true
            ? undefined
            : violation(at, "a group in the result has another parent", law)) ??
          differs(at, law, observed.afterEdit, untouched, "editing the result changed an input") ??
          differs(
            at,
            law,
            observed.sharedWithEarlier,
            [],
            "the result shares objects with an earlier result",
          )
        );
      }) ?? pass
    );
  },
  calibrations: [
    {
      name: "the second link shares the first link's intact query array",
      law,
      history: { fixed: "twice close absent chat on /b;tab=list?z=1&z=2" },
      corrupt: (trace) =>
        changeCall(trace, "call 1 intact", (call) => ({
          ...call,
          sharedWithEarlier: ["query array"],
        })),
    },
    {
      name: "the call reorders the aside's matrix while the base still serializes without a path",
      law,
      history: { fixed: "absent chat close keeps view before tab on the pathless root's aside" },
      corrupt: (trace) =>
        changeCall(trace, "call 0", (call) => ({
          ...call,
          afterCall: [{ ...call.afterCall[0], matrixOrder: false }],
        })),
    },
    {
      name: "editing the result reorders the input matrix hidden by the root spelling",
      law,
      history: {
        constructed: "close an absent outlet beside unsorted keys hidden by the root spelling",
      },
      corrupt: (trace) =>
        changeCall(trace, "call 0", (call) => ({
          ...call,
          afterEdit: [{ ...call.afterEdit[0], matrixOrder: false }],
        })),
    },
    {
      name: "the second result shares a group with the first beside repeated root names",
      law,
      history: { fixed: "absent chat close beside two root detail outlets" },
      corrupt: (trace) =>
        changeCall(trace, "call 1", (call) => ({ ...call, sharedWithEarlier: ["group"] })),
    },
    {
      name: "the flat list shares a group with the pathless input",
      law,
      history: { fixed: "absent chat close beside aside and detail at the root" },
      corrupt: (trace) => changeCall(trace, "call 0", (call) => ({ ...call, shared: [["group"]] })),
    },
    {
      name: "the base query map changes prototype without losing its entries",
      law,
      history: { fixed: "both teams query maps keep their prototypes" },
      corrupt: (trace) =>
        changeCall(trace, "call 0", (call) => ({
          ...call,
          afterCall: [{ ...call.afterCall[0], integrity: false }, call.afterCall[1]],
        })),
    },
    {
      name: "editing the result changes the target's prototype",
      law,
      history: { fixed: "both teams query maps keep their prototypes" },
      corrupt: (trace) =>
        changeCall(trace, "call 0", (call) => ({
          ...call,
          afterEdit: [call.afterEdit[0], { ...call.afterEdit[1], integrity: false }],
        })),
    },
    {
      name: "the target loses write access without changing its URL",
      law,
      history: { fixed: "independent query maps from /a?tag=b to /a?page=2" },
      corrupt: (trace) =>
        changeCall(trace, "call 0", (call) => ({
          ...call,
          afterCall: [call.afterCall[0], { ...call.afterCall[1], integrity: false }],
        })),
    },
    {
      name: "editing the second result leaves the base sealed",
      law,
      history: { constructed: "a primary target and an unrelated base with unsorted keys" },
      corrupt: (trace) =>
        changeCall(trace, "call 1", (call) => ({
          ...call,
          afterEdit: [{ ...call.afterEdit[0], integrity: false }, call.afterEdit[1]],
        })),
    },
    {
      name: "the call reorders the base's keys but returns the right target",
      law,
      history: { constructed: "a primary target and an unrelated base with unsorted keys" },
      corrupt: (trace) =>
        changeCall(trace, "call 0", (call) => ({
          ...call,
          afterCall: [{ ...call.afterCall[0], url: false }, call.afterCall[1]],
        })),
    },
    {
      name: "editing the second result reorders the target's keys",
      law,
      history: { constructed: "a primary target and an unrelated base with unsorted keys" },
      corrupt: (trace) =>
        changeCall(trace, "call 1", (call) => ({
          ...call,
          afterEdit: [call.afterEdit[0], { ...call.afterEdit[1], url: false }],
        })),
    },
    {
      name: "a repeated query value shared with the current URL",
      law,
      history: { constructed: "repeated query values kept by a close" },
      corrupt: (trace) =>
        changeCall(trace, "call 0", (call) => ({ ...call, shared: [["query array"]] })),
    },
    {
      name: "a kept subtree reparented under the result",
      law,
      history: {
        constructed: "a hand-written nested subtree kept by a primary target, called twice",
      },
      corrupt: (trace) =>
        changeCall(trace, "call 0", (call) => ({
          ...call,
          afterCall: call.afterCall.map((each, index) =>
            index === 0 ? { ...each, parents: false } : each,
          ),
        })),
    },
    {
      name: "an edit to the result's matrix reaches the destination's tree",
      law,
      history: { constructed: "a primary target with matrix params replacing the current ones" },
      corrupt: (trace) =>
        changeCall(trace, "call 0", (call) => ({
          ...call,
          afterEdit: call.afterEdit.map((each, index) =>
            index === 1 ? { ...each, content: false } : each,
          ),
        })),
    },
    {
      name: "an unchanged close returns the same tree twice",
      law,
      history: { constructed: "a repeated close of an outlet that isn't open" },
      corrupt: (trace) =>
        changeCall(trace, "call 1", (call) => ({ ...call, sharedWithEarlier: ["tree"] })),
    },
    {
      name: "a copied group keeps the input's group as its parent",
      law,
      history: { constructed: "an identical reopen of the earlier of two root siblings" },
      corrupt: (trace) => changeCall(trace, "call 0", (call) => ({ ...call, parents: false })),
    },
  ],
});
