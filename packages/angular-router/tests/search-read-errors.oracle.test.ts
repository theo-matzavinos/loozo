/**
 * This oracle owns when search codecs run and how a read fails: the path values first, search
 * only after them, each ordinary parse throw recovered for its own key, and a thenable from any
 * parser failing the read with a real TypeError, the thenable subscribed to with a rejection
 * handler. It owns
 * `_generated/src/inputs.ts#parse` and the readers that order the path and search parses there.
 *
 * ```ts
 * path "$id": maybe, search: { q: maybe, tags: arrayParam(maybe) }
 * // /s/bad?q=a        (match)    → the authored canMatch isn't called; q's codec never runs
 * // /s/bad?q=a        (activate) → an input error for id, cause the path codec's throw; q never runs
 * // /s/1?q=bad&tags=a  → q recovered (absent), tags read: no throw
 * // /s/1?q=later       → q's codec returns a promise: a TypeError, the promise's rejection handled
 * // /s/1?q=a&q=b       → q is repeated: its codec is never called
 * ```
 *
 * Why does a promise fail the read when a throw only drops the key? Because a throw is the
 * codec's way of saying a raw text is invalid, which the URL can carry at any time, while a
 * promise is a codec that can't read synchronously at all: a programming error, so the router
 * fails the navigation with a TypeError rather than read the promise as a value or as invalid.
 * Its rejection, if one comes, is handled so it never surfaces as unhandled.
 *
 * Three parts decide. The path: the child's path codec runs first; a throw refuses the candidate
 * in matching and fails activation with an input error. The search keys: a scalar runs its codec
 * only for exactly one string, and a list runs it for each value until one fails. The thenable:
 * any parser's result with a callable `then`, native promise or not, stops the parse there.
 *
 * The law. Order and errors: for every candidate, a failed path value is rejected before any
 * search codec runs: matching refuses the candidate without calling its authored `canMatch`
 * callbacks, and activation throws an input error naming the path key with the codec's throw as
 * its cause; ordinary search parse throws, a thrown undefined included, are recovered per key; a
 * missing or repeated scalar never runs its codec; and whenever an invoked parser returns a
 * thenable, the read throws a real synchronous TypeError and the thenable's rejection is
 * observed, and no codec runs after the call that returned it. A broken law shows as a search codec running before or without a valid path, a codec
 * run it shouldn't have, a recovered key failing the read, or a thenable read as a value, as
 * invalid input, or left unobserved. (SPEC §7 "search is parsed only after the path values
 * succeed", §4 parse is synchronous, §8 matching refusal; decision by Theophilos Matzavinos
 * (GitHub theo-matzavinos), 2026-12-16: the approved search-reading laws.)
 *
 * How the oracle knows: the plan scripts each codec's answer by its raw text's first letter, so
 * the model knows every call and its result without running a codec; it predicts each read's
 * calls key by key, since the order between keys isn't promised, and its failure's class and
 * facts. Calls compare as exact lists, so a call with empty text is never taken for no call; when
 * a thenable stops a parse, the call that returned it must be the read's last. The driver logs
 * every codec call per read, records each failure's class by brand and prototype, and counts the
 * thenables nobody subscribed to, by handing `then` a rejection handler, once their handlers' job
 * has run.
 *
 * Subscription isn't handling. This oracle checks the first: production attaches a rejection
 * handler to every stray thenable. Whether a rejection that later arrives is then handled for
 * good, so that no process reports it as unhandled, is a process-level fact this oracle can't
 * see without hooks shared by every test in its worker. root.test.mjs checks it in isolated
 * processes, with a rejecting native promise, a rejecting object thenable and a rejecting
 * callable thenable; the lifecycle suite checks it in the browser.
 *
 * Limits: the order between keys isn't promised, so when a thenable stops a parse the keys
 * parsed before it are whichever the parse reached first. Real navigation failure stays with the
 * lifecycle suite, and eventual rejection handling with root.test.mjs's isolated processes and
 * the lifecycle suite. A path codec's own
 * input errors (missing, repeated) can't arise from one segment. Up to four keys over two
 * declarations, four reads of one snapshot.
 */
import { differs, oracleProperty, pass, violation, type Observation } from "@tanstack/oracles";
import { angularDevMode, judged, restoreAngularDevMode } from "./native-oracle.js";
import {
  behaviourOf,
  callsDiffer,
  construct,
  drive,
  expectReads,
  expectTrace,
  historyArbitrary,
  keyOf,
  observed,
  texts,
  type ExpectedRead,
  type History,
  type KeyPlan,
  type ReadView,
} from "./search-read-oracle.js";

restoreAngularDevMode();

const law = "order and errors";

const arbitrary = historyArbitrary({
  thenables: true,
  pathFailures: true,
  reads: 4,
  snapshots: false,
});

const thenableBehaviour = {
  p: "a native promise from a search codec",
  f: "a callable thenable from a search codec",
  o: "an object thenable from a search codec",
} as const;

/** The text a key's codec ends on: its last call. */
function lastCall(calls: readonly string[]): string | undefined {
  return calls[calls.length - 1];
}

/** The states this law depends on, from the model's evaluations of the plan. */
function reached(plan: History): string[] {
  const states = new Set<string>();
  const pathBehaviour = behaviourOf(plan.path);
  const searchWaits = (keys: readonly KeyPlan[]) => keys.some((key) => key.raws.length > 0);

  for (const read of expectReads(plan)) {
    if (!read.fresh) {
      continue;
    }

    const childKeys = plan.keys;

    if (
      read.result.kind === "path refused" &&
      read.reader !== "match guard" &&
      searchWaits(childKeys)
    ) {
      states.add("a refused path in matching runs no search codec");
    }

    if (read.result.kind === "path error" && searchWaits(childKeys)) {
      states.add("a path error in activation runs no search codec");
    }

    if (read.declaration === "child" && pathBehaviour === "throws undefined") {
      states.add("a path codec throws undefined");
    }

    if (
      read.declaration === "child" &&
      read.result.kind === "thenable" &&
      Object.keys(read.result.keys).length === 0
    ) {
      states.add("a path codec returns a thenable");
    }

    if (read.reader === "match guard" && read.result.kind === "thenable") {
      states.add("the matching guard throws on a thenable");
    }

    if (!("keys" in read.result)) {
      continue;
    }

    const readings = read.result.keys;
    const keys = plan.keys.filter((key) => Object.hasOwn(readings, key.name));

    for (const key of keys) {
      const reading = readings[key.name]!;
      const last = lastCall(reading.calls);

      if (reading.thenable && last !== undefined) {
        states.add(thenableBehaviour[last[0] as keyof typeof thenableBehaviour]);

        if (key.shape === "array" && reading.calls.length >= 2) {
          states.add("a thenable after valid list members");
        }
      }

      const listed = key.raws.flatMap((raw) => ("text" in raw ? [raw.text] : []));
      const promised = listed.some((text) => Object.hasOwn(thenableBehaviour, text.slice(0, 1)));

      if (key.shape !== "array" && key.raws.length >= 2 && promised) {
        states.add("a repeated scalar holding a thenable text runs no codec");
      }

      if (key.shape === "array" && promised && !reading.thenable && reading.calls.length > 0) {
        states.add("a list stops at an invalid value before a thenable");
      }

      if (reading.calls.some((call) => call.includes("\n"))) {
        states.add("a call whose text holds a line break");
      }

      const unstopped = (other: KeyPlan) =>
        other !== key && !readings[other.name]!.thenable && readings[other.name]!.calls.length > 0;

      if (read.result.kind === "thenable" && reading.thenable && keys.some(unstopped)) {
        states.add("a thenable stops a parse beside a sibling with values");
      }

      if (read.result.kind !== "map") {
        continue;
      }

      if (key.shape !== "array" && key.raws.length === 0) {
        states.add("a missing scalar runs no codec");
      }

      if (
        key.shape !== "array" &&
        key.codec === "scripted" &&
        last !== undefined &&
        last.startsWith("x")
      ) {
        states.add("a search codec throws undefined");
      }

      const recovered =
        key.shape !== "array" &&
        reading.calls.length === 1 &&
        behaviourOf(last ?? "").startsWith("throws");
      const sibling = keys.some(
        (other) =>
          other !== key && readings[other.name]!.present && readings[other.name]!.calls.length > 0,
      );

      if (recovered && key.codec === "scripted" && sibling) {
        states.add("a recovered key beside a parsed sibling");
      }

      if (key.codec === "scripted" && reading.present && last?.startsWith("h")) {
        states.add("a value whose then isn't callable reads as a value");
      }
    }
  }

  states.add(plan.query === "url" ? "a URL Angular parses" : "a query map handed over directly");

  return [...states];
}

/** A read as this law compares it: a map or the guard's answer, a refusal, or a failure's facts. */
function outcome(view: unknown): unknown {
  const read = view as ReadView | undefined;

  if (read === undefined) {
    return read;
  }

  if ("search" in read) {
    return { search: "map" };
  }

  if ("threw" in read) {
    const { failure: _label, ...facts } = read.threw;

    return { threw: facts };
  }

  return read;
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
      outcome(observed(trace, checkpoint)),
      outcome(read.view),
      `${plan.reads[index]!.reader} failed, refused or read otherwise`,
    );

    if (verdict) {
      return verdict;
    }

    const calls = observed(trace, `calls ${index}`);
    const reason = callsDiffer(Array.isArray(calls) ? (calls as string[]) : [], read.calls);

    if (reason !== undefined) {
      return violation(`calls ${index}`, `${plan.reads[index]!.reader}: ${reason}`, law);
    }
  }

  const strays = observed(trace, "unsubscribed thenables");

  if (strays !== 0) {
    return violation(
      "unsubscribed thenables",
      `${String(strays)} thenables never got a rejection handler`,
      law,
    );
  }

  return pass;
}

const thenableTexts = new Set(["p", "f", "o"]);

/** A generated key that can't stop a constructed state's parse with a thenable of its own. */
function calm(key: KeyPlan): boolean {
  return (
    key.codec !== "scripted" ||
    key.raws.every((raw) => !("text" in raw) || !thenableTexts.has(raw.text[0]!))
  );
}

oracleProperty({
  id: "search reading order and errors",
  law: {
    statement:
      "For every candidate, a failed path value is rejected before any search codec runs: matching refuses the candidate without calling its authored canMatch callbacks, and activation throws an input error naming the path key with the codec's throw as its cause; ordinary search parse throws, a thrown undefined included, are recovered per key; a missing or repeated scalar never runs its codec; and whenever an invoked parser returns a thenable, the read throws a real synchronous TypeError, no codec runs after that call, and the thenable's rejection is observed.",
    authority:
      'SPEC §7 "Input ownership and errors": search is parsed only after the path values succeed, and a thenable parse is a TypeError; §4 "Codecs": parsing is synchronous, and a parse that returns a thenable is a TypeError, and the stray thenable has its rejection observed; §8 "Matching": a refused path refuses the candidate; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: the approved search-reading laws.',
    limits:
      "The order between keys isn't promised: when a thenable stops a parse, each other key ran all its calls or none before it. The rejection is checked here as subscription only (a rejection handler handed to then); eventual handling, with no unhandled rejection, is checked per process by root.test.mjs and in the browser by the lifecycle suite, which also keeps real navigation failure. One path segment, so the path's missing and repeated input errors can't arise. Up to four keys over a parent and a child declaration, four reads of one snapshot.",
  },
  owns: [
    "_generated/src/inputs.ts#parse",
    "_generated/src/inputs.ts#parseSearch",
    "_generated/src/inputs.ts#parseInputs",
    "_generated/src/inputs.ts#pathInputs",
    "_generated/src/inputs.ts#matchingInputs",
  ],
  histories: {
    arbitrary,
    runs: 100,
    fixedSeeds: [1],
    states: [
      "a refused path in matching runs no search codec",
      "a path error in activation runs no search codec",
      "a path codec throws undefined",
      "a path codec returns a thenable",
      "the matching guard throws on a thenable",
      "a native promise from a search codec",
      "a callable thenable from a search codec",
      "an object thenable from a search codec",
      "a thenable after valid list members",
      "a repeated scalar holding a thenable text runs no codec",
      "a list stops at an invalid value before a thenable",
      "a search codec throws undefined",
      "a recovered key beside a parsed sibling",
      "a value whose then isn't callable reads as a value",
      "a missing scalar runs no codec",
      "a call whose text holds a line break",
      "a thenable stops a parse beside a sibling with values",
    ],
    measured: ["a URL Angular parses", "a query map handed over directly"],
    constructed: [
      {
        name: "a refused path in matching",
        enters: ["a refused path in matching runs no search codec"],
        build: (h: History): History =>
          construct(
            h,
            [keyOf("q", { raws: texts("v1") })],
            [{ reader: "match callback", snapshot: 0 }],
            { path: "t1" },
          ),
      },
      {
        name: "a path codec throwing undefined in activation",
        enters: [
          "a path error in activation runs no search codec",
          "a path codec throws undefined",
        ],
        build: (h: History): History =>
          construct(h, [keyOf("q", { raws: texts("v1") })], [{ reader: "resolver", snapshot: 0 }], {
            path: "x1",
          }),
      },
      {
        name: "a path codec returning a thenable to the matching guard",
        enters: ["a path codec returns a thenable", "the matching guard throws on a thenable"],
        build: (h: History): History =>
          construct(
            h,
            [keyOf("q", { raws: texts("v1") })],
            [{ reader: "match guard", snapshot: 0 }],
            { path: "f1" },
          ),
      },
      {
        name: "a native promise",
        enters: ["a native promise from a search codec"],
        build: (h: History): History =>
          construct(
            h,
            [keyOf("q", { raws: texts("p1") })],
            [{ reader: "activate guard", snapshot: 0 }],
            { path: "v1" },
            calm,
          ),
      },
      {
        name: "a callable thenable after valid list members",
        enters: ["a callable thenable from a search codec", "a thenable after valid list members"],
        build: (h: History): History =>
          construct(
            h,
            [keyOf("a.b", { shape: "array", raws: texts("v1", "u1", "f1") })],
            [{ reader: "title", snapshot: 0 }],
            { path: "v1" },
            calm,
          ),
      },
      {
        name: "an object thenable",
        enters: ["an object thenable from a search codec"],
        build: (h: History): History =>
          construct(
            h,
            [keyOf("page", { shape: "fallback", raws: texts("o1") })],
            [{ reader: "resolver", snapshot: 0 }],
            { path: "v1" },
            calm,
          ),
      },
      {
        name: "thenable texts that never reach a codec",
        enters: [
          "a repeated scalar holding a thenable text runs no codec",
          "a list stops at an invalid value before a thenable",
        ],
        build: (h: History): History =>
          construct(
            h,
            [
              keyOf("q", { raws: texts("p1", "f1") }),
              keyOf("07", { shape: "array", raws: texts("v1", "t1", "o1") }),
            ],
            [{ reader: "second activate guard", snapshot: 0 }],
            { path: "v1" },
            calm,
          ),
      },
      {
        name: "a missing scalar beside one whose text holds a line break",
        enters: ["a missing scalar runs no codec", "a call whose text holds a line break"],
        build: (h: History): History =>
          construct(
            h,
            [
              keyOf("page", { codec: "number" }),
              keyOf("07", { codec: "number", raws: texts("\t7\n") }),
            ],
            [{ reader: "activate guard", snapshot: 0 }],
            { path: "v1" },
            calm,
          ),
      },
      {
        name: "a thenable stopping a parse before a declared sibling",
        enters: [
          "a thenable stops a parse beside a sibling with values",
          "an object thenable from a search codec",
          "a thenable after valid list members",
        ],
        build: (h: History): History =>
          construct(
            h,
            [
              keyOf("q", { owner: "parent", raws: texts("v1") }),
              keyOf("a.b", { shape: "array", raws: texts("v1", "o1") }),
              keyOf("page", { raws: texts("v1") }),
            ],
            [{ reader: "title", snapshot: 0 }],
            { path: "v1" },
            calm,
          ),
      },
      {
        name: "a thrown undefined recovered beside a parsed sibling",
        enters: [
          "a search codec throws undefined",
          "a recovered key beside a parsed sibling",
          "a value whose then isn't callable reads as a value",
        ],
        build: (h: History): History =>
          construct(
            h,
            [
              keyOf("q", { shape: "fallback", raws: texts("x1") }),
              keyOf("toString", { raws: texts("h1") }),
            ],
            [{ reader: "match callback", snapshot: 0 }],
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
      name: "search parsed before a refused path",
      law,
      history: { constructed: "a refused path in matching" },
      corrupt: (trace) => replaceAt(trace, "calls 0", (calls) => [...(calls as string[]), "q=v1"]),
    },
    {
      name: "a path error without the codec's throw as its cause",
      law,
      history: { constructed: "a path codec throwing undefined in activation" },
      corrupt: (trace) =>
        replaceAt(trace, "read 0", (view) => {
          const read = view as Extract<ReadView, { threw: unknown }>;

          return { threw: { ...read.threw, cause: "cause#1" } };
        }),
    },
    {
      name: "a native promise read as invalid input",
      law,
      history: { constructed: "a native promise" },
      corrupt: (trace) =>
        replaceAt(trace, "read 0", () => ({
          search: {
            map: "map#1",
            frozen: true,
            ownKeys: [],
            entries: { q: { own: false, value: "undefined" } },
          },
        })),
    },
    {
      name: "a stray thenable never subscribed to",
      law,
      history: { constructed: "a callable thenable after valid list members" },
      corrupt: (trace) => replaceAt(trace, "unsubscribed thenables", () => 1),
    },
    {
      name: "a repeated scalar's codec called",
      law,
      history: { constructed: "thenable texts that never reach a codec" },
      corrupt: (trace) => replaceAt(trace, "calls 0", (calls) => [...(calls as string[]), "q=p1"]),
    },
    {
      name: "a missing scalar's codec called with empty text",
      law,
      history: { constructed: "a missing scalar beside one whose text holds a line break" },
      corrupt: (trace) => replaceAt(trace, "calls 0", (calls) => [...(calls as string[]), "page="]),
    },
    {
      name: "a call split at its line break",
      law,
      history: { constructed: "a missing scalar beside one whose text holds a line break" },
      corrupt: (trace) =>
        replaceAt(trace, "calls 0", (calls) =>
          (calls as string[]).flatMap((call) => (call === "07=\t7\n" ? ["07=\t7", "07="] : [call])),
        ),
    },
    {
      name: "a codec run after the thenable that stopped the parse",
      law,
      history: { constructed: "a thenable stopping a parse before a declared sibling" },
      corrupt: (trace) =>
        replaceAt(trace, "calls 0", (calls) => [...(calls as string[]), "page=v1"]),
    },
  ],
});

/** A trace whose value at one checkpoint is replaced. */
function replaceAt(
  trace: ReadonlyArray<Observation>,
  checkpoint: string,
  change: (value: unknown) => unknown,
): ReadonlyArray<Observation> {
  return trace.map((observation) =>
    observation.checkpoint === checkpoint
      ? { ...observation, value: change(observation.value) }
      : observation,
  );
}
