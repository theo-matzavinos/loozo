/**
 * The read-back law: Angular's default serializer writes the tree `compose` returns as a URL that
 * parses back to the same decoded tree and serializes to the same URL again, so a link means
 * what its href says. It owns `_generated/src/compose.ts#compose`. `compose-oracle.ts` holds the
 * account of what composition promises, its grammar, model and driver;
 * `compose-oracle-histories.ts` the histories every composition law runs. This file holds the
 * law, the states it needs entered, its check and its calibrations.
 */
import "@angular/compiler";
import { differs, oracleProperty, pass, violation, type Observation } from "@tanstack/oracles";
import {
  callsOf,
  driver,
  eachCall,
  model,
  resolve,
  type CallObservation,
  type GroupView,
} from "./compose-oracle.js";
import {
  authority,
  histories,
  laterInnerActions,
  limits,
  reached,
  type State,
} from "./compose-oracle-histories.js";

const law = "read-back";

// Where a tree and its URL most easily part: a colon the serializer must escape, repeated
// values, an empty fragment, a nested subtree, escaped input, outlets in a nonsorted order.
const readBackStates: State[] = [
  "absent root close above multiple inner siblings",
  "replace the first of multiple inner siblings",
  "close the first of multiple inner siblings",
  "append outside multiple inner siblings",
  "keep multiple inner siblings beside a namesake",
  ...laterInnerActions,
  "colon after an outlet split",
  "repeated query values kept",
  "repeated target query values",
  "empty fragment kept",
  "native subtree kept",
  "target spelled with escapes",
  "identical reopen of an earlier root sibling",
  "identical reopen of an earlier deeper sibling",
  "open at the empty root",
  "close above a lone wrapped outlet",
  "close an absent peer of a lone wrapped outlet",
  "reopen a lone wrapped outlet",
  "append beside same-name outlets",
  "keep a lone pathless child inside a named outlet",
  "keep both namesakes inside a named outlet",
];

type ReadBack = Extract<CallObservation["readBack"], { first: string }>;

// The first call's read-back, changed by `change`.
function changeReadBack(
  trace: ReadonlyArray<Observation>,
  change: (readBack: ReadBack) => CallObservation["readBack"],
): Observation[] {
  return trace.map((observation) => {
    if (observation.checkpoint !== "call 0") {
      return observation;
    }

    const call = callsOf([observation])[0];

    if (call.readBack === null || "failed" in call.readBack) {
      return observation;
    }

    return { ...observation, value: { ...call, readBack: change(call.readBack) } };
  });
}

// The group with the first inner named outlet below a named outlet, without its inner outlets.
function withoutInner(group: GroupView): GroupView {
  const named = group.named.map(([outlet, child]): [string, GroupView] => {
    if (child.named.length > 0) {
      return [outlet, { ...child, named: [] }];
    }

    return [outlet, child];
  });
  let primary: GroupView | null = null;

  if (group.primary !== null) {
    primary = withoutInner(group.primary);
  }

  return { ...group, primary, named };
}

oracleProperty({
  id: "read-back",
  law: {
    statement:
      "For every admitted current URL and action, Angular's default serializer writes the returned tree without throwing, parsing that URL gives a tree with the same decoded groups, segments, matrix params, outlets in order, query with each value's shape and fragment, and serializing that tree gives the same URL. Every drawn history's expected tree is a parser output with nonempty segments and outlet names that aren't array indices, which the default serializer always writes, so the law is owed on every history.",
    authority,
    limits: `${limits} Read-back doesn't promise Angular's spelling of a URL, or the router's raw encoding; it compares Angular's own two serializations with each other.`,
  },
  owns: ["_generated/src/compose.ts#compose"],
  histories: histories(readBackStates),
  resolve,
  model: (plan) => model(plan),
  reached,
  driver,
  check: (_plan, trace, expected) =>
    eachCall(trace, expected, law, (observed, at) => {
      const { readBack } = observed;

      if (readBack === null) {
        return violation(at, "compose threw, so there is no tree to read back", law);
      }

      if ("failed" in readBack) {
        return violation(at, `the result didn't read back: ${readBack.failed}`, law);
      }

      return (
        differs(at, law, readBack.reread, readBack.tree, "the URL parses to another tree") ??
        differs(at, law, readBack.second, readBack.first, "the reparsed tree writes another URL")
      );
    }) ?? pass,
  calibrations: [
    {
      name: "a double slash loses the primary child and wrapped outlet",
      law,
      history: { fixed: "absent root chat above a lone wrapped aside" },
      corrupt: (trace) =>
        changeReadBack(trace, (readBack) => ({
          ...readBack,
          reread: {
            root: {
              segments: [],
              primary: { segments: [["a", []]], primary: null, named: [] },
              named: [],
            },
            query: [],
            fragment: null,
          },
        })),
    },
    {
      name: "a repeated value read back as one",
      law,
      history: { constructed: "repeated values in a primary target's query" },
      corrupt: (trace) =>
        changeReadBack(trace, (readBack) => ({
          ...readBack,
          reread: {
            ...readBack.reread,
            query: readBack.reread.query.map(([key, value]) => [
              key,
              Array.isArray(value) ? value[0] : value,
            ]),
          },
        })),
    },
    {
      name: "the reparsed tree writes another URL",
      law,
      history: { constructed: "a colon in the segment after an outlet split" },
      corrupt: (trace) =>
        changeReadBack(trace, (readBack) => ({ ...readBack, second: `${readBack.second}x` })),
    },
    {
      name: "a nested outlet lost on read-back",
      law,
      history: {
        constructed: "a hand-written nested subtree kept by a primary target, called twice",
      },
      corrupt: (trace) =>
        changeReadBack(trace, (readBack) => ({
          ...readBack,
          reread: { ...readBack.reread, root: withoutInner(readBack.reread.root) },
        })),
    },
    {
      name: "the serializer throws on the result",
      law,
      history: { constructed: "an empty fragment kept by an open" },
      corrupt: (trace) => changeReadBack(trace, () => ({ failed: "URIError: URI malformed" })),
    },
  ],
});
