/**
 * The retention results law: what a handle's `link` and `navigate` return, send and throw, and
 * when: Angular's own promise, the caller's options as given, and each failure before or after
 * the one read of the current URL. It owns the handle's `resolve`, `composed`, `link` and
 * `navigate`, the active reader’s handle construction, and `_core/src/url.ts#createUrl` and `withSearch`.
 *
 * The grammar, model and driver are `retention-oracle.ts`'s; the constructed histories, which
 * every retention law runs, and the opening account of what retention promises and how the
 * oracles know it are `retention-oracle-histories.ts`'s. This file holds the law, the states it
 * needs entered, its check and its calibrations.
 */
import "@angular/compiler";
import { differs, oracleProperty, violation, type Observation } from "@tanstack/oracles";
import { driver, model, optionNames, resolve, singleOptions } from "./retention-oracle.js";
import {
  authority,
  comparable,
  eachCall,
  histories,
  limits,
  reached,
} from "./retention-oracle-histories.js";

const resultStates = [
  "link",
  "navigate",
  "navigate with state and info",
  "navigate without options",
  "close",
  "branch target",
  "thenable value",
  "copied stringify throws",
  "copied nonstring",
  "copied ill-formed",
  "refused: unknown search key",
  "refused: search not a record",
  "refused: inherited search record",
  "refused: close with values",
  "refused: search undefined on a branch",
  "refused: fragment undefined without fragments",
  "refused: undeclared empty fragment on link",
  "refused: undeclared empty fragment on navigate",
  "refused: link with a behavior option",
  ...singleOptions.map((name) => `refused: link with only ${name}`),
  "refused: link with only replaceURL",
  "refused: link with only __proto__",
  "refused: link with replaceUrl undefined",
  "refused: link with state undefined and info",
  "navigate with replaceURL",
  "navigate with __proto__",
  "navigate with replaceUrl undefined",
  "navigate with state undefined and info",
  "refused: link with state and replaceUrl",
  "refused: link with replaceUrl and state",
  "refused: link with state and info",
  "refused: link with several behavior options",
  "refused: link with behavior options beside URL fields",
  "refused: caller stringify throws",
  "refused: missing params",
  "refused: close of a primary destination",
  "refused: search undefined without search",
  "refused: params undefined without params",
  "refused: two arguments",
  "refused: an array record",
  "refused: close not true",
  "refused: to a route",
  "refused: unknown string selector",
  "refused: unknown selector",
];

oracleProperty({
  id: "retention results",
  law: {
    statement:
      "For every call, a link that succeeds returns the composed tree (for a URL with no open outlet: the destination's URL, or for a close the URL unchanged; a branch keeps the current query and fragment on the anchor's path and drops them off it) and sends nothing; a navigation that succeeds sends that tree once with exactly the caller's behavior options, their values identical, and returns the very promise Angular's navigateByUrl returned; an invalid caller record, selector, close or URL value throws a TypeError, or a caller stringifier's own throw, before the current URL is read, and a link's TypeError for behavior options names the set of the record's keys besides to, params, search, fragment and close in the current diagnostic sentence, ignoring order and repetition; a copied key whose parse returns a thenable throws a TypeError, and a copy's stringifier throws its own value, a TypeError for nonstring output or a URIError for ill-formed text, after one read; a failed call sends nothing and leaves no rejection unhandled.",
    authority,
    limits,
  },
  owns: [
    "_generated/src/active.ts#createEntry",
    "_generated/src/index.ts#resolve",
    "_generated/src/index.ts#composed",
    "_generated/src/index.ts#link",
    "_generated/src/index.ts#navigate",
    // Through the `_core` alias, which the static owner tree doesn't follow.
    "_core/src/url.ts#createUrl",
    "_core/src/url.ts#withSearch",
  ],
  histories: histories(resultStates),
  resolve,
  model: (plan) => model(plan),
  reached,
  driver: (plan, observe) => driver(plan, observe, true),
  check: (plan, trace, expected) =>
    eachCall(trace, expected, "retention results", (observed, owed, at) => {
      const index = Number(at.slice(5));
      const call = plan.calls[index];
      const checkpoint = `active ${index}`;
      const observations = trace.filter((entry) => entry.checkpoint === checkpoint);
      const expectedActive =
        call.method === "link" &&
        call.misuse === "none" &&
        plan.handle.own === "C" &&
        call.state.record === "C" &&
        (call.target.kind === "own" || call.target.kind === "up");
      if (observations.length !== Number(expectedActive)) {
        return violation(
          checkpoint,
          `expected ${Number(expectedActive)} active results, got ${observations.length}`,
          "retention results",
        );
      }
      if (expectedActive) {
        const mismatch = differs(
          checkpoint,
          "retention results",
          observations[0].value,
          "throws" in owed ? { error: owed.throws } : { returned: owed.tree },
        );
        if (mismatch) {
          return mismatch;
        }
      }

      if (observed.unhandled !== 0) {
        return violation(
          at,
          `${observed.unhandled} rejections went unhandled`,
          "retention results",
        );
      }

      if ("throws" in owed) {
        const failed = differs(
          at,
          "retention results",
          {
            outcome: observed.outcome,
            reads: observed.reads,
            parsed: observed.parsed,
            sent: observed.sent,
          },
          { outcome: { error: owed.throws }, reads: owed.afterRead ? 1 : 0, parsed: [], sent: [] },
        );

        if (failed || owed.rejected === undefined) {
          return failed;
        }

        let difference =
          "No nonempty list matched link's refusal sentence in rejectedNames. " +
          "Check for an empty list or changed wording.";
        if (observed.named !== null) {
          difference =
            `Expected rejected options ${JSON.stringify(owed.rejected)}. ` +
            `Read the set ${JSON.stringify(observed.named)} after splitting link's list on ", ".`;
        }

        return differs(at, "retention results", observed.named, owed.rejected, difference);
      }

      if (!("returned" in observed.outcome)) {
        return violation(at, `the call threw ${observed.outcome.error}`, "retention results");
      }

      if (call.method === "link") {
        return (
          differs(at, "retention results", observed.sent, []) ??
          differs(
            at,
            "retention results",
            comparable(observed.outcome.returned!, owed),
            comparable(owed.tree, owed),
          )
        );
      }

      if (observed.sent.length !== 1) {
        return violation(
          at,
          `navigateByUrl was called ${observed.sent.length} times`,
          "retention results",
        );
      }

      const [sent] = observed.sent;

      return (
        differs(
          at,
          "retention results",
          comparable(sent.tree, owed),
          comparable(owed.tree, owed),
        ) ??
        differs(
          at,
          "retention results",
          { options: sent.options, identical: sent.identical, promise: observed.promise },
          { options: optionNames[call.options], identical: true, promise: true },
        )
      );
    }),
  calibrations: [
    {
      name: "the active child's own link is missing",
      law: "retention results",
      history: {
        constructed: "the active child links to itself and its parent with retained search",
      },
      corrupt: (trace) => trace.filter((entry) => entry.checkpoint !== "active 0"),
    },
    {
      name: "the active child returns its own link for the parent",
      law: "retention results",
      history: {
        constructed: "the active child links to itself and its parent with retained search",
      },
      corrupt: (trace) => {
        const own = trace.find((entry) => entry.checkpoint === "active 0");
        return trace.map((entry) =>
          entry.checkpoint === "active 1" ? { ...entry, value: own?.value } : entry,
        );
      },
    },
    namedCalibration(
      "state missing from a refusal that still names info",
      0,
      (names) => names.filter((name) => name !== "state"),
      "two behavior options whose names are ordinary words",
    ),
    namedCalibration(
      "the refusal corrects the caller's spelling instead of naming the key",
      0,
      () => ["replaceUrl"],
      "a key outside Angular's options and state beside replaceUrl in either order",
    ),
    namedCalibration(
      "the refusal drops only the key whose value is undefined",
      0,
      () => ["info"],
      "an own undefined option is present: state undefined and info",
    ),
    namedCalibration("no rejected option named", 1, () => []),
    namedCalibration("one of several rejected options named", 1, (names) => names.slice(1)),
    namedCalibration("an option the caller didn't pass named", 0, () => ["skipLocationChange"]),
    namedCalibration("a URL field named beside the rejected option", 0, (names) =>
      [...names, "search"].sort(),
    ),
    {
      name: "a wrapped promise",
      law: "retention results",
      history: { constructed: "a navigation with a whole search given undefined" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "call 0"
            ? { ...o, value: { ...(o.value as object), promise: false } }
            : o,
        ),
    },
    {
      name: "state and info copied",
      law: "retention results",
      history: { constructed: "a navigation with a whole search given undefined" },
      corrupt: (trace) =>
        trace.map((o) => {
          const value = o.value as { sent?: { identical: boolean }[] };

          return o.checkpoint === "call 0" && value.sent
            ? {
                ...o,
                value: { ...value, sent: value.sent.map((s) => ({ ...s, identical: false })) },
              }
            : o;
        }),
    },
    {
      name: "a navigation sent for an invalid record",
      law: "retention results",
      history: { constructed: "invalid search records" },
      corrupt: (trace) =>
        trace.map((o) => {
          const value = o.value as { sent?: unknown[] };

          return o.checkpoint === "call 0" && value.sent
            ? {
                ...o,
                value: {
                  ...value,
                  sent: [
                    {
                      tree: { segments: [], outlets: [], query: [], fragment: null },
                      options: [],
                      identical: true,
                    },
                  ],
                },
              }
            : o;
        }),
    },
    {
      name: "the stringifier's throw renamed",
      law: "retention results",
      history: { constructed: "a copy's stringifier throws" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "call 0"
            ? { ...o, value: { ...(o.value as object), outcome: { error: "Error" } } }
            : o,
        ),
    },
    {
      name: "an invalid caller read the current URL",
      law: "retention results",
      history: { constructed: "a caller's own failures" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "call 1" ? { ...o, value: { ...(o.value as object), reads: 1 } } : o,
        ),
    },
    {
      name: "a stray thenable rejection",
      law: "retention results",
      history: { constructed: "a thenable parse of a copied key" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "call 0" ? { ...o, value: { ...(o.value as object), unhandled: 1 } } : o,
        ),
    },
    {
      name: "a close that changed the URL",
      law: "retention results",
      history: { constructed: "a branch on and off the path, and a close" },
      corrupt: (trace) =>
        trace.map((o) => {
          const value = o.value as { sent?: { tree: object }[] };

          return o.checkpoint === "call 2" && value.sent
            ? {
                ...o,
                value: {
                  ...value,
                  sent: value.sent.map((s) => ({ ...s, tree: { ...s.tree, fragment: null } })),
                },
              }
            : o;
        }),
    },
  ],
});

/**
 * In the default history, call 0 refuses replaceUrl beside URL fields and call 1
 * refuses three options on a close.
 */
function namedCalibration(
  name: string,
  call: number,
  rename: (names: readonly string[]) => readonly string[],
  constructed = "behavior options refused by name beside URL fields",
) {
  return {
    name,
    law: "retention results",
    history: { constructed },
    corrupt: (trace: ReadonlyArray<Observation>): Observation[] =>
      trace.map((o) => {
        const value = o.value as { named?: readonly string[] | null };

        return o.checkpoint === `call ${call}` && value.named
          ? { ...o, value: { ...value, named: rename(value.named) } }
          : o;
      }),
  };
}
