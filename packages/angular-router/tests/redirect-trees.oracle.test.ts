/**
 * This oracle owns the tree a typed redirect hands Angular: the destination's whole URL with its
 * anchor, branch, child order and parent links, the empty primary group a root-level branch gets
 * when the root configuration would split one out, and the query and fragment its search and
 * fragment policies leave. It checks the returned tree and what Angular reads back from its
 * serialization, through the eager and the lazy adapter. It owns
 * `_generated/src/callbacks.ts#redirect`.
 *
 * ```ts
 * defineRoute("old/$id", { params: { id } }).redirect({ to: chat, search: { mode: "drop" }, fragment: { mode: "drop" } })
 * // root config [{ path: "home" }, { path: "" }]  → root children: primary (empty), chat
 * // root config [{ path: "**" }]                 → root children: chat
 * // both serialize to /(chat:chat/7), which reads back as chat alone
 * // search { mode: "replace", values: { page: 0, flag: false, q: "", tag: ["a", "a"] } }
 * //                                              → ?flag=false&page=0&q=&tag=a&tag=a
 * ```
 *
 * Why compare a whole tree when the address looks right? Two trees can serialize to one
 * address: Angular matches a redirect's tree as returned, without the split it gives a fresh URL,
 * so a tree without the empty primary group loses the page beside a root-level branch although
 * its address is the same. A policy that drops a falsy value, folds duplicates or keeps one of
 * several incoming values also changes where people land.
 *
 * Three parts decide. The destination: its effective path, below its anchor when it sits in a
 * branch, every other branch gone. The root group: an empty primary group first, for a root-level
 * branch, exactly when the root configuration has an empty-path primary route that matches by
 * prefix. The policies: preserve carries the incoming query and fragment as they came, drop
 * removes them, replace writes only the supplied values the target's search declares.
 *
 * The law. Redirect destination tree: for every successful redirect, the returned tree holds the
 * target's effective path (translated words included) in its outlet below its anchor, each child
 * linked to its parent, with an empty primary group first exactly for a root-level branch whose
 * root configuration has an empty-path primary route matching by prefix; its query is the
 * incoming one for preserve (unknown keys, every value in order, nothing parsed), empty for drop,
 * and for replace each supplied defined value of the target's effective search, written by its
 * codec, an `arrayParam` list one value per element and nothing when empty, keeping zero, false,
 * empty strings and duplicates; its fragment is the incoming one, none, or the replacement.
 * Angular's reading of its serialization is that tree without the empty primary group. A
 * root-level branch whose path writes no segment fails with a TypeError naming the destination and
 * its outlet, before Angular converts anything. (SPEC §9 policies table, "A redirect into a
 * branch" and "Redirect execution"; §5 branches; decision by Theophilos Matzavinos (GitHub
 * theo-matzavinos), 2026-12-16: the redirect oracle design's third law; his decision of
 * 2026-12-16 to check which ids a diagnostic is about, not its wording.)
 *
 * How the oracle knows: the model reads the plan only. It writes the expected groups from each
 * target's declared words and outlet, decides the empty primary group from the drawn root
 * configuration, and builds the query and fragment from the drawn incoming pairs and replacement
 * record, never from the router's helpers. The driver visits a fixed source with Angular's
 * injection context, a recording Router whose `config` is the drawn root configuration, and
 * Angular's default serializer, and reads the tree back through that serializer.
 *
 * Limits: how source values become path values is the path-values oracle's, and the source here
 * is one parsed scalar or a catchall; declaration and refusals are the declaration oracle's;
 * whether Angular renders the page beside the branch is the outlets suite's. Six target shapes,
 * up to three root routes, three incoming keys with two values each and five replacement keys.
 * Counting codec writes checks the current adapter, not a public guarantee.
 */
import { differs, oracleProperty, pass, violation, type Observation } from "@tanstack/oracles";
import type { Params, Route } from "@angular/router";
import fc from "fast-check";
import { arrayParam, defineDestination, defineRoute } from "../_core/src/index.js";
import { angularDevMode, at, judged, messageOf, restoreAngularDevMode } from "./native-oracle.js";
import {
  readBackView,
  returnedView,
  thrownView,
  visit,
  type Adapter,
  type GroupView,
  type ThrownView,
  type TreeView,
} from "./redirect-oracle.js";

restoreAngularDevMode();

const law = "redirect destination tree";

type Shape = "items" | "nested" | "branch" | "chat" | "chat rest" | "root";
type RootRoute =
  | "empty"
  | "empty prefix"
  | "empty full"
  | "empty primary"
  | "empty chat"
  | "catchall"
  | "home";
type Policy = "preserve" | "drop" | "replace";
type SearchKey = "tag" | "page" | "flag" | "q" | "sort";
type QueryKey = SearchKey | "x";
type Rest = "r1" | "r2";

/** A replacement value: left out, given as undefined, or a value of the key's type. */
type Supplied<T> =
  | { readonly kind: "absent" }
  | { readonly kind: "undefined" }
  | { readonly kind: "value"; readonly value: T };

interface Replacement {
  readonly tag: Supplied<readonly string[]>;
  readonly page: Supplied<number>;
  readonly flag: Supplied<boolean>;
  readonly q: Supplied<string>;
  readonly sort: Supplied<string>;
}

interface History {
  readonly adapter: Adapter;
  readonly shape: Shape;
  readonly translated: boolean;
  /** The catchall elements a `chat rest` redirect carries. */
  readonly rest: readonly Rest[];
  readonly config: readonly RootRoute[];
  readonly search: Policy;
  readonly fragment: Policy;
  readonly replacement: Replacement;
  readonly incoming: ReadonlyArray<readonly [QueryKey, readonly string[]]>;
  readonly incomingFragment: string | null;
}

type Plan = History;

/** Each target's effective search keys; branch members and chat declare none of their own. */
const searchOf: Readonly<Record<Shape, readonly SearchKey[]>> = {
  items: ["tag", "page", "flag", "q"],
  nested: ["tag", "page", "q"],
  branch: ["sort", "tag"],
  chat: [],
  "chat rest": [],
  root: [],
};
/** Only items and nested declare fragment names; a branch member declares none. */
const fragmentsOf: ReadonlySet<Shape> = new Set(["items", "nested"]);
const restSpelling: Readonly<Record<Rest, string>> = { r1: "a/b", r2: "(p)" };

// Shared objects, since fc.constant takes back only the very value it holds.
const absent = { kind: "absent" } as const;
const undefinedValue = { kind: "undefined" } as const;

function supplied<T>(value: fc.Arbitrary<T>): fc.Arbitrary<Supplied<T>> {
  return fc.oneof(
    { arbitrary: fc.constant(absent), weight: 1 },
    { arbitrary: fc.constant(undefinedValue), weight: 1 },
    {
      arbitrary: value.map(
        (v): Supplied<T> => ({ kind: "value", value: v }),
        // The unmapper lets a constructed history shrink.
        (u) => {
          if (typeof u === "object" && u !== null && (u as { kind?: unknown }).kind === "value") {
            return (u as { value: T }).value;
          }

          throw new TypeError("not a supplied value");
        },
      ),
      weight: 3,
    },
  );
}

const historyDraw: fc.Arbitrary<History> = fc.record({
  adapter: fc.constantFrom<Adapter>("eager", "lazy"),
  shape: fc.constantFrom<Shape>("items", "nested", "branch", "chat", "chat rest", "root"),
  translated: fc.boolean(),
  rest: fc.array(fc.constantFrom<Rest>("r1", "r2"), { maxLength: 2 }),
  config: fc.array(
    fc.constantFrom<RootRoute>(
      "empty",
      "empty prefix",
      "empty full",
      "empty primary",
      "empty chat",
      "catchall",
      "home",
    ),
    { maxLength: 3 },
  ),
  search: fc.constantFrom<Policy>("preserve", "drop", "replace"),
  fragment: fc.constantFrom<Policy>("preserve", "drop", "replace"),
  replacement: fc.record({
    tag: supplied(fc.array(fc.constantFrom("a", "b", "a&b", ""), { maxLength: 3 })),
    page: supplied(fc.constantFrom(0, 12)),
    flag: supplied(fc.boolean()),
    q: supplied(fc.constantFrom("", "x y")),
    sort: supplied(fc.constantFrom("", "price")),
  }),
  incoming: fc.uniqueArray(
    fc.tuple(
      fc.constantFrom<QueryKey>("tag", "page", "flag", "q", "sort", "x"),
      fc.array(fc.constantFrom("1", "a&b", "%26", "", "0x10", "name"), {
        minLength: 1,
        maxLength: 2,
      }),
    ),
    { maxLength: 3, selector: ([key]) => key },
  ),
  incomingFragment: fc.constantFrom<string | null>(null, "f", "a b", "top"),
});

/** A fragment replacement only into a target that declares fragment names. */
function resolve(history: History): Plan {
  return {
    ...history,
    fragment:
      history.fragment === "replace" && !fragmentsOf.has(history.shape) ? "drop" : history.fragment,
    rest: history.shape === "chat rest" ? history.rest : [],
  };
}

/** The root configuration's routes, as an application's root table would hold them. */
function routeOf(kind: RootRoute): Route {
  switch (kind) {
    case "empty":
      return { path: "" };
    case "empty prefix":
      return { path: "", pathMatch: "prefix" };
    case "empty full":
      return { path: "", pathMatch: "full" };
    case "empty primary":
      return { path: "", outlet: "primary" };
    case "empty chat":
      return { path: "", outlet: "chat" };
    case "catchall":
      return { path: "**" };
    case "home":
      return { path: "home" };
  }
}

/** Whether Angular's split of a fresh URL would give the root an empty primary group. */
function splitsPrimary(config: readonly RootRoute[]): boolean {
  return config.some(
    (kind) => kind === "empty" || kind === "empty prefix" || kind === "empty primary",
  );
}

type Expected =
  | { readonly failure: ThrownView; readonly names: readonly string[] }
  | { readonly tree: TreeView; readonly readBack: TreeView; readonly writes: number };

const group = (segments: readonly string[], children: GroupView["children"] = []): GroupView => ({
  segments,
  matrix: 0,
  children,
});

function incomingParams(plan: Plan): Params {
  return Object.fromEntries(
    plan.incoming.map(([key, values]) => [key, values.length === 1 ? values[0] : [...values]]),
  );
}

/**
 * SPEC §9: the destination's own URL replaces the whole URL; the policies decide the query and
 * fragment; a root-level branch gets the empty primary group the root's split would give it.
 */
function model(plan: Plan): Expected {
  const word = (canonical: string, translated: string): string =>
    plan.translated ? translated : canonical;
  let children: GroupView["children"];
  let rootBranch = false;

  switch (plan.shape) {
    case "items":
      children = [["primary", true, group([word("items", "είδη"), "7"])]];
      break;
    case "nested":
      children = [
        ["primary", true, group([word("orgs", "οργανισμοί"), "7", word("items", "είδη"), "7"])],
      ];
      break;
    case "branch":
      children = [
        [
          "primary",
          true,
          group(
            [word("products", "προϊόντα")],
            [["detail", true, group([word("item", "είδος"), "7"])]],
          ),
        ],
      ];
      break;
    case "chat":
      rootBranch = true;
      children = [["chat", true, group([word("chat", "συνομιλία"), "7"])]];
      break;
    case "chat rest":
      if (plan.rest.length === 0) {
        return {
          failure: {
            class: "TypeError",
            scripted: null,
            source: undefined,
            key: undefined,
            reason: undefined,
            cause: null,
          },
          names: ["chatRest", "chat"],
        };
      }

      rootBranch = true;
      children = [["chat", true, group(plan.rest.map((element) => restSpelling[element]))]];
      break;
    case "root":
      // The root path: no group at all, whatever the root configuration holds.
      children = [];
      break;
  }

  let query: TreeView["query"] = [];
  let writes = 0;

  if (plan.search === "preserve") {
    query = plan.incoming
      .map(([key, values]): readonly [string, readonly string[]] => [key, [...values]])
      .sort(([a], [b]) => (a < b ? -1 : 1));
  } else if (plan.search === "replace") {
    const entries: Array<readonly [string, readonly string[]]> = [];

    for (const key of searchOf[plan.shape]) {
      const value = plan.replacement[key];

      if (value.kind !== "value") {
        continue;
      }

      if (key === "tag") {
        const list = value.value as readonly string[];

        writes += list.length;

        if (list.length > 0) {
          entries.push([key, [...list]]);
        }
      } else {
        writes += 1;
        entries.push([key, [String(value.value)]]);
      }
    }

    query = entries.sort(([a], [b]) => (a < b ? -1 : 1));
  }

  let fragment: string | null = null;

  if (plan.fragment === "preserve") {
    fragment = plan.incomingFragment;
  } else if (plan.fragment === "replace") {
    fragment = "detail";
  }

  const split = rootBranch && splitsPrimary(plan.config);
  const tree: TreeView = {
    root: group([], split ? [["primary", true, group([])], ...children] : children),
    query,
    fragment,
  };

  return { tree, readBack: { ...tree, root: group([], children) }, writes };
}

const driver = judged<Plan>(
  async (plan, observe, subject) => {
    let searchParses = 0;
    let searchWrites = 0;
    const seven = { label: "7" };
    const elements: Record<Rest, { label: string }> = { r1: { label: "r1" }, r2: { label: "r2" } };
    const source = {
      parse: subject.fixture((raw: string): unknown =>
        raw === "7" ? seven : elements[raw as Rest],
      ),
      stringify: subject.fixture((): string => "source"),
    };
    const id = {
      parse: subject.fixture((raw: string): unknown => raw),
      stringify: subject.fixture((value: unknown): unknown => {
        if (value === seven) {
          return "7";
        }

        const element = Object.entries(elements).find(([, known]) => known === value);

        return element ? restSpelling[element[0] as Rest] : "an unexpected value";
      }),
    };
    const searchCodec = (write: (value: unknown) => string) => ({
      parse: subject.fixture((raw: string): unknown => {
        searchParses += 1;

        return raw;
      }),
      stringify: subject.fixture((value: unknown): unknown => {
        searchWrites += 1;

        return write(value);
      }),
    });
    const text = searchCodec((value) => (typeof value === "string" ? value : "not text"));
    const codecs = {
      tag: arrayParam(text as never),
      page: searchCodec((value) => (typeof value === "number" ? String(value) : "not a number")),
      flag: searchCodec((value) => (typeof value === "boolean" ? String(value) : "not a boolean")),
      q: text,
      sort: text,
    };
    const pick = (keys: readonly SearchKey[]): Record<string, unknown> =>
      Object.fromEntries(keys.map((key) => [key, codecs[key]]));
    const words = (translation: string): readonly string[] | undefined =>
      plan.translated ? [translation] : undefined;
    let target: unknown;
    let mapping: Record<string, string>;

    switch (plan.shape) {
      case "items":
        target = defineDestination(
          "items/$id",
          { params: { id }, search: pick(searchOf.items), fragments: ["top", "detail"] } as never,
          { id: "items", segments: words("είδη") },
        );
        mapping = { id: "id" };
        break;
      case "nested": {
        const org = defineDestination(
          "orgs/$o",
          { params: { o: id }, search: pick(["tag"]) } as never,
          { id: "org", segments: words("οργανισμοί") },
        );
        const layout = defineDestination("", { parent: org } as never, { id: "layout" });

        target = defineDestination(
          "items/$i",
          {
            parent: layout,
            params: { i: id },
            search: pick(["page", "q"]),
            fragments: ["detail"],
          } as never,
          { id: "item", segments: words("είδη") },
        );
        mapping = { o: "id", i: "id" };
        break;
      }
      case "branch": {
        const products = defineDestination("products", { search: pick(searchOf.branch) } as never, {
          id: "products",
          segments: words("προϊόντα"),
        });

        target = defineDestination(
          "item/$id",
          { parent: products, outlet: "detail", params: { id } } as never,
          { id: "detail-item", segments: words("είδος") },
        );
        mapping = { id: "id" };
        break;
      }
      case "chat":
        target = defineDestination("chat/$id", { outlet: "chat", params: { id } } as never, {
          id: "chat",
          segments: words("συνομιλία"),
        });
        mapping = { id: "id" };
        break;
      case "chat rest":
        target = defineDestination("$rest[]", { outlet: "chat", params: { rest: id } } as never, {
          id: "chatRest",
        });
        mapping = { rest: "rest" };
        break;
      case "root":
        target = defineDestination("", {} as never, { id: "root" });
        mapping = {};
        break;
    }

    const values: Record<string, unknown> = {};

    for (const key of searchOf[plan.shape]) {
      const value = plan.replacement[key];

      if (value.kind === "undefined") {
        values[key] = undefined;
      } else if (value.kind === "value") {
        values[key] = key === "tag" ? [...(value.value as readonly string[])] : value.value;
      }
    }

    // The source's own search keys, named like incoming ones; a parse would answer differently
    // from the raw value, but the adapter never parses them.
    let sourceSearchParses = 0;
    const sourceSearchCodec = {
      parse: subject.fixture((raw: string): unknown => {
        sourceSearchParses += 1;

        return `parsed ${raw}`;
      }),
      stringify: subject.fixture((value: unknown): string => String(value)),
    };
    const sourceSearch = { q: sourceSearchCodec, sort: sourceSearchCodec, x: sourceSearchCodec };
    const declare = (): unknown => {
      const rest = plan.shape === "chat rest";
      const route = rest
        ? defineRoute("gone/$rest[]", { params: { rest: source }, search: sourceSearch } as never)
        : defineRoute("old/$id", { params: { id: source }, search: sourceSearch } as never);

      return route.redirect({
        to: target,
        params: mapping,
        search: plan.search === "replace" ? { mode: "replace", values } : { mode: plan.search },
        fragment:
          plan.fragment === "replace"
            ? { mode: "replace", value: "detail" }
            : { mode: plan.fragment },
      } as never);
    };
    const url = plan.shape === "chat rest" ? ["gone", ...plan.rest] : ["old", "7"];
    const result = await visit(subject, {
      adapter: plan.adapter,
      declare,
      incoming: { url, query: incomingParams(plan), fragment: plan.incomingFragment },
      config: plan.config.map(routeOf),
    });

    if ("threw" in result.outcome) {
      observe("outcome", thrownView(result.outcome.threw, new Map()));
      observe("message", messageOf(result.outcome.threw));
    } else {
      observe("outcome", "returned");
      observe("tree", returnedView(result.outcome.returned));
      observe("read back", readBackView(result.outcome.returned));
    }

    observe("natives", result.natives.length);
    observe("search parses", searchParses);
    observe("source search parses", sourceSearchParses);
    observe("search writes", searchWrites);
  },
  [angularDevMode],
);

/** Whether a message names `id` as a whole word. */
function identifies(message: string, id: string): boolean {
  return new RegExp(`(?:^|[^\\w$-])${id}(?:[^\\w$-]|$)`).test(message);
}

function check(_plan: Plan, trace: readonly Observation[], expected: Expected) {
  const completed = at(trace, "completed");

  if (completed !== true) {
    return violation("completed", `the history ended with ${String(completed)}`, law);
  }

  if ("failure" in expected) {
    const outcome = at(trace, "outcome");

    if (outcome === "returned") {
      return violation("outcome", "the redirect returned a tree", law);
    }

    const message = String(at(trace, "message"));

    return (
      differs("outcome", law, outcome, expected.failure) ??
      differs(
        "diagnostic ids",
        law,
        expected.names.filter((name) => !identifies(message, name)),
        [],
        message,
      ) ??
      differs("natives", law, at(trace, "natives"), 0) ??
      differs("source search parses", law, at(trace, "source search parses"), 0) ??
      pass
    );
  }

  return (
    differs("outcome", law, at(trace, "outcome"), "returned") ??
    differs("tree", law, at(trace, "tree"), expected.tree) ??
    differs("read back", law, at(trace, "read back"), expected.readBack) ??
    differs("natives", law, at(trace, "natives"), 1) ??
    differs("search parses", law, at(trace, "search parses"), 0) ??
    differs("source search parses", law, at(trace, "source search parses"), 0) ??
    differs("search writes", law, at(trace, "search writes"), expected.writes) ??
    pass
  );
}

function reached(plan: Plan): string[] {
  const states = [`adapter ${plan.adapter}`, `shape ${plan.shape}`];

  if (plan.shape === "chat rest" && plan.rest.length === 0) {
    return [...states, "empty branch group"];
  }

  states.push(`policy ${plan.search} and ${plan.fragment}`);

  if (plan.translated && plan.shape !== "chat rest" && plan.shape !== "root") {
    states.push("translated words");
  }

  if (plan.shape === "chat" || plan.shape === "chat rest") {
    if (splitsPrimary(plan.config)) {
      states.push("empty primary group");

      const first = plan.config.findIndex((kind) => splitsPrimary([kind]));

      if (first > 0) {
        states.push("splitting route after a sibling");
      }
    } else {
      states.push(
        plan.config.length > 0 ? "root routes that don't split" : "empty root configuration",
      );
    }
  }

  if (plan.search === "preserve") {
    if (plan.incoming.some(([key]) => key === "x")) {
      states.push("preserve keeps an unknown key");
    }

    if (plan.incoming.some(([, values]) => values.length > 1)) {
      states.push("preserve keeps repeated values");
    }
  }

  if (plan.search === "replace") {
    const keys = searchOf[plan.shape];
    const value = (key: SearchKey): Supplied<unknown> =>
      keys.includes(key) ? plan.replacement[key] : absent;
    const tag = value("tag");

    if (
      [value("page"), value("flag"), value("q"), value("sort")].some(
        (v) => v.kind === "value" && !v.value,
      )
    ) {
      states.push("replace keeps a falsy value");
    }

    if (tag.kind === "value" && (tag.value as string[]).length === 0) {
      states.push("replace omits an empty list");
    }

    if (
      tag.kind === "value" &&
      new Set(tag.value as string[]).size < (tag.value as string[]).length
    ) {
      states.push("replace keeps duplicates");
    }

    if (keys.some((key) => plan.replacement[key].kind === "undefined")) {
      states.push("replace omits undefined");
    }

    if (plan.shape === "branch" && plan.replacement.sort.kind === "value") {
      states.push("replace writes a branch's inherited search");
    }

    if (plan.incoming.length > 0) {
      states.push("replace removes incoming keys");
    }
  }

  return states;
}

const none: Replacement = {
  tag: absent,
  page: absent,
  flag: absent,
  q: absent,
  sort: absent,
};

const base: History = {
  adapter: "eager",
  shape: "items",
  translated: false,
  rest: [],
  config: [],
  search: "drop",
  fragment: "drop",
  replacement: none,
  incoming: [["x", ["1"]]],
  incomingFragment: "f",
};

const policies: readonly Policy[] = ["preserve", "drop", "replace"];
const policyStates = policies.flatMap((search) =>
  policies.map((fragment) => `policy ${search} and ${fragment}`),
);

oracleProperty({
  id: "redirect destination tree",
  law: {
    statement:
      "For every successful redirect, the returned tree holds the target's effective path (translated words included) in its outlet below its anchor, each child linked to its parent, with an empty primary group first exactly for a root-level branch whose root configuration has an empty-path primary route matching by prefix; its query is the incoming one for preserve (unknown keys, every value in order, nothing parsed), empty for drop, and for replace each supplied defined value of the target's effective search written by its codec, an arrayParam list one value per element and nothing when empty, keeping zero, false, empty strings and duplicates; its fragment is the incoming one, none, or the replacement. Angular reads its serialization back as that tree without the empty primary group. A root-level branch whose path writes no segment fails with a TypeError naming the destination and its outlet before Angular converts anything.",
    authority:
      'SPEC §9 policies table, "A redirect into a branch" and "Redirect execution", §5 branches; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: the third law of the redirect oracle design, one native conversion and codec counts being checks on the current adapter; his decision of 2026-12-16 that a diagnostic is checked for the ids it identifies, not its wording.',
    limits:
      "Source parsing and path writing are the path-values oracle's, so the source is one scalar or a catchall; declaration and refusals are the declaration oracle's; whether Angular renders the page beside the branch is the outlets suite's. Six target shapes, up to three root routes, three incoming keys with up to two values each, five replacement keys. A fragment replacement is drawn only into targets that declare fragment names.",
  },
  owns: ["_generated/src/callbacks.ts#redirect", "_generated/src/callbacks.ts#lazyRedirect"],
  resolve,
  histories: {
    arbitrary: historyDraw,
    runs: 150,
    fixedSeeds: [1],
    states: [
      "adapter eager",
      "adapter lazy",
      "shape items",
      "shape nested",
      "shape branch",
      "shape chat",
      "shape chat rest",
      "shape root",
      ...policyStates,
      "translated words",
      "empty primary group",
      "splitting route after a sibling",
      "root routes that don't split",
      "empty root configuration",
      "preserve keeps an unknown key",
      "preserve keeps repeated values",
      "replace keeps a falsy value",
      "replace omits an empty list",
      "replace keeps duplicates",
      "replace omits undefined",
      "replace writes a branch's inherited search",
      "replace removes incoming keys",
      "empty branch group",
    ],
    constructed: [
      ...policies.flatMap((search) =>
        policies.map((fragment) => ({
          name: `items with search ${search} and fragment ${fragment}`,
          enters: [`policy ${search} and ${fragment}`, "shape items", "adapter eager"],
          build: (): History => ({
            ...base,
            search,
            fragment,
            incoming: [
              ["x", ["1", "1"]],
              ["page", ["0x10"]],
            ],
            replacement: {
              ...none,
              page: { kind: "value", value: 0 },
              tag: { kind: "value", value: ["a", "a"] },
            },
          }),
        })),
      ),
      // The root suite's branch examples, with their incoming query, fragment and root routes.
      ...(
        [
          ["replace with sort", "replace", { ...none, sort: { kind: "value", value: "price" } }],
          ["replace with nothing", "replace", none],
          ["preserve", "preserve", none],
          ["drop", "drop", none],
        ] as const
      ).map(([label, search, replacement]) => ({
        name: `the nested branch example: ${label}`,
        enters: ["shape branch", `policy ${search} and drop`],
        build: (): History => ({
          ...base,
          shape: "branch" as const,
          search,
          replacement,
          incoming: [
            ["sort", ["name"]],
            ["x", ["1"]],
          ] as History["incoming"],
          incomingFragment: "top",
        }),
      })),
      {
        name: "the root branch example: an empty path and a catchall",
        enters: ["shape chat", "empty primary group", "policy drop and drop"],
        build: (): History => ({
          ...base,
          shape: "chat",
          config: ["empty", "catchall"],
          incomingFragment: "f",
        }),
      },
      {
        name: "the root path beside an empty-path route",
        enters: ["shape root", "policy drop and drop"],
        build: (): History => ({ ...base, shape: "root", config: ["empty", "home"] }),
      },
      {
        name: "the root branch example: an explicit primary empty path, preserving",
        enters: ["shape chat", "empty primary group", "policy preserve and preserve"],
        build: (): History => ({
          ...base,
          shape: "chat",
          config: ["empty primary"],
          search: "preserve",
          fragment: "preserve",
          incomingFragment: "f",
        }),
      },
      ...(
        [
          ["no root routes", []],
          ["a catchall", ["catchall"]],
          ["a full-match empty path", ["empty full"]],
          ["a chat-outlet empty path", ["empty chat"]],
          ["a home route", ["home"]],
        ] as const
      ).map(([label, config]) => ({
        name: `the root branch example without a split: ${label}`,
        enters: ["shape chat"],
        build: (): History => ({
          ...base,
          shape: "chat" as const,
          config: [...config],
          incomingFragment: "f",
        }),
      })),
      {
        name: "falsy values, duplicates and undefined replace an incoming query",
        enters: [
          "replace keeps a falsy value",
          "replace keeps duplicates",
          "replace omits undefined",
          "replace removes incoming keys",
        ],
        build: (): History => ({
          ...base,
          search: "replace",
          replacement: {
            ...none,
            tag: { kind: "value", value: ["a&b", "", "a&b"] },
            page: { kind: "value", value: 0 },
            flag: { kind: "value", value: false },
            q: undefinedValue,
          },
          incoming: [["q", ["1"]]],
        }),
      },
      {
        name: "an empty list replaces nothing",
        enters: ["replace omits an empty list"],
        build: (): History => ({
          ...base,
          search: "replace",
          replacement: {
            ...none,
            tag: { kind: "value", value: [] },
            q: { kind: "value", value: "" },
          },
        }),
      },
      {
        name: "preserve keeps unknown and repeated values unparsed",
        enters: ["preserve keeps an unknown key", "preserve keeps repeated values"],
        build: (): History => ({
          ...base,
          search: "preserve",
          fragment: "preserve",
          incoming: [
            ["x", ["a&b", "a&b"]],
            ["page", ["0x10", "%26"]],
            ["tag", [""]],
          ],
          incomingFragment: "a b",
        }),
      },
      {
        name: "a nested target below a pathless layout, translated",
        enters: ["shape nested", "translated words", "adapter lazy"],
        build: (): History => ({
          ...base,
          adapter: "lazy",
          shape: "nested",
          translated: true,
          search: "replace",
          fragment: "replace",
          replacement: {
            ...none,
            tag: { kind: "value", value: ["b"] },
            page: { kind: "value", value: 12 },
          },
        }),
      },
      {
        name: "a branch member's inherited search replaced",
        enters: ["shape branch", "replace writes a branch's inherited search"],
        build: (): History => ({
          ...base,
          shape: "branch",
          search: "replace",
          replacement: {
            ...none,
            sort: { kind: "value", value: "" },
            tag: { kind: "value", value: ["a"] },
          },
          incoming: [["x", ["1"]]],
        }),
      },
      {
        name: "a root-level branch after a home route and an empty prefix route",
        enters: ["shape chat", "empty primary group", "splitting route after a sibling"],
        build: (): History => ({
          ...base,
          shape: "chat",
          config: ["home", "empty prefix"],
          search: "preserve",
          fragment: "preserve",
        }),
      },
      {
        name: "a root-level branch beside routes that don't split",
        enters: ["shape chat", "root routes that don't split"],
        build: (): History => ({
          ...base,
          shape: "chat",
          config: ["catchall", "empty full", "empty chat"],
        }),
      },
      {
        name: "a root-level branch with no root routes",
        enters: ["empty root configuration"],
        build: (): History => ({ ...base, shape: "chat", config: [] }),
      },
      {
        name: "a root-level catchall branch carrying two elements",
        enters: ["shape chat rest", "empty primary group"],
        build: (): History => ({
          ...base,
          shape: "chat rest",
          rest: ["r1", "r2"],
          config: ["empty primary"],
        }),
      },
      {
        name: "a root-level catchall branch with nothing to write",
        enters: ["shape chat rest", "empty branch group"],
        build: (): History => ({ ...base, shape: "chat rest", rest: [], config: ["empty"] }),
      },
      // Appended below, so the histories above keep their bases: the source's own search keys
      // beside matching incoming values, through the lazy adapter, under each search policy.
      ...policies.map((search) => ({
        name: `source search keys left unparsed: lazy, search ${search}`,
        enters: ["adapter lazy", `policy ${search} and drop`],
        build: (): History => ({
          ...base,
          adapter: "lazy" as const,
          search,
          replacement: { ...none, q: { kind: "value" as const, value: "x y" } },
          incoming: [
            ["q", ["1"]],
            ["sort", ["name"]],
            ["x", ["1"]],
          ],
        }),
      })),
    ],
  },
  model,
  reached,
  driver,
  check,
  calibrations: [
    {
      name: "only the first root route inspected",
      law,
      history: { constructed: "a root-level branch after a home route and an empty prefix route" },
      corrupt: (trace) =>
        trace.map((observation) => {
          if (observation.checkpoint !== "tree") {
            return observation;
          }

          const tree = observation.value as TreeView;

          return {
            ...observation,
            value: { ...tree, root: { ...tree.root, children: tree.root.children.slice(1) } },
          };
        }),
    },
    {
      name: "falsy replacements dropped",
      law,
      history: { constructed: "falsy values, duplicates and undefined replace an incoming query" },
      corrupt: (trace) =>
        trace.map((observation) => {
          if (observation.checkpoint !== "tree") {
            return observation;
          }

          const tree = observation.value as TreeView;

          return {
            ...observation,
            value: { ...tree, query: tree.query.filter(([key]) => key !== "page") },
          };
        }),
    },
    {
      name: "duplicates folded",
      law,
      history: { constructed: "falsy values, duplicates and undefined replace an incoming query" },
      corrupt: (trace) =>
        trace.map((observation) => {
          if (observation.checkpoint !== "tree") {
            return observation;
          }

          const tree = observation.value as TreeView;
          const query = tree.query.map(([key, values]): readonly [string, readonly string[]] => [
            key,
            [...new Set(values)],
          ]);

          return { ...observation, value: { ...tree, query } };
        }),
    },
    {
      name: "the first incoming value kept",
      law,
      history: { constructed: "preserve keeps unknown and repeated values unparsed" },
      corrupt: (trace) =>
        trace.map((observation) => {
          if (observation.checkpoint !== "tree") {
            return observation;
          }

          const tree = observation.value as TreeView;
          const query = tree.query.map(([key, values]): readonly [string, readonly string[]] => [
            key,
            values.slice(0, 1),
          ]);

          return { ...observation, value: { ...tree, query } };
        }),
    },
    {
      name: "a child detached from its parent",
      law,
      history: { constructed: "a root-level catchall branch carrying two elements" },
      corrupt: (trace) =>
        trace.map((observation) => {
          if (observation.checkpoint !== "tree") {
            return observation;
          }

          const tree = observation.value as TreeView;
          const children = tree.root.children.map(
            ([outlet, , child]): readonly [string, boolean, GroupView] => [outlet, false, child],
          );

          return { ...observation, value: { ...tree, root: { ...tree.root, children } } };
        }),
    },
    {
      name: "a search value parsed",
      law,
      history: { constructed: "preserve keeps unknown and repeated values unparsed" },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === "search parses" ? { ...observation, value: 1 } : observation,
        ),
    },
    {
      name: "a source search value parsed",
      law,
      history: { constructed: "source search keys left unparsed: lazy, search preserve" },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === "source search parses"
            ? { ...observation, value: 1 }
            : observation,
        ),
    },
  ],
});
