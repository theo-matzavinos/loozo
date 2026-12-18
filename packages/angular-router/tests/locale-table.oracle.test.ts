/**
 * This oracle owns the locale table the router's and Launch's builders hand to Angular: which
 * builds and dev servers get one and what it lists (`localeTable`), how it joins the
 * application's own `define` (`withLocaleTable`, `checkDefine`), and the warnings serve and build
 * log about it (`localeTableWarnings`, `changedTableWarning`), all in
 * `src/builders/locale-table.ts`.
 *
 * ```ts
 * localeTable({ i18n, baseHref: "/app/", localize: ["de"], words }) // → every configured locale in order, each base Angular gives it, only changed words sorted
 * localeTable({ i18n, baseHref: "/app/", localize: ["de"], served: true, words }) // → de at "/app/", the others at their production bases
 * withLocaleTable(JSON.parse('{"__proto__":"\\"p\\"","a":"1"}'), table) // → own __proto__ and a kept, loozoRouterLocales added as the table's JSON
 * localeTableWarnings(table) // → one warning per relative base, naming its locale and base
 * changedTableWarning(started, current) // → "Locale words changed (route.segment.x in de, …). Links from localeUrls keep …"
 * ```
 *
 * Why does `"__proto__"` need saying? An application's `define` is parsed from `angular.json`,
 * so `{ "__proto__": "\"p\"" }` arrives as an own key that Angular replaces like any other. Copying
 * it by assignment onto a fresh object calls the inherited `__proto__` setter instead, which
 * drops a string silently, so the application's constant reaches the bundle unreplaced.
 *
 * Three parts decide the observations. The *selection*: a build gets a table for `localize: true`
 * or a nonempty list, a dev server only for a list of exactly one locale. The *bases*: every
 * locale Angular's i18n options list, in their order, gets the base Angular 22.3's
 * `getLocaleBaseHref` gives it, the build's `baseHref` (else `/`) where Angular gives none, and
 * the served locale of a dev server the build's flat base. The *words*: each locale's catalog text
 * for a route word, listed only where it differs from the word, in the word's code-unit order.
 *
 * The laws. *Table selection and contents*: for every supported project configuration,
 * `localize` value and validated set of words, `localeTable` returns a table exactly when the
 * mode requires one, listing every configured locale in order with its base and only its changed
 * words (SPEC §12 "Locales", "Base hrefs", "Words"; SPEC §13 item 10). *Options and warnings*: for
 * every table and application `define`, the merge keeps each own entry as it is and adds the
 * table's JSON under `loozoRouterLocales`, both checks refuse a `define` that already holds that
 * key with the specified message, the input stays unchanged, and the warnings name each relative
 * base with its locale, and the first three changed words' message ids with their locales and how
 * many more changed, against the table serve started with (SPEC §12, §13 item 10).
 *
 * How the oracle knows: the selection model reads `localize` and `served` from the plan; the base
 * model asks the installed Angular for its normalized i18n options and `getLocaleBaseHref`, the
 * function SPEC §12 names as the authority, and supplies the fallback and flat bases itself; the
 * words model filters and sorts the plan's catalog text. Definitions are built with `JSON.parse`,
 * as Angular reads them, so `__proto__` stays an own key in the input. The driver imports the
 * source functions and records tables, own entries with their raw values (a `"true"` string and
 * `true` differ), the input's entries after the calls, and messages as data.
 *
 * The grammar draws only configurations Angular accepts. Two locales Angular inlines may not share
 * a subPath, so a draw that gives them one keeps it for the first in configuration order and drops
 * the later one's (`distinctInlinedPaths`); a locale it doesn't inline keeps a shared subPath, and
 * a state checks that it does. Malformed metadata, such as a numeric `baseHref` or a `null`
 * translation, is outside the grammar. The router's options reader can reject it before the
 * build reaches Angular. `locale-table.test.mjs` checks how the table handles malformed fields
 * and calls Angular's i18n normalizer separately to check its diagnostics.
 *
 * Limits: the build and serve handoffs that call these functions (the router's and Launch's
 * harness and real-build suites own those; Angular's dev server then assigns serve definitions
 * onto a build target's own `define`, which can drop a serve-only `__proto__`, and that isn't this
 * handoff), malformed i18n (above), and the warnings' wording beyond what the check names: a
 * relative warning's locale and base, the changed warning's ids, count and restart guidance.
 */
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import fc from "fast-check";
import {
  differs,
  oracleProperty,
  pass,
  violation,
  type Observation,
  type Verdict,
} from "@tanstack/oracles";
import {
  changedTableWarning,
  checkDefine,
  localeTable,
  localeTableWarnings,
  withLocaleTable,
  type LocaleTable,
} from "../src/builders/locale-table.js";

// ---------------------------------------------------------------------------------------------
// The trusted base: Angular 22.3's own i18n normalization and base function, which SPEC §12
// names as what the table's bases equal. Shipped code can't import them; a test can.

const require = createRequire(import.meta.url);
const angular = dirname(require.resolve("@angular/build/package.json"));
const { createI18nOptions } = require("@angular/build/private") as {
  createI18nOptions: (
    metadata: Record<string, unknown>,
    inline: boolean | string[],
    logger: undefined,
    ssr: boolean,
  ) => { locales: Record<string, unknown> };
};
// Not in the package exports: loaded by its file path, as locale-table.test.mjs does.
const { getLocaleBaseHref } = require(join(angular, "src/builders/application/options.js")) as {
  getLocaleBaseHref: (
    baseHref: string | undefined,
    i18n: { locales: Record<string, unknown> },
    locale: string,
  ) => string | undefined;
};

// ---------------------------------------------------------------------------------------------
// Law A's grammar: an `i18n` configuration Angular accepts, a build `baseHref`, a `localize`
// value, build or serve, and each locale's validated catalog text for the route words.

// Bases a locale or the source may name: absolute, root-relative, the root, relative, a domain
// and the empty suffix, with and without a trailing slash.
const localeBases = [
  "/x/",
  "",
  "/",
  "https://example.de/",
  "http://example.fr/",
  "http:/relative/",
  "rel/",
  "/y",
  "z",
] as const;
// Angular accepts letters, digits, hyphens and underscores; "" is the empty suffix.
const subPaths = ["", "deutsch", "pt_1", "A-b"] as const;
const buildBases = [
  "none",
  "",
  "/",
  "/app/",
  "/app",
  "app/",
  "app",
  "https://cdn.example/app/",
  "http://cdn.example/app/",
  "http:/relative/",
  "//cdn.example/app/",
] as const;
const translationCodes = ["de", "fr", "pt-BR"] as const;
// Route words: a prototype-named one, a non-ASCII one, ones whose code-unit order isn't a
// case-folded or locale order.
const vocabulary = ["products", "__proto__", "constructor", "über", "Zeta", "alpha", "toString"];
const texts = ["produkte", "prototyp", "konstrukt", "ueber", "zeta", "Alpha", "products"];

const sourceDraw = fc.record({
  form: fc.constantFrom("absent", "code", "object"),
  code: fc.constantFrom("en", "en-GB"),
  named: fc.boolean(),
  baseHref: fc.option(fc.constantFrom(...localeBases)),
  subPath: fc.option(fc.constantFrom(...subPaths)),
});

const translationDraw = fc.record({
  code: fc.constantFrom(...translationCodes),
  form: fc.constantFrom("file", "files", "object"),
  baseHref: fc.option(fc.constantFrom(...localeBases)),
  subPath: fc.option(fc.constantFrom(...subPaths)),
});

const wordDraw = fc.record({
  // An index into the translation codes, or past them: a locale the configuration doesn't have.
  locale: fc.nat(3),
  word: fc.constantFrom(...vocabulary),
  text: fc.constantFrom(...texts),
  unchanged: fc.boolean(),
});

const tableDraw = fc.record({
  i18n: fc.constantFrom("absent", "empty", "present"),
  source: sourceDraw,
  locales: fc.array(translationDraw, { maxLength: 3 }),
  baseHref: fc.constantFrom(...buildBases),
  localize: fc.constantFrom("absent", "false", "true", "empty", "list"),
  selected: fc.array(fc.nat(3), { maxLength: 3 }),
  served: fc.boolean(),
  words: fc.option(fc.array(wordDraw, { maxLength: 8 })),
});

type TableHistory = typeof tableDraw extends fc.Arbitrary<infer H> ? H : never;

interface TablePlan {
  /** `angular.json`'s project `i18n`, or undefined when the project has none. */
  readonly i18n: Record<string, unknown> | undefined;
  readonly baseHref: string | undefined;
  readonly localize: unknown;
  readonly served: boolean;
  /** Each locale's catalog text per route word, as generation returns it. */
  readonly words: ReadonlyMap<string, ReadonlyMap<string, string>> | undefined;
  /** The configured translation codes, in `i18n.locales` order. */
  readonly translations: readonly string[];
  readonly sourceCode: string;
  /** The locales `localize` inlines, in configuration order. */
  readonly inlined: readonly string[];
  /** Inlined locales whose drawn subPath repeated an earlier inlined one's, so they have none. */
  readonly dropped: readonly string[];
}

function locale(draw: TableHistory["locales"][number]): unknown {
  if (draw.form === "file") {
    return `src/locale/${draw.code}.xlf`;
  }

  if (draw.form === "files") {
    return [`src/locale/${draw.code}.a.json`, `src/locale/${draw.code}.b.json`];
  }

  const options: Record<string, unknown> = { translation: `src/locale/${draw.code}.xlf` };

  // Angular rejects a subPath beside a baseHref: a drawn subPath applies only without one.
  if (draw.baseHref !== null) {
    options.baseHref = draw.baseHref;
  } else if (draw.subPath !== null) {
    options.subPath = draw.subPath;
  }

  return options;
}

function resolveTable(history: TableHistory): TablePlan {
  const { source } = history;
  let sourceCode = "en-US";
  const i18n: Record<string, unknown> = {};

  if (history.i18n === "present" && source.form === "code") {
    sourceCode = source.code;
    i18n.sourceLocale = source.code;
  } else if (history.i18n === "present" && source.form === "object") {
    const options: Record<string, unknown> = {};

    if (source.named) {
      sourceCode = source.code;
      options.code = source.code;
    }

    if (source.baseHref !== null) {
      options.baseHref = source.baseHref;
    } else if (source.subPath !== null) {
      options.subPath = source.subPath;
    }

    i18n.sourceLocale = options;
  }

  const translations: string[] = [];

  if (history.i18n === "present" && history.locales.length > 0) {
    const locales: Record<string, unknown> = {};

    for (const draw of history.locales) {
      if (Object.hasOwn(locales, draw.code)) {
        continue;
      }

      locales[draw.code] = locale(draw);
      translations.push(draw.code);
    }

    i18n.locales = locales;
  }

  // Angular rejects a selection naming a locale the project doesn't configure.
  const configured = [sourceCode, ...translations];
  const selected: string[] = [];

  for (const index of history.selected) {
    const code = configured[index % configured.length];

    if (!selected.includes(code)) {
      selected.push(code);
    }
  }

  const localize = {
    absent: undefined,
    false: false,
    true: true,
    empty: [],
    list: selected,
  }[history.localize];

  const inlined = configured.filter(
    (code) => localize === true || (history.localize === "list" && selected.includes(code)),
  );
  const dropped = distinctInlinedPaths(i18n, sourceCode, inlined);

  let words: Map<string, Map<string, string>> | undefined;

  if (history.words !== null) {
    words = new Map();

    for (const draw of history.words) {
      // The index past the configured translations names a locale the project lacks.
      const code = [...translations, "zz"][draw.locale % (translations.length + 1)];
      let text = draw.text;

      if (draw.unchanged) {
        text = draw.word;
      }

      if (!words.has(code)) {
        words.set(code, new Map());
      }

      words.get(code)!.set(draw.word, text);
    }
  }

  return {
    i18n: history.i18n === "absent" ? undefined : i18n,
    baseHref: history.baseHref === "none" ? undefined : history.baseHref,
    localize,
    served: history.served,
    words,
    translations,
    sourceCode,
    inlined,
    dropped,
  };
}

/** The explicit `subPath` of a configured locale, or undefined when it has none. */
function explicitPath(
  i18n: Readonly<Record<string, unknown>>,
  sourceCode: string,
  code: string,
): string | undefined {
  let entry = (i18n.locales as Readonly<Record<string, unknown>> | undefined)?.[code];

  if (code === sourceCode) {
    entry = i18n.sourceLocale;
  }

  if (entry && typeof entry === "object" && "subPath" in entry) {
    return entry.subPath as string;
  }

  return undefined;
}

/**
 * Angular refuses two inlined locales with one subPath ("Locales 'en-US' and 'de' cannot have the
 * same subPath"), and compares only the locales it inlines. So when a draw gives two inlined
 * locales one explicit subPath, the later one in configuration order loses its explicit subPath
 * and takes its code, whatever the selection's order. A default subPath is the locale's code, and
 * no explicit subPath this grammar draws is a code, so only explicit ones can meet. A locale
 * Angular doesn't inline keeps its subPath even when an inlined one shares it: that's legal.
 * Returns the codes that lost theirs.
 */
function distinctInlinedPaths(
  i18n: Record<string, unknown>,
  sourceCode: string,
  inlined: readonly string[],
): string[] {
  const taken = new Set<string>();
  const dropped: string[] = [];

  for (const code of inlined) {
    const path = explicitPath(i18n, sourceCode, code);

    if (path === undefined) {
      continue;
    }

    if (!taken.has(path)) {
      taken.add(path);

      continue;
    }

    let entry = (i18n.locales as Record<string, Record<string, unknown>>)[code];

    if (code === sourceCode) {
      entry = i18n.sourceLocale as Record<string, unknown>;
    }

    delete entry.subPath;
    dropped.push(code);
  }

  return dropped;
}

// ---------------------------------------------------------------------------------------------
// Law A's model.

/** SPEC §12 and §13 item 10: a build for `true` or a nonempty list, a dev server for one locale. */
function requiresTable(plan: TablePlan): boolean {
  const { localize, served } = plan;

  if (served) {
    return Array.isArray(localize) && localize.length === 1;
  }

  return localize === true || (Array.isArray(localize) && localize.length > 0);
}

/** Code-unit order, SPEC §12 "sorted by authored word". */
function byWord(a: readonly [string, unknown], b: readonly [string, unknown]): number {
  if (a[0] === b[0]) {
    return 0;
  }

  return a[0] < b[0] ? -1 : 1;
}

function expectedTable(plan: TablePlan): LocaleTable | undefined {
  if (!requiresTable(plan)) {
    return undefined;
  }

  const metadata: Record<string, unknown> = {};

  if (plan.i18n !== undefined) {
    metadata.i18n = plan.i18n;
  }

  const options = createI18nOptions(
    metadata,
    plan.localize as boolean | string[],
    undefined,
    false,
  );
  // Where Angular leaves the base to the build, the table uses the build's baseHref, else "/";
  // a dev server's flat output puts the served locale there too.
  const buildBase = plan.baseHref || "/";
  const locales: LocaleTable["locales"][number][] = [];

  for (const code of Object.keys(options.locales)) {
    let baseHref = getLocaleBaseHref(plan.baseHref, options, code) ?? buildBase;

    if (plan.served && code === (plan.localize as string[])[0]) {
      baseHref = buildBase;
    }

    const changed: [string, string][] = [];

    for (const [word, text] of plan.words?.get(code) ?? []) {
      if (text !== word) {
        changed.push([word, text]);
      }
    }

    locales.push({ code, baseHref, words: changed.sort(byWord) });
  }

  return { locales };
}

function tableStates(plan: TablePlan): string[] {
  const states: string[] = [];
  const expected = expectedTable(plan);

  if (!expected) {
    states.push(plan.served ? "dev server without a table" : "build without a table");

    return states;
  }

  states.push(plan.served ? "dev server table" : "build table");

  if (plan.i18n === undefined) {
    states.push("no i18n");
  }

  if (plan.dropped.length > 0) {
    states.push("duplicate inlined subPath dropped");
  }

  // Reached only if the grammar kept the unselected locale's subPath: a check on the grammar.
  const inlinedPaths = new Set<string | undefined>();

  for (const code of plan.inlined) {
    inlinedPaths.add(explicitPath(plan.i18n ?? {}, plan.sourceCode, code));
  }

  for (const code of [plan.sourceCode, ...plan.translations]) {
    const path = explicitPath(plan.i18n ?? {}, plan.sourceCode, code);

    if (!plan.inlined.includes(code) && path !== undefined && inlinedPaths.has(path)) {
      states.push("unselected locale shares an inlined subPath");
    }
  }

  if (Array.isArray(plan.localize) && plan.localize.length < expected.locales.length) {
    states.push("unselected locale listed");
  }

  if (plan.served && plan.baseHref !== undefined && plan.baseHref !== "" && plan.baseHref !== "/") {
    states.push("served at the build's base");
  }

  const options = createI18nOptions(
    plan.i18n === undefined ? {} : { i18n: plan.i18n },
    plan.localize as boolean | string[],
    undefined,
    false,
  );

  const buildBase = plan.baseHref ?? "";

  if (buildBase.startsWith("//")) {
    states.push("protocol-relative build base");
  }

  for (const { code, baseHref } of expected.locales) {
    const configured = options.locales[code] as { baseHref?: string; subPath: string };

    if (getLocaleBaseHref(plan.baseHref, options, code) === undefined) {
      states.push("empty suffix");

      if (buildBase !== "" && !buildBase.endsWith("/")) {
        states.push("empty suffix under a base without a trailing slash");
      }
    }

    if (configured.baseHref?.startsWith("/") && buildBase !== "" && buildBase !== "/") {
      states.push("locale base under a build base");
    }

    if (configured.baseHref === "/") {
      states.push("locale at the root");
    }

    // Where a wrong scheme test shows: no later strip hides a slash added before "http://".
    if (configured.baseHref?.startsWith("http://") && (buildBase === "" || buildBase === "/")) {
      states.push("HTTP locale base without a build path");
    }

    if (configured.baseHref === undefined && configured.subPath !== code) {
      states.push("own subPath");
    }

    if (!baseHref.startsWith("/") && !/^https?:\/\//.test(baseHref)) {
      states.push("relative base");
    }

    if (/^https?:\/\//.test(baseHref)) {
      states.push("absolute base");
    }
  }

  for (const [code, words] of plan.words ?? []) {
    for (const [word, text] of words) {
      if (text === word) {
        states.push("unchanged word");
      }

      if (word === "__proto__" && text !== word && plan.translations.includes(code)) {
        states.push("prototype-named word");
      }
    }

    if (!plan.translations.includes(code)) {
      states.push("words for a locale not configured");
    }
  }

  if (expected.locales.some(({ words }) => words.length > 1)) {
    states.push("several changed words");
  }

  return states;
}

// ---------------------------------------------------------------------------------------------
// Law A's driver and constructed histories.

function tableDriver(plan: TablePlan, observe: (checkpoint: string, value: unknown) => void) {
  try {
    // As the callers pass them: a build leaves served out.
    const table = localeTable({
      i18n: plan.i18n,
      baseHref: plan.baseHref,
      localize: plan.localize,
      words: plan.words,
      ...(plan.served ? { served: true } : {}),
    });

    observe("table", table ?? null);
  } catch (error) {
    observe("table", { threw: String(error) });
  }
}

const german = {
  code: "de",
  form: "file",
  baseHref: null,
  subPath: null,
} satisfies TableHistory["locales"][number];

const english = {
  form: "code",
  code: "en",
  named: true,
  baseHref: null,
  subPath: null,
} satisfies TableHistory["source"];

// Each keeps the generated build base, words and selection where its state allows them.
const tableConstructed = [
  // Duplicate subPaths: Angular refuses two inlined locales with one, so the grammar drops the
  // later one's (distinctInlinedPaths); a locale it doesn't inline keeps a shared one.
  {
    name: "two selected locales draw the same explicit subPath",
    enters: ["build table", "own subPath", "duplicate inlined subPath dropped"],
    build: (h: TableHistory): TableHistory => ({
      ...h,
      i18n: "present",
      source: { ...english, form: "object", subPath: "A-b" },
      locales: [{ ...german, form: "object", subPath: "A-b" }],
      localize: "true",
      served: false,
    }),
  },
  {
    name: "only one of two locales with the same subPath is inlined on an HTTP base",
    enters: [
      "build table",
      "own subPath",
      "absolute base",
      "unselected locale listed",
      "unselected locale shares an inlined subPath",
    ],
    build: (h: TableHistory): TableHistory => ({
      ...h,
      i18n: "present",
      source: { ...english, form: "object", subPath: "A-b" },
      locales: [{ ...german, form: "object", subPath: "A-b" }],
      baseHref: "http://cdn.example/app/",
      localize: "list",
      selected: [1],
      served: false,
    }),
  },
  {
    name: "Angular's default source beside two selected siblings with one subPath",
    enters: [
      "build table",
      "own subPath",
      "unselected locale listed",
      "duplicate inlined subPath dropped",
    ],
    build: (h: TableHistory): TableHistory => ({
      ...h,
      i18n: "present",
      source: { ...english, form: "absent" },
      locales: [
        { ...german, form: "object", subPath: "deutsch" },
        { ...german, code: "fr", form: "object", subPath: "deutsch" },
      ],
      localize: "list",
      selected: [1, 2],
      served: false,
    }),
  },
  {
    name: "the same siblings selected in reverse order",
    enters: ["build table", "own subPath", "duplicate inlined subPath dropped"],
    build: (h: TableHistory): TableHistory => ({
      ...h,
      i18n: "present",
      source: { ...english, form: "absent" },
      locales: [
        { ...german, form: "object", subPath: "deutsch" },
        { ...german, code: "fr", form: "object", subPath: "deutsch" },
      ],
      localize: "list",
      selected: [2, 1],
      served: false,
    }),
  },
  {
    name: "two inlined locales at the empty subPath",
    enters: ["build table", "own subPath", "duplicate inlined subPath dropped"],
    build: (h: TableHistory): TableHistory => ({
      ...h,
      i18n: "present",
      source: english,
      locales: [
        { ...german, form: "object", subPath: "" },
        { ...german, code: "fr", form: "object", subPath: "" },
      ],
      localize: "true",
      served: false,
    }),
  },
  {
    name: "an empty subPath shared with an unselected neighbour",
    enters: [
      "build table",
      "own subPath",
      "unselected locale listed",
      "unselected locale shares an inlined subPath",
    ],
    build: (h: TableHistory): TableHistory => ({
      ...h,
      i18n: "present",
      source: english,
      locales: [
        { ...german, form: "object", subPath: "" },
        { ...german, code: "fr", form: "object", subPath: "" },
      ],
      localize: "list",
      selected: [2],
      served: false,
    }),
  },
  {
    name: "a build that doesn't localize",
    enters: ["build without a table"],
    build: (h: TableHistory): TableHistory => ({ ...h, served: false, localize: "empty" }),
  },
  {
    name: "a dev server serving both locales",
    enters: ["dev server without a table"],
    build: (h: TableHistory): TableHistory => ({
      ...h,
      i18n: "present",
      source: english,
      locales: [german],
      served: true,
      localize: "list",
      selected: [0, 1],
    }),
  },
  {
    // The project with no i18n at all: Angular's en-US is the one locale.
    name: "a project without i18n",
    enters: ["build table", "no i18n"],
    build: (h: TableHistory): TableHistory => ({
      ...h,
      i18n: "absent",
      served: false,
      localize: "true",
    }),
  },
  {
    name: "one selected locale of three, translated words in each",
    enters: [
      "build table",
      "unselected locale listed",
      "several changed words",
      "prototype-named word",
      "unchanged word",
      "words for a locale not configured",
    ],
    build: (h: TableHistory): TableHistory => ({
      ...h,
      i18n: "present",
      source: english,
      locales: [german, { ...german, code: "fr", form: "files" }],
      served: false,
      localize: "list",
      selected: [2],
      words: [
        { locale: 0, word: "products", text: "produkte", unchanged: false },
        { locale: 0, word: "__proto__", text: "prototyp", unchanged: false },
        { locale: 0, word: "Zeta", text: "zeta", unchanged: false },
        { locale: 0, word: "alpha", text: "Alpha", unchanged: true },
        { locale: 1, word: "über", text: "ueber", unchanged: false },
        { locale: 2, word: "constructor", text: "konstrukt", unchanged: false },
      ],
    }),
  },
  {
    name: "a single-locale dev server under a build base",
    enters: ["dev server table", "served at the build's base", "unselected locale listed"],
    build: (h: TableHistory): TableHistory => ({
      ...h,
      i18n: "present",
      source: english,
      locales: [german],
      baseHref: "/app/",
      served: true,
      localize: "list",
      selected: [1],
    }),
  },
  {
    name: "an empty locale base under a relative build base",
    enters: ["build table", "empty suffix", "relative base"],
    build: (h: TableHistory): TableHistory => ({
      ...h,
      i18n: "present",
      source: english,
      locales: [{ ...german, form: "object", baseHref: "" }],
      baseHref: "app/",
      served: false,
      localize: "true",
    }),
  },
  {
    // An absolute locale base stays absolute only under no build base; an empty source base
    // (not an empty subPath, which gives "/") leaves the source at the build's.
    name: "a locale on another domain beside an empty source base",
    enters: ["build table", "absolute base", "empty suffix"],
    build: (h: TableHistory): TableHistory => ({
      ...h,
      i18n: "present",
      source: { ...english, form: "object", baseHref: "" },
      locales: [{ ...german, form: "object", baseHref: "https://example.de/" }],
      baseHref: "none",
      served: false,
      localize: "true",
    }),
  },
  {
    // "http:/relative/" is a near miss: one slash, so Angular joins it under "/".
    name: "an HTTP locale and a single-slash prefix without a build base",
    enters: ["build table", "absolute base", "HTTP locale base without a build path"],
    build: (h: TableHistory): TableHistory => ({
      ...h,
      i18n: "present",
      source: { ...english, form: "object", baseHref: "http:/relative/" },
      locales: [{ ...german, form: "object", baseHref: "http://example.fr/" }],
      baseHref: "none",
      served: false,
      localize: "true",
    }),
  },
  {
    // The "/" build base trims to an empty part, which the join must drop before the scheme test.
    name: "a build base of just a slash leaves the HTTP locale absolute",
    enters: ["build table", "absolute base", "HTTP locale base without a build path"],
    build: (h: TableHistory): TableHistory => ({
      ...h,
      i18n: "present",
      source: english,
      locales: [{ ...german, form: "object", baseHref: "http://example.fr/" }],
      baseHref: "/",
      served: false,
      localize: "true",
    }),
  },
  {
    name: "a root-relative locale base and own subPaths under a build base",
    enters: ["build table", "locale base under a build base", "own subPath"],
    build: (h: TableHistory): TableHistory => ({
      ...h,
      i18n: "present",
      source: { ...english, form: "object", subPath: "A-b" },
      locales: [
        { ...german, form: "object", baseHref: "/x/" },
        { code: "fr", form: "object", baseHref: null, subPath: "pt_1" },
      ],
      baseHref: "/app/",
      served: false,
      localize: "true",
    }),
  },
  {
    name: "a protocol-relative build base",
    enters: ["build table", "protocol-relative build base"],
    build: (h: TableHistory): TableHistory => ({
      ...h,
      i18n: "present",
      source: english,
      locales: [german],
      baseHref: "//cdn.example/app/",
      served: false,
      localize: "true",
    }),
  },
  {
    name: "an empty locale base under a build base without a trailing slash",
    enters: ["build table", "empty suffix", "empty suffix under a base without a trailing slash"],
    build: (h: TableHistory): TableHistory => ({
      ...h,
      i18n: "present",
      source: english,
      locales: [{ ...german, form: "object", baseHref: "" }],
      baseHref: "/app",
      served: false,
      localize: "true",
    }),
  },
  {
    name: "a locale at the root of a site without a build base",
    enters: ["build table", "locale at the root"],
    build: (h: TableHistory): TableHistory => ({
      ...h,
      i18n: "present",
      source: english,
      locales: [{ ...german, form: "object", baseHref: "/" }],
      baseHref: "none",
      served: false,
      localize: "true",
    }),
  },
];

// ---------------------------------------------------------------------------------------------
// Law A.

function rewriteTable(rewrite: (table: LocaleTable) => LocaleTable) {
  return (trace: ReadonlyArray<Observation>): Observation[] =>
    trace.map((o) =>
      o.checkpoint === "table" ? { ...o, value: rewrite(o.value as LocaleTable) } : o,
    );
}

oracleProperty({
  id: "locale table selection and contents",
  law: {
    statement:
      "For every supported project configuration, localize value and validated set of words, localeTable returns a table exactly when the mode requires one (a build for true or a nonempty list, a dev server for a list of one), listing every configured locale in Angular's order with the base Angular's getLocaleBaseHref gives it, the build's baseHref or / where Angular gives none and for a dev server's served locale, and only the words whose text differs, sorted by word.",
    authority:
      'SPEC §12 "Locales", "Base hrefs" and "Words"; SPEC §13 item 10; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-17: the table selection and contents law.',
    limits:
      "Only configurations Angular accepts. The grammar drops a duplicate subPath on the later inlined locale. The retained locale-table.test.mjs covers malformed i18n. The router or Angular can report the error during a build. Also outside this law are the index.html base and the builders that call localeTable.",
  },
  owns: ["src/builders/locale-table.ts#localeTable"],
  // The join skips an empty part before trimming it and tests the scheme only on a first part.
  // The bound can also catch extra work in record and text on valid inputs. Only the retained
  // malformed cases check how those guards affect the table.
  work: { ratio: 1 },
  histories: {
    arbitrary: tableDraw,
    runs: 100,
    fixedSeeds: [1],
    states: [
      "build without a table",
      "dev server without a table",
      "build table",
      "dev server table",
      "no i18n",
      "unselected locale listed",
      "served at the build's base",
      "empty suffix",
      "relative base",
      "absolute base",
      "protocol-relative build base",
      "empty suffix under a base without a trailing slash",
      "locale base under a build base",
      "locale at the root",
      "HTTP locale base without a build path",
      "own subPath",
      "duplicate inlined subPath dropped",
      "unselected locale shares an inlined subPath",
      "unchanged word",
      "prototype-named word",
      "words for a locale not configured",
      "several changed words",
    ],
    constructed: tableConstructed,
  },
  resolve: resolveTable,
  model: (plan) => ({ table: expectedTable(plan) ?? null }),
  reached: (plan) => tableStates(plan),
  driver: tableDriver,
  check: (_plan, trace, expected): Verdict => {
    const table = trace.find((o) => o.checkpoint === "table")?.value;

    return differs("table", "table selection and contents", table, expected.table) ?? pass;
  },
  calibrations: [
    {
      name: "unselected locales dropped",
      law: "table selection and contents",
      history: { constructed: "one selected locale of three, translated words in each" },
      corrupt: rewriteTable((table) => ({
        locales: table.locales.filter(({ code }) => code === "fr"),
      })),
    },
    {
      name: "every locale flat on a dev server",
      law: "table selection and contents",
      history: { constructed: "a single-locale dev server under a build base" },
      corrupt: rewriteTable((table) => ({
        locales: table.locales.map((entry) => ({ ...entry, baseHref: "/app/" })),
      })),
    },
    {
      name: "words in catalog order",
      law: "table selection and contents",
      history: { constructed: "one selected locale of three, translated words in each" },
      corrupt: rewriteTable((table) => ({
        locales: table.locales.map((entry) => ({ ...entry, words: [...entry.words].reverse() })),
      })),
    },
    {
      name: "an empty suffix at the root instead of the build's base",
      law: "table selection and contents",
      history: { constructed: "an empty locale base under a relative build base" },
      corrupt: rewriteTable((table) => ({
        locales: table.locales.map((entry) =>
          entry.baseHref === "app/" ? { ...entry, baseHref: "/" } : entry,
        ),
      })),
    },
    {
      name: "an HTTP base made root-relative",
      law: "table selection and contents",
      history: { constructed: "a build base of just a slash leaves the HTTP locale absolute" },
      corrupt: rewriteTable((table) => ({
        locales: table.locales.map((entry) =>
          entry.baseHref.startsWith("http://")
            ? { ...entry, baseHref: `/${entry.baseHref}` }
            : entry,
        ),
      })),
    },
  ],
});

// ---------------------------------------------------------------------------------------------
// Law B's grammar: a table, an application `define` as Angular reads it from JSON, and the
// table a dev server started with beside a later one.

// Keys an application may define: Object.prototype's own names, a dotted name, an index-like
// one and ordinary identifiers. "loozoRouterLocales" is the reserved one.
const defineKeys = [
  "__proto__",
  "constructor",
  "toString",
  "hasOwnProperty",
  "process.env.API",
  "1",
  "appVersion",
  "loozoRouterLocales",
] as const;
// Angular takes replacement text verbatim, including dotted identifiers and whitespace.
const defineValues = [
  '"1"',
  "true",
  "{}",
  '"__proto__"',
  "null",
  "globalThis.apiBase",
  '  "api"  ',
  "1e2",
] as const;
const tableCodes = ["en", "de", "fr", "pt-BR"] as const;
// Relative ones ("rel/", "./x/", "x"), root-relative ones and absolute ones over http(s).
const tableBases = [
  "/en/",
  "/",
  "rel/",
  "./x/",
  "x",
  "https://cdn.example/app/",
  "http://example.de",
  "http:/relative/",
  "httpx://relative/",
  "httpx/",
] as const;
// Words whose message ids need percent-encoding beside ones that don't.
const changeWords = ["products", "über", "a b", "__proto__", "constructor", "Zeta", "a+b"];

const pairDraw = fc.record({
  word: fc.constantFrom(...changeWords),
  text: fc.constantFrom(...texts),
});

const optionsDraw = fc.record({
  define: fc.option(
    fc.array(
      fc.record({ key: fc.constantFrom(...defineKeys), value: fc.constantFrom(...defineValues) }),
      { maxLength: 5 },
    ),
  ),
  locales: fc.array(
    fc.record({
      code: fc.constantFrom(...tableCodes),
      baseHref: fc.constantFrom(...tableBases),
      started: fc.array(pairDraw, { maxLength: 4 }),
      current: fc.array(pairDraw, { maxLength: 4 }),
    }),
    { minLength: 1, maxLength: 4 },
  ),
});

type OptionsHistory = typeof optionsDraw extends fc.Arbitrary<infer H> ? H : never;

interface OptionsPlan {
  /** The `define` entries, in order, or undefined for none. */
  readonly define: readonly (readonly [string, string])[] | undefined;
  /** The table serve started with; the merge and the relative warnings use it too. */
  readonly started: LocaleTable;
  /** A later pass's table: the same locales and bases, at least one word changed. */
  readonly current: LocaleTable;
}

function pairs(draws: OptionsHistory["locales"][number]["started"]): [string, string][] {
  const words = new Map<string, string>();

  for (const { word, text } of draws) {
    if (text !== word) {
      words.set(word, text);
    }
  }

  return [...words].sort(byWord);
}

function resolveOptions(history: OptionsHistory): OptionsPlan {
  let define: [string, string][] | undefined;

  if (history.define !== null) {
    define = [];

    for (const { key, value } of history.define) {
      if (!define.some(([taken]) => taken === key)) {
        define.push([key, value]);
      }
    }
  }

  const started: LocaleTable["locales"][number][] = [];
  const current: LocaleTable["locales"][number][] = [];

  for (const draw of history.locales) {
    if (started.some(({ code }) => code === draw.code)) {
      continue;
    }

    started.push({ code: draw.code, baseHref: draw.baseHref, words: pairs(draw.started) });
    current.push({ code: draw.code, baseHref: draw.baseHref, words: pairs(draw.current) });
  }

  // Serve warns only for a table that differs: when the draws agree, the last locale gains a word.
  if (JSON.stringify(started) === JSON.stringify(current)) {
    const last = current.at(-1)!;
    const words = new Map(last.words);

    words.set("zz-new", "neu");
    current[current.length - 1] = { ...last, words: [...words].sort(byWord) };
  }

  return { define, started: { locales: started }, current: { locales: current } };
}

/** The application's `define` as Angular reads it from angular.json: `__proto__` an own key. */
function parsedDefine(entries: readonly (readonly [string, string])[] | undefined): unknown {
  if (entries === undefined) {
    return undefined;
  }

  const members = entries.map(([key, value]) => `${JSON.stringify(key)}:${JSON.stringify(value)}`);

  return JSON.parse(`{${members.join(",")}}`) as unknown;
}

// ---------------------------------------------------------------------------------------------
// Law B's model.

const reserved =
  "define.loozoRouterLocales is reserved by @loozo/angular-router: remove it from the build options";

/** SPEC §12: a base is relative unless it starts with "/" or is an http(s) URL. */
function isRelative(baseHref: string): boolean {
  return !baseHref.startsWith("/") && !/^https?:\/\//.test(baseHref);
}

/**
 * SPEC §13 item 10: the changed words' message ids (SPEC §11: `route.segment.` and the word,
 * encodeURIComponent-encoded) with their locales, locales in table order and words in code-unit
 * order, each word whose text was added, changed or removed against the started table.
 */
function changedIds(plan: OptionsPlan): string[] {
  const ids: string[] = [];

  for (const { code, words } of plan.current.locales) {
    const before = plan.started.locales.find((entry) => entry.code === code)!.words;
    const union = new Set<string>();

    for (const [word] of [...before, ...words]) {
      union.add(word);
    }

    for (const word of [...union].sort()) {
      const was = before.find(([w]) => w === word)?.[1];
      const is = words.find(([w]) => w === word)?.[1];

      if (was !== is) {
        ids.push(`route.segment.${encodeURIComponent(word)} in ${code}`);
      }
    }
  }

  return ids;
}

interface OptionsExpected {
  readonly merge:
    | {
        readonly entries: [string, string][];
        readonly hasTable: true;
        readonly table: LocaleTable;
      }
    | { readonly error: "Error"; readonly message: string };
  readonly check: { readonly error: "Error"; readonly message: string } | "accepted";
  readonly input: readonly (readonly [string, string])[] | null;
  readonly relative: readonly { readonly code: string; readonly baseHref: string }[];
  readonly named: readonly string[];
  readonly more: number;
}

function expectedOptions(plan: OptionsPlan): OptionsExpected {
  const isReserved = plan.define?.some(([key]) => key === "loozoRouterLocales") ?? false;
  const relative = plan.started.locales
    .filter(({ baseHref }) => isRelative(baseHref))
    .map(({ code, baseHref }) => ({ code, baseHref }));
  const ids = changedIds(plan);
  let merge: OptionsExpected["merge"] = { error: "Error", message: reserved };
  let check: OptionsExpected["check"] = { error: "Error", message: reserved };

  if (!isReserved) {
    // The table key holds the table as JSON, compared parsed: its spelling is free.
    merge = {
      entries: byKey([...(plan.define ?? [])] as [string, string][]),
      hasTable: true,
      table: plan.started,
    };
    check = "accepted";
  }

  return {
    merge,
    check,
    input: plan.define === undefined ? null : byKey([...plan.define] as [string, string][]),
    relative,
    named: ids.slice(0, 3),
    more: Math.max(ids.length - 3, 0),
  };
}

function byKey<T>(entries: [string, T][]): [string, T][] {
  return entries.sort(byWord);
}

function optionsStates(plan: OptionsPlan): string[] {
  const states: string[] = [];
  const keys = plan.define?.map(([key]) => key) ?? [];
  const ids = changedIds(plan);

  if (plan.define === undefined) {
    states.push("no define");
  }

  if (keys.includes("__proto__") && !keys.includes("loozoRouterLocales")) {
    states.push("own __proto__ definition");
  }

  if (keys.includes("constructor") && !keys.includes("loozoRouterLocales")) {
    states.push("own constructor definition");
  }

  if (keys.includes("loozoRouterLocales")) {
    states.push("reserved key");
  } else if (plan.define) {
    if (plan.define.some(([, text]) => text.startsWith("globalThis."))) {
      states.push("identifier replacement");
    }

    if (plan.define.some(([, text]) => text.trim() !== text)) {
      states.push("padded replacement");
    }
  }

  const relative = plan.started.locales.filter(({ baseHref }) => isRelative(baseHref)).length;

  if (relative > 1) {
    states.push("several relative bases");
  }

  if (relative > 0 && relative < plan.started.locales.length) {
    states.push("relative beside absolute bases");
  }

  // One slash, or a scheme that merely starts with "http": relative all the same.
  if (plan.started.locales.some(({ baseHref }) => /^http(?::\/[^/]|x)/.test(baseHref))) {
    states.push("near-miss absolute base");
  }

  if (ids.length > 3) {
    states.push("more than three changes");
  }

  if (ids.some((id) => id.includes("%"))) {
    states.push("encoded message id");
  }

  const locales = new Set(ids.map((id) => id.slice(id.lastIndexOf(" in ") + 4)));

  if (locales.size > 1) {
    states.push("changes in several locales");
  }

  for (const { code, words } of plan.started.locales) {
    const now = plan.current.locales.find((entry) => entry.code === code)!.words;

    if (words.some(([word]) => !now.some(([w]) => w === word))) {
      states.push("removed word");
    }

    if (now.some(([word]) => !words.some(([w]) => w === word))) {
      states.push("added word");
    }

    if (now.some(([word, text]) => words.some(([w, t]) => w === word && t !== text))) {
      states.push("changed text");
    }
  }

  return states;
}

// ---------------------------------------------------------------------------------------------
// Law B's driver: each source function on a fresh `define`, recorded as own entries and messages.

/** Own enumerable entries with their raw values: `"true"`, `true` and `["true"]` all differ. */
function ownEntries(value: object): [string, unknown][] {
  return Object.entries(value as Record<string, unknown>);
}

function failure(error: unknown): { error: string; message: string } {
  const isError = error instanceof Error;

  return {
    error: isError ? Object.getPrototypeOf(error).constructor.name : typeof error,
    message: isError ? error.message : String(error),
  };
}

function optionsDriver(plan: OptionsPlan, observe: (checkpoint: string, value: unknown) => void) {
  const define = parsedDefine(plan.define);

  try {
    const merged = withLocaleTable(define, plan.started);
    const hasTable = Object.hasOwn(merged, "loozoRouterLocales");
    let table: unknown = null;

    // Only a string is the table's JSON: JSON.parse would read ["…"] back as the same table.
    if (hasTable && typeof merged.loozoRouterLocales === "string") {
      table = JSON.parse(merged.loozoRouterLocales);
    }

    const entries = ownEntries(merged).filter(([key]) => key !== "loozoRouterLocales");

    observe("merge", { entries: byKey(entries), hasTable, table });
  } catch (error) {
    observe("merge", failure(error));
  }

  try {
    checkDefine(parsedDefine(plan.define));
    observe("check", "accepted");
  } catch (error) {
    observe("check", failure(error));
  }

  observe("input", define === undefined ? null : byKey(ownEntries(define as object)));

  try {
    observe("relative", localeTableWarnings(plan.started));
  } catch (error) {
    observe("relative", failure(error));
  }

  try {
    observe("changed", changedTableWarning(plan.started, plan.current));
  } catch (error) {
    observe("changed", failure(error));
  }
}

// ---------------------------------------------------------------------------------------------
// Law B's check. A relative warning names its locale as a token of its own ("de", not "des" or
// "/de/") and its base quoted, by JSON or in single quotes; the rest of its wording is free. The
// changed-words warning is SPEC §13's text, restart guidance included; within its parentheses the
// first three ids come first, joined by ", ", and when there are more, the rest holds no other id
// and exactly one number, the count of the others, unsigned. Its wording around that is free.

const changedPrefix = "Locale words changed (";
const changedSuffix =
  "). Links from localeUrls keep the words ng serve started with until you restart it.";

function checkOptions(
  trace: ReadonlyArray<Observation>,
  expected: OptionsExpected,
): Verdict | undefined {
  const at = (checkpoint: string): unknown => trace.find((o) => o.checkpoint === checkpoint)?.value;
  const law = "options and warnings";

  const merged =
    differs("merge", law, at("merge"), expected.merge) ??
    differs("check", law, at("check"), expected.check) ??
    differs("input", law, at("input"), expected.input);

  if (merged) {
    return merged;
  }

  const relative = at("relative");

  if (!Array.isArray(relative) || !relative.every((warning) => typeof warning === "string")) {
    return violation("relative", "the relative-base warnings aren't a list of messages", law, {
      actual: relative,
      expected: expected.relative,
    });
  }

  if (relative.length !== expected.relative.length) {
    return violation(
      "relative",
      `${relative.length} relative-base warnings, ${expected.relative.length} owed`,
      law,
      { actual: relative, expected: expected.relative },
    );
  }

  for (const [index, { code, baseHref }] of expected.relative.entries()) {
    const warning = relative[index];

    // The code as a word of its own, so "de" doesn't match inside "/de/", "des" or "decode".
    const namesLocale = warning.split(/[\s'"(),.:]+/).some((word) => word === code);
    const namesBase =
      warning.includes(JSON.stringify(baseHref)) || warning.includes(`'${baseHref}'`);

    if (!namesLocale || !namesBase) {
      return violation("relative", `warning ${index} names another locale or base`, law, {
        actual: warning,
        expected: { code, baseHref },
      });
    }
  }

  const changed = at("changed");

  if (
    typeof changed !== "string" ||
    !changed.startsWith(changedPrefix) ||
    !changed.endsWith(changedSuffix)
  ) {
    return violation("changed", "the changed-words warning isn't SPEC §13's text", law, {
      actual: changed,
      expected,
    });
  }

  const named = changed.slice(changedPrefix.length, changed.length - changedSuffix.length);
  const list = expected.named.join(", ");
  const rest = named.slice(list.length);

  // The count must start after the last locale. A prefix like de doesn't name de-GB.
  const extendsLocale = /^[A-Za-z0-9_-]/.test(rest);

  if (!named.startsWith(list) || extendsLocale || (expected.more === 0 && rest !== "")) {
    return violation("changed", "the warning names other changes", law, {
      actual: named,
      expected: expected.named,
    });
  }

  // A sign or a fraction stays part of the number, so "-2" and "2.0" aren't 2.
  const numbers = rest.match(/[+-]?\d+(?:\.\d+)?/g) ?? [];
  const saysCount = numbers.length === 1 && numbers[0] === String(expected.more);

  if (expected.more > 0 && (rest.includes("route.segment.") || !saysCount)) {
    return violation("changed", `the warning doesn't say ${expected.more} more changed`, law, {
      actual: rest,
      expected: expected.more,
    });
  }

  return undefined;
}

const plainLocale = { code: "en", baseHref: "/en/", started: [], current: [] };

const optionsConstructed = [
  {
    name: "an identifier, a padded string and an exponent keep their original spelling",
    enters: ["identifier replacement", "padded replacement"],
    build: (h: OptionsHistory): OptionsHistory => ({
      ...h,
      define: [
        { key: "process.env.API", value: "globalThis.apiBase" },
        { key: "appVersion", value: '  "api"  ' },
        { key: "constructor", value: "1e2" },
      ],
    }),
  },
  {
    name: "own __proto__ and constructor definitions beside ordinary ones",
    enters: ["own __proto__ definition", "own constructor definition"],
    build: (h: OptionsHistory): OptionsHistory => ({
      ...h,
      define: [
        { key: "__proto__", value: '"1"' },
        { key: "appVersion", value: '"1"' },
        { key: "constructor", value: "true" },
        { key: "hasOwnProperty", value: "null" },
        { key: "process.env.API", value: "{}" },
      ],
    }),
  },
  {
    name: "the reserved key beside __proto__",
    enters: ["reserved key"],
    build: (h: OptionsHistory): OptionsHistory => ({
      ...h,
      define: [
        { key: "__proto__", value: '"1"' },
        { key: "loozoRouterLocales", value: "{}" },
      ],
    }),
  },
  {
    name: "no define",
    enters: ["no define"],
    build: (h: OptionsHistory): OptionsHistory => ({ ...h, define: null }),
  },
  {
    name: "only HTTP and HTTPS with two slashes are absolute",
    enters: ["several relative bases", "relative beside absolute bases", "near-miss absolute base"],
    build: (h: OptionsHistory): OptionsHistory => ({
      ...h,
      locales: [
        { ...plainLocale, code: "en", baseHref: "http://example.de" },
        { ...plainLocale, code: "de", baseHref: "http:/relative/" },
        { ...plainLocale, code: "fr", baseHref: "https://cdn.example/app/" },
        { ...plainLocale, code: "pt-BR", baseHref: "httpx://relative/" },
      ],
    }),
  },
  {
    name: "relative bases between absolute ones",
    enters: ["several relative bases", "relative beside absolute bases"],
    build: (h: OptionsHistory): OptionsHistory => ({
      ...h,
      locales: [
        { ...plainLocale, code: "en", baseHref: "https://cdn.example/app/" },
        { ...plainLocale, code: "de", baseHref: "rel/" },
        { ...plainLocale, code: "fr", baseHref: "/" },
        { ...plainLocale, code: "pt-BR", baseHref: "httpx/" },
      ],
    }),
  },
  {
    name: "five changes over two locales: added, changed and removed, encoded ids",
    enters: [
      "more than three changes",
      "encoded message id",
      "changes in several locales",
      "removed word",
      "added word",
      "changed text",
    ],
    build: (h: OptionsHistory): OptionsHistory => ({
      ...h,
      locales: [
        {
          code: "de",
          baseHref: "/",
          started: [
            { word: "products", text: "produkte" },
            { word: "über", text: "ueber" },
          ],
          current: [
            { word: "products", text: "zeta" },
            { word: "a b", text: "Alpha" },
          ],
        },
        {
          code: "fr",
          baseHref: "/en/",
          started: [{ word: "__proto__", text: "prototyp" }],
          current: [
            { word: "a+b", text: "products" },
            { word: "Zeta", text: "zeta" },
          ],
        },
      ],
    }),
  },
];

function rewrite(checkpoint: string, change: (value: unknown) => unknown) {
  return (trace: ReadonlyArray<Observation>): Observation[] =>
    trace.map((o) => (o.checkpoint === checkpoint ? { ...o, value: change(o.value) } : o));
}

oracleProperty({
  id: "locale table options and warnings",
  law: {
    statement:
      "For every locale table and application define, withLocaleTable keeps every own entry of the define as it is, __proto__ included, and adds exactly the table's JSON under loozoRouterLocales; withLocaleTable and checkDefine both refuse a define that already holds loozoRouterLocales with the specified Error; neither changes the define; localeTableWarnings gives one warning per relative base, in table order, naming its locale and base; and changedTableWarning gives SPEC §13's text naming the first three changed words' message ids with their locales, in table and word order, and how many more changed, against the table serve started with.",
    authority:
      'SPEC §12 (the define, its reserved key and message, "A relative base logs one warning per locale naming it"); SPEC §13 item 10 (the changed-words text); SPEC §11 (message ids); decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-17: the options and warnings law.',
    limits:
      "The relative warning's wording beyond its locale and quoted base, and the changed warning's wording around its count; the merged define's prototype, since the law fixes its own keys and values; the build and serve code that logs these warnings and passes the define to Angular, which the harness and real-build suites check; and what Angular does with it then: its dev server assigns serve definitions onto a build target's existing define, which drops a serve-only own __proto__.",
  },
  owns: [
    "src/builders/locale-table.ts#withLocaleTable",
    "src/builders/locale-table.ts#checkDefine",
    "src/builders/locale-table.ts#localeTableWarnings",
    "src/builders/locale-table.ts#changedTableWarning",
  ],
  histories: {
    arbitrary: optionsDraw,
    runs: 100,
    fixedSeeds: [1],
    states: [
      "own __proto__ definition",
      "own constructor definition",
      "reserved key",
      "identifier replacement",
      "padded replacement",
      "no define",
      "several relative bases",
      "relative beside absolute bases",
      "near-miss absolute base",
      "more than three changes",
      "encoded message id",
      "changes in several locales",
      "removed word",
      "added word",
      "changed text",
    ],
    constructed: optionsConstructed,
  },
  resolve: resolveOptions,
  model: (plan) => expectedOptions(plan),
  reached: (plan) => optionsStates(plan),
  driver: optionsDriver,
  check: (_plan, trace, expected) => checkOptions(trace, expected) ?? pass,
  calibrations: [
    {
      name: "own __proto__ dropped by assignment",
      law: "options and warnings",
      history: { constructed: "own __proto__ and constructor definitions beside ordinary ones" },
      corrupt: rewrite("merge", (value) => {
        const merged = value as { entries: [string, string][] };

        return { ...merged, entries: merged.entries.filter(([key]) => key !== "__proto__") };
      }),
    },
    {
      name: "the reserved key overwritten",
      law: "options and warnings",
      history: { constructed: "the reserved key beside __proto__" },
      corrupt: rewrite("merge", () => ({ entries: [], hasTable: true, table: { locales: [] } })),
    },
    {
      name: "a relative warning for every locale",
      law: "options and warnings",
      history: { constructed: "relative bases between absolute ones" },
      corrupt: rewrite("relative", (value) => [...(value as string[]), ...(value as string[])]),
    },
    {
      name: "removed words left out of the changes",
      law: "options and warnings",
      history: {
        constructed: "five changes over two locales: added, changed and removed, encoded ids",
      },
      corrupt: rewrite(
        "changed",
        () => `${changedPrefix}route.segment.a%20b in de${changedSuffix}`,
      ),
    },
    {
      name: "message ids unencoded",
      law: "options and warnings",
      history: {
        constructed: "five changes over two locales: added, changed and removed, encoded ids",
      },
      corrupt: rewrite("changed", (value) => (value as string).replace("a%20b", "a b")),
    },
    {
      name: "the define changed in place",
      law: "options and warnings",
      history: { constructed: "own __proto__ and constructor definitions beside ordinary ones" },
      corrupt: rewrite("input", (value) => [
        ...(value as [string, string][]),
        ["loozoRouterLocales", "{}"],
      ]),
    },
    {
      name: "string definitions read as their JSON",
      law: "options and warnings",
      history: { constructed: "own __proto__ and constructor definitions beside ordinary ones" },
      corrupt: rewrite("merge", (value) => {
        const merged = value as { entries: [string, string][] };
        const entries = merged.entries.map(([key, text]): [string, unknown] => {
          if (text === "true" || text === "null") {
            return [key, JSON.parse(text)];
          }

          return [key, text];
        });

        return { ...merged, entries };
      }),
    },
    {
      name: "every definition boxed in an array",
      law: "options and warnings",
      history: { constructed: "own __proto__ and constructor definitions beside ordinary ones" },
      corrupt: rewrite("merge", (value) => {
        const merged = value as { entries: [string, string][] };

        return { ...merged, entries: merged.entries.map(([key, text]) => [key, [text]]) };
      }),
    },
    {
      // The driver parses only a string, so a boxed table reads as no table.
      name: "the table's JSON not a string",
      law: "options and warnings",
      history: { constructed: "own __proto__ and constructor definitions beside ordinary ones" },
      corrupt: rewrite("merge", (value) => ({ ...(value as object), table: null })),
    },
    {
      name: "the caller's definitions typed in place",
      law: "options and warnings",
      history: { constructed: "own __proto__ and constructor definitions beside ordinary ones" },
      corrupt: rewrite("input", (value) =>
        (value as [string, string][]).map(([key, text]) => [key, text === "true" ? true : text]),
      ),
    },
    {
      name: "a near-miss base taken for an absolute one",
      law: "options and warnings",
      history: { constructed: "only HTTP and HTTPS with two slashes are absolute" },
      corrupt: rewrite("relative", (value) =>
        (value as string[]).filter((warning) => !warning.includes("http:/relative/")),
      ),
    },
    {
      name: "a relative warning naming the locale's plural",
      law: "options and warnings",
      history: { constructed: "relative bases between absolute ones" },
      corrupt: rewrite("relative", (value) => [
        'Locale des has a relative base "rel/"',
        ...(value as string[]).slice(1),
      ]),
    },
    {
      name: "a region added to the third locale before the remaining count",
      law: "options and warnings",
      history: {
        constructed: "five changes over two locales: added, changed and removed, encoded ids",
      },
      corrupt: rewrite("changed", (value) =>
        (value as string).replace("route.segment.%C3%BCber in de", "$&-GB"),
      ),
    },
    {
      name: "a fourth id after the count",
      law: "options and warnings",
      history: {
        constructed: "five changes over two locales: added, changed and removed, encoded ids",
      },
      // Before the closing text, whatever words carry the count.
      corrupt: rewrite("changed", (value) =>
        (value as string).replace(changedSuffix, `, route.segment.Zeta in fr${changedSuffix}`),
      ),
    },
    {
      name: "a negative remaining count",
      law: "options and warnings",
      history: {
        constructed: "five changes over two locales: added, changed and removed, encoded ids",
      },
      // The last number is the count: the closing text has none.
      corrupt: rewrite("changed", (value) => (value as string).replace(/(\d+)(\D*)$/, "-$1$2")),
    },
  ],
});
