/**
 * The composition law: the decoded tree `compose` returns for a current URL and a primary
 * destination, a branch or a close, with every named outlet in its place among its siblings, and with B's spelling
 * on a no-op when B reads back. A redundant empty level must not cost a link its contents.
 * It owns `_generated/src/compose.ts#compose`. `compose-oracle.ts` holds the account of what
 * composition promises, its grammar, model and driver; `compose-oracle-histories.ts` the
 * histories every composition law runs. This file holds the law, the states it needs entered,
 * its check and its calibrations.
 */
import "@angular/compiler";
import { DefaultUrlSerializer, UrlSegment, UrlSegmentGroup, UrlTree } from "@angular/router";
import { differs, oracleProperty, pass, violation, type Observation } from "@tanstack/oracles";
import {
  baseOf,
  callsOf,
  driver,
  eachCall,
  flatOf,
  model,
  resolve,
  type CallObservation,
  type FlatView,
  type GroupView,
} from "./compose-oracle.js";
import { allStates, authority, histories, limits, reached } from "./compose-oracle-histories.js";
import { restoreAngularDevMode } from "./native-oracle.js";

// Angular reads this global when warning about multiple outlet lists at the root.
restoreAngularDevMode();

const law = "composition";

// Every state: each one is a row, an order case or a spelling the tree has to come out right in.
const resultStates = [...allStates];

const serializer = new DefaultUrlSerializer();

type Returned = Extract<CallObservation["outcome"], { returned: unknown }>["returned"];

// The first call's returned tree and URL, changed by `change`.
function changeReturned(
  trace: ReadonlyArray<Observation>,
  change: (returned: Returned & { flat: FlatView; url: string }) => Partial<Returned>,
): Observation[] {
  return trace.map((observation) => {
    if (observation.checkpoint !== "call 0") {
      return observation;
    }

    const call = callsOf([observation])[0];

    if (!("returned" in call.outcome)) {
      return observation;
    }

    const { flat, url } = call.outcome.returned;

    if (typeof flat === "string" || typeof url !== "string") {
      return observation;
    }

    return {
      ...observation,
      value: {
        ...call,
        outcome: {
          returned: {
            ...call.outcome.returned,
            ...change({ ...call.outcome.returned, flat, url }),
          },
        },
      },
    };
  });
}

// The first call's returned tree, changed by `change`.
function changeTree(
  trace: ReadonlyArray<Observation>,
  change: (tree: FlatView) => FlatView,
): Observation[] {
  return changeReturned(trace, ({ flat, url }) => ({ flat: change(flat), url }));
}

// The first call's URL, written again from the same tree with its keys reordered by `reorder`;
// its decoded tree stays as it was.
function respell(
  trace: ReadonlyArray<Observation>,
  reorder: <T>(entries: [string, T][]) => [string, T][],
): Observation[] {
  function group(each: UrlSegmentGroup): UrlSegmentGroup {
    const children: Record<string, UrlSegmentGroup> = {};

    for (const [outlet, child] of Object.entries(each.children)) {
      children[outlet] = group(child);
    }

    const segments = each.segments.map(
      (segment) =>
        new UrlSegment(
          segment.path,
          Object.fromEntries(reorder(Object.entries(segment.parameters))),
        ),
    );

    return new UrlSegmentGroup(segments, children);
  }

  return changeReturned(trace, ({ flat, url }) => {
    const tree = serializer.parse(url);
    const query = Object.fromEntries(reorder(Object.entries(tree.queryParams)));

    return { flat, url: serializer.serialize(new UrlTree(group(tree.root), query, tree.fragment)) };
  });
}

// The base's group for the outlet the plan's branch opens, in place of the returned one.
function keepOld(tree: FlatView, plan: Parameters<typeof model>[0]): FlatView {
  if (plan.action.kind !== "branch") {
    return tree;
  }

  const position = plan.action.anchor.length;
  const outlet = plan.action.outlet;
  const old = flatOf(plan.base)
    .named.find(([at]) => at === position)?.[1]
    .find(([name]) => name === outlet)?.[1];

  if (old === undefined) {
    return tree;
  }

  return {
    ...tree,
    named: tree.named.map(([at, siblings]) => {
      if (at !== position) {
        return [at, siblings];
      }

      return [
        at,
        siblings.map(([name, group]): [string, GroupView] => [name, name === outlet ? old : group]),
      ];
    }),
  };
}

oracleProperty({
  id: "composition",
  law: {
    statement:
      "For every admitted current URL and action, compose returns a UrlTree, without throwing, whose primary segments with their matrix params, named outlets at each anchor in order with their whole subtrees, query with each value's shape, and fragment follow SPEC §6's row for the action: a primary destination takes the target's path, query and fragment and keeps each outlet whose anchor's decoded segments start the target's path; a branch whose anchor is on the current path keeps the current path, matrix params, query and fragment, and replaces that outlet in its place among the siblings at its anchor or appends it after them when it's new; a branch off the current path takes its anchor as the path, keeps the outlets that survive against it, adds the branch and drops the query and fragment; a close whose pattern matches the current path removes that outlet at that anchor and nothing else. Every surviving sibling keeps its relative order, and every call with the same inputs returns that tree. New names follow the outermost list of outlets at the anchor, preserving separate parents that carry outlets except at position zero, where distinct names across all remaining lists form one list from innermost to outermost. If any root name repeats, keep all the lists separate. An identical on-path reopen or a close that removes nothing preserves the exact pre-call default serialization of B, including query and matrix key order, when it reads back. Omit a redundant empty level if it would make Angular lose content on read-back. Other rows may write query keys and matrix params in any order.",
    authority,
    limits,
  },
  owns: ["_generated/src/compose.ts#compose"],
  histories: histories(resultStates),
  resolve,
  model: (plan) => model(plan),
  reached,
  driver,
  check: (_plan, trace, expected) => {
    const base = baseOf(trace);

    return (
      eachCall(trace, expected, law, (observed, at) => {
        if ("threw" in observed.outcome) {
          return violation(at, `compose threw ${observed.outcome.threw}`, law);
        }

        const { isTree, segments, flat, url } = observed.outcome.returned;

        if (!isTree) {
          return violation(at, "compose returned something other than a UrlTree", law);
        }

        if ("unreadable" in segments) {
          return violation(
            at,
            `unreadable result segment or query map: ${segments.unreadable}`,
            law,
          );
        }

        const reads = differs(
          at,
          law,
          segments.actual,
          segments.reference,
          "incorrect segment text, parameterMap or queryParamMap",
        );
        if (reads !== undefined) {
          return reads;
        }

        const tree = differs(at, law, flat, expected.tree);

        if (tree !== undefined || !expected.keepsUrl) {
          return tree;
        }

        if (base === undefined || typeof base.url !== "string") {
          return violation("base", "B's URL wasn't recorded before the first call", law);
        }

        if (typeof url !== "string") {
          return violation(at, `the result has no URL to compare with B's: ${url.unreadable}`, law);
        }

        return differs(at, law, url, base.url, "the row gives B's URL, written another way");
      }) ?? pass
    );
  },
  calibrations: [
    {
      name: "changing aside drops the outer detail while the inner detail survives",
      law,
      history: { fixed: "change aside from c to x while both detail outlets stay open" },
      corrupt: (trace) => changeTree(trace, (tree) => ({ ...tree, named: tree.named.slice(1) })),
    },
    {
      name: "the outer detail displaces its root namesake",
      law,
      history: { fixed: "absent chat close beside two root detail outlets" },
      corrupt: (trace) => changeTree(trace, (tree) => ({ ...tree, named: tree.named.slice(0, 1) })),
    },
    {
      name: "outer siblings precede the inner ones at the root",
      law,
      history: { fixed: "absent chat close beside aside and detail at the root" },
      corrupt: (trace) =>
        changeTree(trace, (tree) => ({
          ...tree,
          named: [[0, [...tree.named[0][1]].reverse()]],
        })),
    },
    {
      name: "a replacement also appears on the outer parent",
      law,
      history: { fixed: "change aside after notes under a pathless parent" },
      corrupt: (trace) =>
        changeTree(trace, (tree) => {
          const [[at, outer], inner] = tree.named;
          const [, aside] = inner[1];
          return { ...tree, named: [[at, [...outer, aside]], inner] };
        }),
    },
    {
      name: "a readable link loses the second inner sibling",
      law,
      history: { fixed: "absent root chat above aside and notes inside detail's sibling" },
      corrupt: (trace) =>
        changeTree(trace, (tree) => {
          const [outer, [at, [aside]]] = tree.named;
          return { ...tree, named: [outer, [at, [aside]]] };
        }),
    },
    {
      name: "the new chat moves inside the pathless child",
      law,
      history: { fixed: "append chat to the anchor above a wrapped aside" },
      corrupt: (trace) =>
        changeTree(trace, (tree) => {
          const [[at, [detail, chat]], [, inner]] = tree.named;
          return {
            ...tree,
            named: [
              [at, [detail]],
              [at, [...inner, chat]],
            ],
          };
        }),
    },
    {
      name: "the second detail displaces the first parent",
      law,
      history: { fixed: "absent chat beside two detail parents" },
      corrupt: (trace) => changeTree(trace, (tree) => ({ ...tree, named: tree.named.slice(1) })),
    },
    {
      name: "the URL loses the pathless parent",
      law,
      history: { fixed: "reopen the wrapped aside" },
      corrupt: (trace) =>
        changeReturned(trace, ({ flat, url }) => ({
          flat,
          url: url.replace("/(/(b//aside:c)//detail:d)", "/(b//aside:c//detail:d)"),
        })),
    },
    {
      name: "the longer path stops at its prefix",
      law,
      history: { fixed: "chat 7 opens settings" },
      corrupt: (trace, plan) => changeTree(trace, (tree) => keepOld(tree, plan)),
    },
    {
      name: "a value stays on the old inner key",
      law,
      history: { constructed: "rename an inner matrix key" },
      corrupt: (trace, plan) => changeTree(trace, (tree) => keepOld(tree, plan)),
    },
    {
      name: "a serialized segment has no public parameter map",
      law,
      history: { fixed: "chat 7 opens settings" },
      corrupt: (trace) =>
        changeReturned(trace, () => ({ segments: { unreadable: "missing parameterMap" } })),
    },
    {
      name: "a segment prints the object label",
      law,
      history: { fixed: "chat 7 opens settings" },
      corrupt: (trace) =>
        changeReturned(trace, ({ segments }) => {
          if ("unreadable" in segments) {
            return { segments };
          }
          return {
            segments: {
              ...segments,
              actual: segments.actual.map((entry, index) =>
                index === 0 ? { ...entry, text: "[object Object]" } : entry,
              ),
            },
          };
        }),
    },
    {
      name: "the primary child misses an added key",
      law,
      history: { constructed: "add a second primary child matrix key" },
      corrupt: (trace, plan) => changeTree(trace, (tree) => keepOld(tree, plan)),
    },
    {
      name: "the primary child keeps a removed key",
      law,
      history: { constructed: "remove the last primary child matrix key" },
      corrupt: (trace, plan) => changeTree(trace, (tree) => keepOld(tree, plan)),
    },
    {
      name: "a middle replacement swaps the two surviving neighbors",
      law,
      history: { constructed: "replace between two unsorted root siblings" },
      corrupt: (trace) =>
        changeTree(trace, (tree) => ({
          ...tree,
          named: tree.named.map(([position, siblings]) => {
            if (position === 0) {
              return [position, [...siblings].reverse()];
            }

            return [position, siblings];
          }),
        })),
    },
    {
      name: "the selected group loses its own matrix order",
      law,
      history: { fixed: "aside help reopens with view before tab" },
      corrupt: (trace) => respell(trace, (entries) => [...entries].reverse()),
    },
    {
      name: "a replacement reuses the inner outlet's old matrix value",
      law,
      history: { constructed: "replace a value on the inner outlet alone" },
      corrupt: (trace, plan) => changeTree(trace, (tree) => keepOld(tree, plan)),
    },
    {
      name: "a replacement drops the new primary child",
      law,
      history: { constructed: "add a primary child beside the same named child" },
      corrupt: (trace, plan) => changeTree(trace, (tree) => keepOld(tree, plan)),
    },
    {
      name: "an identical reopen reverses a retained sibling's matrix keys",
      law,
      history: { fixed: "keys 3: chat reopens beside aside help;view=grid;tab=specs" },
      corrupt: (trace) => respell(trace, (entries) => [...entries].reverse()),
    },
    {
      name: "a replacement keeps stale content under the same child name",
      law,
      history: { constructed: "replace a child under the same name at the same paths" },
      corrupt: (trace, plan) => changeTree(trace, (tree) => keepOld(tree, plan)),
    },
    {
      name: "an identical reopen writes B's query keys in another order",
      law,
      history: { constructed: "an identical reopen of an earlier sibling beside unsorted keys" },
      corrupt: (trace) => respell(trace, (entries) => [...entries].reverse()),
    },
    {
      name: "a close with nothing to close writes B's keys sorted",
      law,
      history: { constructed: "a close with nothing to close beside unsorted keys" },
      corrupt: (trace) =>
        respell(trace, (entries) =>
          [...entries].sort(([a], [b]) => {
            if (a < b) {
              return -1;
            }

            if (a > b) {
              return 1;
            }

            return 0;
          }),
        ),
    },
    {
      name: "a reopen at the same paths keeps the matrix params the outlet showed",
      law,
      history: { constructed: "a reopen at the same paths with other matrix params" },
      corrupt: (trace, plan) => changeTree(trace, (tree) => keepOld(tree, plan)),
    },
    {
      name: "a reopen at the same paths keeps the inner outlet it showed",
      law,
      history: { constructed: "a reopen at the same paths with another inner outlet" },
      corrupt: (trace, plan) => changeTree(trace, (tree) => keepOld(tree, plan)),
    },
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
      name: "the queryParamMap still lists a key after the query was cleared",
      law,
      history: { constructed: "an open off the current path drops the query and fragment" },
      corrupt: (trace) =>
        changeReturned(trace, ({ segments }) => {
          if ("unreadable" in segments) {
            return { segments };
          }
          return {
            segments: {
              ...segments,
              actual: segments.actual.map((entry) =>
                entry.text === "queryParamMap" ? { ...entry, keys: ["z"] } : entry,
              ),
            },
          };
        }),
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
