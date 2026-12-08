/**
 * This oracle owns the declaration's promise that a search key it accepts is one Angular reads
 * back: `defineRoute` and `defineDestination` accept a search key exactly when Angular's URL
 * parser keeps it, and reject the rest as they reject a path name. It owns
 * `_core/src/route.ts#checkSearchKey`, and `_core/src/url.ts#createUrl` for the URL it reads.
 *
 * ```ts
 * defineRoute("s", { search: { q: stringParam } }) // createUrl → "/s?q=v", read back as { q: "v" }
 * defineRoute("s", { search: { [""]: stringParam } }) // → TypeError, as for a path name
 * defineRoute("s", { search: { __proto__: stringParam } }) // → TypeError
 * ```
 *
 * Angular's query parser keeps its pairs on a plain object, so a key it can't hold as an own
 * property is gone after parsing although `createUrl` wrote it: `?=v` and `?__proto__=v` both
 * parse to `{}`. Every other key, `constructor` and `toString` included, is an ordinary own key.
 *
 * The law. Declarable search keys: for every well-formed string, a declaration, by `defineRoute`
 * or `defineDestination`, accepts it as a search key exactly when Angular's parser can read it
 * back, so `""` and `__proto__` throw a TypeError at declaration, and an accepted key's value
 * comes back under that key (decision by Theophilos Matzavinos, 2026-12-07; SPEC §2 "Route
 * declarations").
 *
 * How the oracle knows: the model predicts from the key alone. The driver declares a route or a
 * destination with that key, calls `createUrl` with one value, and parses the URL with Angular 22.3's
 * `DefaultUrlSerializer`, the serializer `Router.parseUrl` uses. The grammar draws keys from
 * every well-formed string plus the two Angular drops and the names an object inherits.
 *
 * Limits: keys with a lone surrogate, which `createUrl` can't encode. The error's message, which
 * SPEC "Stability" calls illustrative.
 */
import "@angular/compiler";
import { DefaultUrlSerializer } from "@angular/router";
import { differs, oracleProperty, pass, type Observation } from "@tanstack/oracles";
import fc from "fast-check";
import { createUrl, defineDestination, defineRoute, stringParam } from "../_core/src/index.js";

const serializer = new DefaultUrlSerializer();

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}

function at(trace: ReadonlyArray<Observation>, checkpoint: string): unknown {
  return trace.find((o) => o.checkpoint === checkpoint)?.value;
}

const keyDraw = fc.record({
  key: fc.oneof(
    fc.constantFrom("", "__proto__", "constructor", "toString", "a=b", "+"),
    fc.string({ unit: "binary", maxLength: 6 }),
  ),
  value: fc.string({ unit: "binary", maxLength: 6 }),
  // Both declaration entry points check search keys.
  declaration: fc.constantFrom("route", "destination"),
});
type KeyHistory = typeof keyDraw extends fc.Arbitrary<infer H> ? H : never;
const unreadable = new Set(["", "__proto__"]);

oracleProperty({
  id: "declarable search keys read back",
  law: {
    statement:
      'For every well-formed string, a declaration accepts it as a search key exactly when Angular\'s URL parser can read it back: every string but "" and "__proto__", which throw a TypeError at declaration, as they do for a path name; an accepted key\'s value comes back under that key.',
    authority:
      'Decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-07: a search key Angular\'s parser drops, "" or "__proto__", is rejected at declaration like a path name (_core/src/path.ts).',
    limits:
      "Keys with a lone surrogate, which createUrl can't encode, aren't drawn; the error's message, which SPEC \"Stability\" calls illustrative, isn't judged.",
  },
  owns: ["_core/src/url.ts#createUrl", "_core/src/route.ts#checkSearchKey"],
  histories: {
    arbitrary: keyDraw,
    runs: 100,
    fixedSeeds: [1],
    states: ["empty key", "__proto__ key", "ordinary key", "destination"],
    constructed: [
      {
        name: "the empty key",
        enters: ["empty key"],
        build: (h: KeyHistory): KeyHistory => ({ ...h, key: "" }),
      },
      {
        name: "the __proto__ key",
        enters: ["__proto__ key"],
        build: (h: KeyHistory): KeyHistory => ({ ...h, key: "__proto__" }),
      },
      {
        name: "an ordinary key",
        enters: ["ordinary key"],
        build: (h: KeyHistory): KeyHistory => ({ ...h, key: "constructor" }),
      },
      {
        name: "the __proto__ key on a destination",
        enters: ["__proto__ key", "destination"],
        build: (h: KeyHistory): KeyHistory => ({
          ...h,
          key: "__proto__",
          declaration: "destination",
        }),
      },
    ],
  },
  model: (h) =>
    unreadable.has(h.key) ? { declare: "TypeError" } : { keys: [h.key], values: [h.value] },
  reached: (h) => {
    const states = [
      h.key === "" ? "empty key" : h.key === "__proto__" ? "__proto__ key" : "ordinary key",
    ];

    if (h.declaration === "destination") {
      states.push("destination");
    }

    return states;
  },
  driver: (h, observe) => {
    let route: object;
    const facts = { search: { [h.key]: stringParam } };

    try {
      if (h.declaration === "destination") {
        route = defineDestination("s", facts as never, "s");
      } else {
        route = defineRoute("s", facts as never);
      }
    } catch (error) {
      observe("declare", { declare: errorName(error) });

      return;
    }

    try {
      const tree = serializer.parse(
        createUrl(route as never, { search: { [h.key]: h.value } } as never),
      );

      observe("read", {
        keys: Object.keys(tree.queryParams),
        values: tree.queryParamMap.getAll(h.key),
      });
    } catch (error) {
      observe("read", { error: errorName(error) });
    }
  },
  check: (_h, trace, expected) =>
    differs("key", "declarable search keys", at(trace, "declare") ?? at(trace, "read"), expected) ??
    pass,
  calibrations: [
    {
      name: "an ordinary key read back empty",
      law: "declarable search keys",
      history: { constructed: "an ordinary key" },
      corrupt: (trace) =>
        trace.map((o) => (o.checkpoint === "read" ? { ...o, value: { keys: [], values: [] } } : o)),
    },
  ],
});
