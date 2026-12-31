/**
 * This oracle owns how a typed redirect turns the source URL Angular matched into the
 * destination's path, or into one failure: which source values it reads and parses, how it writes
 * them with the destination's codecs, and what it throws. It checks the tree the redirect returns
 * through the eager and the lazy adapter. It owns `_generated/src/callbacks.ts#redirect`.
 *
 * ```ts
 * defineRoute("go/$a/$a", { params: { a } }).redirect({ to: end, params: { p: "a" }, … })
 * // visit /go/x1/v2 → /end/<v2 written>: only the last $a is read; x1 is never parsed
 * // visit /go/v1/x1 → Error { source: "path", key: "a", reason: "invalid", cause: <a's throw> }
 * // a parse returning a thenable → TypeError, and its rejection is handled
 * // a writer that throws → that very value; a writer returning "" or ".." → TypeError
 * ```
 *
 * Why does a redirect need its own rules for reading a URL? It runs before any guard: no
 * generated matching guard checks its source, so the adapter is the only place an invalid value
 * fails, and what it writes is the next URL Angular matches. Reading the wrong occurrence, parsing
 * an input nobody mapped, splitting a value or giving Angular half a URL sends people somewhere
 * else or fails a visit that should work.
 *
 * Three parts decide. The source positions: a mapped scalar is the last segment its name
 * occupies, a catchall is every segment from its place on, and every mapped scalar must be
 * present before any parser runs. The parse: each mapped source key once, with its own codec,
 * its first failure becoming the visit's error. The write: each target position from its key's
 * logical value with the target's codec, one segment per value, a catchall element per segment,
 * with the path restrictions applying to paths only.
 *
 * The law. Redirect path values: for every admitted mapping and decoded source path, a redirect
 * that succeeds returns a tree whose primary path is the target's static words followed by each
 * target position's written value, one decoded segment each, with no matrix params, after one
 * conversion of the finished path; it parses each mapped source position once (a repeated
 * placeholder at its last occurrence, a catchall element by element) and never an unmapped one,
 * and parses no search value. A redirect that fails gives Angular nothing: a missing mapped scalar
 * is an input error naming its key before any parse; a parser's throw is an input error with that
 * key and the thrown value as cause; a thenable parse is a TypeError and its rejection is handled;
 * a writer's throw is that thrown value; a writer's non-string and a path value of "", "." or ".."
 * are TypeErrors, while a search value may be any string; a failed lazy load is its rejection.
 * (SPEC §9 "Redirect execution" and the lazy adapter, §3 "Path codecs" restrictions, §7 input
 * errors; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: the redirect
 * oracle design's second law; his decision of 2026-12-16 to check which key a diagnostic is
 * about, not its wording.)
 *
 * How the oracle knows: the model reads the plan only. It lays out the source's positions and
 * their raw text, picks each mapped key's positions by the rule above, and writes the expected
 * segments from a spelling table of its own. Each raw text names its position, so the codecs
 * record which positions were parsed. The driver declares the source with scripted codecs and
 * visits it through Angular's injection context with a recording Router backed by Angular's
 * default serializer.
 *
 * Limits: the order of parses across keys, and which of two failing values is reported, aren't
 * promised, so a history holds at most one failing read value and one failing written value;
 * parse counts are judged on success, and on failure only for positions never to be read. Counting
 * conversions and writes checks the current adapter, not a public guarantee. The tree's other
 * branches, search and fragment policies are the destination-tree oracle's; declaration is the
 * declaration oracle's; real navigation is the application suites'. Up to three local scalars, a
 * parent's scalar and three catchall elements; three tokens.
 */
import { differs, oracleProperty, pass, violation, type Observation } from "@tanstack/oracles";
import fc from "fast-check";
import { defineDestination, defineRoute } from "../_core/src/index.js";
import { angularDevMode, at, judged, messageOf, restoreAngularDevMode } from "./native-oracle.js";
import {
  readBackView,
  returnedView,
  settle,
  thrownView,
  visit,
  type Adapter,
  type ThrownView,
  type TreeView,
} from "./redirect-oracle.js";

restoreAngularDevMode();

const law = "redirect path values";

/** A raw segment's text: a token's value, a parser throw, or a thenable parse. */
type Text = "v1" | "v2" | "v3" | "x1" | "t1";
type Token = "v1" | "v2" | "v3";
type Local = "a" | "b" | "u";
type From = "t" | "a" | "b";
type TargetKey = "p" | "q";
type Tail = "none" | "catchall" | "packed" | "listed";
/** What a list-valued source scalar's codec returns: a token list, an empty list, or (loose at runtime) a string or a number. */
type Listed = "tokens" | "empty" | "string" | "number";
type Spelling =
  | "a/b"
  | "(p)"
  | "%2F"
  | "é ü"
  | "0"
  | "false"
  | ";x=1"
  | ""
  | "."
  | ".."
  | "throws"
  | "not a string";

const validSpellings: readonly Spelling[] = ["a/b", "(p)", "%2F", "é ü", "0", "false", ";x=1"];
const restricted: ReadonlySet<Spelling> = new Set(["", ".", ".."]);
const tokens: readonly Token[] = ["v1", "v2", "v3"];

interface History {
  readonly adapter: Adapter;
  /** The source sits below team/$t. */
  readonly parent: boolean;
  /** The source's scalars after go/, in order; a name may repeat. */
  readonly local: readonly Local[];
  readonly catchall: boolean;
  /** The raw text of each scalar position in order: the parent's t first, then the local ones. */
  readonly texts: readonly Text[];
  readonly tail: readonly Text[];
  /** Angular hands over one segment fewer than the source path names. */
  readonly short: boolean;
  /** The target's scalars after end/, in order; a name may repeat. */
  readonly targetPath: readonly TargetKey[];
  /** The target's catchall: none, the source catchall, packed into one scalar, or a list-valued source scalar `$l`. */
  readonly targetTail: Tail;
  readonly listed: Listed;
  readonly listTokens: readonly Token[];
  readonly map: { readonly p: From; readonly q: From };
  readonly translated: boolean;
  readonly spellings: Readonly<Record<Token, Spelling>>;
  /** Drop the query, or replace it with one value for `s` spelled this way. */
  readonly search: "drop" | Spelling;
  readonly loadFails: boolean;
}

type Plan = History;

// Failing values are rare enough that most generated redirects succeed and reach the writes.
const textDraw = fc.oneof(
  { arbitrary: fc.constantFrom<Text>("v1", "v2", "v3"), weight: 10 },
  { arbitrary: fc.constantFrom<Text>("x1", "t1"), weight: 1 },
);
const spellingDraw = fc.oneof(
  { arbitrary: fc.constantFrom<Spelling>(...validSpellings), weight: 12 },
  { arbitrary: fc.constantFrom<Spelling>("", ".", "..", "throws", "not a string"), weight: 1 },
);
const rarely = fc.oneof(
  { arbitrary: fc.constant(false), weight: 7 },
  { arbitrary: fc.constant(true), weight: 1 },
);

const historyDraw: fc.Arbitrary<History> = fc.record({
  adapter: fc.constantFrom<Adapter>("eager", "lazy"),
  parent: fc.boolean(),
  local: fc.array(fc.constantFrom<Local>("a", "b", "u"), { minLength: 1, maxLength: 3 }),
  catchall: fc.boolean(),
  texts: fc.array(textDraw, { minLength: 4, maxLength: 4 }),
  tail: fc.array(textDraw, { maxLength: 3 }),
  short: rarely,
  targetPath: fc.array(fc.constantFrom<TargetKey>("p", "q"), { maxLength: 3 }),
  targetTail: fc.constantFrom<Tail>("none", "catchall", "packed", "listed"),
  listed: fc.oneof(
    { arbitrary: fc.constantFrom<Listed>("tokens", "empty"), weight: 6 },
    { arbitrary: fc.constantFrom<Listed>("string", "number"), weight: 1 },
  ),
  listTokens: fc.array(fc.constantFrom<Token>("v1", "v2", "v3"), { minLength: 1, maxLength: 3 }),
  map: fc.record({
    p: fc.constantFrom<From>("t", "a", "b"),
    q: fc.constantFrom<From>("t", "a", "b"),
  }),
  translated: fc.boolean(),
  spellings: fc.record({ v1: spellingDraw, v2: spellingDraw, v3: spellingDraw }),
  search: fc.oneof(fc.constant<"drop">("drop"), spellingDraw),
  loadFails: rarely,
});

/** One position of the source URL Angular matched. */
interface Position {
  readonly index: number;
  readonly kind: "static" | "scalar" | "tail";
  readonly key: string;
  readonly text: string;
}

function positions(plan: Plan): Position[] {
  const result: Position[] = [];
  const add = (kind: Position["kind"], key: string, text: string): void => {
    result.push({ index: result.length, kind, key, text });
  };
  let scalar = 0;

  if (plan.parent) {
    add("static", "team", "team");
    add("scalar", "t", plan.texts[scalar++]);
  }

  add("static", "go", "go");

  for (const key of plan.local) {
    add("scalar", key, plan.texts[scalar++]);
  }

  if (plan.targetTail === "listed") {
    add("scalar", "l", "list");
  }

  if (plan.catchall) {
    for (const text of plan.tail) {
      add("tail", "rest", text);
    }
  }

  return result;
}

/** The raw segment Angular hands over at a position: a scalar's or element's text names it. */
function raw(position: Position): string {
  // A literal "%2F" in each raw text shows a second decode.
  return position.kind === "static" ? position.text : `${position.text}.${position.index}%2F`;
}

/** The source keys the target's params name, once each, in the target's param order. */
function jobs(plan: Plan): string[] {
  const keys: string[] = [];

  for (const key of ["p", "q"] as const) {
    if (plan.targetPath.includes(key)) {
      keys.push(plan.map[key]);
    }
  }

  if (plan.targetTail === "listed") {
    keys.push("l");
  } else if (plan.targetTail !== "none") {
    keys.push("rest");
  }

  return [...new Set(keys)];
}

/** A mapped key's positions: a scalar's last occurrence, a catchall's every element. */
function reads(plan: Plan, all: readonly Position[], key: string): Position[] {
  if (key === "rest") {
    return all.filter((position) => position.kind === "tail");
  }

  const occurrences = all.filter((position) => position.kind === "scalar" && position.key === key);

  return occurrences.slice(-1);
}

const failing = (text: string): boolean => text === "x1" || text === "t1";

/**
 * Admits the history's mapping and keeps one failing value each for reading and writing, since
 * which of two failures a redirect reports isn't promised.
 */
function resolve(history: History): Plan {
  let local = [...history.local];
  const present = (key: From): boolean =>
    key === "t" ? history.parent : local.includes(key as Local);

  if (!present("t") && !present("a") && !present("b")) {
    local = ["a", ...local.slice(1)];
  }

  const fallback: From = present("a") ? "a" : present("b") ? "b" : "t";
  const map = {
    p: present(history.map.p) ? history.map.p : fallback,
    q: present(history.map.q) ? history.map.q : fallback,
  };
  const targetTail =
    history.targetTail === "listed" ? "listed" : history.catchall ? history.targetTail : "none";
  let plan: Plan = {
    ...history,
    local,
    map,
    targetTail,
    tail: history.catchall ? history.tail : [],
    short: !history.catchall && history.short,
    loadFails: history.adapter === "lazy" && history.loadFails,
  };

  // One failing read value: later failing texts among the read positions read as v1.
  const all = positions(plan);
  const read = new Set(jobs(plan).flatMap((key) => reads(plan, all, key).map((p) => p.index)));
  let seen = false;
  const texts = [...plan.texts];
  const tail = [...plan.tail];
  let scalar = 0;

  for (const position of all) {
    if (position.kind === "static") {
      continue;
    }

    const isRead = read.has(position.index);
    let text = position.text as Text;

    if (isRead && failing(text)) {
      if (seen) {
        text = "v1";
      }

      seen = true;
    }

    if (position.kind === "scalar") {
      texts[scalar++] = text;
    } else {
      tail[position.index - (all.length - plan.tail.length)] = text;
    }
  }

  plan = { ...plan, texts, tail };

  // One failing written value: the first failing token keeps its spelling; an empty packed
  // catchall or a list-valued scalar whose codec returned no list, itself a failing write,
  // leaves none.
  const spellings = { ...plan.spellings };
  const packedEmpty = plan.targetTail === "packed" && plan.tail.length === 0;
  const looseList =
    plan.targetTail === "listed" && (plan.listed === "string" || plan.listed === "number");
  let kept = packedEmpty || looseList;

  for (const token of tokens) {
    if (!validSpellings.includes(spellings[token])) {
      if (kept) {
        spellings[token] = "0";
      }

      kept = true;
    }
  }

  plan = { ...plan, spellings };

  // A failing search write only where every token writes.
  if (kept && (plan.search === "throws" || plan.search === "not a string")) {
    plan = { ...plan, search: "0" };
  }

  return plan;
}

type Expected =
  | {
      readonly failure: ThrownView;
      readonly names?: string;
      /** Positions that must never be parsed, and the one failing position parsed once. */
      readonly unread: readonly string[];
      readonly failed?: string;
      readonly thenable: boolean;
    }
  | {
      readonly tree: TreeView;
      readonly readBack: TreeView;
      readonly parses: readonly string[];
      readonly writes: number;
    };

const plainFailure = {
  scripted: null,
  source: undefined,
  key: undefined,
  reason: undefined,
  cause: null,
};

/**
 * SPEC §9 "Redirect execution": load (lazy), check mapped scalars, parse mapped keys, write the
 * path, write the search, then hand Angular one tree.
 */
function model(plan: Plan): Expected {
  const all = positions(plan);
  const urlLength = all.length - (plan.short ? 1 : 0);
  const keys = jobs(plan);
  const readPositions = keys.flatMap((key) => reads(plan, all, key));
  const unread = all
    .filter((position) => position.kind !== "static" && !readPositions.includes(position))
    .filter((position) => position.index < urlLength)
    .map(raw);

  if (plan.loadFails) {
    return {
      failure: { class: "Error", ...plainFailure, scripted: "load" },
      unread: all.filter((position) => position.kind !== "static").map(raw),
      thenable: false,
    };
  }

  // Every mapped scalar is present before any parser runs.
  for (const key of keys) {
    const last = reads(plan, all, key)[0];

    if (key !== "rest" && last.index >= urlLength) {
      return {
        failure: {
          class: "Error subclass",
          ...plainFailure,
          source: "path",
          key,
          reason: "missing",
        },
        unread: all
          .filter((position) => position.kind !== "static" && position.index < urlLength)
          .map(raw),
        thenable: false,
      };
    }
  }

  const failed = readPositions.find((position) => failing(position.text));

  if (failed) {
    const key = failed.kind === "tail" ? "rest" : failed.key;

    return failed.text === "x1"
      ? {
          failure: {
            class: "Error subclass",
            ...plainFailure,
            source: "path",
            key,
            reason: "invalid",
            cause: "parse",
          },
          unread,
          failed: raw(failed),
          thenable: false,
        }
      : {
          failure: { class: "TypeError", ...plainFailure },
          unread,
          failed: raw(failed),
          thenable: true,
        };
  }

  const value = (key: string): Token => {
    const position = reads(plan, all, key)[0];

    return position.text as Token;
  };
  const tailTokens = readPositions.filter((p) => p.kind === "tail").map((p) => p.text as Token);
  const written: Spelling[] = [];
  const segments: string[] = [plan.translated ? "τέλος" : "end"];

  for (const key of plan.targetPath) {
    written.push(plan.spellings[value(plan.map[key])]);
  }

  if (plan.targetTail === "catchall") {
    written.push(...tailTokens.map((token) => plan.spellings[token]));
  }

  // A list-valued scalar onto the catchall: one segment per element of the list it parsed to.
  if (plan.targetTail === "listed" && plan.listed === "tokens") {
    written.push(...plan.listTokens.map((token) => plan.spellings[token]));
  }

  let writes = written.length;

  for (const spelling of written) {
    if (spelling === "throws") {
      return {
        failure: { class: "Error", ...plainFailure, scripted: "write" },
        unread,
        thenable: false,
      };
    }

    if (spelling === "not a string" || restricted.has(spelling)) {
      return { failure: { class: "TypeError", ...plainFailure }, unread, thenable: false };
    }

    segments.push(spelling);
  }

  // A catchall takes a list: a loose codec's string or number fails before Angular gets a tree.
  if (plan.targetTail === "listed" && plan.listed !== "tokens" && plan.listed !== "empty") {
    return { failure: { class: "TypeError", ...plainFailure }, unread, thenable: false };
  }

  if (plan.targetTail === "packed") {
    const packed = tailTokens.join("+");

    writes += 1;

    if (packed === "") {
      return { failure: { class: "TypeError", ...plainFailure }, unread, thenable: false };
    }

    segments.push(packed);
  }

  let query: TreeView["query"] = [];

  if (plan.search !== "drop") {
    writes += 1;

    if (plan.search === "throws") {
      return {
        failure: { class: "Error", ...plainFailure, scripted: "search write" },
        unread,
        thenable: false,
      };
    }

    if (plan.search === "not a string") {
      return {
        failure: { class: "TypeError", ...plainFailure },
        names: "s",
        unread,
        thenable: false,
      };
    }

    // The path restrictions are for paths: a search value may be "", "." or "..".
    query = [["s", [plan.search]]];
  }

  const tree: TreeView = {
    root: {
      segments: [],
      matrix: 0,
      children: [["primary", true, { segments, matrix: 0, children: [] }]],
    },
    query,
    fragment: null,
  };

  return { tree, readBack: tree, parses: readPositions.map(raw).sort(), writes };
}

/** Whether a message names `key` as a whole word. */
function identifies(message: string, key: string): boolean {
  return new RegExp(`(?:^|[^\\w$])${key}(?:[^\\w$]|$)`).test(message);
}

interface TokenValue {
  readonly label: Token;
}

const driver = judged<Plan>(
  async (plan, observe, subject) => {
    const parses: string[] = [];
    let targetParses = 0;
    let writes = 0;
    const thenables: boolean[] = [];
    const scripted = new Map<unknown, string>();
    const parseError = subject.scripted(new Error("scripted parse failure"));
    const writeError = subject.scripted(new Error("scripted write failure"));
    const searchError = subject.scripted(new Error("scripted search write failure"));
    const loadError = new Error("scripted load failure");

    scripted.set(parseError, "parse");
    scripted.set(writeError, "write");
    scripted.set(searchError, "search write");
    scripted.set(loadError, "load");

    const values: Record<Token, TokenValue> = {
      v1: { label: "v1" },
      v2: { label: "v2" },
      v3: { label: "v3" },
    };
    // What the list-valued scalar's codec parses to: its tokens, nothing, or a loose value.
    const listValue = (): unknown => {
      switch (plan.listed) {
        case "tokens":
          return plan.listTokens.map((token) => values[token]);
        case "empty":
          return [];
        case "string":
          return "abc";
        case "number":
          return 17;
      }
    };
    const source = {
      parse: subject.fixture((text: string): unknown => {
        parses.push(text);

        const head = text.split(".")[0];

        if (head === "x1") {
          throw parseError;
        }

        if (head === "t1") {
          const index = thenables.length;

          thenables.push(false);

          // A real rejected promise behind a proxy that records whether a rejection handler is
          // attached: Promise.resolve treats the proxy as a thenable and calls its then.
          return new Proxy(Promise.reject(new Error("scripted rejection")), {
            get(promise, property) {
              if (property !== "then") {
                return Reflect.get(promise, property, promise) as unknown;
              }

              return (fulfilled: unknown, rejected: unknown): unknown => {
                thenables[index] = typeof rejected === "function";

                return promise.then(fulfilled as never, rejected as never);
              };
            },
          });
        }

        if (head === "list") {
          return listValue();
        }

        return values[head as Token];
      }),
      stringify: subject.fixture((): string => "source"),
    };
    const spell = (spelling: Spelling, error: unknown): unknown => {
      if (spelling === "throws") {
        throw error;
      }

      return spelling === "not a string" ? 17 : spelling;
    };
    const target = {
      parse: subject.fixture((text: string): unknown => {
        targetParses += 1;

        return text;
      }),
      stringify: subject.fixture((value: unknown): unknown => {
        writes += 1;

        const label = (value as Partial<TokenValue> | undefined)?.label;

        return label === undefined
          ? "an unexpected value"
          : spell(plan.spellings[label], writeError);
      }),
    };
    const packed = {
      parse: target.parse,
      stringify: subject.fixture((value: unknown): unknown => {
        writes += 1;

        return Array.isArray(value)
          ? value.map((item) => (item as Partial<TokenValue>).label ?? "?").join("+")
          : "not a list";
      }),
    };
    const searchValue = { label: "s" };
    const search = {
      parse: target.parse,
      stringify: subject.fixture((value: unknown): unknown => {
        writes += 1;

        return value === searchValue && plan.search !== "drop"
          ? spell(plan.search, searchError)
          : "an unexpected value";
      }),
    };

    // The target: end/$p/$q…, then a catchall or a packed scalar.
    const targetSegments = ["end", ...plan.targetPath.map((key) => `$${key}`)];
    const targetParams: Record<string, unknown> = {};

    for (const key of ["p", "q"] as const) {
      if (plan.targetPath.includes(key)) {
        targetParams[key] = target;
      }
    }

    if (plan.targetTail === "catchall" || plan.targetTail === "listed") {
      targetSegments.push("$parts[]");
      targetParams.parts = target;
    } else if (plan.targetTail === "packed") {
      targetSegments.push("$k");
      targetParams.k = packed;
    }

    const targetFacts: Record<string, unknown> = { search: { s: search } };

    if (Object.keys(targetParams).length > 0) {
      targetFacts.params = targetParams;
    }

    const end = defineDestination(targetSegments.join("/") as never, targetFacts as never, {
      id: "end",
      segments: plan.translated ? ["τέλος"] : undefined,
    });

    // The source: go/$a…, below team/$t or at the root, then a catchall.
    const mapping: Record<string, string> = {};

    for (const key of Object.keys(targetParams)) {
      mapping[key] =
        key === "p" || key === "q" ? plan.map[key] : plan.targetTail === "listed" ? "l" : "rest";
    }

    const all = positions(plan);
    const sourceSegments = ["go", ...plan.local.map((key) => `$${key}`)];
    const sourceParams: Record<string, unknown> = {};

    for (const key of plan.local) {
      sourceParams[key] = source;
    }

    if (plan.targetTail === "listed") {
      sourceSegments.push("$l");
      sourceParams.l = source;
    }

    if (plan.catchall) {
      sourceSegments.push("$rest[]");
      sourceParams.rest = source;
    }

    // The source's own search key, parsed by nobody here: the adapter forwards or drops it.
    let sourceSearchParses = 0;
    const sourceSearch = {
      parse: subject.fixture((): unknown => {
        sourceSearchParses += 1;

        return "parsed";
      }),
      stringify: subject.fixture((value: unknown): string => String(value)),
    };
    const declare = (): unknown => {
      const facts: Record<string, unknown> = { params: sourceParams, search: { sq: sourceSearch } };

      if (plan.parent) {
        facts.parent = defineRoute("team/$t", { params: { t: source } } as never);
      }

      return defineRoute(sourceSegments.join("/") as never, facts as never).redirect({
        to: end,
        params: mapping,
        search:
          plan.search === "drop"
            ? { mode: "drop" }
            : { mode: "replace", values: { s: searchValue } },
        fragment: { mode: "drop" },
      } as never);
    };
    const url = all.map(raw).slice(0, all.length - (plan.short ? 1 : 0));
    const result = await visit(subject, {
      adapter: plan.adapter,
      declare,
      incoming: { url, query: { incoming: "gone", sq: "raw" }, fragment: "gone" },
      config: [],
      loadFailure: plan.loadFails ? loadError : undefined,
    });

    await settle();

    if ("threw" in result.outcome) {
      observe("outcome", thrownView(result.outcome.threw, scripted));
      observe("message", messageOf(result.outcome.threw));
    } else {
      observe("outcome", "returned");
      observe("tree", returnedView(result.outcome.returned));
      observe("read back", readBackView(result.outcome.returned));
    }

    observe("natives", result.natives.length);
    observe("parses", [...parses].sort());
    observe("target parses", targetParses);
    observe("source search parses", sourceSearchParses);
    observe("writes", writes);
    observe("thenables", thenables);
  },
  [angularDevMode],
);

function check(plan: Plan, trace: readonly Observation[], expected: Expected) {
  const completed = at(trace, "completed");

  if (completed !== true) {
    return violation("completed", `the history ended with ${String(completed)}`, law);
  }

  const parses = at(trace, "parses") as string[];

  if ("failure" in expected) {
    const outcome = at(trace, "outcome");

    if (outcome === "returned") {
      return violation("outcome", "the redirect returned a tree", law);
    }

    const never = expected.unread.filter((text) => parses.includes(text));
    const once =
      expected.failed === undefined ||
      parses.filter((text) => text === expected.failed).length === 1;
    const names =
      expected.names === undefined || identifies(String(at(trace, "message")), expected.names);

    return (
      differs("outcome", law, outcome, expected.failure) ??
      differs("diagnostic key", law, names, true, String(at(trace, "message"))) ??
      differs("natives", law, at(trace, "natives"), 0) ??
      differs("unread positions parsed", law, never, []) ??
      differs("failing position parsed once", law, once, true) ??
      differs(
        "thenables handled",
        law,
        (at(trace, "thenables") as boolean[]).every(Boolean),
        true,
      ) ??
      differs(
        "thenable made",
        law,
        (at(trace, "thenables") as boolean[]).length > 0,
        expected.thenable,
      ) ??
      differs("target parses", law, at(trace, "target parses"), 0) ??
      differs("source search parses", law, at(trace, "source search parses"), 0) ??
      pass
    );
  }

  return (
    differs("outcome", law, at(trace, "outcome"), "returned") ??
    differs("tree", law, at(trace, "tree"), expected.tree) ??
    differs("read back", law, at(trace, "read back"), expected.readBack) ??
    differs("natives", law, at(trace, "natives"), 1) ??
    differs("parses", law, parses, expected.parses) ??
    differs("target parses", law, at(trace, "target parses"), 0) ??
    differs("source search parses", law, at(trace, "source search parses"), 0) ??
    differs("writes", law, at(trace, "writes"), expected.writes) ??
    pass
  );
}

/**
 * Whether the catchall takes the list-valued scalar's result. Its codec runs once every mapped
 * scalar is present and every read parses; a read that fails may stop the adapter before it, in
 * no promised order, so that history doesn't count. The catchall then takes the result once
 * every path scalar before it is written: a failing write on a list element, the refusal of a
 * loose value or a search write failure comes after.
 */
function listTaken(plan: Plan, all: readonly Position[], expected: Expected): boolean {
  if (!("failure" in expected)) {
    return true;
  }

  if (expected.failure.reason === "missing" || expected.failure.reason === "invalid") {
    return false;
  }

  if (expected.thenable) {
    return false;
  }

  return plan.targetPath.every((key) =>
    validSpellings.includes(plan.spellings[reads(plan, all, plan.map[key])[0].text as Token]),
  );
}

function reached(plan: Plan): string[] {
  const states: string[] = [`adapter ${plan.adapter}`];
  const expected = model(plan);
  const all = positions(plan);
  const keys = jobs(plan);

  if (plan.loadFails) {
    return [...states, "load fails"];
  }

  if (plan.targetTail === "listed" && listTaken(plan, all, expected)) {
    states.push(
      {
        tokens: "list-valued scalar onto a catchall",
        empty: "empty list onto a catchall",
        string: "loose list codec returns a string",
        number: "loose list codec returns a number",
      }[plan.listed],
    );
  }

  if ("failure" in expected) {
    const failure = expected.failure;

    if (failure.reason === "missing") {
      states.push("missing scalar");

      if (
        all.some(
          (position) =>
            position.kind === "scalar" && failing(position.text) && keys.includes(position.key),
        )
      ) {
        states.push("missing before a failing parse");
      }
    } else if (failure.reason === "invalid") {
      states.push("parse throws");
    } else if (expected.thenable) {
      states.push("thenable parse");
    } else if (failure.scripted === "write") {
      states.push("path writer throws");
    } else if (failure.scripted === "search write") {
      states.push("search writer throws");
    } else if (expected.names === "s") {
      states.push("search writer returns a non-string");
    } else {
      states.push("path write refused");
    }

    return states;
  }

  for (const key of keys) {
    if (key !== "rest" && all.filter((p) => p.kind === "scalar" && p.key === key).length > 1) {
      states.push("repeated placeholder");
    }
  }

  if (plan.local.includes("u")) {
    states.push("ignored input");
  }

  if (plan.targetPath.includes("p") && plan.targetPath.includes("q") && plan.map.p === plan.map.q) {
    states.push("shared input");
  }

  if (keys.includes("t")) {
    states.push("parent position");
  }

  if (plan.targetTail === "catchall") {
    states.push(plan.tail.length === 0 ? "empty catchall" : "catchall carried");
  }

  if (plan.targetTail === "packed") {
    states.push("packed catchall");
  }

  if (plan.translated) {
    states.push("translated path");
  }

  if (plan.search !== "drop" && restricted.has(plan.search)) {
    states.push("search keeps a restricted spelling");
  }

  if (expected.tree.root.children[0][2].segments.some((segment) => segment.includes("/"))) {
    states.push("encoded slash");
  }

  return states;
}

const base: History = {
  adapter: "eager",
  parent: false,
  local: ["a"],
  catchall: false,
  texts: ["v1", "v2", "v3", "v1"],
  tail: [],
  short: false,
  targetPath: ["p"],
  targetTail: "none",
  listed: "tokens",
  listTokens: ["v1"],
  map: { p: "a", q: "a" },
  translated: false,
  spellings: { v1: "a/b", v2: "(p)", v3: "%2F" },
  search: "drop",
  loadFails: false,
};

oracleProperty({
  id: "redirect path values",
  law: {
    statement:
      'For every admitted mapping and decoded source path, a redirect that succeeds returns a tree whose primary path is the target\'s static words and each target position\'s written value, one decoded segment each, no matrix params, after one conversion of the finished path; it parses each mapped source position once (a repeated placeholder at its last occurrence, a catchall element by element) and never an unmapped one, and no search value. A failing redirect gives Angular nothing: a missing mapped scalar is an input error naming its key before any parse; a parser\'s throw an input error with that key and the thrown value as cause; a thenable parse a TypeError whose rejection is handled; a writer\'s throw that value; a writer\'s non-string or a path value "", "." or ".." a TypeError, while a search value may be any string; a failed lazy load its rejection.',
    authority:
      'SPEC §9 "Redirect execution" and the lazy adapter, §3 path codec restrictions, §7 input errors; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: the second law of the redirect oracle design, staged calls and one native conversion being checks on the current adapter; his decision of 2026-12-16 that a diagnostic is checked for the key it identifies, not its wording.',
    limits:
      "Parse order across keys and which of two failures is reported aren't promised: a history holds at most one failing read value and one failing written value, and parse counts are judged on success, and on failure only for positions never to be read. Search and fragment policies, branches and the root group are the destination-tree oracle's; declaration the declaration oracle's; real navigation the application suites'. Up to three local scalars, a parent's scalar, three catchall elements and three tokens. A list-valued scalar onto the catchall parses to up to three tokens or none, or, from a codec loose at runtime, to a string or a number. The source declares one search key, which the adapter never parses.",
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
      "load fails",
      "missing scalar",
      "missing before a failing parse",
      "parse throws",
      "thenable parse",
      "path writer throws",
      "path write refused",
      "search writer throws",
      "search writer returns a non-string",
      "repeated placeholder",
      "ignored input",
      "shared input",
      "parent position",
      "catchall carried",
      "empty catchall",
      "packed catchall",
      "translated path",
      "search keeps a restricted spelling",
      "encoded slash",
      "list-valued scalar onto a catchall",
      "empty list onto a catchall",
      "loose list codec returns a string",
      "loose list codec returns a number",
    ],
    constructed: [
      {
        name: "the last of a repeated placeholder, beside an ignored input that fails",
        enters: ["adapter eager", "repeated placeholder", "ignored input", "encoded slash"],
        build: (): History => ({
          ...base,
          local: ["a", "u", "a"],
          texts: ["x1", "t1", "v1", "v1"],
        }),
      },
      {
        name: "one input shared by two target keys, below a parent, through the lazy adapter",
        enters: ["adapter lazy", "shared input", "parent position", "translated path"],
        build: (): History => ({
          ...base,
          adapter: "lazy",
          parent: true,
          local: ["a"],
          texts: ["v2", "v3", "v1", "v1"],
          targetPath: ["p", "q", "p"],
          map: { p: "t", q: "t" },
          translated: true,
        }),
      },
      {
        name: "a catchall carried element by element, odd spellings and a dot in the search",
        enters: ["catchall carried", "search keeps a restricted spelling", "encoded slash"],
        build: (): History => ({
          ...base,
          catchall: true,
          tail: ["v1", "v2", "v1"],
          targetTail: "catchall",
          spellings: { v1: "a/b", v2: ";x=1", v3: "é ü" },
          search: ".",
        }),
      },
      {
        name: "an empty catchall and a packed one",
        enters: ["empty catchall"],
        build: (): History => ({
          ...base,
          catchall: true,
          tail: [],
          targetTail: "catchall",
          search: "",
        }),
      },
      {
        name: "a catchall packed into one scalar",
        enters: ["packed catchall"],
        build: (): History => ({
          ...base,
          catchall: true,
          tail: ["v2", "v1"],
          targetTail: "packed",
        }),
      },
      {
        name: "a missing scalar before a parser that would throw",
        enters: ["missing scalar", "missing before a failing parse"],
        build: (): History => ({
          ...base,
          local: ["a", "b"],
          texts: ["x1", "v1", "v1", "v1"],
          targetPath: ["p", "q"],
          map: { p: "a", q: "b" },
          short: true,
        }),
      },
      {
        name: "a parser that throws",
        enters: ["parse throws"],
        build: (): History => ({ ...base, texts: ["x1", "v1", "v1", "v1"] }),
      },
      {
        name: "a parse that returns a thenable inside a catchall",
        enters: ["thenable parse"],
        build: (): History => ({
          ...base,
          catchall: true,
          tail: ["v1", "t1"],
          targetTail: "catchall",
        }),
      },
      {
        name: "a path writer that throws",
        enters: ["path writer throws"],
        build: (): History => ({ ...base, spellings: { ...base.spellings, v1: "throws" } }),
      },
      {
        name: "a path value of ..",
        enters: ["path write refused"],
        build: (): History => ({ ...base, spellings: { ...base.spellings, v1: ".." } }),
      },
      {
        name: "a catchall element written as a number",
        enters: ["path write refused"],
        build: (): History => ({
          ...base,
          catchall: true,
          tail: ["v1", "v2"],
          targetTail: "catchall",
          spellings: { ...base.spellings, v2: "not a string" },
        }),
      },
      {
        name: "a search writer that throws",
        enters: ["search writer throws"],
        build: (): History => ({ ...base, search: "throws" }),
      },
      {
        name: "a search writer that returns a number",
        enters: ["search writer returns a non-string"],
        build: (): History => ({ ...base, search: "not a string" }),
      },
      {
        name: "a lazy load that fails",
        enters: ["adapter lazy", "load fails"],
        build: (): History => ({ ...base, adapter: "lazy", loadFails: true }),
      },
      // Appended below, so the histories above keep their bases. Each takes its adapter and
      // search from the generated base, so eager and lazy, drop and replace all run.
      {
        name: "a list-valued scalar written onto a catchall as separate segments",
        enters: ["list-valued scalar onto a catchall"],
        build: (h: History): History => ({
          ...base,
          adapter: h.adapter,
          search: h.search === "drop" ? "drop" : "0",
          targetTail: "listed",
          listed: "tokens",
          listTokens: ["v1", "v2", "v1"],
          spellings: { v1: "a/b", v2: "é ü", v3: "%2F" },
        }),
      },
      {
        name: "an empty list onto a catchall, beside a scalar",
        enters: ["empty list onto a catchall"],
        build: (h: History): History => ({
          ...base,
          adapter: h.adapter,
          targetTail: "listed",
          listed: "empty",
        }),
      },
      {
        name: "a loose list codec that returns a string",
        enters: ["loose list codec returns a string"],
        build: (h: History): History => ({
          ...base,
          adapter: h.adapter,
          targetTail: "listed",
          listed: "string",
        }),
      },
      {
        name: "a loose list codec that returns a number",
        enters: ["loose list codec returns a number"],
        build: (h: History): History => ({
          ...base,
          adapter: h.adapter,
          targetTail: "listed",
          listed: "number",
        }),
      },
    ],
  },
  model,
  reached,
  driver,
  check,
  calibrations: [
    {
      name: "the first occurrence read",
      law,
      history: {
        constructed: "the last of a repeated placeholder, beside an ignored input that fails",
      },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === "parses"
            ? { ...observation, value: ["x1.1%2F"] }
            : observation,
        ),
    },
    {
      name: "a truncated catchall",
      law,
      history: {
        constructed: "a catchall carried element by element, odd spellings and a dot in the search",
      },
      corrupt: (trace) =>
        trace.map((observation) => {
          if (observation.checkpoint !== "tree") {
            return observation;
          }

          const tree = observation.value as TreeView;
          const [outlet, link, group] = tree.root.children[0];
          const segments = group.segments.slice(0, -1);

          return {
            ...observation,
            value: {
              ...tree,
              root: { ...tree.root, children: [[outlet, link, { ...group, segments }]] },
            },
          };
        }),
    },
    {
      name: "a writer's throw replaced",
      law,
      history: { constructed: "a path writer that throws" },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === "outcome"
            ? { ...observation, value: { ...(observation.value as ThrownView), scripted: null } }
            : observation,
        ),
    },
    {
      name: "a partial result handed to Angular",
      law,
      history: { constructed: "a parser that throws" },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === "natives" ? { ...observation, value: 1 } : observation,
        ),
    },
    {
      name: "a stray rejection",
      law,
      history: { constructed: "a parse that returns a thenable inside a catchall" },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === "thenables" ? { ...observation, value: [false] } : observation,
        ),
    },
    {
      name: "a shared input parsed twice",
      law,
      history: {
        constructed:
          "one input shared by two target keys, below a parent, through the lazy adapter",
      },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === "parses"
            ? { ...observation, value: [...(observation.value as string[]), "v2.1%2F"].sort() }
            : observation,
        ),
    },
    {
      name: "a source search value parsed",
      law,
      history: { constructed: "a list-valued scalar written onto a catchall as separate segments" },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === "source search parses"
            ? { ...observation, value: 1 }
            : observation,
        ),
    },
  ],
});
