/**
 * Installs the locale table a localized build defines, as the global `loozoRouterLocales` that
 * `_core/src/locale-urls.ts` reads once when it evaluates. A test file that wants the table
 * imports this module before anything that loads `_core`; Vitest gives each file its own module
 * graph, so the other files never see it.
 */

/** The table's shape: `localeTable`'s output (src/builders/locale-table.ts), as JSON gives it. */
export interface Table {
  readonly locales: readonly {
    readonly code: string;
    readonly baseHref: string;
    readonly words: readonly (readonly [string, string])[];
  }[];
}

/**
 * Four locales: a source without words; a root base whose words include a translation that is
 * another authored word ("items" → "products" beside "products" → "produkte") and prototype-named
 * ones; an absolute base without a trailing slash that holds text a URL encoder would change; a
 * relative base without one.
 */
export const fixedTable: Table = {
  locales: [
    { code: "en", baseHref: "/en/", words: [] },
    {
      code: "de",
      baseHref: "/",
      words: [
        ["__proto__", "prototyp"],
        ["constructor", "konstrukt"],
        ["items", "products"],
        ["products", "produkte"],
        ["über", "ueber"],
      ],
    },
    {
      code: "fr",
      baseHref: "https://example.fr/a@b%20c",
      words: [
        ["products", "produits"],
        ["toString", "a b@é"],
      ],
    },
    { code: "pt-BR", baseHref: "rel/pt", words: [["items", "itens"]] },
  ],
};

// A build replaces the identifier with the table's JSON, which evaluates to a fresh object.
(globalThis as { loozoRouterLocales?: unknown }).loozoRouterLocales = JSON.parse(
  JSON.stringify(fixedTable),
) as unknown;
