/**
 * The retention selection law: which retained keys a handle's `link` and `navigate` copy from
 * the current URL, read once with its owners, for each call. It owns `_generated/src/retain.ts`,
 * `_generated/src/search-keys.ts`, the handle's `resolve`, `composed`, `link` and `navigate`,
 * and `_core/src/url.ts#createUrl` and `withSearch`, and bounds their work at the unmodified
 * code's: a deleted shortcut, such as the cache of a destination's retained keys, fails it
 * (retention design: "Preserve the absence of extra work").
 *
 * The grammar, model and driver are `retention-oracle.ts`'s; the constructed histories, which
 * every retention law runs, and the opening account of what retention promises and how the
 * oracles know it are `retention-oracle-histories.ts`'s. This file holds the law, the states it
 * needs entered, its check and its calibrations.
 */
import "@angular/compiler";
import { differs, oracleProperty, violation } from "@tanstack/oracles";
import { driver, model, queryOf, resolve } from "./retention-oracle.js";
import { authority, eachCall, histories, limits, reached } from "./retention-oracle-histories.js";

const selectionStates = [
  "copied scalar",
  "copied array",
  "copied falsy value",
  "copied undefined element",
  "canonicalized copy",
  "repeated scalar not copied",
  "invalid value not copied",
  "undefined parse not copied",
  "missing value not copied",
  "fallback key missing",
  "caller value replaces",
  "caller undefined clears",
  "whole search undefined",
  "search omitted",
  "owner inactive",
  "same-name key, other owner",
  "no known owners",
  "owner change on one handle",
  "own target",
  "parent selector",
  "destination target",
  "ancestor handle",
  "branch target",
  "close",
];

oracleProperty({
  id: "retention selection",
  law: {
    statement:
      "For every admitted link or navigate call that reaches composition, the handle reads the current URL and its owners once, from one state, and the URL it builds holds the caller's pairs plus a copy of exactly each retained key the primary destination has whose owner is active, for which the caller's search record has no own entry (an own undefined entry is one; an undefined or omitted record has none), and for which that URL holds a present valid value: one value parsing to something other than undefined, or for an array key at least one value, each parsing, in URL order with repeats. A branch destination and a close copy nothing.",
    authority,
    limits,
  },
  owns: [
    "_generated/src/retain.ts",
    "_generated/src/search-keys.ts",
    "_generated/src/index.ts#resolve",
    "_generated/src/index.ts#composed",
    "_generated/src/index.ts#link",
    "_generated/src/index.ts#navigate",
    // Through the `_core` alias, which the static owner tree doesn't follow.
    "_core/src/url.ts#createUrl",
    "_core/src/url.ts#withSearch",
  ],
  histories: histories(selectionStates),
  resolve,
  model: (plan) => model(plan),
  reached,
  driver: (plan, observe) => driver(plan, observe, false),
  check: (_plan, trace, expected) =>
    eachCall(trace, expected, "retention selection", (observed, owed, at) => {
      if ("throws" in owed) {
        return undefined;
      }

      if (!("returned" in observed.outcome)) {
        return violation(at, `the call threw ${observed.outcome.error}`, "retention selection");
      }

      if (observed.reads !== 1) {
        return violation(
          at,
          `the current URL was read ${observed.reads} times`,
          "retention selection",
        );
      }

      if (owed.url === null) {
        return differs(at, "retention selection", observed.parsed, []);
      }

      return (
        differs(at, "retention selection", observed.parsed.length, 1) ??
        differs(at, "retention selection", queryOf(observed.parsed[0]), owed.query)
      );
    }),
  work: { ratio: 1 },
  calibrations: [
    {
      name: "a retained key dropped",
      law: "retention selection",
      history: { constructed: "an order link copies every retained key" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "call 0"
            ? {
                ...o,
                value: {
                  ...(o.value as object),
                  parsed: ["/o/c/g/7?page=50&tags=b&tags=a&tags=a"],
                },
              }
            : o,
        ),
    },
    {
      name: "an own undefined entry retained",
      law: "retention selection",
      history: { constructed: "an explicit undefined and an empty list clear their keys" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "call 0"
            ? {
                ...o,
                value: { ...(o.value as object), parsed: ["/o/c/g/7?page=50&workspace=acme"] },
              }
            : o,
        ),
    },
    {
      name: "a whole undefined search dropping every copy",
      law: "retention selection",
      history: { constructed: "a whole search and fragment given undefined" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "call 0"
            ? { ...o, value: { ...(o.value as object), parsed: ["/o/c/g/7"] } }
            : o,
        ),
    },
    {
      name: "the current URL read twice",
      law: "retention selection",
      history: { constructed: "owners change under one handle" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "call 1" ? { ...o, value: { ...(o.value as object), reads: 2 } } : o,
        ),
    },
  ],
});
