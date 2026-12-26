/**
 * This oracle owns what a successful navigation stores for its remembered keys, checked on the
 * storage operations and `ErrorHandler` reports of each delivered `NavigationEnd`, the retry view
 * after it, the next bare entry and the final storage. It owns `_generated/src/search-store.ts`.
 *
 * ```ts
 * navigateByUrl("/team/1/items?size=0x32&tag=red&tag=a%26b") // → forget density, write size=50, write tag=red&a%26b
 * navigateByUrl("/team/1/items?density=!throw&size=30") // → density untouched, its stringify's own error reported once, write size=30
 * navigateByUrl("/team/1/items?density=!number")        // → a TypeError reported, size and tag forgotten
 * the same NavigationEnd again, or one for an uncommitted state // → no storage operation
 * navigateByUrl("/team/1/items") from /outside afterwards // → restores exactly what storage holds
 * ```
 *
 * Why does `?density=!throw&size=30` still store size, and keep density's old text? The commit
 * works key by key. Preparing density's text fails, so density keeps whatever an earlier commit
 * stored and the application's own error reaches Angular's `ErrorHandler`; size is prepared and
 * written regardless. A commit that stops at the first failure leaves size at its old value, or
 * keeps a value the user just cleared, and the next entry restores it.
 *
 * Three parts decide. The committed state: a `NavigationEnd` writes only when it is the router's
 * last successful navigation, its router state is committed, and the store hasn't processed it.
 * The key's text: a present valid value that isn't `Object.is` its fallback is written in its
 * canonical stored text, and anything else (absent, repeated scalar, invalid, `[]`, fallback) is
 * forgotten. The failure boundary: each key's preparation and adapter operation is its own; a
 * throw is reported once and the commit goes on.
 *
 * The law. Commit: for every delivered `NavigationEnd` that is the last successful navigation, of a
 * committed router state and not processed before, each remembered key of the committed page's
 * effective search, in order, is written or forgotten by SPEC §7's commit rule; a key whose text
 * preparation throws (its stringify throws, returns a non-string, or returns a lone surrogate)
 * leaves its id untouched and reports the stringify's original error, or the TypeError or
 * URIError, once to `ErrorHandler`, and every other key is still processed; an adapter write or
 * forget failure is reported the same way; afterwards no retry view remains, the next bare entry
 * restores what storage then holds, and destroying the injector ends the subscription. (SPEC §7
 * "Remembered search keys" Commit, Storage and Text; decision by Theophilos Matzavinos (GitHub
 * theo-matzavinos), 2026-12-16: a failed preparation keeps the previous value, reports through
 * Angular and continues; 2026-12-17: navigation-history rule C.)
 *
 * How the oracle knows: the model (`search-chain-oracle.ts`) computes each key's stored text from
 * the plan's URL tokens with its own encoder and SPEC §4's number rule, tracks storage as a map and
 * predicts the next visit's restored URL from that map; the driver delivers Angular's real
 * `NavigationEnd` to the real provider over a controlled router whose committed state it installs,
 * and records every adapter operation, every report by the identity of what was thrown, the view,
 * the next visit and the final storage. The check compares each `end`, `visit` and `final` step.
 *
 * Limits: Angular's own order of activation, reuse and title updates stays with the real-browser
 * proofs; the controlled router delivers events in Angular 22.3's order, including a newer
 * navigation's start, or the skip of a navigation to the URL just committed, before an older
 * `NavigationEnd`, and a newer navigation's start before an older attempt's own start, from a
 * subscriber registered before the store. Text rules beyond this world's ASCII tokens are the
 * stored-text oracles'. An `ErrorHandler` that throws is outside the
 * contract.
 */
import { oracleProperty, type Observation } from "@tanstack/oracles";
import { driver } from "./search-chain-oracle-driver.js";
import {
  checkSteps,
  displacedStarts,
  expectHistory,
  historyArbitrary,
  pageKeys,
  queryOf,
  resolve,
  olderAfterNewer,
  type History,
  planNavigation,
  withStep,
  type Step,
  type StepKind,
} from "./search-chain-oracle.js";

const law = "commit";

const kinds: ReadonlySet<StepKind> = new Set(["end", "visit", "final"]);

const navigation = planNavigation;

/** The states this law depends on, from the plan and the model's steps. */
function reached(plan: History, _trace: ReadonlyArray<Observation>, expected: Step[]): string[] {
  const states = new Set<string>();

  for (const step of expected) {
    if (step.kind !== "end") {
      continue;
    }

    const { ops, reported } = step.value as { ops: string[]; reported: string[] };

    if (reported.some((label) => label.startsWith("stringify")) && ops.length > 0) {
      states.add("a stringify that throws beside a processed sibling");
    }

    if (reported.includes("TypeError")) {
      states.add("a stringify that returns something other than a string");
    }

    if (reported.includes("URIError")) {
      states.add("a stringify that returns a lone surrogate");
    }

    if (reported.some((label) => label.startsWith("write"))) {
      states.add("a write that throws");
    }

    if (reported.some((label) => label.startsWith("forget"))) {
      states.add("a forget that throws");
    }

    if (reported.length > 0 && ops.some((op) => op.startsWith("forget"))) {
      states.add("a cleared sibling beside a failure");
    }

    if (ops.some((op) => op === "write size=50")) {
      states.add("a value written in its canonical text");
    }
  }

  for (const [index, current] of plan.navigations.entries()) {
    const outcome = current.outcome;

    // A newer navigation's start or skip, then the older NavigationEnd: the steps' navigation ids
    // show it, not the plan's interrupt field.
    if (olderAfterNewer(expected, index, "start", "end")) {
      states.add("a NavigationEnd delivered after a newer start");
    }

    if (olderAfterNewer(expected, index, "skip", "end")) {
      states.add("a navigation to the URL just committed, skipped during its NavigationEnd");
    }

    // A navigation to the committed URL during a restored attempt's start commits nothing.
    if (olderAfterNewer(expected, index, "skip", "supersede")) {
      states.add("a navigation to the committed URL skipped during an older attempt's start");
    }

    // Router events between commits reach the store too, and none may throw out of it.
    if (outcome.kind === "skip" && plan.navigations[index - 1]?.outcome.kind !== "redirect") {
      states.add("a navigation skipped while no chain runs");
    }

    if (outcome.kind === "end" && outcome.variant !== "once") {
      states.add(`a NavigationEnd ${outcome.variant}`);
    }

    if (
      current.page === "items" &&
      queryOf(current).some(([key, raws]) => key === "tag" && raws.includes("!throw"))
    ) {
      states.add("a failure on a list's second element");
    }

    const stale = plan.memory.density === "stale" || plan.memory.size === "stale";
    const leftOutside = plan.from === "outside" || plan.from === "other" || plan.from === "initial";
    const enters =
      index === 0 &&
      leftOutside &&
      current.page === "items" &&
      Object.keys(current.query).length === 0;

    if (stale && enters && outcome.kind === "end" && plan.provider === "one") {
      states.add("a stale stored value that fails again");
    }
  }

  // An early listener's navigation during a continuation's start commits its own keys; one to the
  // committed URL leaves the older start to arrive with no navigation current, which commits
  // nothing and throws nothing out of the store.
  for (const displaced of displacedStarts(expected)) {
    if (displaced.skipped) {
      states.add("a displaced start with no navigation current");
    }

    const wrote = displaced.after.some(
      (later) =>
        later.kind === "end" &&
        (later.value as { ops: string[] }).ops.some((op) => op.startsWith("write")),
    );

    if (displaced.continuation && wrote) {
      states.add("a commit by the navigation that displaced a continuation's start");
    }
  }

  if (plan.provider === "two") {
    states.add("two providers");
  }

  if (plan.navigations.some((current) => pageKeys[current.page].length > 0)) {
    states.add("a page with remembered keys");
  }

  return [...states];
}

oracleProperty({
  id: "remembered search commit",
  law: {
    statement:
      "For every delivered NavigationEnd that is the router's last successful navigation, of a committed router state and not processed before, each remembered key of the committed page's effective search, in order, is written with its stored text when the URL holds a present valid value that isn't its fallback and forgotten otherwise; a key whose text preparation throws (its stringify throws, returns a non-string, or returns a lone surrogate) leaves its id untouched and reports the stringify's original error, or the TypeError or URIError, once to ErrorHandler while every other key is still processed; an adapter write or forget failure is reported the same way; afterwards no retry view remains, the next bare entry restores what storage then holds, and destroying the injector ends the subscription.",
    authority:
      'SPEC §7 "Remembered search keys" Commit, Storage and Text; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: a failed preparation keeps the previous stored value, reports the original error once through Angular and continues with the other keys; 2026-12-17: navigation-history rule C.',
    limits:
      "A controlled router delivers Angular 22.3's events, including a newer NavigationStart, or the NavigationSkipped of a navigation to the URL just committed, before an older NavigationEnd, and a newer NavigationStart before an older attempt's own NavigationStart (a subscriber registered before provideSearchStorage() navigating during it); activation, reuse and titles stay with the real-browser proofs. A NavigationEnd with no last successful navigation is controlled only: Angular sets it before every NavigationEnd. Stored text beyond this world's ASCII tokens is the stored-text oracles'. An ErrorHandler that throws is outside the contract: the router relies on handleError returning. Up to six navigations over four pages.",
  },
  owns: ["_generated/src/search-store.ts"],
  histories: {
    arbitrary: historyArbitrary,
    runs: 40,
    fixedSeeds: [1],
    states: [
      "a navigation skipped while no chain runs",
      "a stringify that throws beside a processed sibling",
      "a stringify that returns something other than a string",
      "a stringify that returns a lone surrogate",
      "a failure on a list's second element",
      "a stale stored value that fails again",
      "a cleared sibling beside a failure",
      "a write that throws",
      "a forget that throws",
      "a value written in its canonical text",
      "a NavigationEnd twice",
      "a NavigationEnd wrong id",
      "a NavigationEnd replaced",
      "a NavigationEnd reentered",
      "a NavigationEnd advanced",
      "a NavigationEnd no success",
      "a NavigationEnd delivered after a newer start",
      "a navigation to the URL just committed, skipped during its NavigationEnd",
      "a navigation to the committed URL skipped during an older attempt's start",
      "a commit by the navigation that displaced a continuation's start",
      "a displaced start with no navigation current",
      "two providers",
    ],
    measured: ["a page with remembered keys"],
    constructed: [
      {
        // Angular 22.3: Skipped(3), then the restored attempt's Start(2) and Cancel(2), both with
        // no navigation current: nothing written, nothing escapes.
        name: "an early listener's navigation to the committed URL during a restored attempt's start commits nothing",
        enters: ["a displaced start with no navigation current"],
        build: (): History => ({
          provider: "one",
          from: "items",
          memory: { size: "50", other: "next" },
          navigations: [
            navigation({
              page: "other",
              interrupt: {
                kind: "start",
                page: "items",
                outcome: "end",
                attempt: "restored",
                listener: "early",
              },
            }),
          ],
        }),
      },
      {
        // Angular 22.3: Start(3) /else reaches the store before the restored attempt's Start(2);
        // /else commits extra=next and size stays stored.
        name: "a navigation an early listener starts during the restored attempt's start commits its own keys",
        enters: ["a commit by the navigation that displaced a continuation's start"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { size: "50", other: "next" },
          navigations: [
            navigation({
              page: "items",
              interrupt: {
                kind: "start",
                page: "other",
                outcome: "end",
                attempt: "restored",
                listener: "early",
              },
            }),
          ],
        }),
      },
      {
        name: "a stringify that throws beside a written sibling, then a next visit",
        enters: [
          "a stringify that throws beside a processed sibling",
          "a value written in its canonical text",
        ],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { density: "compact", size: "fallback" },
          navigations: [
            navigation({ page: "items", query: { density: "throws", size: "alias" } }),
            navigation({ page: "outside" }),
          ],
        }),
      },
      {
        name: "a stringify that returns a number while the siblings are cleared",
        enters: [
          "a stringify that returns something other than a string",
          "a cleared sibling beside a failure",
        ],
        build: (): History => ({
          provider: "one",
          from: "items",
          memory: { density: "spaced", size: "50", tag: "list" },
          navigations: [navigation({ page: "items", query: { density: "non-string" } })],
        }),
      },
      {
        name: "a lone surrogate from the number codec",
        enters: ["a stringify that returns a lone surrogate"],
        build: (): History => ({
          provider: "one",
          from: "items",
          memory: { size: "50" },
          navigations: [navigation({ page: "items", query: { size: "lone", tag: "list" } })],
        }),
      },
      {
        name: "a failure on a list's second element",
        enters: ["a failure on a list's second element"],
        build: (): History => ({
          provider: "one",
          from: "items",
          memory: { tag: "list" },
          navigations: [navigation({ page: "items", query: { size: "50", tag: "throws second" } })],
        }),
      },
      {
        name: "a stale stored value restored, failing again on every entry",
        enters: ["a stale stored value that fails again"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { density: "stale", size: "50" },
          navigations: [
            navigation({ page: "items" }),
            navigation({ page: "outside" }),
            navigation({ page: "items" }),
          ],
        }),
      },
      {
        name: "a write and a forget that throw beside a failure",
        enters: ["a write that throws", "a forget that throws"],
        build: (): History => ({
          provider: "one",
          from: "items",
          memory: { density: "compact", tag: "list" },
          navigations: [
            navigation({ page: "items", query: { size: "50" }, fault: "write size" }),
            navigation({ page: "items", query: { size: "throws" }, fault: "forget density" }),
          ],
        }),
      },
      {
        name: "every NavigationEnd variant",
        enters: [
          "a NavigationEnd twice",
          "a NavigationEnd wrong id",
          "a NavigationEnd replaced",
          "a NavigationEnd reentered",
          "a NavigationEnd advanced",
        ],
        build: (): History => ({
          provider: "one",
          from: "items",
          memory: {},
          navigations: [
            navigation({
              page: "items",
              query: { size: "50" },
              outcome: { kind: "end", variant: "twice" },
            }),
            navigation({
              page: "items",
              query: { size: "repeated" },
              outcome: { kind: "end", variant: "wrong id" },
            }),
            navigation({
              page: "items",
              query: { density: "compact" },
              outcome: { kind: "end", variant: "replaced" },
            }),
            navigation({
              page: "items",
              query: { tag: "duplicates" },
              outcome: { kind: "end", variant: "reentered" },
            }),
            navigation({ page: "team", outcome: { kind: "end", variant: "advanced" } }),
          ],
        }),
      },
      {
        name: "controlled: a NavigationEnd with no successful navigation",
        enters: ["a NavigationEnd no success"],
        build: (): History => ({
          provider: "one",
          from: "items",
          memory: { size: "50" },
          navigations: [
            navigation({
              page: "items",
              query: { size: "fallback" },
              outcome: { kind: "end", variant: "no success" },
            }),
          ],
        }),
      },
      {
        name: "a NavigationEnd delivered after a newer start still commits",
        enters: ["a NavigationEnd delivered after a newer start"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { size: "50", other: "next" },
          navigations: [
            navigation({
              page: "items",
              interrupt: { kind: "end", page: "other", outcome: "end" },
            }),
          ],
        }),
      },
      {
        // Angular 22.3: Skipped(4), then End(3) with no navigation current; only the original
        // commit writes.
        name: "a navigation to the URL just committed, during its NavigationEnd, leaves the commit alone",
        enters: ["a navigation to the URL just committed, skipped during its NavigationEnd"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { size: "50", other: "next" },
          navigations: [navigation({ page: "items", interrupt: { kind: "skip", at: "end" } })],
        }),
      },
      {
        // Angular 22.3: Skipped(3), then Cancel(2, SupersededByNewNavigation); nothing commits, so
        // size keeps its stored text.
        name: "a navigation to the committed page's bare URL during a restored attempt's start commits nothing",
        enters: ["a navigation to the committed URL skipped during an older attempt's start"],
        build: (): History => ({
          provider: "one",
          from: "items",
          memory: { size: "50", other: "next" },
          navigations: [
            navigation({
              page: "other",
              interrupt: {
                kind: "start",
                page: "items",
                outcome: "end",
                attempt: "restored",
                listener: "late",
              },
            }),
          ],
        }),
      },
      {
        name: "a same-URL navigation skipped between commits",
        enters: ["a navigation skipped while no chain runs"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { size: "50" },
          navigations: [navigation({ page: "outside", outcome: { kind: "skip" } })],
        }),
      },
      {
        name: "two providers",
        enters: ["two providers"],
        build: (): History => ({
          provider: "two",
          from: "items",
          memory: {},
          navigations: [navigation({ page: "items", query: { density: "compact", size: "50" } })],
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
      name: "the commit stopped at the failing key",
      law,
      history: {
        constructed: "a stringify that throws beside a written sibling, then a next visit",
      },
      corrupt: (trace) => withStep(trace, "end", (value) => ({ ...value, ops: [] })),
    },
    {
      name: "the failing key forgotten",
      law,
      history: {
        constructed: "a stringify that throws beside a written sibling, then a next visit",
      },
      corrupt: (trace) =>
        withStep(trace, "end", (value) => ({
          ...value,
          ops: ["forget density", ...(value.ops as string[])],
        })),
    },
    {
      name: "the error swallowed",
      law,
      history: {
        constructed: "a stringify that throws beside a written sibling, then a next visit",
      },
      corrupt: (trace) => withStep(trace, "end", (value) => ({ ...value, reported: [] })),
    },
    {
      name: "the error reported as a copy",
      law,
      history: {
        constructed: "a stringify that throws beside a written sibling, then a next visit",
      },
      corrupt: (trace) => withStep(trace, "end", (value) => ({ ...value, reported: ["Error"] })),
    },
    {
      name: "a repeated NavigationEnd written twice",
      law,
      history: { constructed: "every NavigationEnd variant" },
      corrupt: (trace) =>
        withStep(trace, "end", (value) => ({ ...value, ops: ["write size=50"] }), 2),
    },
    {
      name: "an uncommitted state written",
      law,
      history: { constructed: "every NavigationEnd variant" },
      corrupt: (trace) =>
        withStep(trace, "end", (value) => ({ ...value, ops: ["write density=compact"] }), 4),
    },
    {
      name: "the next visit restoring the old sibling",
      law,
      history: {
        constructed: "a stringify that throws beside a written sibling, then a next visit",
      },
      corrupt: (trace) =>
        withStep(trace, "visit", (value) => ({
          ...value,
          result: {
            redirect: "/team/1/items?density=compact&size=20",
            keys: ["density", "size"],
            state: "same",
          },
        })),
    },
  ],
});
