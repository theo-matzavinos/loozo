/**
 * This oracle owns which remembered keys a navigation restores and the redirect it returns,
 * checked on what the generated records' restore gates return during Angular's resolve phase and
 * the storage operations they cause. It owns `_generated/src/restore.ts`.
 *
 * ```ts
 * navigateByUrl("/team/1/items(detail:note)?q=x&q=y#end") from /outside // → one redirect to /team/1/items(detail:note)?q=x&q=y&density=compact&size=50#end with the same state
 * navigateByUrl("/team/2/items") from /team/1/items                       // → no storage read: both owners are already entered
 * navigateByUrl("/team/1/items?size=") from /outside                     // → size isn't read: an empty value is present
 * navigateByUrl("/team/1/items") with tag stored as "a&%"                // → tag forgotten, the others restored
 * every gate of one navigation                                           // → the same decision, made once
 * ```
 *
 * Why does `/team/2/items` from `/team/1/items` read nothing? Entering is per declaration, not
 * per param value: both owners, team and items, are in the state being left, so a missing key
 * there means the user cleared it. And why is the empty `?size=` not restored? Presence, not
 * validity, decides: any value the URL holds for a key, empty, invalid or repeated, keeps it.
 *
 * Three parts decide. The entered owners: a key restores only when its owner is in the target's
 * declaration ancestry and not the left state's. The chain's reads: a redirect chain reads each id
 * at most once, and after its retry reads nothing. The one decision: the first gate Angular calls
 * reads, forgets malformed text and builds the redirect; every later gate of that navigation
 * returns the same result.
 *
 * The law. Selection: for every attempt that reaches the resolve phase, the gates of all its
 * primary records return one shared result: `true` when nothing is collected; otherwise one
 * `RedirectCommand` to a fresh tree of the attempt's URL, its named outlets, unrelated query and
 * fragment kept, plus each collected key's restored values in effective-search order, with the
 * navigation's own state; collecting reads, in key order, each entered owner's key that the URL
 * lacks and the chain hasn't read, forgets stored text that doesn't read as a present valid value,
 * restores nothing after the chain's retry, and a throwing read fails the gate with the adapter's
 * own error; without `provideSearchStorage()` the gate throws an Error naming the first id. (SPEC §7
 * "Remembered search keys" Entering, Restore, Redirect chains and Text; ADR 0001; decision by
 * Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-17: navigation-history rule A.)
 *
 * How the oracle knows: the model (`search-chain-oracle.ts`) decides entry from a fixed ancestry
 * table, presence from the plan's URL tokens and validity from its own reading of stored text; it
 * spells the expected redirect from the plan's query plus the restored values with Angular's
 * serializer. The driver calls every primary record's first resolve entry, the restore gate, in the
 * real injection context and records whether all returned the very same value, the redirect's
 * serialized URL, its query keys as its `queryParamMap` lists them, whether its state is the
 * navigation's own object, and the storage operations. The check compares each `gate` step.
 *
 * Limits: that Angular runs the gate after every guard and before any authored resolver (ADR 0001)
 * is proved by the real-browser suites, not here. Named-outlet records aren't gated and aren't in
 * these pages. Stored text beyond this world's tokens is the stored-text oracles'.
 */
import { oracleProperty, type Observation } from "@tanstack/oracles";
import fc from "fast-check";
import { abortDuringRead, driver } from "./search-chain-oracle-driver.js";
import {
  checkSteps,
  checkpointOf,
  expectHistory,
  historyArbitrary,
  planNavigation as navigation,
  resolve,
  withStep,
  type GateResult,
  type History,
  type Step,
  type StepKind,
} from "./search-chain-oracle.js";

const law = "selection";

const kinds: ReadonlySet<StepKind> = new Set(["gate"]);

/** The states this law depends on, from the plan and the model's steps. */
function reached(plan: History, _trace: ReadonlyArray<Observation>, expected: Step[]): string[] {
  const states = new Set<string>();
  const gates = expected.filter((step) => step.kind === "gate");

  for (const step of gates) {
    const { result, ops } = step.value as { result: GateResult; ops: string[] };

    if (typeof result === "object" && "redirect" in result) {
      const restored = result.keys.filter((key) => key !== "q");

      if (restored.length >= 2) {
        states.add("several keys restored in one redirect");
      }

      if (result.redirect.includes("(detail:note)") && result.redirect.includes("#end")) {
        states.add("a named outlet and a fragment kept");
      }

      if (result.keys[0] === "q") {
        states.add("an unrelated query kept first");
      }
    }

    if (ops.some((op) => op.startsWith("forget"))) {
      states.add("stored text forgotten at the gate");
    }

    if (typeof result === "object" && "threw" in result && result.threw.startsWith("read")) {
      states.add("a read that throws");
    }

    if (
      typeof result === "object" &&
      "threw" in result &&
      result.threw.startsWith("Error naming")
    ) {
      states.add("no provider");
    }

    if (result === "allow" && ops.length === 0) {
      states.add("a gate that reads nothing");
    }
  }

  for (const current of plan.navigations) {
    if (current.outcome.kind === "recover" && current.outcome.then === "redirect") {
      states.add("a gate after the chain's retry");
    }

    if (current.page === "items" && Object.keys(current.query).length > 0) {
      states.add("a key present in the URL");
    }
  }

  return [...states];
}

oracleProperty({
  id: "remembered search selection",
  law: {
    statement:
      "For every attempt that reaches the resolve phase, the restore gates of all its primary records return one shared result: true when nothing is collected, otherwise one RedirectCommand to a fresh tree of the attempt's URL, with its named outlets, unrelated query and fragment kept, plus each collected key's restored values in effective-search order and the navigation's own state; collecting reads, in key order, each entered owner's key that the URL lacks and the redirect chain hasn't read, forgets stored text that doesn't read as a present valid value, restores nothing after the chain's retry, and a throwing read fails the gate with the adapter's own error; without provideSearchStorage() the gate throws an Error naming the first id.",
    authority:
      'SPEC §7 "Remembered search keys" Entering, Restore, Redirect chains and Text; docs/adr/0001-restore-remembered-search-keys-in-the-resolve-phase.md; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-17: navigation-history rule A.',
    limits:
      "Angular's order of guards and resolvers is proved by the real-browser suites. Named-outlet records aren't gated. Stored text beyond this world's tokens is the stored-text oracles'. Up to six navigations over four pages.",
  },
  owns: ["_generated/src/restore.ts"],
  histories: {
    arbitrary: historyArbitrary,
    runs: 40,
    fixedSeeds: [1],
    states: [
      "several keys restored in one redirect",
      "a named outlet and a fragment kept",
      "an unrelated query kept first",
      "stored text forgotten at the gate",
      "a read that throws",
      "no provider",
      "a gate that reads nothing",
      "a gate after the chain's retry",
      "a key present in the URL",
    ],
    constructed: [
      {
        name: "a restore of every key into a URL with an outlet, a query and a fragment",
        enters: [
          "several keys restored in one redirect",
          "a named outlet and a fragment kept",
          "an unrelated query kept first",
        ],
        build: (): History => ({
          provider: "one",
          from: "initial",
          memory: { density: "spaced", size: "50", tag: "list" },
          navigations: [
            navigation({ page: "items", unrelated: true, outlet: true, fragment: true }),
          ],
        }),
      },
      {
        name: "malformed text forgotten while a present key is skipped",
        enters: ["stored text forgotten at the gate", "a key present in the URL"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { density: "malformed", size: "invalid", tag: "list" },
          navigations: [navigation({ page: "items", query: { tag: "empty element" } })],
        }),
      },
      {
        name: "a read that throws after a restore earlier in the chain",
        enters: ["a read that throws"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { density: "compact", size: "50" },
          navigations: [
            navigation({ page: "team", outcome: { kind: "redirect", when: "resolved" } }),
            navigation({ page: "items", fault: "read size" }),
          ],
        }),
      },
      {
        name: "no provider",
        enters: ["no provider"],
        build: (): History => ({
          provider: "none",
          from: "outside",
          memory: {},
          navigations: [navigation({ page: "other" })],
        }),
      },
      {
        name: "a param change inside the owners",
        enters: ["a gate that reads nothing"],
        build: (): History => ({
          provider: "one",
          from: "items",
          memory: { density: "compact", size: "50", tag: "list" },
          navigations: [navigation({ page: "items", team: 2 })],
        }),
      },
      {
        name: "a hop into another owner after the retry",
        enters: ["a gate after the chain's retry"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { size: "50", other: "next" },
          navigations: [
            navigation({ page: "items", outcome: { kind: "recover", then: "redirect" } }),
            navigation({ page: "other" }),
          ],
        }),
      },
    ],
  },
  resolve: (history: History) => resolve(history),
  model: (plan: History) => expectHistory(plan),
  reached,
  driver,
  check: (_plan: History, trace: ReadonlyArray<Observation>, expected: Step[]) =>
    checkSteps(trace, expected, kinds, law),
  calibrations: [
    {
      name: "the fragment dropped from the redirect",
      law,
      history: {
        constructed: "a restore of every key into a URL with an outlet, a query and a fragment",
      },
      corrupt: (trace) =>
        withStep(trace, "gate", (value) => {
          const result = value.result as { redirect: string };

          return { ...value, result: { ...result, redirect: result.redirect.replace("#end", "") } };
        }),
    },
    {
      name: "the navigation's state replaced",
      law,
      history: {
        constructed: "a restore of every key into a URL with an outlet, a query and a fragment",
      },
      corrupt: (trace) =>
        withStep(trace, "gate", (value) => ({
          ...value,
          result: { ...(value.result as object), state: "other" },
        })),
    },
    {
      name: "a second gate deciding again",
      law,
      history: {
        constructed: "a restore of every key into a URL with an outlet, a query and a fragment",
      },
      corrupt: (trace) => withStep(trace, "gate", (value) => ({ ...value, same: false })),
    },
    {
      name: "a present key read anyway",
      law,
      history: { constructed: "malformed text forgotten while a present key is skipped" },
      corrupt: (trace) =>
        withStep(trace, "gate", (value) => ({
          ...value,
          ops: [...(value.ops as string[]), "read tag"],
        })),
    },
    {
      name: "an entered owner read again on a param change",
      law,
      history: { constructed: "a param change inside the owners" },
      corrupt: (trace) => withStep(trace, "gate", (value) => ({ ...value, ops: ["read density"] })),
    },
  ],
});

const cancellation = "abort during read";
const unicodeRead = "the cancelled read returns encoded Unicode and a line break";
const aborted = "the storage read aborts navigation";

// A read of "other" aborts the visit to /else, then returns "saved". The gate must
// finish without throwing even though Angular no longer has a current navigation.
oracleProperty({
  id: "remembered search cancellation during a read",
  law: {
    statement:
      "For every valid stored scalar returned after the read synchronously aborts navigation, the restore gate completes without an additional error.",
    authority: "Theophilos Matzavinos's decision on PR #475, 2026-12-31.",
    limits:
      "One missing string key. The medium campaign draws 0 to 100 Unicode scalar values before percent encoding. The controlled router clears the current navigation during the read. No assertion about a redirect after cancellation.",
  },
  owns: ["_generated/src/restore.ts"],
  histories: {
    arbitrary: fc.string({ unit: "binary", size: "medium" }),
    runs: 10,
    fixedSeeds: [1],
    states: [aborted, unicodeRead],
    constructed: [
      { name: "saved text after abort", enters: [aborted], build: () => "saved" },
      {
        name: "Unicode and a line break after abort",
        enters: [aborted, unicodeRead],
        build: () => "é😀\n",
      },
    ],
  },
  resolve: (text: string) => encodeURIComponent(text),
  model: (): Step[] => [
    { checkpoint: checkpointOf(0, 0, "gate"), kind: "gate", value: { read: "other" } },
  ],
  reached: (text: string, trace: ReadonlyArray<Observation>) => {
    if (!trace.some((item) => item.checkpoint === checkpointOf(0, 0, "gate"))) {
      return [];
    }
    return text === "%C3%A9%F0%9F%98%80%0A" ? [aborted, unicodeRead] : [aborted];
  },
  driver: abortDuringRead,
  check: (_text: string, trace: ReadonlyArray<Observation>, expected: Step[]) =>
    checkSteps(trace, expected, kinds, cancellation),
  calibrations: [
    {
      name: "the gate throws after the read cancels navigation",
      law: cancellation,
      history: { constructed: "saved text after abort" },
      corrupt: (trace) =>
        trace.map((item) =>
          item.checkpoint === "completed" ? { ...item, value: "threw TypeError" } : item,
        ),
    },
  ],
});
