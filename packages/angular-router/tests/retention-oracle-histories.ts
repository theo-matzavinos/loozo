/**
 * The histories, grammar wiring and check helpers the three retention oracles share:
 * `retention-selection`, `retention-serialization` and `retention-results`, one law each, in
 * files of their own so each file's work stays within the gap check's budget. Together they
 * own the promise that a handle's `link` and `navigate` keep a retained search key the caller
 * leaves out: which keys they copy from the current URL, how the copies join the caller's URL,
 * and what the call returns, sends or throws. Between them they own `_generated/src/retain.ts`,
 * `_generated/src/search-keys.ts`, `_core/src/url.ts#withSearch`, the handle's `link` and
 * `navigate` with the `resolve` and `composed` steps `createDestinationHandle` defines for them
 * and, for the caller's URL they start from, `_core/src/url.ts#createUrl`. The handle's view
 * signals aren't theirs.
 *
 * ```ts
 * // On /o/c?workspace=acme&page=0x32&tags=b&tags=a&tags=a#old, with O owning the three keys:
 * page.link({ to: item, params: { id: "7" } }) // → /o/c/g/7?page=50&tags=b&tags=a&tags=a&workspace=acme
 * page.link({ to: item, params: { id: "7" }, search: { workspace: undefined, tags: [] } }) // → /o/c/g/7?page=50
 * page.link({ to: item, params: { id: "7" }, search: undefined }) // → the same URL as with no search
 * page.navigate({ to: item, params: { id: "7" }, state, info }) // → Angular's own promise, state and info passed as given
 * page.link({ to: other }) // → /u: a key of the same name owned elsewhere isn't copied
 * ```
 *
 * Why does `?page=50` appear when the URL said `0x32`, and why does `search: undefined` keep
 * the key that `search: { workspace: undefined }` drops? A copy is the parsed value, written
 * again by its codec, and a copy is owed exactly when the caller has no own entry for the key:
 * an own undefined entry is the caller's choice, while an undefined record has no entries. A
 * handle that read its page's search signal instead couldn't tell a missing `page` from one
 * equal to its fallback, and only one of them is copied.
 *
 * Three parts decide it. The owners are the declarations of the current URL's deepest primary
 * record, read in one state with that URL. The caller's entries are the own keys of its
 * `search` record. A present valid value is one value that parses to something other than
 * undefined, or for an array key at least one value, each parsing.
 *
 * The laws. Selection: for every admitted call that reaches composition, the handle reads one
 * current URL with its owners, and copies a key exactly when the primary destination has that
 * retained key, its owner is active, the caller has no own entry for it and the URL holds a
 * present valid value (SPEC §6 "Retained search keys": "Each call reads the URL and its owners
 * once"). Serialization: the URL the handle hands Angular's parser is the caller's URL with the
 * copies added, every pair spelled as createUrl spells it, in one global key order, with no
 * second read or stringification of the caller's values (SPEC §5 "Serialization"; withSearch:
 * "the caller's values are neither read nor stringified again"). Results and failures: a link
 * returns the composed tree without navigating; a navigation sends that tree once with exactly
 * the caller's behavior options and returns Angular's own promise; an invalid caller throws
 * before the current URL is read (a link given behavior options with a message that names
 * exactly those, in any order and wording), a thenable parse throws a TypeError after it, and a
 * copy's stringifier failure reaches the caller as createUrl's would, with nothing sent (SPEC §6
 * and §4). A broken selection loses a workspace or leaks one into an unrelated page; a broken
 * merge writes a URL Angular reorders or decodes differently; a broken result loses a
 * navigation's state or its promise.
 *
 * How the oracle knows: the model reads the plan alone. It names the declarations, the current
 * URL's raw values and the record whose ancestry are its owners, and four application codecs
 * whose parse and stringify answers it tabulates; it derives copies from those facts, spells the
 * expected URL with an independent UTF-8 speller, and predicts the tree from SPEC §6's
 * composition rows for a URL without open outlets. The driver calls the real handle factory
 * with genuine destinations, Angular's default serializer and a recording router, gives the
 * handle a state of the planned URL on its first read and a URL where every owner is active on
 * any later one, and records reads, the parser's argument, sends, options, the returned promise,
 * every stringifier call and a caller getter's reads. A constructed history keeps the calls
 * that reach its premise, then runs a generated call with the same handle. Owners can change
 * between calls.
 *
 * Limits: composition beyond a URL with no open outlet, a branch's tree beyond its query and
 * fragment, and redirects belong to the composition oracle; remembered keys and storage to their
 * own. Hydration, the browser URL before the first navigation and Angular's state timing are
 * proven by the navigation and SSR suites: here the state is given. Which of two failures in one
 * call comes first, a thenable after an invalid value of the same key, and a thenable for a key
 * nothing needs to parse aren't drawn. The number of internal validation reads isn't judged, nor
 * a getter on an array entry.
 */
import type { Observation } from "@tanstack/oracles";
import { pass, violation } from "@tanstack/oracles";
import {
  callsOf,
  type Expected,
  historyDraw,
  historyOf,
  type History,
  type Plan,
  reachOf,
  singleOptions,
} from "./retention-oracle.js";

export const authority =
  'SPEC §6 "Retained search keys"; SPEC §4 "Codecs"; SPEC §5 "Serialization"; _core/src/url.ts#withSearch. Decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: the three retention laws; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: a search record or fragment given undefined is omitted where the destination declares it, and an own undefined entry still clears its key; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-19: a link refused for its behavior options names exactly the rejected option keys, in any wording and order.';
export const limits =
  "Composition beyond a URL with no open outlet, a branch's tree beyond its query and fragment, redirects, remembered keys, storage, hydration and Angular's state timing are other oracles' and suites'. Which of two failures in one call comes first, a thenable after an invalid value of the same key, and a thenable for a key nothing needs to parse aren't drawn. Internal validation reads and a getter on an array entry aren't judged. The option histories draw enumerable own string keys. They leave symbol keys and hidden properties untested. The diagnostic check draws identifier keys, excluding conjunctions. It reads whole names in lists and clauses that explicitly reject options. Dotted and hyphenated names stay together. An initial URL field followed by a colon and space is a label. It recognizes the eight Angular options, the URL fields, the supplied keys and other camelCase names such as replaceURL. Without a marked list or recognized refusal it looks for clauses containing supplied keys. It treats a bare to in prose as a preposition. Other phrasings can be ambiguous, especially when advice uses an option name as an ordinary word.";

export const keysOfOrders = [
  { name: "workspace", wrap: "scalar", kind: "text" },
  { name: "page", wrap: "fallback", kind: "number" },
  { name: "tags", wrap: "array", kind: "text" },
  { name: "constructor", wrap: "plain", kind: "text" },
] as const;
export const orders = {
  workspace: ["acme"],
  page: ["0x32"],
  tags: ["b", "a", "a"],
  constructor: ["b"],
};

// Each constructed history reproduces one approved example or edge; the arbitrary can draw each.
export const constructed: ReadonlyArray<{ name: string; enters: string[]; history: History }> = [
  {
    name: "an order link copies every retained key",
    enters: [
      "link",
      "destination target",
      "search omitted",
      "copied scalar",
      "copied array",
      "canonicalized copy",
      "repeated values",
    ],
    history: historyOf(keysOfOrders, "C", [
      { target: "G", state: { record: "C", raws: orders, fragment: true } },
    ]),
  },
  {
    name: "an explicit undefined and an empty list clear their keys",
    enters: ["caller undefined clears", "caller value replaces", "search record"],
    history: historyOf(keysOfOrders, "C", [
      {
        target: "G",
        search: { workspace: "undefined", tags: 0 },
        state: { record: "C", raws: orders, fragment: true },
      },
    ]),
  },
  {
    name: "a whole search and fragment given undefined",
    enters: ["whole search undefined", "fragment undefined omitted", "own target"],
    history: historyOf(keysOfOrders, "G", [
      {
        search: "undefined",
        fragment: "undefined",
        state: { record: "G", raws: orders, fragment: true },
      },
    ]),
  },
  {
    name: "a navigation with a whole search given undefined",
    enters: ["whole search undefined", "navigate", "navigate with state and info"],
    history: historyOf(keysOfOrders, "O", [
      {
        target: "G",
        navigate: true,
        search: "undefined",
        options: "state and info",
        state: { record: "O", raws: orders },
      },
    ]),
  },
  {
    name: "falsy values and an undefined element are copied",
    enters: ["copied falsy value", "copied undefined element", "copied scalar", "copied array"],
    history: historyOf(
      [
        { name: "workspace", wrap: "scalar", kind: "falsy" },
        { name: "tags", wrap: "array", kind: "falsy" },
        { name: "page", wrap: "fallback", kind: "falsy" },
      ],
      "O",
      [
        {
          target: "O",
          navigate: true,
          state: {
            record: "O",
            raws: { workspace: ["zero"], tags: ["", "u", "nil"], page: ["no"] },
          },
        },
      ],
    ),
  },
  {
    name: "invalid, repeated, undefined and missing values copy nothing",
    enters: [
      "invalid value not copied",
      "repeated scalar not copied",
      "undefined parse not copied",
      "missing value not copied",
      "fallback key missing",
    ],
    history: historyOf(
      [
        { name: "page", wrap: "fallback", kind: "number" },
        { name: "workspace", wrap: "scalar", kind: "text" },
        { name: "10", wrap: "scalar", kind: "falsy" },
        { name: "tags", wrap: "array", kind: "number" },
      ],
      "O",
      [
        {
          target: "C",
          state: {
            record: "C",
            raws: { workspace: ["a", "b"], "10": ["u"], tags: ["007", "boom"] },
          },
        },
        {
          target: "C",
          state: { record: "C", raws: { page: ["acme"], tags: ["boom"], tab: ["a", "a"] } },
        },
      ],
    ),
  },
  {
    name: "owners change under one handle",
    enters: ["owner change on one handle", "owner inactive", "no known owners", "copied scalar"],
    history: historyOf(keysOfOrders, "G", [
      { state: { record: "G", raws: orders } },
      { state: { record: "X", raws: orders } },
      { navigate: true, state: { record: "unknown", raws: orders } },
    ]),
  },
  {
    name: "a key of the same name owned elsewhere",
    enters: ["same-name key, other owner"],
    history: historyOf(keysOfOrders, "O", [
      { target: "UC", state: { record: "C", raws: orders } },
      { target: "G", state: { record: "UC", raws: orders } },
      { target: "UC", state: { record: "UC", raws: orders } },
    ]),
  },
  {
    name: "the parent selector and an ancestor's handle",
    enters: ["parent selector", "ancestor handle", "copied scalar"],
    history: historyOf(keysOfOrders, "C", [
      { target: "up", state: { record: "G", raws: { ...orders, tab: ["acme"] } } },
      { target: "G", state: { record: "G", raws: { ...orders, tab: ["a b"] } } },
    ]),
  },
  {
    name: "a branch on and off the path, and a close",
    enters: ["branch target", "close", "navigate without options"],
    history: historyOf(keysOfOrders, "O", [
      { target: "P", id: "a b", state: { record: "C", raws: orders, fragment: true } },
      { target: "P", navigate: true, state: { record: "X", raws: orders, fragment: true } },
      { target: "close", navigate: true, state: { record: "G", raws: orders, fragment: true } },
    ]),
  },
  {
    name: "caller and copied keys interleave in code unit order",
    enters: [
      "integer-like keys",
      "encoded key",
      "interleaved pairs",
      "fragment written",
      "fragment and copies",
      "empty value",
      "getter entry",
    ],
    history: historyOf(
      [
        { name: "10", wrap: "scalar", kind: "text" },
        { name: "9", wrap: "scalar", kind: "text" },
        { name: "a b", wrap: "scalar", kind: "text" },
        { name: "é", wrap: "array", kind: "text" },
      ],
      "O",
      [
        {
          search: { "9": 1, é: 2 },
          getter: true,
          fragment: "name",
          state: { record: "O", raws: { "10": ["%41"], "a b": ["é"], é: ["b"], "9": ["a"] } },
        },
      ],
    ),
  },
  {
    name: "a thenable parse of a copied key",
    enters: ["thenable value"],
    history: historyOf([{ name: "workspace", wrap: "scalar", kind: "hazard" }], "O", [
      { navigate: true, state: { record: "O", raws: { workspace: ["later"] } } },
    ]),
  },
  {
    name: "a copy's stringifier throws",
    enters: ["copied stringify throws"],
    history: historyOf([{ name: "tags", wrap: "array", kind: "hazard" }], "O", [
      { navigate: true, state: { record: "O", raws: { tags: ["explode"] } } },
    ]),
  },
  {
    name: "a copy's stringifier returns a number",
    enters: ["copied nonstring"],
    history: historyOf([{ name: "workspace", wrap: "scalar", kind: "hazard" }], "O", [
      { state: { record: "O", raws: { workspace: ["count"] } } },
    ]),
  },
  {
    name: "a copy's stringifier returns ill-formed text",
    enters: ["copied ill-formed"],
    history: historyOf([{ name: "workspace", wrap: "fallback", kind: "hazard" }], "O", [
      { navigate: true, state: { record: "O", raws: { workspace: ["lone"] } } },
    ]),
  },
  {
    name: "invalid search records",
    enters: [
      "refused: unknown search key",
      "refused: search not a record",
      "refused: inherited search record",
    ],
    history: historyOf(keysOfOrders, "C", [
      { misuse: "unknown search key", navigate: true, state: { record: "C", raws: orders } },
      { misuse: "search not a record", state: { record: "C", raws: orders } },
      { misuse: "inherited search record", navigate: true, state: { record: "C", raws: orders } },
    ]),
  },
  {
    name: "an empty fragment where only f is declared",
    enters: [
      "refused: undeclared empty fragment on link",
      "refused: undeclared empty fragment on navigate",
    ],
    history: historyOf(keysOfOrders, "O", [
      { misuse: "undeclared empty fragment", state: { record: "O", raws: orders } },
      { misuse: "undeclared empty fragment", navigate: true, state: { record: "O", raws: orders } },
    ]),
  },
  {
    name: "forbidden fields given undefined",
    enters: [
      "refused: search undefined on a branch",
      "refused: fragment undefined without fragments",
      "refused: search undefined without search",
    ],
    history: historyOf(keysOfOrders, "O", [
      {
        misuse: "search undefined on a branch",
        navigate: true,
        state: { record: "O", raws: orders },
      },
      { misuse: "fragment undefined without fragments", state: { record: "O", raws: orders } },
      {
        misuse: "search undefined without search",
        navigate: true,
        state: { record: "O", raws: orders },
      },
    ]),
  },
  {
    name: "closes and params that don't fit",
    enters: [
      "refused: close with values",
      "refused: close of a primary destination",
      "refused: params undefined without params",
    ],
    history: historyOf(keysOfOrders, "O", [
      { misuse: "close with values", navigate: true, state: { record: "O", raws: orders } },
      { misuse: "close of a primary destination", state: { record: "O", raws: orders } },
      {
        misuse: "params undefined without params",
        navigate: true,
        state: { record: "O", raws: orders },
      },
    ]),
  },
  {
    name: "a caller's own failures",
    enters: [
      "refused: link with a behavior option",
      "refused: caller stringify throws",
      "refused: missing params",
    ],
    history: historyOf(keysOfOrders, "U", [
      { misuse: "link with a behavior option", state: { record: "O", raws: orders } },
      { misuse: "caller stringify throws", navigate: true, state: { record: "O", raws: orders } },
      { misuse: "missing params", navigate: true, state: { record: "O", raws: orders } },
    ]),
  },
  {
    name: "behavior options refused by name beside URL fields",
    enters: [
      "refused: link with a behavior option",
      "refused: link with several behavior options",
      "refused: link with behavior options beside URL fields",
    ],
    history: historyOf(keysOfOrders, "O", [
      {
        misuse: "link with a behavior option",
        target: "G",
        search: { workspace: 0 },
        fragment: "name",
        options: "replaceUrl",
        state: { record: "O", raws: orders },
      },
      {
        misuse: "link with a behavior option",
        target: "close",
        options: "browserUrl, onSameUrlNavigation and replaceUrl",
        state: { record: "O", raws: orders },
      },
      {
        navigate: true,
        options: "browserUrl, onSameUrlNavigation and replaceUrl",
        state: { record: "O", raws: orders },
      },
    ]),
  },
  ...singleOptions.map((options) => ({
    name: `link refuses ${options} alone and navigate forwards it`,
    enters: [`refused: link with only ${options}`],
    history: historyOf(keysOfOrders, "O", [
      { misuse: "link with a behavior option", options, state: { record: "O", raws: orders } },
      { navigate: true, options, state: { record: "O", raws: orders } },
    ]),
  })),
  {
    name: "two behavior options whose names are ordinary words",
    enters: ["refused: link with state and info", "refused: link with several behavior options"],
    history: historyOf(keysOfOrders, "O", [
      {
        misuse: "link with a behavior option",
        options: "state and info",
        state: { record: "O", raws: orders },
      },
      { navigate: true, options: "state and info", state: { record: "O", raws: orders } },
    ]),
  },
  {
    name: "a key outside Angular's options and state beside replaceUrl in either order",
    enters: [
      "refused: link with only replaceURL",
      "refused: link with state and replaceUrl",
      "refused: link with replaceUrl and state",
    ],
    history: historyOf(keysOfOrders, "O", [
      {
        misuse: "link with a behavior option",
        options: "replaceURL",
        state: { record: "O", raws: orders },
      },
      {
        misuse: "link with a behavior option",
        options: "state and replaceUrl",
        state: { record: "O", raws: orders },
      },
      {
        misuse: "link with a behavior option",
        options: "replaceUrl and state",
        state: { record: "O", raws: orders },
      },
    ]),
  },
  ...(["replaceUrl undefined", "state undefined and info"] as const).map((options) => ({
    name: `an own undefined option is present: ${options}`,
    enters: [`refused: link with ${options}`, `navigate with ${options}`],
    history: historyOf(keysOfOrders, "O", [
      { misuse: "link with a behavior option", options, state: { record: "O", raws: orders } },
      { navigate: true, options, state: { record: "O", raws: orders } },
    ]),
  })),
  {
    name: "navigate forwards unknown options and link refuses an own __proto__",
    enters: [
      "navigate with replaceURL",
      "navigate with __proto__",
      "refused: link with only __proto__",
    ],
    history: historyOf(keysOfOrders, "O", [
      { navigate: true, options: "replaceURL", state: { record: "O", raws: orders } },
      { navigate: true, options: "__proto__", state: { record: "O", raws: orders } },
      {
        misuse: "link with a behavior option",
        options: "__proto__",
        state: { record: "O", raws: orders },
      },
    ]),
  },
  {
    name: "two behavior options refused in both orders",
    enters: ["refused: link with a behavior option", "refused: link with several behavior options"],
    history: historyOf(keysOfOrders, "O", [
      {
        misuse: "link with a behavior option",
        options: "skipLocationChange and replaceUrl",
        state: { record: "O", raws: orders },
      },
      {
        misuse: "link with a behavior option",
        options: "replaceUrl and skipLocationChange",
        state: { record: "O", raws: orders },
      },
      { state: { record: "O", raws: orders } },
    ]),
  },
  {
    name: "records that aren't one plain record, and a close that isn't true",
    enters: ["refused: two arguments", "refused: an array record", "refused: close not true"],
    // Each would pass as a plain record: the first two carry a call that copies keys.
    history: historyOf(keysOfOrders, "C", [
      { misuse: "two arguments", navigate: true, state: { record: "C", raws: orders } },
      { misuse: "an array record", state: { record: "C", raws: orders } },
      { misuse: "close not true", navigate: true, state: { record: "C", raws: orders } },
    ]),
  },
  {
    name: "a route given as `to`",
    enters: ["refused: to a route"],
    history: historyOf(keysOfOrders, "C", [
      { misuse: "to a route", state: { record: "C", raws: orders } },
    ]),
  },
  {
    // C has a parent, which an unknown string mustn't select in place of `..`.
    name: "an unknown string selector on a handle with a parent",
    enters: ["refused: unknown string selector"],
    history: historyOf(keysOfOrders, "C", [
      { misuse: "unknown string selector", navigate: true, state: { record: "C", raws: orders } },
    ]),
  },
];

// The unknown selector needs a handle without a parent, such as U's.
const selectorHistory = historyOf(keysOfOrders, "U", [
  { target: "up", navigate: true, state: { record: "U", raws: orders } },
]);

const allStates = [
  ...new Set([
    ...constructed.flatMap((entry) => entry.enters),
    "refused: unknown selector",
    "active handle",
    "branch target off the path",
    "navigate with replaceUrl",
  ]),
];

export function histories(required: readonly string[]) {
  const named = [
    ...constructed,
    {
      name: "the parent selector of a route without one",
      enters: ["refused: unknown selector"],
      history: selectorHistory,
    },
  ];

  return {
    arbitrary: historyDraw,
    runs: 100,
    fixedSeeds: [1],
    states: required,
    measured: allStates.filter((state) => !required.includes(state)),
    fixed: named.map(({ name, history }) => ({ name: `original: ${name}`, history })),
    constructed: named.map(({ name, enters, history }) => ({
      name,
      enters: enters.filter((state) => required.includes(state)),
      build: (base: History): History => ({ ...history, calls: [...history.calls, base.calls[0]] }),
    })),
  };
}

export function reached(
  plan: Plan,
  _trace: ReadonlyArray<Observation>,
  expected: Expected[],
): string[] {
  return reachOf(plan, expected);
}

/** The first call whose observation breaks `law`, as `judge` reports it. */
export function eachCall(
  trace: ReadonlyArray<Observation>,
  expected: readonly Expected[],
  law: string,
  judge: (
    observed: ReturnType<typeof callsOf>[number],
    expected: Expected,
    at: string,
  ) => ReturnType<typeof violation> | undefined,
) {
  const calls = callsOf(trace);

  if (calls.length !== expected.length) {
    return violation("calls", `${calls.length} of ${expected.length} calls observed`, law);
  }

  for (const [index, observed] of calls.entries()) {
    const found = judge(observed, expected[index], `call ${index}`);

    if (found) {
      return found;
    }
  }

  return pass;
}

/** The tree a check compares: all of it, or a branch's query and fragment (composition's rows). */
export function comparable(
  tree: { query: unknown; fragment: unknown; segments?: unknown; outlets?: unknown } | object,
  owed: Expected,
) {
  // Anything but a tree, such as a link returning undefined, is compared whole.
  return !("query" in tree && "fragment" in tree)
    ? tree
    : "kind" in owed && owed.kind === "branch"
      ? { query: tree.query, fragment: tree.fragment }
      : tree;
}
