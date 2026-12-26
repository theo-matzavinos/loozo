/**
 * This oracle owns which readers share one search map or one failure, and what a read map and
 * its values are as objects: frozen or not, and the same object or a copy. It owns the shared
 * parses in `_generated/src/inputs.ts`: `parseInputs`, `matchingInputs` and the callback inputs
 * built on them, the freezing in `parseSearch`, and `codecFallback` in `_core/src/codecs.ts`, which
 * hands parsing the fallback object itself.
 *
 * ```ts
 * search: { item: maybe, pick: withFallback(maybe, chosen), tags: arrayParam(maybe) }
 * // a guard and a resolver on one snapshot  → the same frozen map, one parse
 * // the next navigation's snapshot, equal  → a new map: the codecs run again
 * // canMatch, then canActivate on that object → two maps: matching and activation parse apart
 * // pick missing                            → search.pick === chosen, still unfrozen
 * // tags=a&tags=b                           → a frozen list of the parse's own objects
 * ```
 *
 * Why does a resolver see the very map its guard saw? Because the router parses a destination's
 * search once per snapshot and phase and hands that one result to every reader, so a value a
 * guard checked is the value the resolver loads with. A fresh snapshot is a new navigation: it
 * parses again even when its URL is equal. The map and its lists are frozen; what a codec
 * returned, or the fallback the declaration gave, is the caller's object, kept as it is.
 *
 * Three parts decide. The evaluation: one per declaration, phase and snapshot object; the
 * parent's child guard reads the parent's declaration, a separate evaluation on its own record.
 * The outcome: a map, or a failure thrown to every reader of that evaluation. The objects: the
 * map and each list frozen, every other object the codec's or the declaration's, by identity.
 *
 * The law. Identity and sharing: for every destination, phase and snapshot, the readers of one
 * evaluation share the same search map or the same failure; maps and list containers are
 * shallow-frozen, and opaque parsed or fallback objects keep their identity and mutability; a new
 * snapshot, another declaration or the other phase parses again, and a shared evaluation runs no
 * codec a second time. The map itself is compared even when an extension's callbacks get their
 * own enclosing inputs. A broken law shows as two readers holding different maps or failures, a
 * reader holding a stale one, an unfrozen map or list, or a value that isn't the object given.
 * (SPEC §7 "Sharing": one full effective parse result or failure; §8 "Matching": a candidate's
 * guards share one search parse; decision by Theophilos Matzavinos (GitHub theo-matzavinos),
 * 2026-12-16: the approved search-reading laws.)
 *
 * How the oracle knows: the model pairs each read with its evaluation from the plan alone (which
 * declaration, phase and snapshot object it reads) and names maps and failures in the order a
 * read first shows them, so the same name means the same object; a scripted codec's object is
 * named for the read, key and call that made it, and a fallback object for its key. The driver
 * reads through the generated adapters on two snapshot sets built from one URL, the matching
 * snapshot sometimes the activation object itself, and through the route's seeded view, which
 * reads the map a page handle reads; it logs every codec call.
 *
 * Limits: deep freezing isn't promised: an opaque object's contents are the caller's. Values,
 * presence and recovery are the presence oracle's; failure classes, call order and stray
 * thenables the errors oracle's. Up to four keys over two declarations, six reads over two
 * snapshots.
 */
import { differs, oracleProperty, pass, violation, type Observation } from "@tanstack/oracles";
import { angularDevMode, judged, restoreAngularDevMode } from "./native-oracle.js";
import {
  construct,
  drive,
  expectReads,
  expectTrace,
  historyArbitrary,
  keyOf,
  observed,
  shownKeys,
  texts,
  type ExpectedRead,
  type History,
  type KeyPlan,
  type ReadView,
  type Tag,
} from "./search-read-oracle.js";

restoreAngularDevMode();

const law = "identity and sharing";

const arbitrary = historyArbitrary({
  thenables: true,
  pathFailures: true,
  reads: 6,
  snapshots: true,
});

/** The states this law depends on, from the model's pairing of reads with evaluations. */
function reached(plan: History): string[] {
  const states = new Set<string>();
  const reads = expectReads(plan);
  const showsMap = (index: number) =>
    reads[index]!.reader !== "match guard" && reads[index]!.result.kind === "map";

  for (const [i, a] of reads.entries()) {
    for (const [j, b] of reads.entries()) {
      if (j <= i) {
        continue;
      }

      const shared = a.evaluation === b.evaluation;
      const snapshot = plan.reads[i]!.snapshot === plan.reads[j]!.snapshot;

      if (shared && showsMap(i) && showsMap(j)) {
        states.add(
          a.phase === "activate"
            ? "two activation readers share one map"
            : "two matching callbacks share one map",
        );

        if (plan.extension && a.declaration === "child") {
          states.add("an extension's callbacks share one map");
        }

        if (
          plan.extension &&
          a.declaration === "child" &&
          (a.reader === "seeded view") !== (b.reader === "seeded view")
        ) {
          states.add("an extension's callback and the seeded view share one map");
        }
      }

      if (shared && a.reader === "match guard" && showsMap(j)) {
        states.add("the matching guard's parse serves a matching callback");
      }

      if (shared && a.result.kind === "thenable") {
        states.add("a thenable failure is shared");
      }

      if (shared && a.result.kind === "path error") {
        states.add("a path error is shared");
      }

      if (
        !shared &&
        !snapshot &&
        a.declaration === b.declaration &&
        a.phase === b.phase &&
        showsMap(i) &&
        showsMap(j)
      ) {
        states.add("a fresh snapshot with equal values parses again");
      }

      if (
        plan.phaseObject === "shared" &&
        snapshot &&
        a.phase !== b.phase &&
        a.declaration === "child" &&
        b.declaration === "child"
      ) {
        states.add("one snapshot object read in both phases parses apart");
      }

      if (
        snapshot &&
        a.declaration !== b.declaration &&
        a.phase === "activate" &&
        b.phase === "activate" &&
        showsMap(i) &&
        showsMap(j)
      ) {
        states.add("the parent's declaration parses apart on the same snapshot");
      }
    }
  }

  for (const { key, reading } of shownKeys(plan)) {
    const value = reading.value;

    if (typeof value !== "string" && "ref" in value) {
      states.add(
        value.ref.startsWith("fallback:")
          ? "a fallback object keeps its identity"
          : "a parsed object keeps its identity and stays unfrozen",
      );
    }

    if (typeof value !== "string" && "list" in value) {
      if (value.list.some((member) => typeof member !== "string")) {
        states.add("a list's members keep their identity");
      }

      if (value.list.length === 0 && key.raws.length > 0) {
        states.add("an emptied list is frozen");
      }
    }
  }

  states.add(plan.query === "url" ? "a URL Angular parses" : "a query map handed over directly");

  if (plan.wrapper) {
    states.add("a native record between the declarations");
  }

  return [...states];
}

/** A value as this law compares it: objects by name and freezing, any other value alike. */
function objectsOf(tag: Tag): unknown {
  if (typeof tag === "string") {
    return "value";
  }

  if ("list" in tag) {
    return { list: tag.list.map(objectsOf), frozen: tag.frozen };
  }

  return tag;
}

/** A read as this law compares it: which map or failure, its freezing and its objects. */
function identity(view: unknown): unknown {
  const read = view as ReadView | undefined;

  if (read === undefined) {
    return read;
  }

  if ("threw" in read) {
    return { threw: read.threw.failure };
  }

  if (!("search" in read)) {
    return { map: "none" };
  }

  const values: Record<string, unknown> = {};

  for (const [name, entry] of Object.entries(read.search.entries)) {
    values[name] = objectsOf(entry.value);
  }

  return { map: read.search.map, frozen: read.search.frozen, values };
}

/** Whether a read ran codecs when it should have reused, or reused when it should have parsed. */
function freshness(index: number, calls: unknown, read: ExpectedRead): string | undefined {
  const logged = Array.isArray(calls) ? calls.length : 0;
  const needs =
    read.calls.path.length > 0 ||
    Object.values(read.calls.keys).some((key) => key.calls.length > 0);

  if (!read.fresh && logged > 0) {
    return `read ${index} reuses an evaluation but ran ${logged} codec calls`;
  }

  if (read.fresh && needs && logged === 0) {
    return `read ${index} starts an evaluation but ran no codec`;
  }

  return undefined;
}

function check(plan: History, trace: ReadonlyArray<Observation>, expected: ExpectedRead[]) {
  const completed = observed(trace, "completed");

  if (completed !== true) {
    return violation("completed", `the history didn't complete: ${String(completed)}`, law);
  }

  for (const [index, read] of expected.entries()) {
    const checkpoint = `read ${index}`;
    const verdict = differs(
      checkpoint,
      law,
      identity(observed(trace, checkpoint)),
      identity(read.view),
      `${plan.reads[index]!.reader} held another map, failure or object`,
    );

    if (verdict) {
      return verdict;
    }

    const reason = freshness(index, observed(trace, `calls ${index}`), read);

    if (reason !== undefined) {
      return violation(`calls ${index}`, reason, law);
    }
  }

  return pass;
}

const thenableTexts = new Set(["p", "f", "o"]);

/** A generated key that can't turn a constructed state's map into a thenable failure. */
function calm(key: KeyPlan): boolean {
  return (
    key.codec !== "scripted" ||
    key.raws.every((raw) => !("text" in raw) || !thenableTexts.has(raw.text[0]!))
  );
}

oracleProperty({
  id: "search reading identity and sharing",
  law: {
    statement:
      "For every destination, phase and snapshot, the readers of one evaluation share the same search map or the same failure; maps and list containers are shallow-frozen, and opaque parsed or fallback objects keep their identity and mutability; a new snapshot, another declaration or the other phase parses again, and a shared evaluation runs no codec a second time. The map itself is compared even when an extension's callbacks get their own enclosing inputs.",
    authority:
      'SPEC §7 "Sharing": one full effective parse result or failure per route and exact snapshot, new snapshots and other declarations parse again, no cross-phase reuse; §8 "Matching": a candidate\'s canMatch guards share one path parse and one search parse; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: the approved search-reading laws.',
    limits:
      "Deep freezing isn't promised. Values and presence are the presence law's; failure classes, call order and stray thenables the errors law's. Up to four keys over a parent and a child declaration, six reads over two snapshot sets built from one URL.",
  },
  owns: [
    "_generated/src/inputs.ts#parseInputs",
    "_generated/src/inputs.ts#matchingInputs",
    "_generated/src/inputs.ts#callbackInputs",
    "_generated/src/inputs.ts#matchingCallbackInputs",
    "_generated/src/inputs.ts#parseSearch",
    "_core/src/codecs.ts#codecFallback",
  ],
  histories: {
    arbitrary,
    runs: 100,
    fixedSeeds: [1],
    states: [
      "two activation readers share one map",
      "two matching callbacks share one map",
      "an extension's callbacks share one map",
      "an extension's callback and the seeded view share one map",
      "the matching guard's parse serves a matching callback",
      "a thenable failure is shared",
      "a path error is shared",
      "a fresh snapshot with equal values parses again",
      "one snapshot object read in both phases parses apart",
      "the parent's declaration parses apart on the same snapshot",
      "a fallback object keeps its identity",
      "a parsed object keeps its identity and stays unfrozen",
      "a list's members keep their identity",
      "an emptied list is frozen",
    ],
    measured: [
      "a URL Angular parses",
      "a query map handed over directly",
      "a native record between the declarations",
    ],
    constructed: [
      {
        name: "two activation readers and the parent's child guard on one snapshot",
        enters: [
          "two activation readers share one map",
          "the parent's declaration parses apart on the same snapshot",
          "a fallback object keeps its identity",
          "a parsed object keeps its identity and stays unfrozen",
        ],
        build: (h: History): History =>
          construct(
            h,
            [
              keyOf("q", { raws: texts("v1") }),
              keyOf("page", { owner: "parent", shape: "fallback", fallback: "object" }),
            ],
            [
              { reader: "activate guard", snapshot: 0 },
              { reader: "resolver", snapshot: 0 },
              { reader: "parent's child guard", snapshot: 0 },
            ],
            { path: "v1" },
            calm,
          ),
      },
      {
        name: "the matching guard and two matching callbacks",
        enters: [
          "the matching guard's parse serves a matching callback",
          "two matching callbacks share one map",
          "a list's members keep their identity",
        ],
        build: (h: History): History =>
          construct(
            h,
            [keyOf("a.b", { shape: "array", raws: texts("v1", "v2") })],
            [
              { reader: "match guard", snapshot: 0 },
              { reader: "match callback", snapshot: 0 },
              { reader: "second match callback", snapshot: 0 },
            ],
            { path: "v1" },
            calm,
          ),
      },
      {
        name: "a fresh snapshot with equal values, in both phases",
        enters: ["a fresh snapshot with equal values parses again"],
        build: (h: History): History =>
          construct(
            h,
            [keyOf("q", { raws: texts("v1") })],
            [
              { reader: "activate guard", snapshot: 0 },
              { reader: "title", snapshot: 1 },
              { reader: "match callback", snapshot: 1 },
              { reader: "second match callback", snapshot: 0 },
            ],
            { path: "v1" },
            calm,
          ),
      },
      {
        name: "one snapshot object read in both phases",
        enters: ["one snapshot object read in both phases parses apart"],
        build: (h: History): History =>
          construct(
            h,
            [keyOf("q", { raws: texts("v1") })],
            [
              { reader: "match callback", snapshot: 0 },
              { reader: "activate guard", snapshot: 0 },
            ],
            { path: "v1", phaseObject: "shared" },
            calm,
          ),
      },
      {
        name: "a thenable failure read by two readers",
        enters: ["a thenable failure is shared"],
        build: (h: History): History =>
          construct(
            h,
            [keyOf("q", { raws: texts("f1") })],
            [
              { reader: "resolver", snapshot: 0 },
              { reader: "title", snapshot: 0 },
            ],
            { path: "v1" },
          ),
      },
      {
        name: "a path error read by two readers",
        enters: ["a path error is shared"],
        build: (h: History): History =>
          construct(
            h,
            [keyOf("q", { raws: texts("v1") })],
            [
              { reader: "activate guard", snapshot: 0 },
              { reader: "second activate guard", snapshot: 0 },
            ],
            { path: "t1" },
          ),
      },
      {
        name: "an extension's callbacks",
        enters: [
          "an extension's callbacks share one map",
          "an extension's callback and the seeded view share one map",
        ],
        build: (h: History): History =>
          construct(
            h,
            [keyOf("q", { raws: texts("v1") })],
            [
              { reader: "activate guard", snapshot: 0 },
              { reader: "title", snapshot: 0 },
              { reader: "seeded view", snapshot: 0 },
            ],
            { path: "v1", extension: true },
            calm,
          ),
      },
      {
        name: "an emptied list",
        enters: ["an emptied list is frozen"],
        build: (h: History): History =>
          construct(
            h,
            [keyOf("07", { shape: "array", raws: texts("v1", "t1") })],
            [{ reader: "resolver", snapshot: 0 }],
            { path: "v1" },
            calm,
          ),
      },
    ],
  },
  model: (plan: History) => expectTrace(plan),
  reached: (plan: History) => reached(plan),
  driver: judged(drive, [angularDevMode]),
  check,
  calibrations: [
    {
      name: "a second activation reader given a copy of the map",
      law,
      history: {
        constructed: "two activation readers and the parent's child guard on one snapshot",
      },
      corrupt: (trace) => changeRead(trace, 1, (view) => withMap(view, { map: "map#9" })),
    },
    {
      name: "a fresh snapshot handed the first snapshot's map",
      law,
      history: { constructed: "a fresh snapshot with equal values, in both phases" },
      corrupt: (trace) =>
        changeRead(trace, 1, (view) => withMap(view, { map: mapOf(observed(trace, "read 0")) })),
    },
    {
      name: "an unfrozen map",
      law,
      history: {
        constructed: "two activation readers and the parent's child guard on one snapshot",
      },
      corrupt: (trace) => changeRead(trace, 0, (view) => withMap(view, { frozen: false })),
    },
    {
      name: "a copied fallback object",
      law,
      history: {
        constructed: "two activation readers and the parent's child guard on one snapshot",
      },
      corrupt: (trace) =>
        changeRead(trace, 2, (view) => {
          const read = view as Extract<ReadView, { search: unknown }>;
          const entries = {
            ...read.search.entries,
            page: { own: true, value: { ref: "object#9", frozen: false } },
          };

          return { search: { ...read.search, entries } };
        }),
    },
    {
      name: "a thenable failure thrown anew to the second reader",
      law,
      history: { constructed: "a thenable failure read by two readers" },
      corrupt: (trace) =>
        changeRead(trace, 1, (view) => {
          const read = view as Extract<ReadView, { threw: unknown }>;

          return { threw: { ...read.threw, failure: "failure#9" } };
        }),
    },
    {
      name: "a reused evaluation that runs the codec again",
      law,
      history: {
        constructed: "two activation readers and the parent's child guard on one snapshot",
      },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === "calls 1" ? { ...observation, value: ["q=v1"] } : observation,
        ),
    },
  ],
});

/** A trace whose read at `index` is replaced. */
function changeRead(
  trace: ReadonlyArray<Observation>,
  index: number,
  change: (view: ReadView) => ReadView,
): ReadonlyArray<Observation> {
  return trace.map((observation) =>
    observation.checkpoint === `read ${index}`
      ? { ...observation, value: change(observation.value as ReadView) }
      : observation,
  );
}

function withMap(view: ReadView, fields: { map?: string; frozen?: boolean }): ReadView {
  const read = view as Extract<ReadView, { search: unknown }>;

  return { search: { ...read.search, ...fields } };
}

function mapOf(view: unknown): string {
  return (view as Extract<ReadView, { search: unknown }>).search.map;
}
