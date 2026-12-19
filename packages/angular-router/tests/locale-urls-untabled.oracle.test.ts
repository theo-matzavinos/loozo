/**
 * This oracle owns `localeUrls(destination, values)` where no build injected a locale table: an
 * unlocalized build, a multi-locale `ng serve`, `ng test` and plain Node. It owns
 * `_core/src/locale-urls.ts#localeUrls`; the grammar, plan, model, driver and states are in
 * `locale-urls-oracle.ts`. This file never imports `locale-urls-oracle-table.ts`, so its package
 * instance reads no table.
 *
 * ```ts
 * localeUrls(product, { params: { productId: 42 } }) // → [] (frozen), productId's stringify run once
 * localeUrls(product, {}) // → TypeError, createUrl's message, before any stringify runs
 * ```
 *
 * Why check values that produce nothing? A call that fails in the localized build must fail in
 * `ng test` and plain Node too, so a test catches it before a release build does.
 *
 * The law. Translated document links without a table: for every target and values, `localeUrls`
 * returns a frozen empty list after one serialization pass that checks the values as `createUrl`
 * would, running an application stringifier once per param occurrence, catchall element and
 * present search value; a stringifier's own throw reaches the caller as the very value thrown and
 * a non-string output is a TypeError; a misuse is `createUrl`'s TypeError with `createUrl`'s
 * message before any stringifier runs; and anything but a genuine destination, a route included,
 * is `TypeError("Expected a genuine destination")` (SPEC §5 "URLs in every locale": "Without a
 * table it returns an empty list after checking the values as createUrl would").
 *
 * How the oracle knows: as in `locale-urls.oracle.test.ts`, with no table, so the model owes an
 * empty list and one pass, and with it the values the application stringifier is given in
 * document order: the caller's own, not stand-ins, so a value that fails in a localized build
 * fails here too. Forbidden options given as `undefined` are misuses here as well, and a declared
 * search record or fragment given as an own `undefined` is checked as one left out.
 *
 * Limits: the localized build's URLs (`locale-urls.oracle.test.ts`); which error a call with two
 * misuses throws; ill-formed Unicode, path stringifier output of "", "." or "..", and the
 * serialization rules beyond this grammar, which the `createUrl` oracles own.
 */
import { oracleProperty, type Observation } from "@tanstack/oracles";
import {
  child,
  decl,
  driver,
  expected,
  history,
  historyDraw,
  judge,
  param,
  reachedStates,
  resolve,
  word,
  type History,
} from "./locale-urls-oracle.js";

const law = "translated document links without a table";

const constructed = [
  {
    // A declared search record and fragment as an own undefined: no query pair and no `#`, an
    // application search value left unwritten, and the fragment's misuse twin below.
    name: "an own undefined search record and fragment",
    enters: [
      "values checked without a table",
      "own undefined search",
      "own undefined fragment",
      "app codec in path",
    ],
    build: (h: History): History =>
      history(h, {
        child: child({
          segments: [word("products"), param(0)],
          codecs: ["app", "string"],
          search: [{ key: "tag", codec: "app", array: true, presence: "present", values: ["x"] }],
          fragments: ["top"],
          fragment: 0,
        }),
        slots: { search: "undefined", fragment: "undefined" },
      }),
  },
  {
    name: "an empty fragment where only top is declared",
    enters: ["misuse rejected", "undeclared empty fragment"],
    build: (h: History): History =>
      history(h, {
        child: { ...h.child, outlet: false, fragments: ["top"] },
        misuse: "undeclared empty fragment",
      }),
  },
  {
    name: "a route without fragments given fragment: undefined",
    enters: ["misuse rejected", "fragment undefined without fragments"],
    build: (h: History): History =>
      history(h, {
        child: child({ segments: [word("products"), param(0)], codecs: ["app", "string"] }),
        misuse: "fragment undefined without fragments",
      }),
  },
  {
    name: "a root-level named outlet with an application stringifier",
    enters: ["values checked without a table", "root-level named outlet", "app codec in path"],
    build: (h: History): History =>
      history(h, {
        child: child({
          outlet: true,
          translated: true,
          segments: [word("products", "einstellungen"), param(0)],
          codecs: ["app", "string"],
        }),
      }),
  },
  {
    name: "a repeated placeholder, a catchall and duplicate search values",
    enters: [
      "values checked without a table",
      "repeated placeholder",
      "catchall",
      "duplicate search values",
      "app codec in path",
      "app codec in query",
    ],
    build: (h: History): History =>
      history(h, {
        child: child({
          segments: [param(0), word("items"), param(0)],
          codecs: ["app", "string"],
          catchall: true,
          catchallCodec: "app",
          catchallValues: ["x", "x"],
          search: [
            { key: "tag", codec: "app", array: true, presence: "present", values: ["x", "x"] },
          ],
        }),
      }),
  },
  {
    name: "an anchored branch below a pathless ancestor, translated words on both sides",
    enters: [
      "values checked without a table",
      "anchored branch",
      "pathless ancestor",
      "build words differ from authored",
      "translation that is another authored word",
      "prototype-named word",
    ],
    build: (h: History): History =>
      history(h, {
        ancestors: [
          decl(),
          decl({ segments: [word("items", "einstellungen"), param(0)], translated: true }),
        ],
        child: child({ outlet: true, translated: true, segments: [word("__proto__")] }),
      }),
  },
  {
    name: "an empty catchall and an empty fragment",
    enters: ["values checked without a table", "empty catchall", "empty fragment"],
    build: (h: History): History =>
      history(h, {
        child: child({
          segments: [word("toString")],
          catchall: true,
          catchallValues: [],
          fragments: ["", "top"],
          fragment: 0,
        }),
      }),
  },
  {
    name: "the root destination with a fragment",
    enters: ["values checked without a table", "root destination", "fragment"],
    build: (h: History): History =>
      history(h, { child: child({ fragments: ["top"], fragment: 0 }) }),
  },
  {
    name: "a stringifier that throws on its second call",
    enters: ["codec throws"],
    build: (h: History): History =>
      history(h, {
        child: child({ segments: [param(0), param(1)], codecs: ["app", "app"] }),
        script: { call: 2, kind: "throws" },
      }),
  },
  {
    name: "a non-string from the stringifier",
    enters: ["non-string output"],
    build: (h: History): History =>
      history(h, {
        child: child({ segments: [param(0)], codecs: ["app", "string"] }),
        script: { call: 1, kind: "returns a number" },
      }),
  },
  {
    name: "scalar params and search values through the application stringifier",
    enters: ["values checked without a table", "app codec in path", "app codec in query"],
    build: (h: History): History =>
      history(h, {
        child: child({
          segments: [param(0), word("items"), param(1)],
          codecs: ["app", "app"],
          values: ["@", "é"],
          search: [
            { key: "q", codec: "app", array: false, presence: "present", values: ["1+1=2"] },
            { key: "tag", codec: "app", array: true, presence: "present", values: ["x", "a b"] },
          ],
        }),
      }),
  },
  {
    // An inherited search key makes the same call valid on the anchor, isolating the outlet check.
    name: "an own undefined search in an outlet below an anchor with search",
    enters: ["misuse rejected", "search undefined on a branch"],
    build: (h: History): History =>
      history(h, {
        ancestors: [
          decl({
            segments: [word("products")],
            search: [{ key: "q", codec: "app", array: false, presence: "omitted", values: [] }],
          }),
        ],
        child: { ...h.child, outlet: true },
        misuse: "search undefined on a branch",
      }),
  },
  {
    name: "a branch given search: undefined",
    enters: ["misuse rejected", "search undefined on a branch"],
    build: (h: History): History =>
      history(h, {
        child: child({ outlet: true, segments: [param(0)], codecs: ["app", "string"] }),
        misuse: "search undefined on a branch",
      }),
  },
  {
    name: "a branch given fragment: undefined",
    enters: ["misuse rejected", "fragment undefined on a branch"],
    build: (h: History): History =>
      history(h, {
        child: child({ outlet: true, segments: [param(0)], codecs: ["app", "string"] }),
        misuse: "fragment undefined on a branch",
      }),
  },
  {
    name: "a route without params given params: undefined",
    enters: ["misuse rejected", "params undefined without path params"],
    build: (h: History): History =>
      history(h, {
        child: child({ segments: [word("products")] }),
        misuse: "params undefined without path params",
      }),
  },
  {
    name: "a route without search given search: undefined",
    enters: ["misuse rejected", "search undefined without search"],
    build: (h: History): History =>
      history(h, {
        child: child({ segments: [word("products"), param(0)], codecs: ["app", "string"] }),
        misuse: "search undefined without search",
      }),
  },
  {
    name: "a missing param beside a stringifier scripted to throw first",
    enters: ["misuse rejected"],
    build: (h: History): History =>
      history(h, {
        child: child({ segments: [param(0), param(1)], codecs: ["app", "app"] }),
        misuse: "missing param",
        script: { call: 1, kind: "throws" },
      }),
  },
  {
    name: "a destination's path text for a destination",
    enters: ["nongenuine target"],
    build: (h: History): History =>
      history(h, { child: child({ segments: [word("products")] }), target: "text" }),
  },
];

function rewrite(checkpoint: string, change: (value: never) => unknown) {
  return (trace: ReadonlyArray<Observation>): Observation[] =>
    trace.map((o) => (o.checkpoint === checkpoint ? { ...o, value: change(o.value as never) } : o));
}

const emptyList = { urls: [], frozen: true };

oracleProperty({
  id: "localeUrls without a table",
  law: {
    statement:
      "Without a locale table, for every target and values, localeUrls returns a frozen empty list after one serialization pass that checks the values as createUrl would (a search record or fragment the primary destination declares, passed as an own undefined, as one left out), running an application stringifier once per param occurrence, catchall element and present search value; a stringifier's own throw reaches the caller unchanged and a non-string output is a TypeError; a misuse is createUrl's TypeError and message before any stringifier runs; anything but a genuine destination is TypeError('Expected a genuine destination').",
    authority:
      'SPEC §5 "URLs in every locale" ("Without a table it returns an empty list after checking the values as createUrl would") and "Input typing and runtime boundary"; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-17: the translated document links law; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: an explicitly undefined search object or fragment counts as omitted where the destination declares that slot, and forbidden fields still throw.',
    limits:
      "The localized build's URLs (the tabled localeUrls oracle); which error two misuses throw; ill-formed Unicode, empty or dot path stringifier output and serialization beyond this grammar (createUrl oracles).",
  },
  owns: ["_core/src/locale-urls.ts#localeUrls"],
  histories: {
    arbitrary: historyDraw,
    runs: 100,
    fixedSeeds: [1],
    states: [
      "values checked without a table",
      "nongenuine target",
      "misuse rejected",
      "params undefined without path params",
      "search undefined without search",
      "search undefined on a branch",
      "fragment undefined on a branch",
      "fragment undefined without fragments",
      "undeclared empty fragment",
      "own undefined search",
      "own undefined fragment",
      "codec throws",
      "non-string output",
      "root-level named outlet",
      "anchored branch",
      "pathless ancestor",
      "build words differ from authored",
      "translation that is another authored word",
      "prototype-named word",
      "repeated placeholder",
      "catchall",
      "empty catchall",
      "duplicate search values",
      "app codec in path",
      "app codec in query",
      "fragment",
      "empty fragment",
      "root destination",
    ],
    constructed,
  },
  resolve,
  model: (plan) => expected(plan, undefined),
  reached: (plan) => reachedStates(plan, undefined),
  driver,
  check: (_plan, trace, owed) => judge(law, trace, owed),
  calibrations: [
    {
      name: "the values left unchecked",
      law,
      history: { constructed: "a repeated placeholder, a catchall and duplicate search values" },
      corrupt: rewrite("calls", () => 0),
    },
    {
      name: "another value checked in place of the caller's",
      law,
      history: {
        constructed: "scalar params and search values through the application stringifier",
      },
      corrupt: rewrite("inputs", (inputs: string[]) => inputs.map(() => "wrong")),
    },
    {
      name: "a stringifier call after the failing one",
      law,
      history: { constructed: "a stringifier that throws on its second call" },
      corrupt: rewrite("inputs", (inputs: string[]) => [...inputs, inputs[0]]),
    },
    {
      name: "an undefined forbidden option accepted",
      law,
      history: { constructed: "a route without params given params: undefined" },
      corrupt: rewrite("localeUrls", () => emptyList),
    },
    {
      name: "a list that isn't frozen",
      law,
      history: { constructed: "a root-level named outlet with an application stringifier" },
      corrupt: rewrite("localeUrls", () => ({ ...emptyList, frozen: false })),
    },
    {
      name: "a stringifier's throw swallowed",
      law,
      history: { constructed: "a stringifier that throws on its second call" },
      corrupt: rewrite("localeUrls", () => emptyList),
    },
    {
      name: "a non-string accepted",
      law,
      history: { constructed: "a non-string from the stringifier" },
      corrupt: rewrite("localeUrls", () => emptyList),
    },
    {
      name: "a misuse accepted",
      law,
      history: { constructed: "a missing param beside a stringifier scripted to throw first" },
      corrupt: rewrite("localeUrls", () => emptyList),
    },
    {
      name: "a nongenuine target accepted",
      law,
      history: { constructed: "a destination's path text for a destination" },
      corrupt: rewrite("localeUrls", () => emptyList),
    },
  ],
});
