/**
 * Shared pieces of the hydration oracles (`hydration-transfer`, `hydration-admission` and
 * `hydration-handover`): the chain of generated levels they all describe, the URL that chain
 * spells, the seed a server sends for it, and what a handle over it reads. It registers no test.
 *
 * Everything here reads only a plan and imports no production code, so a model can use it.
 *
 * The world. A chain is a list of generated levels, top-level first. Level `i` is the
 * declaration `l<i>/$p<i>` (a segment level, two URL segments: the static word `l<i>` and the
 * param's raw text) or a pathless declaration (no segment of its own), each declared below the
 * level before it. A level can sit inside a native wrapper, a plain Angular route between it and
 * the table that holds it: `w<i>` consumes one segment, a pathless one none. Segment level `i`
 * declares the plain search key `s<i>`; level 0 also declares `f`, whose codec has the fallback
 * `"f:home"`. Every codec is scripted by its raw text (`scripted`): a text starting with `t`
 * throws, any other parses to `"<key>:<raw>"`.
 */

/** A native route above a generated level: none, one that consumes a segment, or a pathless one. */
export type Wrapper = "none" | "segment" | "pathless";

/** What a level's record declares for its title (SPEC §7): nothing, a static text or a callback. */
export type TitleKind = "none" | "static" | "dynamic";

/** One generated level of a chain. */
export interface Level {
  readonly wrapper: Wrapper;
  readonly pathless: boolean;
  /** The param's raw text in the URL; a pathless level has no param of its own. */
  readonly raw: string;
  /**
   * Whether the param segment carries matrix params: `m=<i>`, which no codec reads, and
   * `p<i>=999`, which shadows the declared param's name and must not replace its path value.
   */
  readonly matrix: boolean;
}

/** One query entry of a URL: a key, which may be undeclared, and its raw text. */
export type QueryEntry = readonly [string, string];

/** The fallback value of the level-0 key `f` (SPEC §4 codec table). */
export const fallbackValue = "f:home";

/** What a scripted codec does with a raw text: the plan decides, never the codec's code. */
export function scripted(raw: string): "throws" | "parses" {
  return raw.startsWith("t") ? "throws" : "parses";
}

/** The value a scripted codec parses `raw` to under `key`. */
export function parsedValue(key: string, raw: string): string {
  return `${key}:${raw}`;
}

/** The URL segments a level consumes, its wrapper's first: as path texts with matrix params. */
export function levelSegments(level: Level, index: number): string[] {
  const segments: string[] = [];

  if (level.wrapper === "segment") {
    segments.push(`w${index}`);
  }

  if (!level.pathless) {
    segments.push(`l${index}`, level.matrix ? `${level.raw};m=${index};p${index}=999` : level.raw);
  }

  return segments;
}

/** The segments the level's generated record consumes, without its wrapper's. */
export function ownSegments(level: Level, index: number): string[] {
  return level.wrapper === "segment"
    ? levelSegments(level, index).slice(1)
    : levelSegments(level, index);
}

/**
 * A URL as Angular's default serializer spells it for these plain ASCII texts, which no
 * encoding changes. A named outlet sits at the root as /a/b(side:c) or after the first
 * `split` primary segments as /a/(b//side:c). Query entries group each key's values at its first
 * appearance, then `#` and the fragment. The texts are chosen so that this spelling needs no
 * escaping, and no key looks like an array index (SPEC §5).
 */
export function spellUrl(
  segments: readonly string[],
  query: readonly QueryEntry[],
  fragment: string | undefined,
  group?: string,
  split = 0,
): string {
  let url = `/${segments.join("/")}`;

  if (group !== undefined && split > 0) {
    const parent = segments.slice(0, split).join("/");
    const child = segments.slice(split).join("/");
    url = `/${parent}/(${child}//side:${group})`;
  } else if (group !== undefined) {
    url += `(side:${group})`;
  }

  if (query.length > 0) {
    const keys = [...new Set(query.map(([key]) => key))];
    const grouped = keys.flatMap((key) => query.filter(([name]) => name === key));

    url += `?${grouped.map(([key, raw]) => `${key}=${raw}`).join("&")}`;
  }

  if (fragment !== undefined) {
    url += `#${fragment}`;
  }

  return url;
}

/** Every URL segment of a chain, top-level first, with `tail` native segments after the last level. */
export function chainSegments(levels: readonly Level[], tail: number): string[] {
  const segments = levels.flatMap((level, index) => levelSegments(level, index));

  for (let index = 0; index < tail; index += 1) {
    segments.push(`t${index}`);
  }

  return segments;
}

/** The primary segment range `[from, to)` each generated record consumes (SPEC §7 step 1). */
export function ranges(levels: readonly Level[]): { from: number; to: number }[] {
  const result: { from: number; to: number }[] = [];
  let consumed = 0;

  levels.forEach((level, index) => {
    consumed += level.wrapper === "segment" ? 1 : 0;

    const from = consumed;

    consumed += ownSegments(level, index).length;
    result.push({ from, to: consumed });
  });

  return result;
}

/** The private id of level `index`'s declaration in these fixtures. */
export function levelId(index: number): string {
  return `level${index}`;
}

/** The search keys level `index` declares itself. */
export function ownSearchKeys(levels: readonly Level[], index: number): string[] {
  const keys: string[] = [];

  if (index === 0) {
    keys.push("f");
  }

  if (!levels[index].pathless) {
    keys.push(`s${index}`);
  }

  return keys;
}

/** The params a handle of level `index` reads: its own and every ancestor's (SPEC §7). */
export function expectedParams(levels: readonly Level[], index: number): Record<string, string> {
  const params: Record<string, string> = {};

  for (let level = 0; level <= index; level += 1) {
    if (!levels[level].pathless) {
      params[`p${level}`] = parsedValue(`p${level}`, levels[level].raw);
    }
  }

  return params;
}

/**
 * The search a handle of level `index` reads from the query: each key its declaration or an
 * ancestor's declares; a plain key reads its one value when it parses, else is absent; `f`
 * reads its fallback when it has no value that parses (SPEC §4 codec table).
 */
export function expectedSearch(
  levels: readonly Level[],
  index: number,
  query: readonly QueryEntry[],
): Record<string, string> {
  const search: Record<string, string> = {};

  for (let level = 0; level <= index; level += 1) {
    for (const key of ownSearchKeys(levels, level)) {
      const values = query.filter(([name]) => name === key).map(([, raw]) => raw);

      if (values.length === 1 && scripted(values[0]) === "parses") {
        search[key] = parsedValue(key, values[0]);
      } else if (key === "f") {
        search[key] = fallbackValue;
      }
    }
  }

  return search;
}

/**
 * The codec calls parsing level `index`'s inputs makes, as `"<key>=<raw>"`: one per path param of
 * the level and its ancestors, and one per declared search key that has exactly one value. Their
 * order inside one parse isn't promised.
 */
export function expectedParses(
  levels: readonly Level[],
  index: number,
  query: readonly QueryEntry[],
): string[] {
  const calls: string[] = [];

  for (let level = 0; level <= index; level += 1) {
    if (!levels[level].pathless) {
      calls.push(`p${level}=${levels[level].raw}`);
    }
  }

  for (let level = 0; level <= index; level += 1) {
    for (const key of ownSearchKeys(levels, level)) {
      const values = query.filter(([name]) => name === key).map(([, raw]) => raw);

      if (values.length === 1) {
        calls.push(`${key}=${values[0]}`);
      }
    }
  }

  return calls.sort();
}

/** The first level whose own path param throws, or undefined. */
export function firstThrowingLevel(levels: readonly Level[]): number | undefined {
  const index = levels.findIndex((level) => !level.pathless && scripted(level.raw) === "throws");

  return index === -1 ? undefined : index;
}

/**
 * The data a handle of level `index` reads: every level's own resolver results from the top
 * down, a nearer level's result replacing an outer one's under the same key (SPEC §7 "Handle
 * values", "Authored data").
 */
export function mergedData(
  results: readonly (readonly (readonly [string, unknown])[])[],
  index: number,
): Record<string, unknown> {
  const data: Record<string, unknown> = {};

  for (let level = 0; level <= index; level += 1) {
    for (const [key, value] of results[level]) {
      data[key] = value;
    }
  }

  return data;
}

/**
 * The title a handle of level `index` reads: that of the nearest level at or above it whose record
 * declares one, else undefined (SPEC §7 "Handle values").
 */
export function nearestTitle(
  titles: readonly (string | undefined)[],
  declared: readonly TitleKind[],
  index: number,
): string | undefined {
  for (let level = index; level >= 0; level -= 1) {
    if (declared[level] !== "none") {
      return titles[level];
    }
  }

  return undefined;
}

/** The locale table `locale-urls-oracle-table.ts` installs: each code's base href, in order. */
export const localeBases: readonly (readonly [string, string])[] = [
  ["en", "/en/"],
  ["de", "/"],
  ["fr", "https://example.fr/a@b%20c"],
  ["pt-BR", "rel/pt"],
];

/**
 * A handle's `localeUrls` for level `index` (`localeUrls`' remarks, `ActiveBase.localeUrls`):
 * one URL per locale, the base with a trailing slash, then the declaration's own path (static
 * words, which no locale here translates, and the params' raw texts: native wrappers aren't part
 * of a destination's path), then the declared search values that differ from their fallback,
 * sorted by key, with no fragment.
 */
export function expectedLocaleUrls(
  levels: readonly Level[],
  index: number,
  query: readonly QueryEntry[],
): { locale: string; url: string }[] {
  const path: string[] = [];

  for (let level = 0; level <= index; level += 1) {
    if (!levels[level].pathless) {
      path.push(`l${level}`, levels[level].raw);
    }
  }

  const search = expectedSearch(levels, index, query);
  const entries = Object.keys(search)
    .filter((key) => !(key === "f" && search[key] === fallbackValue))
    .sort()
    .map((key): QueryEntry => [key, search[key].slice(key.length + 1)]);
  const tail = spellUrl(path, entries, undefined).slice(1);

  return localeBases.map(([locale, base]) => ({
    locale,
    url: `${base.endsWith("/") ? base : `${base}/`}${tail}`,
  }));
}

/** Whether `text` holds `word` as a whole word: no letter, digit, `-` or `_` right before or after. */
export function namesWord(text: string, word: string): boolean {
  let at = text.indexOf(word);

  while (at !== -1) {
    const before = text[at - 1] ?? " ";
    const after = text[at + word.length] ?? " ";

    if (!/[\w-]/.test(before) && !/[\w-]/.test(after)) {
      return true;
    }

    at = text.indexOf(word, at + 1);
  }

  return false;
}

/** Match guards and pending lazy loads can end the same ways as activation guards.
 * The phase changes the request and event, never the seed's decision. */
const interruptible = ["redirect", "supersede", "abort", "error"] as const;

export function beforeRecognition(event: string, early: boolean): boolean {
  return event === "canLoad" || (early && interruptible.some((kind) => kind === event));
}

export function recognitionCases() {
  return interruptible.flatMap((event) =>
    [true, false].map((early) => ({
      event,
      early,
      name: `${event} ${early ? "before" : "after"} recognition`,
    })),
  );
}

/** A request need not be for the page whose seed is being loaded. A redirectTo
 * changes recognition within this request, without a cancellation or a second id. */
export const requestPaths = ["direct", "elsewhere", "alias"] as const;
export const guardFailures = ["Error", "object", "zero"] as const;
export type GuardFailure = (typeof guardFailures)[number];
export type RequestPath = (typeof requestPaths)[number];

export function attempt(
  directUrl: string,
  path: RequestPath,
  event: string | undefined,
  early: boolean,
  failure: GuardFailure,
) {
  const success = event === "success" || event === "silent success";
  const alias = path === "alias" && !early && event !== "skip";
  let targetUrl = directUrl;

  if (!success && path !== "direct") {
    targetUrl = alias ? "/attempt" : "/attempt?other=2";
  }

  return {
    initialUrl: alias ? "/alias" : targetUrl,
    targetUrl,
    failure: event === "error" && !early ? failure : ("Error" as const),
  };
}

export type Attempt = ReturnType<typeof attempt>;

/** The same request examples run while a table loads and with a published seed. */
function requestCase<E extends "reject" | "skip" | "error" | "success">(
  name: string,
  event: E,
  path: RequestPath,
  failure: GuardFailure = "Error",
  early = false,
) {
  return { name, event, path, failure, early };
}

export const requestCases = [
  requestCase("guard rejects another URL", "reject", "elsewhere"),
  requestCase("strategy skips another URL", "skip", "elsewhere"),
  requestCase("matching another URL throws", "error", "elsewhere", "Error", true),
  requestCase("guard rejects after redirectTo", "reject", "alias"),
  requestCase("native commit after redirectTo", "success", "alias"),
  requestCase("guard throws an Error", "error", "elsewhere"),
  requestCase("guard throws an object", "error", "elsewhere", "object"),
  requestCase("guard throws zero", "error", "elsewhere", "zero"),
  requestCase("guard throws after redirectTo", "error", "alias", "object"),
] as const;

export function requestState(event: string, early: boolean, request: Attempt, page: string) {
  const rewritten = request.initialUrl !== request.targetUrl;
  const elsewhere = request.initialUrl !== page;
  return requestCases.find(
    (example) =>
      example.event === event &&
      example.early === early &&
      example.failure === request.failure &&
      (example.path === "alias" ? rewritten : elsewhere && !rewritten),
  )?.name;
}
