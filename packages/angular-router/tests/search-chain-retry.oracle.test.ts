/**
 * This oracle owns what a redirect chain does with the values it restored, and the one retry it
 * offers, checked on the storage operations and retry view after every router event, every
 * handler recovery and every reuse of a kept view. It owns `_generated/src/search-store.ts`.
 *
 * ```ts
 * restore, then GuardRejected, NoDataFromResolver or NavigationError // → every restored id forgotten
 * restore, then Aborted or SupersededByNewNavigation                 // → nothing forgotten
 * currentSearchRestore() during the failing attempt                  // → { originalUrl: the first restored attempt's URL }
 * view.forget(), then the retry of originalUrl                       // → restored ids forgotten once, no restore, no second view
 * a kept view after its chain ended                                  // → forget() does nothing
 * ```
 *
 * Why does an abort keep the restored value while a guard refusal forgets it? A chain is charged
 * only for its own failure. A refusal, empty resolver data or an error means the application now
 * refuses what was restored, so keeping it would fail every later entry. An abort or a newer
 * navigation says nothing about the value, so it stays for the next visit.
 *
 * Three parts decide. The chain: a navigation and the continuations after its `Redirect`
 * cancellations, ended by its current navigation's outcome, a continuation skipped before it
 * starts, or nothing at all for an outcome of an older navigation. The original URL: the URL the
 * chain's first restore redirected from, never moved by a later restore. The retry: one per chain,
 * offered while the chain's current navigation runs, consumed by `forget()`, after which the chain
 * restores nothing more.
 *
 * The law. Chain and retry: for every sequence of starts, redirects, outcomes and recoveries, a
 * chain's own `GuardRejected`, `NoDataFromResolver` or `NavigationError` forgets every id it
 * restored in restore order and any other outcome forgets nothing; `currentSearchRestore()` returns a
 * frozen view of the first original URL exactly while the chain's current navigation runs, it
 * restored something and hasn't retried; that view's `forget()` forgets the restored ids once while
 * its chain is current and does nothing otherwise; a failing forget is reported to
 * `ErrorHandler` while the rest go on; and a failing chain's retry ends before its failure forgets,
 * so code inside that cleanup, an adapter's forget or `ErrorHandler`, reads no view of it. (SPEC §7 "Remembered search keys" Redirect chains and Retry;
 * ADR 0003; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-17:
 * navigation-history rule B.)
 *
 * How the oracle knows: the model (`search-chain-oracle.ts`) takes chain membership from the plan,
 * never from event order: a navigation's attempts share its chain, a plan navigation continues the
 * previous one's chain only after that one's own redirect, and a navigation that continues no chain
 * supersedes the running one. It offers a view while Angular's current navigation belongs to a
 * live chain that restored and hasn't retried, and records each restored id, the first original
 * URL and the retry. The driver delivers Angular's real event classes in Angular 22.3's orders,
 * including those a subscriber starting a navigation synchronously produces (the `interrupt`
 * field). Registered after the store, it gives a newer start before an older attempt's supersede
 * cancellation, at a plain start, a continuation's or a recovery's retry. Registered before the store, the newer
 * navigation's start reaches the store before the older attempt's own start, which arrives while
 * the newer navigation is current; the store can't learn from that order which navigation
 * continues a chain. During a `NavigationEnd`, a subscriber ahead of the store gives a newer start
 * before the older `NavigationEnd`. When the newer navigation's URL is exactly the committed one,
 * its `NavigationSkipped` comes instead, and what follows arrives with no navigation current. The
 * model and the driver each decide a skip from their own record of the committed URL: the model
 * from the plan's final URLs, the driver as Angular does, from the URL it committed and whether it
 * has navigated. Start, end, skip and supersede steps name their navigation, so a state that needs
 * a newer navigation's start before an older event is read from those ids, not from adjacent
 * kinds. A subscriber can also navigate while Angular delivers the chain's own refusal, empty data
 * or error: Angular then cancels a refused or empty navigation once more as superseded, and a
 * listener ahead of the store makes the newer start (or its skip, and a nested start) reach the
 * store before the failure, which the model still charges to the failing chain. That failure step
 * names its navigation. Every attempt's events after its start, and each plan navigation, come on a
 * later microtask, as Angular's recognize step awaits a promise, so a failure of an older
 * navigation arriving then (`late`) is no chain's. It reads the view through the real
 * `currentSearchRestore()` in the injector's context
 * after every event (and, for the supersede cancellation after a skip, also as it arrives, the read
 * of a subscriber registered before the store), and calls `forget()` as a navigation error handler
 * does, the newer navigation's handler included. With `reenter`, the adapter's forget and
 * `ErrorHandler` do the same while Angular delivers a refusal, empty data or error. The check compares every `start`, cancellation,
 * `error`, `skip`, `late`, `peek`, `recover` and `stale` step.
 *
 * Limits: a real handler, Launch's `rpcNavigationErrors` and the browser's history stay with the
 * real-application suites. Which chain a navigation started during a `Redirect` cancellation's
 * delivery joins is unspecified (SPEC §15) and not generated. A `NavigationSkipped` after its own
 * navigation's start (`own skip`) is controlled only: Angular 22.3 emits every skip before that
 * navigation's start. A newer navigation's `NavigationError` in the same delivery as an older
 * navigation's own cancellation or error (`trailing: "newer"`) is controlled only and never
 * generated: Angular 22.3 delivers a newer navigation's error only after its recognize step yields a
 * microtask. A same-URL interrupt at the start fires only once a page's URL is committed: before
 * that, Angular is on its initial URL, which no page here has, and a navigation to it isn't
 * generated.
 */
import { oracleProperty, type Observation } from "@tanstack/oracles";
import { driver } from "./search-chain-oracle-driver.js";
import {
  checkSteps,
  displacedStarts,
  expectHistory,
  historyArbitrary,
  interruptedFailures,
  planNavigation as navigation,
  resolve,
  olderAfterNewer,
  skippedAfterOwnStart,
  stepsInclude,
  withStep,
  type History,
  type Step,
  type StepKind,
  type ViewDescription,
} from "./search-chain-oracle.js";

const law = "chain and retry";

const kinds: ReadonlySet<StepKind> = new Set([
  "start",
  "redirect",
  "deny",
  "empty",
  "error",
  "abort",
  "supersede",
  "skip",
  "late",
  "trailing",
  "peek",
  "recover",
  "stale",
]);

/** The states this law depends on, from the plan and the model's steps. */
function reached(plan: History, _trace: ReadonlyArray<Observation>, expected: Step[]): string[] {
  const states = new Set<string>();
  // The plan navigations whose retry forgot, by checkpoint prefix.
  const spent = new Set<string>();

  for (const step of expected) {
    // The next visit and the final step carry no operations of their own chain.
    if (!kinds.has(step.kind)) {
      continue;
    }

    const value = step.value as {
      ops: string[];
      reported: string[];
      inside?: string[];
      view?: ViewDescription;
    };
    const forgot = value.ops.some((op) => op.startsWith("forget"));
    const prefix = step.checkpoint.slice(0, step.checkpoint.indexOf("."));
    const inside = value.inside ?? [];

    // Code inside a failure's cleanup: the adapter's forget, and ErrorHandler for one that throws.
    if (inside.some((entry) => entry.startsWith("forget "))) {
      states.add("a failure's cleanup reentered from the adapter");
    }

    if (inside.some((entry) => entry.startsWith("report "))) {
      states.add("a failure's cleanup reentered from ErrorHandler");
    }

    if (inside.length > 0 && spent.has(prefix)) {
      states.add("a spent retry's own failure reentered");
    }

    if (step.kind === "recover" && forgot) {
      spent.add(prefix);
    }

    if ((step.kind === "deny" || step.kind === "empty" || step.kind === "error") && forgot) {
      states.add(`restored values forgotten on ${step.kind}`);
    }

    if (step.kind === "recover" && forgot) {
      states.add("a retry that forgets");
    }

    if (step.kind === "recover" && value.view === null) {
      states.add("a failure with no retry");
    }

    if (step.kind === "stale" && forgot) {
      states.add("a kept view of the live chain");
    }

    if (step.kind === "stale" && !forgot) {
      states.add("a kept view that does nothing");
    }

    if (value.reported.some((label) => label.startsWith("forget"))) {
      states.add("a forget that throws");
    }
  }

  for (const [index, current] of plan.navigations.entries()) {
    const previous = plan.navigations[index - 1]?.outcome;

    if (current.outcome.kind === "skip" && previous?.kind === "redirect") {
      states.add("a continuation skipped before it starts");
    }

    if (current.outcome.kind === "skip" && previous?.kind !== "redirect") {
      states.add("a navigation skipped while no chain runs");
    }

    // The interrupt states need the steps' navigation ids: a newer navigation's start, then an
    // older one's outcome. The plan's interrupt field alone doesn't show that one fired.
    const interrupt = current.interrupt;
    const supersededAfterStart = olderAfterNewer(expected, index, "start", "supersede");
    const endedAfterStart = olderAfterNewer(expected, index, "start", "end");
    const supersededAfterSkip = olderAfterNewer(expected, index, "skip", "supersede");

    if (supersededAfterStart) {
      states.add("an attempt superseded after a newer start");
    }

    if (
      supersededAfterStart &&
      interrupt.kind === "start" &&
      interrupt.attempt === "first" &&
      interrupt.listener === "late"
    ) {
      states.add("a first attempt superseded after a newer start");
    }

    if (endedAfterStart) {
      states.add("a NavigationEnd delivered after a newer start");
    }

    if (
      (supersededAfterStart || endedAfterStart) &&
      stepsInclude(expected, index, ["redirect", "start", "deny"])
    ) {
      states.add("a refusal of the navigation that superseded a chain");
    }

    if (supersededAfterSkip) {
      states.add("a live chain while a skipped navigation, then none, is current");
    }

    if (interrupt.kind === "start" && supersededAfterSkip) {
      states.add("a navigation to the committed URL during the restored attempt's start");
    }

    if (
      interrupt.kind === "skip" &&
      interrupt.at === "start" &&
      stepsInclude(expected, index, ["redirect", "start"]) &&
      !supersededAfterSkip
    ) {
      states.add("a same-URL interrupt with no page URL committed");
    }

    if (skippedAfterOwnStart(expected, index)) {
      states.add("controlled: a started navigation skipped");
    }

    if (
      current.peek &&
      current.stale &&
      ["deny", "empty", "error"].includes(current.outcome.kind) &&
      expected.some(
        (step) =>
          step.checkpoint.startsWith(`n${index}.`) &&
          step.kind === "peek" &&
          (step.value as { view: ViewDescription }).view !== null,
      )
    ) {
      states.add("a kept view used right after its chain failed");
    }

    if (current.late) {
      states.add("an older navigation's outcome arriving late");
    }

    const restored = stepsInclude(expected, index, ["redirect", "start"]);

    if (
      restored &&
      (stepsInclude(expected, index, ["abort", "trailing"]) ||
        stepsInclude(expected, index, ["supersede", "trailing"]))
    ) {
      states.add(
        current.trailing === "older"
          ? "an older navigation's failure right after an abandoned chain ended"
          : "controlled: a newer navigation's failure right after an abandoned chain ended",
      );
    }

    if (
      (current.outcome.kind === "abort" || current.outcome.kind === "supersede") &&
      current.outcome.when === "resolved"
    ) {
      states.add("an abandoned chain");
    }

    if (previous?.kind === "redirect" && current.page !== plan.navigations[index - 1].page) {
      states.add("a chain through two pages");
    }
  }

  // An early listener's order: the newer navigation's start or skip, then the older attempt's own
  // start, read from the steps' ids.
  for (const displaced of displacedStarts(expected)) {
    if (displaced.skipped) {
      states.add("a displaced start while a skipped navigation, then none, is current");
    } else if (displaced.continuation) {
      states.add("a continuation's start arriving after a newer start");
    } else {
      states.add("a displaced start arriving after a newer start");
    }

    const forgotOnDeny = displaced.after.some(
      (later) =>
        later.kind === "deny" &&
        (later.value as { ops: string[] }).ops.some((op) => op.startsWith("forget")),
    );
    const retried = displaced.after.some(
      (later) =>
        later.kind === "recover" && (later.value as { view: ViewDescription }).view !== null,
    );

    if (!displaced.skipped && forgotOnDeny) {
      states.add("a refusal of the navigation that displaced a start");
    }

    if (displaced.continuation && retried) {
      states.add("a retry by the navigation that displaced a continuation");
    }
  }

  // A newer navigation that restores right after the attempt it displaced: its chain reads and
  // retries on its own, whatever the displaced chain read or retried.
  for (const [index, current] of plan.navigations.entries()) {
    const interrupt = current.interrupt;
    const displaced =
      olderAfterNewer(expected, index, "start", "supersede") ||
      displacedStarts(expected).some((found) => found.navigation === index && !found.skipped);
    const own = expected.filter((step) => step.checkpoint.startsWith(`n${index}.`));
    const superseded = own.findIndex((step) => step.kind === "supersede");
    const restoredAfter =
      superseded >= 0 && own.slice(superseded + 1).some((step) => step.kind === "redirect");

    if (interrupt.kind !== "start" || !displaced || !restoredAfter) {
      continue;
    }

    if (interrupt.attempt === "restored" && interrupt.page === current.page) {
      states.add("a restore into the owner whose restored attempt it displaced");
    }

    if (interrupt.attempt === "retry") {
      states.add("a restore by the navigation that displaced a retry");
    }
  }

  // A subscriber that navigates while its chain's failure is delivered: the failure is still the
  // chain's own, wherever it reaches the store.
  for (const failure of interruptedFailures(expected)) {
    const interrupt = plan.navigations[failure.navigation].interrupt;

    if (interrupt.kind !== "fail" || failure.forgot.length === 0) {
      continue;
    }

    if (failure.skipped) {
      states.add("a failure reaching the store after a skipped navigation");
    } else if (failure.newerStarts === 0) {
      states.add("a failure reaching the store before a late listener's newer start");
    } else {
      const names = {
        deny: "a refusal reaching the store after a newer start",
        empty: "empty data reaching the store after a newer start",
        error: "an error reaching the store after a newer start",
      } as const;

      states.add(names[failure.kind]);
    }

    if (
      failure.newerStarts === 2 &&
      interrupt.listener === "early" &&
      interrupt.nested === "late"
    ) {
      states.add("a failure after a newer start that a late listener displaced");
    }

    if (failure.newerStarts === 2 && interrupt.nested === "early") {
      states.add("a failure after nested starts by early listeners");
    }

    // A chain that restored several ids: its failure forgets every one of them, whichever of its
    // end or the newer navigation's start kept them.
    if (failure.forgot.length > 1) {
      states.add(
        failure.newerStarts > 0 || failure.skipped
          ? "several restored ids forgotten by a failure after a newer start"
          : "several restored ids forgotten by a failure before a late listener's newer start",
      );
    }

    // A nested request back to the committed URL: Angular skips it, and it still supersedes the
    // newer navigation, before the newer start reaches the store (early) or after (late).
    if (
      interrupt.nested === "early" &&
      stepsInclude(expected, failure.navigation, ["skip", "start", "supersede"])
    ) {
      states.add(
        "a failure around a nested request to the committed URL, skipped before the newer start",
      );
    }

    if (
      interrupt.nested === "late" &&
      stepsInclude(expected, failure.navigation, ["start", "skip", "supersede"])
    ) {
      states.add(
        "a failure around a nested request to the committed URL, skipped after the newer start",
      );
    }

    const spent = failure.before.some(
      (earlier) =>
        earlier.kind === "recover" && (earlier.value as { view: ViewDescription }).view !== null,
    );

    if (spent && failure.newerStarts > 0) {
      states.add("a spent retry's failure after a newer start");
    }

    const rewritten = failure.after.some((later) =>
      (later.value as { ops: string[] }).ops.some((op) =>
        failure.forgot.some((id) => op.startsWith(`write ${id}=`)),
      ),
    );

    if (rewritten && failure.newerStarts > 0) {
      states.add("a forgotten id written again by the newer navigation");
    }

    const retried = failure.after.some(
      (later) =>
        later.kind === "recover" && (later.value as { view: ViewDescription }).view !== null,
    );

    if (retried && failure.newerStarts > 0) {
      states.add("a retry of its own by the navigation started during a failure");
    }
  }

  // An older navigation's failure arriving after its chain restored and was superseded, on a
  // later task: no chain charges it.
  for (const [index, current] of plan.navigations.entries()) {
    const previous = plan.navigations[index - 1]?.outcome;
    const restored = stepsInclude(expected, index - 1, ["redirect", "start"]);

    if (
      current.late &&
      previous?.kind === "supersede" &&
      previous.when === "resolved" &&
      restored
    ) {
      states.add("a superseded chain's failure arriving on a later task");
    }
  }

  return [...states];
}

oracleProperty({
  id: "remembered search chain and retry",
  law: {
    statement:
      "For every sequence of navigation starts, redirects, outcomes and recoveries, a redirect chain's own GuardRejected, NoDataFromResolver or NavigationError forgets every id it restored, in restore order, and any other outcome forgets nothing; currentSearchRestore() returns a frozen view of the chain's first original URL exactly while the chain's current navigation runs, it restored something and hasn't retried; that view's forget() forgets the restored ids once while its chain is current and does nothing otherwise; and a failing forget is reported to ErrorHandler while the rest go on.",
    authority:
      'SPEC §7 "Remembered search keys" Redirect chains and Retry; docs/adr/0003-launch-recovers-restored-not-founds-through-the-router-internal-hook.md; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-17: navigation-history rule B.',
    limits:
      "Real handlers, Launch's rpcNavigationErrors and browser history stay with the real-application suites. A navigation started while a Redirect cancellation is delivered isn't generated (SPEC §15). The interrupts generate Angular 22.3's synchronous-subscriber orders, from a subscriber registered after provideSearchStorage() and from one registered before it: a newer start before an older supersede cancellation or NavigationEnd, a newer start before the older attempt's own NavigationStart, at a plain start, a continuation's or a recovery's retry, and a navigation to exactly the committed URL skipped before either; and, while the chain's own GuardRejected, NoDataFromResolver or NavigationError is delivered, a newer start or skip, with Angular's extra supersede cancellation of a refused or empty navigation and a nested start by either listener, before or after that failure. Each plan navigation and every attempt's events after its start come on a later microtask, as Angular's recognize step awaits a promise; a same-URL interrupt at the start fires only once a page's URL is committed (Angular's initial URL has no page here); a NavigationSkipped after its own start is controlled only, and so is a newer navigation's NavigationError in the same delivery as an older navigation's own cancellation or error: Angular delivers that error only after the newer navigation's recognize step yields, so it is constructed, never generated. Up to six navigations over four pages.",
  },
  owns: ["_generated/src/search-store.ts"],
  histories: {
    arbitrary: historyArbitrary,
    runs: 40,
    fixedSeeds: [1],
    states: [
      "restored values forgotten on deny",
      "restored values forgotten on empty",
      "restored values forgotten on error",
      "a retry that forgets",
      "a failure with no retry",
      "a kept view of the live chain",
      "a kept view that does nothing",
      "a forget that throws",
      "a continuation skipped before it starts",
      "a navigation skipped while no chain runs",
      "a kept view used right after its chain failed",
      "an attempt superseded after a newer start",
      "a NavigationEnd delivered after a newer start",
      "a refusal of the navigation that superseded a chain",
      "a live chain while a skipped navigation, then none, is current",
      "a navigation to the committed URL during the restored attempt's start",
      "a same-URL interrupt with no page URL committed",
      "controlled: a started navigation skipped",
      "an older navigation's outcome arriving late",
      "an abandoned chain",
      "a chain through two pages",
      "a first attempt superseded after a newer start",
      "a displaced start arriving after a newer start",
      "a continuation's start arriving after a newer start",
      "a displaced start while a skipped navigation, then none, is current",
      "a refusal of the navigation that displaced a start",
      "a retry by the navigation that displaced a continuation",
      "a restore into the owner whose restored attempt it displaced",
      "a restore by the navigation that displaced a retry",
      "a refusal reaching the store after a newer start",
      "empty data reaching the store after a newer start",
      "an error reaching the store after a newer start",
      "a failure reaching the store after a skipped navigation",
      "a failure reaching the store before a late listener's newer start",
      "a failure after a newer start that a late listener displaced",
      "a failure after nested starts by early listeners",
      "a failure around a nested request to the committed URL, skipped before the newer start",
      "a failure around a nested request to the committed URL, skipped after the newer start",
      "several restored ids forgotten by a failure after a newer start",
      "several restored ids forgotten by a failure before a late listener's newer start",
      "a spent retry's failure after a newer start",
      "a forgotten id written again by the newer navigation",
      "a retry of its own by the navigation started during a failure",
      "a superseded chain's failure arriving on a later task",
      "an older navigation's failure right after an abandoned chain ended",
      "controlled: a newer navigation's failure right after an abandoned chain ended",
      "a failure's cleanup reentered from the adapter",
      "a failure's cleanup reentered from ErrorHandler",
      "a spent retry's own failure reentered",
    ],
    constructed: [
      {
        name: "a refusal of the restored attempt",
        enters: ["restored values forgotten on deny"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { density: "compact", size: "50" },
          navigations: [navigation({ page: "items", outcome: { kind: "deny", when: "restored" } })],
        }),
      },
      {
        name: "empty resolver data after a restore",
        enters: ["restored values forgotten on empty"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { other: "next" },
          navigations: [navigation({ page: "other", outcome: { kind: "empty" } })],
        }),
      },
      {
        name: "two restores in one chain, then an error with a failing forget",
        enters: [
          "restored values forgotten on error",
          "a chain through two pages",
          "a forget that throws",
        ],
        build: (): History => ({
          provider: "one",
          from: "initial",
          memory: { density: "compact", tag: "list" },
          navigations: [
            navigation({ page: "team", outcome: { kind: "redirect", when: "resolved" } }),
            navigation({
              page: "items",
              fault: "forget density",
              outcome: { kind: "error", when: "resolved" },
            }),
          ],
        }),
      },
      {
        name: "a retry, a second failure without a view, and a kept view reused",
        enters: [
          "a retry that forgets",
          "a failure with no retry",
          "a kept view that does nothing",
        ],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { density: "compact", size: "50" },
          navigations: [
            navigation({
              page: "items",
              unrelated: true,
              fragment: true,
              outcome: { kind: "recover", then: "recover" },
            }),
            navigation({ page: "outside", stale: true }),
          ],
        }),
      },
      {
        name: "a kept view used while its chain continues",
        enters: ["a kept view of the live chain"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { size: "50" },
          navigations: [
            navigation({
              page: "items",
              peek: true,
              stale: true,
              outcome: { kind: "redirect", when: "resolved" },
            }),
            navigation({ page: "items", query: { size: "50" } }),
          ],
        }),
      },
      {
        name: "a redirect back to the current URL, skipped before it starts",
        enters: ["a continuation skipped before it starts"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { size: "50" },
          navigations: [
            navigation({ page: "items", outcome: { kind: "redirect", when: "restored" } }),
            navigation({ page: "outside", outcome: { kind: "skip" } }),
            navigation({ page: "outside" }),
          ],
        }),
      },
      {
        // The kept view's chain ended at the skip, so its forget() does nothing.
        name: "a kept view used after its continuation was skipped before it starts",
        enters: ["a continuation skipped before it starts", "a kept view that does nothing"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { size: "50" },
          navigations: [
            navigation({
              page: "items",
              peek: true,
              outcome: { kind: "redirect", when: "restored" },
            }),
            navigation({ page: "outside", stale: true, outcome: { kind: "skip" } }),
            navigation({ page: "outside" }),
          ],
        }),
      },
      {
        name: "a kept view used right after its chain was refused",
        enters: ["a kept view used right after its chain failed", "a kept view that does nothing"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { size: "50" },
          navigations: [
            navigation({
              page: "items",
              peek: true,
              stale: true,
              outcome: { kind: "deny", when: "restored" },
            }),
          ],
        }),
      },
      {
        name: "a same-URL navigation skipped while no chain runs",
        enters: ["a navigation skipped while no chain runs"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { size: "50" },
          navigations: [navigation({ page: "outside", outcome: { kind: "skip" } })],
        }),
      },
      {
        name: "a navigation started during the restored attempt's start, then refused",
        enters: [
          "an attempt superseded after a newer start",
          "a refusal of the navigation that superseded a chain",
        ],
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
                outcome: "deny",
                attempt: "restored",
                listener: "late",
              },
            }),
          ],
        }),
      },
      {
        name: "a navigation started during the restored attempt's start, then committed",
        enters: ["an attempt superseded after a newer start"],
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
                listener: "late",
              },
            }),
            navigation({ page: "outside" }),
          ],
        }),
      },
      {
        name: "a navigation started during a NavigationEnd by a subscriber ahead of the store",
        enters: [
          "a NavigationEnd delivered after a newer start",
          "a refusal of the navigation that superseded a chain",
        ],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { size: "50", other: "next" },
          navigations: [
            navigation({
              page: "items",
              interrupt: { kind: "end", page: "other", outcome: "deny" },
            }),
          ],
        }),
      },
      {
        name: "a same-URL navigation skipped during the restored attempt's start",
        enters: ["a live chain while a skipped navigation, then none, is current"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { size: "50", other: "next" },
          navigations: [
            navigation({
              page: "items",
              interrupt: { kind: "skip", at: "start", listener: "late" },
            }),
          ],
        }),
      },
      {
        // Angular 22.3: Skipped(3), then Cancel(2, SupersededByNewNavigation); only `other` read,
        // `size` kept.
        name: "a navigation to the committed page's bare URL during the restored attempt's start",
        enters: [
          "a navigation to the committed URL during the restored attempt's start",
          "a live chain while a skipped navigation, then none, is current",
        ],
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
        name: "a navigation to the committed page under another URL during the restored attempt's start",
        enters: ["an attempt superseded after a newer start"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { other: "next" },
          navigations: [
            navigation({ page: "items", fragment: true }),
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
        name: "a same-URL interrupt before any page URL is committed",
        enters: ["a same-URL interrupt with no page URL committed"],
        build: (): History => ({
          provider: "one",
          from: "initial",
          memory: { size: "50" },
          navigations: [
            navigation({
              page: "items",
              interrupt: { kind: "skip", at: "start", listener: "late" },
            }),
          ],
        }),
      },
      {
        name: "controlled: the restored attempt skipped after its start",
        enters: ["controlled: a started navigation skipped"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { size: "50" },
          navigations: [
            navigation({ page: "items", interrupt: { kind: "own skip" } }),
            navigation({ page: "outside" }),
          ],
        }),
      },
      {
        name: "a navigation a late listener starts during a plain start",
        enters: ["a first attempt superseded after a newer start"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { density: "compact", other: "next" },
          navigations: [
            navigation({
              page: "team",
              interrupt: {
                kind: "start",
                page: "other",
                outcome: "end",
                attempt: "first",
                listener: "late",
              },
            }),
          ],
        }),
      },
      {
        // Angular 22.3, a listener ahead of the store: Start(2) /else, Start(1), Cancel(1,
        // SupersededByNewNavigation), then /else restores its own key and commits.
        name: "a navigation an early listener starts during a plain start, then committed",
        enters: ["a displaced start arriving after a newer start"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { density: "compact", other: "next" },
          navigations: [
            navigation({
              page: "team",
              interrupt: {
                kind: "start",
                page: "other",
                outcome: "end",
                attempt: "first",
                listener: "early",
              },
            }),
          ],
        }),
      },
      {
        name: "a navigation an early listener starts during a plain start, then refused",
        enters: [
          "a displaced start arriving after a newer start",
          "a refusal of the navigation that displaced a start",
        ],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { density: "compact", other: "next" },
          navigations: [
            navigation({
              page: "team",
              interrupt: {
                kind: "start",
                page: "other",
                outcome: "deny",
                attempt: "first",
                listener: "early",
              },
            }),
          ],
        }),
      },
      {
        // Angular 22.3: Start(3) /else reaches the store before the restored attempt's Start(2);
        // /else's view and storage are its own, size stays stored.
        name: "a navigation an early listener starts during the restored attempt's start, then committed",
        enters: ["a continuation's start arriving after a newer start"],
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
        name: "a navigation an early listener starts during the restored attempt's start, then retried",
        enters: [
          "a continuation's start arriving after a newer start",
          "a retry by the navigation that displaced a continuation",
        ],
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
                outcome: "recover",
                attempt: "restored",
                listener: "early",
              },
            }),
          ],
        }),
      },
      {
        // The chain restored density on /team/1, then a resolver redirected to items; the
        // navigation an early listener starts during that continuation's start retries /else
        // and forgets only extra.
        name: "a navigation an early listener starts during a redirect's continuation, then retried",
        enters: [
          "a continuation's start arriving after a newer start",
          "a retry by the navigation that displaced a continuation",
        ],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { density: "compact", other: "next" },
          navigations: [
            navigation({ page: "team", outcome: { kind: "redirect", when: "resolved" } }),
            navigation({
              page: "items",
              interrupt: {
                kind: "start",
                page: "other",
                outcome: "recover",
                attempt: "first",
                listener: "early",
              },
            }),
          ],
        }),
      },
      {
        // Angular 22.3: Skipped(3), then the restored attempt's Start(2) and Cancel(2), both with
        // no navigation current; size kept.
        name: "an early listener's navigation to the committed URL during the restored attempt's start",
        enters: ["a displaced start while a skipped navigation, then none, is current"],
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
        // The newer navigation reads size again in a chain of its own, restores it and commits
        // /team/1/items?size=50; the displaced chain's read doesn't carry over.
        name: "a navigation a late listener starts into the same owner during the restored attempt's start",
        enters: ["a restore into the owner whose restored attempt it displaced"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { size: "50" },
          navigations: [
            navigation({
              page: "items",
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
        // The newer navigation reads size again in a chain of its own, restores it and commits
        // /team/1/items?size=50; the displaced chain's read doesn't carry over.
        name: "a navigation an early listener starts into the same owner during the restored attempt's start",
        enters: ["a restore into the owner whose restored attempt it displaced"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { size: "50" },
          navigations: [
            navigation({
              page: "items",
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
        // items' handler recovered and retries /team/1/items; the navigation started during the
        // retry's start restores extra in a chain of its own and is offered its own retry: the
        // displaced chain's spent retry doesn't carry over.
        name: "a navigation a late listener starts during a recovery's retry, then retried",
        enters: ["a restore by the navigation that displaced a retry"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { size: "50", other: "next" },
          navigations: [
            navigation({
              page: "items",
              outcome: { kind: "recover", then: "end" },
              interrupt: {
                kind: "start",
                page: "other",
                outcome: "recover",
                attempt: "retry",
                listener: "late",
              },
            }),
          ],
        }),
      },
      {
        // items' handler recovered and retries /team/1/items; the navigation started during the
        // retry's start restores extra in a chain of its own and is offered its own retry: the
        // displaced chain's spent retry doesn't carry over.
        name: "a navigation an early listener starts during a recovery's retry, then retried",
        enters: ["a restore by the navigation that displaced a retry"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { size: "50", other: "next" },
          navigations: [
            navigation({
              page: "items",
              outcome: { kind: "recover", then: "end" },
              interrupt: {
                kind: "start",
                page: "other",
                outcome: "recover",
                attempt: "retry",
                listener: "early",
              },
            }),
          ],
        }),
      },
      {
        // Angular 22.3, a listener ahead of the store: Cancel(3, SupersededByNewNavigation),
        // Start(4) /team/1, then Cancel(3, GuardRejected) while 4 is current; extra forgotten.
        name: "an early listener's navigation during a refusal of restored values",
        enters: ["a refusal reaching the store after a newer start"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { other: "next" },
          navigations: [
            navigation({
              page: "other",
              outcome: { kind: "deny", when: "restored" },
              interrupt: {
                kind: "fail",
                page: "team",
                outcome: "end",
                listener: "early",
                nested: "none",
                fresh: false,
              },
            }),
          ],
        }),
      },
      {
        name: "an early listener's navigation during empty resolver data",
        enters: ["empty data reaching the store after a newer start"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { other: "next" },
          navigations: [
            navigation({
              page: "other",
              outcome: { kind: "empty" },
              interrupt: {
                kind: "fail",
                page: "team",
                outcome: "end",
                listener: "early",
                nested: "none",
                fresh: false,
              },
            }),
          ],
        }),
      },
      {
        // Angular 22.3 cancels an erroring navigation only once: Start(4), then NavigationError(3).
        name: "an early listener's navigation during an error",
        enters: ["an error reaching the store after a newer start"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { other: "next" },
          navigations: [
            navigation({
              page: "other",
              outcome: { kind: "error", when: "resolved" },
              interrupt: {
                kind: "fail",
                page: "team",
                outcome: "end",
                listener: "early",
                nested: "none",
                fresh: false,
              },
            }),
          ],
        }),
      },
      {
        // Angular 22.3: Cancel(3, SupersededByNewNavigation), Skipped(4) /team/1, then
        // Cancel(3, GuardRejected) with no navigation current.
        name: "an early listener's navigation to the committed URL during a refusal",
        enters: ["a failure reaching the store after a skipped navigation"],
        build: (): History => ({
          provider: "one",
          from: "team",
          memory: { other: "next" },
          navigations: [
            navigation({
              page: "other",
              outcome: { kind: "deny", when: "restored" },
              interrupt: {
                kind: "fail",
                page: "team",
                outcome: "end",
                listener: "early",
                nested: "none",
                fresh: false,
              },
            }),
          ],
        }),
      },
      {
        name: "a late listener's navigation during a refusal",
        enters: ["a failure reaching the store before a late listener's newer start"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { other: "next" },
          navigations: [
            navigation({
              page: "other",
              outcome: { kind: "deny", when: "restored" },
              interrupt: {
                kind: "fail",
                page: "team",
                outcome: "end",
                listener: "late",
                nested: "none",
                fresh: false,
              },
            }),
          ],
        }),
      },
      {
        // The early listener's /team/1 is displaced by a late listener's second /team/1 before
        // the refusal reaches the store: the newer chain restored nothing, extra is still the
        // refused chain's.
        name: "an early listener's navigation during a refusal, displaced by a late listener",
        enters: [
          "a refusal reaching the store after a newer start",
          "a failure after a newer start that a late listener displaced",
        ],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { other: "next" },
          navigations: [
            navigation({
              page: "other",
              outcome: { kind: "deny", when: "restored" },
              interrupt: {
                kind: "fail",
                page: "team",
                outcome: "end",
                listener: "early",
                nested: "late",
                fresh: false,
              },
            }),
          ],
        }),
      },
      {
        name: "early listeners navigating twice during an error",
        enters: [
          "an error reaching the store after a newer start",
          "a failure after nested starts by early listeners",
        ],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { other: "next" },
          navigations: [
            navigation({
              page: "other",
              outcome: { kind: "error", when: "resolved" },
              interrupt: {
                kind: "fail",
                page: "team",
                outcome: "end",
                listener: "early",
                nested: "early",
                fresh: false,
              },
            }),
          ],
        }),
      },
      {
        // The handler retried /team/1/items without size; the retry fails with no view, and the
        // error that reaches the store after /else's start forgets size again, as a late
        // listener's order does.
        name: "an early listener's navigation during a spent retry's error",
        enters: [
          "an error reaching the store after a newer start",
          "a spent retry's failure after a newer start",
        ],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { size: "50" },
          navigations: [
            navigation({
              page: "items",
              outcome: { kind: "recover", then: "recover" },
              interrupt: {
                kind: "fail",
                page: "other",
                outcome: "end",
                listener: "early",
                nested: "none",
                fresh: false,
              },
            }),
          ],
        }),
      },
      {
        // /else?extra=next commits after the refusal forgot other, so its write stands.
        name: "an early listener's navigation that writes the refused id again",
        enters: [
          "a refusal reaching the store after a newer start",
          "a forgotten id written again by the newer navigation",
        ],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { other: "next" },
          navigations: [
            navigation({
              page: "other",
              outcome: { kind: "deny", when: "restored" },
              interrupt: {
                kind: "fail",
                page: "other",
                outcome: "end",
                listener: "early",
                nested: "none",
                fresh: true,
              },
            }),
          ],
        }),
      },
      {
        // /team/1/items restores size in a chain of its own and its handler retries it,
        // forgetting only size; other was forgotten by the refusal.
        name: "an early listener's navigation during a refusal, then its own retry",
        enters: [
          "a refusal reaching the store after a newer start",
          "a retry of its own by the navigation started during a failure",
        ],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { other: "next", size: "50" },
          navigations: [
            navigation({
              page: "other",
              outcome: { kind: "deny", when: "restored" },
              interrupt: {
                kind: "fail",
                page: "items",
                outcome: "recover",
                listener: "early",
                nested: "none",
                fresh: false,
              },
            }),
          ],
        }),
      },
      {
        // The superseded restored attempt's NavigationError arrives during the next navigation,
        // tasks later: size stays stored.
        name: "a superseded chain's error arriving on a later task",
        enters: ["a superseded chain's failure arriving on a later task", "an abandoned chain"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { size: "50" },
          navigations: [
            navigation({ page: "items", outcome: { kind: "supersede", when: "resolved" } }),
            navigation({ page: "outside", late: true }),
          ],
        }),
      },
      {
        // The aborted chain restored size; an older navigation's error that arrives before the
        // next microtask is still not its own, so size stays stored.
        name: "an older navigation's error right after an aborted restore",
        enters: [
          "an older navigation's failure right after an abandoned chain ended",
          "an abandoned chain",
        ],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { size: "50" },
          navigations: [
            navigation({
              page: "items",
              trailing: "older",
              outcome: { kind: "abort", when: "resolved" },
            }),
          ],
        }),
      },
      {
        // Controlled only: the same with a newer navigation's error, which Angular can't deliver
        // before its recognize step yields. It isn't the aborted chain's own either.
        name: "controlled: a newer navigation's error right after an aborted restore",
        enters: [
          "controlled: a newer navigation's failure right after an abandoned chain ended",
          "an abandoned chain",
        ],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { size: "50" },
          navigations: [
            navigation({
              page: "items",
              trailing: "newer",
              outcome: { kind: "abort", when: "resolved" },
            }),
          ],
        }),
      },
      {
        // /other is committed with extra stored; the refusal's listener asks for /other?extra=next and a nested listener for /other, which Angular skips. Nothing runs: extra stays stored, size is forgotten.
        name: "an early listener's fresh navigation during a refusal, with an early nested request to the committed URL",
        enters: [
          "a failure around a nested request to the committed URL, skipped before the newer start",
          "a failure reaching the store after a skipped navigation",
        ],
        build: (): History => ({
          provider: "one",
          from: "other",
          memory: { other: "next", size: "50" },
          navigations: [
            navigation({
              page: "items",
              outcome: { kind: "deny", when: "restored" },
              interrupt: {
                kind: "fail",
                page: "other",
                outcome: "end",
                listener: "early",
                nested: "early",
                fresh: true,
              },
            }),
          ],
        }),
      },
      {
        // The same, the nested listener registered after the store: the newer start reaches it before the skip.
        name: "an early listener's fresh navigation during empty data, with a late nested request to the committed URL",
        enters: [
          "a failure around a nested request to the committed URL, skipped after the newer start",
          "a failure reaching the store after a skipped navigation",
        ],
        build: (): History => ({
          provider: "one",
          from: "other",
          memory: { other: "next", size: "50" },
          navigations: [
            navigation({
              page: "items",
              outcome: { kind: "empty" },
              interrupt: {
                kind: "fail",
                page: "other",
                outcome: "end",
                listener: "early",
                nested: "late",
                fresh: true,
              },
            }),
          ],
        }),
      },
      {
        // The failure reaches the store first, then the skip and the newer start.
        name: "a late listener's fresh navigation during an error, with an early nested request to the committed URL",
        enters: [
          "a failure around a nested request to the committed URL, skipped before the newer start",
          "a failure reaching the store before a late listener's newer start",
        ],
        build: (): History => ({
          provider: "one",
          from: "other",
          memory: { other: "next", size: "50" },
          navigations: [
            navigation({
              page: "items",
              outcome: { kind: "error", when: "resolved" },
              interrupt: {
                kind: "fail",
                page: "other",
                outcome: "end",
                listener: "late",
                nested: "early",
                fresh: true,
              },
            }),
          ],
        }),
      },
      {
        // The failure reaches the store first, then the newer start and the skip.
        name: "a late listener's fresh navigation during a refusal, with a late nested request to the committed URL",
        enters: [
          "a failure around a nested request to the committed URL, skipped after the newer start",
          "a failure reaching the store before a late listener's newer start",
        ],
        build: (): History => ({
          provider: "one",
          from: "other",
          memory: { other: "next", size: "50" },
          navigations: [
            navigation({
              page: "items",
              outcome: { kind: "deny", when: "restored" },
              interrupt: {
                kind: "fail",
                page: "other",
                outcome: "end",
                listener: "late",
                nested: "late",
                fresh: true,
              },
            }),
          ],
        }),
      },
      {
        // The skip's neighbour: /other#end is committed, so the nested request for /other differs
        // only by its fragment, starts, and commits the bare URL, which forgets extra.
        name: "an early listener's fresh navigation during a refusal, with a nested request beside the committed URL",
        enters: ["a failure after nested starts by early listeners"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { size: "50" },
          navigations: [
            navigation({
              page: "other",
              fragment: true,
              outcome: { kind: "end", variant: "once" },
            }),
            navigation({
              page: "items",
              outcome: { kind: "deny", when: "restored" },
              interrupt: {
                kind: "fail",
                page: "other",
                outcome: "end",
                listener: "early",
                nested: "early",
                fresh: true,
              },
            }),
          ],
        }),
      },
      {
        // /team/1/items restores density and size at once and errors; the newer start reaches the store first and keeps both ids for the error.
        name: "an early listener's navigation during an error of two restored values",
        enters: [
          "several restored ids forgotten by a failure after a newer start",
          "an error reaching the store after a newer start",
        ],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { density: "compact", size: "50" },
          navigations: [
            navigation({
              page: "items",
              outcome: { kind: "error", when: "resolved" },
              interrupt: {
                kind: "fail",
                page: "other",
                outcome: "end",
                listener: "early",
                nested: "none",
                fresh: false,
              },
            }),
          ],
        }),
      },
      {
        // The same refused: the chain's supersede cancellation keeps both ids for the refusal.
        name: "an early listener's navigation during a refusal of two restored values",
        enters: [
          "several restored ids forgotten by a failure after a newer start",
          "a refusal reaching the store after a newer start",
        ],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { density: "compact", size: "50" },
          navigations: [
            navigation({
              page: "items",
              outcome: { kind: "deny", when: "restored" },
              interrupt: {
                kind: "fail",
                page: "other",
                outcome: "end",
                listener: "early",
                nested: "none",
                fresh: false,
              },
            }),
          ],
        }),
      },
      {
        // The error reaches the store before the newer start: the chain's own end keeps both ids.
        name: "a late listener's navigation during an error of two restored values",
        enters: [
          "several restored ids forgotten by a failure before a late listener's newer start",
          "a failure reaching the store before a late listener's newer start",
        ],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { density: "compact", size: "50" },
          navigations: [
            navigation({
              page: "items",
              outcome: { kind: "error", when: "resolved" },
              interrupt: {
                kind: "fail",
                page: "other",
                outcome: "end",
                listener: "late",
                nested: "none",
                fresh: false,
              },
            }),
          ],
        }),
      },
      {
        // /team/1/items restores density and size and errors, and forgetting size throws. The
        // navigation error handler reads the retry just before; inside the cleanup, the adapter's
        // forget and ErrorHandler read none, so nothing is forgotten twice.
        name: "a failing forget inside an error of two restored values, reentered",
        enters: [
          "a failure's cleanup reentered from the adapter",
          "a failure's cleanup reentered from ErrorHandler",
          "restored values forgotten on error",
          "a forget that throws",
        ],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { density: "compact", size: "50" },
          navigations: [
            navigation({
              page: "items",
              peek: true,
              reenter: true,
              fault: "forget size",
              outcome: { kind: "error", when: "resolved" },
            }),
          ],
        }),
      },
      {
        // The retry forgets both ids, then fails again without a view: that failure still forgets
        // both on its own, and its cleanup reads no retry.
        name: "a spent retry's second failure, reentered",
        enters: [
          "a spent retry's own failure reentered",
          "a retry that forgets",
          "a failure with no retry",
        ],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { density: "compact", size: "50" },
          navigations: [
            navigation({
              page: "items",
              reenter: true,
              outcome: { kind: "recover", then: "recover" },
            }),
          ],
        }),
      },
      {
        name: "an abort after a restore while an older failure arrives late",
        enters: ["an older navigation's outcome arriving late", "an abandoned chain"],
        build: (): History => ({
          provider: "one",
          from: "outside",
          memory: { other: "next" },
          navigations: [
            navigation({ page: "outside" }),
            navigation({ page: "other", late: true, outcome: { kind: "abort", when: "resolved" } }),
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
      name: "a refusal that keeps the restored values once an early listener navigated",
      law,
      history: {
        constructed: "an early listener's navigation during a refusal of restored values",
      },
      corrupt: (trace) => withStep(trace, "deny", (value) => ({ ...value, ops: [] })),
    },
    {
      name: "a superseded chain charged for a failure arriving on a later task",
      law,
      history: { constructed: "a superseded chain's error arriving on a later task" },
      corrupt: (trace) => withStep(trace, "late", (value) => ({ ...value, ops: ["forget size"] })),
    },
    {
      name: "an abort charged as a failure",
      law,
      history: { constructed: "an abort after a restore while an older failure arrives late" },
      corrupt: (trace) =>
        withStep(trace, "abort", (value) => ({ ...value, ops: ["forget other"] })),
    },
    {
      name: "a refusal that keeps the restored values",
      law,
      history: { constructed: "a refusal of the restored attempt" },
      corrupt: (trace) => withStep(trace, "deny", (value) => ({ ...value, ops: [] })),
    },
    {
      name: "the original URL moved by the second restore",
      law,
      history: { constructed: "two restores in one chain, then an error with a failing forget" },
      corrupt: (trace) =>
        withStep(
          trace,
          "start",
          (value) => ({ ...value, view: { originalUrl: "/team/1/items", frozen: true } }),
          4,
        ),
    },
    {
      name: "a failed chain's retry offered inside its own cleanup",
      law,
      history: {
        constructed: "a failing forget inside an error of two restored values, reentered",
      },
      corrupt: (trace) =>
        withStep(trace, "error", (value) => ({
          ...value,
          inside: [
            "forget density: /team/1/items",
            "forget size: none",
            "report forget size: none",
          ],
        })),
    },
    {
      name: "a second retry offered",
      law,
      history: { constructed: "a retry, a second failure without a view, and a kept view reused" },
      corrupt: (trace) =>
        withStep(
          trace,
          "recover",
          (value) => ({
            ...value,
            view: { originalUrl: "/team/1/items?q=x&q=y#end", frozen: true },
          }),
          2,
        ),
    },
    {
      name: "a kept view that forgets after its chain ended",
      law,
      history: { constructed: "a retry, a second failure without a view, and a kept view reused" },
      corrupt: (trace) =>
        withStep(trace, "stale", (value) => ({ ...value, ops: ["forget density"] })),
    },
    {
      name: "the displaced continuation's retry offered to the navigation that displaced it",
      law,
      history: {
        constructed:
          "a navigation an early listener starts during the restored attempt's start, then committed",
      },
      corrupt: (trace) =>
        withStep(
          trace,
          "start",
          (value) => ({ ...value, view: { originalUrl: "/team/1/items", frozen: true } }),
          2,
        ),
    },
  ],
});
