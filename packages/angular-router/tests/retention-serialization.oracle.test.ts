/**
 * The retention serialization law: the exact URL text a handle hands Angular's parser when it
 * adds copies to the caller's URL, and the caller's values read and stringified once. It owns
 * `_core/src/url.ts#withSearch` and `createUrl`, and the handle's `resolve`, `composed`, `link`
 * and `navigate`. `retention-merge` judges `withSearch` directly on inputs a handle never gives it.
 *
 * The grammar, model and driver are `retention-oracle.ts`'s; the constructed histories, which
 * every retention law runs, and the opening account of what retention promises and how the
 * oracles know it are `retention-oracle-histories.ts`'s. This file holds the law, the states it
 * needs entered, its check and its calibrations.
 */
import "@angular/compiler";
import { differs, oracleProperty, violation } from "@tanstack/oracles";
import { driver, model, resolve } from "./retention-oracle.js";
import { authority, eachCall, histories, limits, reached } from "./retention-oracle-histories.js";

const serializationStates = [
  "integer-like keys",
  "encoded key",
  "interleaved pairs",
  "repeated values",
  "fragment written",
  "fragment undefined omitted",
  "fragment and copies",
  "empty value",
  "getter entry",
  "copied falsy value",
  "copied undefined element",
  "canonicalized copy",
];

oracleProperty({
  id: "retention serialization",
  law: {
    statement:
      "For every admitted call that opens a destination, the URL the handle hands Angular's parser is exactly the destination's path, then ? and every caller pair and every copied pair in one order of keys by UTF-16 code units, each key's values in order, then # and the caller's fragment when one is given (a fragment given undefined is none), where each path segment, key, value and fragment is spelled as its UTF-8 bytes, each %HH in uppercase hex except ASCII letters, digits and - _ . ! ~ * '; a copy is the parsed value written by its codec, and the caller's values are each read once and stringified once, as createUrl alone would, whatever is copied. A branch is its exact URL below its anchor, with no query.",
    authority,
    limits,
  },
  owns: [
    "_core/src/url.ts#withSearch",
    "_core/src/url.ts#createUrl",
    "_generated/src/index.ts#resolve",
    "_generated/src/index.ts#composed",
    "_generated/src/index.ts#link",
    "_generated/src/index.ts#navigate",
  ],
  histories: histories(serializationStates),
  resolve,
  model: (plan) => model(plan),
  reached,
  driver: (plan, observe) => driver(plan, observe, false),
  check: (_plan, trace, expected) =>
    eachCall(trace, expected, "retention serialization", (observed, owed, at) => {
      if ("throws" in owed) {
        return undefined;
      }

      if (!("returned" in observed.outcome)) {
        return violation(at, `the call threw ${observed.outcome.error}`, "retention serialization");
      }

      return (
        differs(
          at,
          "retention serialization",
          observed.parsed,
          owed.url === null ? [] : [owed.url],
        ) ??
        differs(at, "retention serialization", observed.stringified, owed.stringified) ??
        (owed.getter
          ? differs(at, "retention serialization", observed.getter, { reads: 1, receiver: true })
          : undefined)
      );
    }),
  calibrations: [
    {
      name: "the caller's text codec writes the retained key instead",
      law: "retention serialization",
      history: { constructed: "caller and copied keys interleave in code unit order" },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint !== "call 0") {
            return o;
          }

          const value = o.value as { stringified: [string, string, unknown][] };
          const changed = value.stringified.map(([source, kind, input]) => [
            source === "O.search.10" ? "O.search.9" : source,
            kind,
            input,
          ]);

          return { ...o, value: { ...value, stringified: changed } };
        }),
    },
    {
      name: "copies appended after the caller's pairs",
      law: "retention serialization",
      history: { constructed: "caller and copied keys interleave in code unit order" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "call 0"
            ? {
                ...o,
                value: {
                  ...(o.value as object),
                  parsed: ["/o?9=&%C3%A9=acme&%C3%A9=a%20b&10=%2541&a%20b=%C3%A9#f"],
                },
              }
            : o,
        ),
    },
    {
      name: "escapes in lowercase",
      law: "retention serialization",
      history: { constructed: "caller and copied keys interleave in code unit order" },
      corrupt: (trace) =>
        trace.map((o) => {
          const value = o.value as { parsed?: string[] };

          return o.checkpoint === "call 0" && value.parsed
            ? {
                ...o,
                value: {
                  ...value,
                  parsed: value.parsed.map((url) =>
                    url.replace(/%[0-9A-F]{2}/g, (escape) => escape.toLowerCase()),
                  ),
                },
              }
            : o;
        }),
    },
    {
      name: "a caller value stringified twice",
      law: "retention serialization",
      history: { constructed: "an order link copies every retained key" },
      corrupt: (trace) =>
        trace.map((o) => {
          const value = o.value as { stringified?: unknown[] };

          return o.checkpoint === "call 0" && value.stringified
            ? {
                ...o,
                value: {
                  ...value,
                  stringified: [...value.stringified, ["G.params.id", "hazard", "7"]],
                },
              }
            : o;
        }),
    },
    {
      name: "a getter read again on a merged copy",
      law: "retention serialization",
      history: { constructed: "caller and copied keys interleave in code unit order" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "call 0"
            ? { ...o, value: { ...(o.value as object), getter: { reads: 2, receiver: false } } }
            : o,
        ),
    },
  ],
});
