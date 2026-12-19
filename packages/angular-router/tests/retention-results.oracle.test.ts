/**
 * The retention results law: what a handle's `link` and `navigate` return, send and throw, and
 * when: Angular's own promise, the caller's options as given, and each failure before or after
 * the one read of the current URL. It owns the handle's `resolve`, `composed`, `link` and
 * `navigate`, and `_core/src/url.ts#createUrl` and `withSearch`.
 *
 * The grammar, model and driver are `retention-oracle.ts`'s; the constructed histories, which
 * every retention law runs, and the opening account of what retention promises and how the
 * oracles know it are `retention-oracle-histories.ts`'s. This file holds the law, the states it
 * needs entered, its check and its calibrations.
 */
import "@angular/compiler";
import { differs, oracleProperty, violation } from "@tanstack/oracles";
import { driver, model, resolve } from "./retention-oracle.js";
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
  "refused: link with a behavior option",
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
      "For every call, a link that succeeds returns the composed tree (for a URL with no open outlet: the destination's URL, or for a close the URL unchanged; a branch keeps the current query and fragment on the anchor's path and drops them off it) and sends nothing; a navigation that succeeds sends that tree once with exactly the caller's behavior options, their values identical, and returns the very promise Angular's navigateByUrl returned; an invalid caller record, selector, close or URL value throws a TypeError, or a caller stringifier's own throw, before the current URL is read; a copied key whose parse returns a thenable throws a TypeError, and a copy's stringifier throws its own value, a TypeError for nonstring output or a URIError for ill-formed text, after one read; a failed call sends nothing and leaves no rejection unhandled.",
    authority,
    limits,
  },
  owns: [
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

      if (observed.unhandled !== 0) {
        return violation(
          at,
          `${observed.unhandled} rejections went unhandled`,
          "retention results",
        );
      }

      if ("throws" in owed) {
        return differs(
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
          {
            options: { none: [], replaceUrl: ["replaceUrl"], "state and info": ["info", "state"] }[
              call.options
            ],
            identical: true,
            promise: true,
          },
        )
      );
    }),
  calibrations: [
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
