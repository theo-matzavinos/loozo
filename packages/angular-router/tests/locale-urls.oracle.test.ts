/**
 * This oracle owns the document links `localeUrls(destination, values)` gives in a localized
 * build: one per locale of the build's table, each under its locale's base with that locale's
 * words, and how it fails. It owns `_core/src/locale-urls.ts#localeUrls`; the grammar, plan,
 * model, driver and states are in `locale-urls-oracle.ts`, and `locale-urls-oracle-table.ts`
 * installs the table this file's package instance reads.
 *
 * ```ts
 * localeUrls(product, { params: { productId: "a b" } })
 * // → [{ locale: "en", url: "/en/products/a%20b" }, { locale: "de", url: "/produkte/a%20b" }, …]
 * localeUrls(chat, { params: { id: "7" } }) // a root-level named outlet → "/(chat:…/7)" under each base
 * localeUrls({ ...product }, values) // → TypeError("Expected a genuine destination")
 * ```
 *
 * What a link is built from: the authored word of each static segment, never the text the
 * running build compiled in, because a German build's `createUrl` writes German words but its
 * English link must not. So each locale's text comes from the table by the authored word, for
 * inherited, anchor and group segments alike, and a translation that is itself another authored
 * word ("items" → "products" beside "products" → "produkte") is applied once.
 *
 * The law. Translated document links: for every genuine destination, chain and values in a
 * localized build, `localeUrls` returns, frozen, one entry per table locale in table order:
 * that locale's base href as written, with a `/` added when it has none, joined with `createUrl`'s
 * serialization of the destination with every static segment's text replaced by the locale's
 * text for its authored word, values kept as given and every component spelled as its UTF-8
 * bytes, `%HH` in uppercase hex with letters, digits and `-_.!~*'` literal. Each locale is one
 * serialization pass, which runs an application stringifier once per param occurrence, catchall
 * element and present search value. A stringifier's own throw reaches the caller as the very
 * value thrown, and a non-string output is a TypeError, in whichever locale's pass it happens. A
 * misuse is `createUrl`'s TypeError with `createUrl`'s message before any stringifier runs, and
 * anything but a genuine destination, a route included, is `TypeError("Expected a genuine
 * destination")` (SPEC §5 "URLs in every locale", "Serialization", "Input typing and runtime
 * boundary").
 *
 * How the oracle knows: the model writes each URL from the plan and the table alone, with its
 * own UTF-8 encoder and spelling table, and walks the passes in document order to owe the values
 * the application stringifier is given, each in its call's place; that codec writes its call
 * number beside the value, so a URL also shows which pass wrote it (`locale-urls-oracle.ts`
 * explains the codec). The driver declares the chain with `defineDestination`, the build's text
 * beside the authored words where the plan translates, and records the URLs, whether the list
 * and its entries are frozen, the stringifier's calls and the values it was given, the error's
 * class by prototype and message, whether it is the codec's own throw, and what `createUrl` says
 * about the same call. Forbidden options are tried absent-looking too: `search: undefined` on a
 * branch or a searchless route, `fragment: undefined` on a branch or a destination naming no
 * fragment, `params: undefined` without path params. A search record or fragment the primary
 * destination declares is also passed as an own `undefined`, which writes nothing, like one left
 * out.
 *
 * Limits: one table per file, because `_core` reads it once when it evaluates. The table is
 * installed as a global where a build has Angular's `define` put it; the router's and Launch's
 * real localized builds witness that handoff, the switcher and the alternates. The table's own
 * construction is `locale-table.oracle.test.ts`'s, and the untabled file owns the empty list.
 * Outside this law: the spelling Angular's `RouterLink` writes, which is not this function; which
 * error a call with two misuses throws; ill-formed Unicode, path stringifier output of "", "." or
 * "..", and the serialization rules beyond this grammar, which the `createUrl` oracles own.
 */
// First: it installs the table before anything below loads _core, which reads it once.
import { fixedTable } from "./locale-urls-oracle-table.js";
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

const law = "translated document links";

// Each sets the whole chain; the generated history gives only its outlet name.
const constructed = [
  {
    // A declared search record and fragment as an own undefined: no query pair and no `#`, an
    // application search value left unwritten, and the fragment's misuse twin below.
    name: "an own undefined search record and fragment",
    enters: ["urls written", "own undefined search", "own undefined fragment", "app codec in path"],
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
    name: "a root-level named outlet whose build words differ from the authored ones",
    enters: [
      "urls written",
      "root-level named outlet",
      "build words differ from authored",
      "prototype-named word",
      "app codec in path",
    ],
    build: (h: History): History =>
      history(h, {
        child: child({
          outlet: true,
          translated: true,
          segments: [word("products", "einstellungen"), param(0), word("__proto__")],
          codecs: ["app", "string"],
          values: ["a b", "x"],
        }),
      }),
  },
  {
    name: "an anchored branch below a pathless ancestor, words on both sides",
    enters: [
      "urls written",
      "anchored branch",
      "pathless ancestor",
      "translation that is another authored word",
      "build words differ from authored",
      "prototype-named word",
    ],
    build: (h: History): History =>
      history(h, {
        ancestors: [
          decl(),
          decl({ segments: [word("items", "einstellungen"), param(0)], translated: true }),
        ],
        child: child({
          outlet: true,
          translated: true,
          segments: [word("über", "ueber"), word("constructor")],
        }),
      }),
  },
  {
    name: "a repeated placeholder, a catchall, duplicate search values and a fragment",
    enters: [
      "urls written",
      "repeated placeholder",
      "catchall",
      "duplicate search values",
      "app codec in path",
      "app codec in query",
      "fragment",
      "prototype-named word",
    ],
    build: (h: History): History =>
      history(h, {
        child: child({
          segments: [param(0), word("constructor"), param(0)],
          codecs: ["app", "string"],
          values: ["😀", "x"],
          catchall: true,
          catchallCodec: "app",
          catchallValues: ["a b", "a b"],
          search: [
            { key: "tag", codec: "app", array: true, presence: "present", values: ["x", "x"] },
            { key: "Z", codec: "string", array: false, presence: "present", values: ["é"] },
          ],
          fragments: ["a b"],
          fragment: 0,
        }),
      }),
  },
  {
    name: "an empty catchall and an empty fragment after a translated prototype name",
    enters: ["urls written", "empty catchall", "empty fragment", "prototype-named word"],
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
    name: "the root destination",
    enters: ["urls written", "root destination"],
    build: (h: History): History => history(h, {}),
  },
  {
    name: "a stringifier that throws in the third locale",
    enters: ["codec throws", "codec fails in a later locale"],
    build: (h: History): History =>
      history(h, {
        child: child({ segments: [param(0)], codecs: ["app", "string"] }),
        script: { call: 3, kind: "throws" },
      }),
  },
  {
    name: "a non-string from the last locale's stringifier",
    enters: ["non-string output", "codec fails in a later locale"],
    build: (h: History): History =>
      history(h, {
        child: child({ segments: [param(0)], codecs: ["app", "string"] }),
        script: { call: 4, kind: "returns a number" },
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
    name: "an extra param beside a stringifier scripted to throw first",
    enters: ["misuse rejected"],
    build: (h: History): History =>
      history(h, {
        child: child({ segments: [param(0)], codecs: ["app", "string"] }),
        misuse: "extra param",
        script: { call: 1, kind: "throws" },
      }),
  },
  {
    name: "a spread copy of a destination",
    enters: ["nongenuine target"],
    build: (h: History): History =>
      history(h, { child: child({ segments: [word("products")] }), target: "spread" }),
  },
  {
    name: "a route for a destination",
    enters: ["nongenuine target"],
    build: (h: History): History =>
      history(h, { child: child({ segments: [word("products")] }), target: "route" }),
  },
];

interface Written {
  urls: { locale: string; url: string }[];
  frozen: boolean;
}

function rewrite(checkpoint: string, change: (value: never) => unknown) {
  return (trace: ReadonlyArray<Observation>): Observation[] =>
    trace.map((o) => (o.checkpoint === checkpoint ? { ...o, value: change(o.value as never) } : o));
}

function rewriteUrls(change: (entry: { locale: string; url: string }) => string) {
  return rewrite("localeUrls", (written: Written) => ({
    ...written,
    urls: written.urls.map((entry) => ({ ...entry, url: change(entry) })),
  }));
}

oracleProperty({
  id: "localeUrls in a localized build",
  law: {
    statement:
      "For every genuine destination, chain and values in a localized build, localeUrls returns, frozen, one entry per table locale in table order: the locale's base href as written, a / added when it has none, joined with createUrl's serialization of the destination with every static segment's text replaced by the locale's text for its authored word (inherited, anchor and group segments included, never the build's text), values kept as given (a search record or fragment the primary destination declares, passed as an own undefined, writes nothing) and spelled as UTF-8 %HH in uppercase hex with letters, digits and -_.!~*' literal; each locale is one serialization pass that runs an application stringifier once per param occurrence, catchall element and present search value; a stringifier's own throw reaches the caller unchanged and a non-string output is a TypeError in whichever pass; a misuse is createUrl's TypeError and message before any stringifier runs; anything but a genuine destination is TypeError('Expected a genuine destination').",
    authority:
      'SPEC §5 "URLs in every locale", "Serialization" and "Input typing and runtime boundary"; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-17: the translated document links law; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: an explicitly undefined search object or fragment counts as omitted where the destination declares that slot, and forbidden fields still throw.',
    limits:
      "One fixed table per file, read once when _core evaluates, and installed as a global rather than by Angular's define, which the router's and Launch's real localized builds witness; the table's construction (locale-table oracle); Angular's RouterLink spelling; which error two misuses throw; ill-formed Unicode, empty or dot path stringifier output and serialization beyond this grammar (createUrl oracles).",
  },
  owns: ["_core/src/locale-urls.ts#localeUrls"],
  histories: {
    arbitrary: historyDraw,
    runs: 100,
    fixedSeeds: [1],
    states: [
      "urls written",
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
      "codec fails in a later locale",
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
  // The table becomes its lookup maps once, not on every call.
  work: { ratio: 1 },
  resolve,
  model: (plan) => expected(plan, fixedTable),
  reached: (plan) => reachedStates(plan, fixedTable),
  driver,
  check: (_plan, trace, owed) => judge(law, trace, owed),
  calibrations: [
    {
      name: "lowercase hex",
      law,
      history: {
        constructed: "a repeated placeholder, a catchall, duplicate search values and a fragment",
      },
      corrupt: rewriteUrls(({ url }) => url.replace(/%[0-9A-F]{2}/g, (hex) => hex.toLowerCase())),
    },
    {
      name: "the base re-encoded",
      law,
      history: {
        constructed: "a root-level named outlet whose build words differ from the authored ones",
      },
      corrupt: rewriteUrls(({ url }) => url.replace("a@b%20c", "a%40b%2520c")),
    },
    {
      name: "the build's word where the locale keeps the authored one",
      law,
      history: {
        constructed: "a root-level named outlet whose build words differ from the authored ones",
      },
      corrupt: rewriteUrls(({ locale, url }) =>
        locale === "en" ? url.replace("products", "einstellungen") : url,
      ),
    },
    {
      name: "a translation applied twice",
      law,
      history: { constructed: "an anchored branch below a pathless ancestor, words on both sides" },
      corrupt: rewriteUrls(({ locale, url }) =>
        locale === "de" ? url.replace("products", "produkte") : url,
      ),
    },
    {
      name: "the anchor dropped from a branch",
      law,
      history: { constructed: "an anchored branch below a pathless ancestor, words on both sides" },
      corrupt: rewriteUrls(({ url }) => url.replace(/\/[^/]*\/x\/\(/, "/(")),
    },
    {
      name: "the last locale dropped",
      law,
      history: { constructed: "the root destination" },
      corrupt: rewrite("localeUrls", (written: Written) => ({
        ...written,
        urls: written.urls.slice(0, -1),
      })),
    },
    {
      name: "a list that isn't frozen",
      law,
      history: { constructed: "the root destination" },
      corrupt: rewrite("localeUrls", (written: Written) => ({ ...written, frozen: false })),
    },
    {
      name: "one stringifier pass for every locale",
      law,
      history: {
        constructed: "a repeated placeholder, a catchall, duplicate search values and a fragment",
      },
      corrupt: rewrite("calls", (calls: number) => calls / fixedTable.locales.length),
    },
    {
      name: "other values given to the stringifier, as many calls",
      law,
      history: {
        constructed: "a repeated placeholder, a catchall, duplicate search values and a fragment",
      },
      corrupt: rewrite("inputs", (inputs: string[]) => inputs.map(() => "wrong")),
    },
    {
      name: "the stringifier inputs in reverse order within each pass",
      law,
      history: {
        constructed: "a repeated placeholder, a catchall, duplicate search values and a fragment",
      },
      corrupt: rewrite("inputs", (inputs: string[]) => [...inputs].reverse()),
    },
    {
      name: "a stringifier call after the failing one",
      law,
      history: { constructed: "a stringifier that throws in the third locale" },
      corrupt: rewrite("inputs", (inputs: string[]) => [...inputs, inputs[0]]),
    },
    {
      name: "an undefined forbidden option accepted",
      law,
      history: { constructed: "a branch given search: undefined" },
      corrupt: rewrite("localeUrls", () => ({ urls: [], frozen: true })),
    },
    {
      name: "the stringifier's throw wrapped",
      law,
      history: { constructed: "a stringifier that throws in the third locale" },
      corrupt: rewrite("localeUrls", (caught: object) => ({ ...caught, identical: false })),
    },
    {
      name: "a misuse with its own message",
      law,
      history: { constructed: "an extra param beside a stringifier scripted to throw first" },
      corrupt: rewrite("localeUrls", (caught: object) => ({ ...caught, message: "Bad values" })),
    },
    {
      name: "a route's message for a destination",
      law,
      history: { constructed: "a route for a destination" },
      corrupt: rewrite("localeUrls", (caught: object) => ({
        ...caught,
        message: "Expected a genuine route or destination from this package instance",
      })),
    },
  ],
});
