/**
 * Task 10 commits, then task 11 waits in a resolver. Both sets of readers see
 * task 10. Only the readers at NavigationEnd share its URL serialization.
 * The Angular lifecycle suite exercises this order in a browser. Here one
 * primary page stays committed throughout. Idle reads, incomplete snapshots
 * and navigations without a final URL are outside these two phases.
 */
import "@angular/compiler";
import type { Navigation, Router } from "@angular/router";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import fc from "fast-check";
import { committedChain } from "../_generated/src/committed.js";
import { controlledRouter, installState } from "./hydration-oracle-driver.js";

const law = "committed URL serialization";
// At least two readers in each phase distinguish sharing from a fresh read
// and catch sharing that starts only on the second pending read.
const readers = fc.integer({ min: 2, max: 6 });
const history = fc.record({
  task: fc.integer({ min: 1, max: 99 }),
  delivery: readers,
  pending: readers,
});
type History = { task: number; delivery: number; pending: number };
const witness = "two readers in each phase";

oracleProperty({
  id: law,
  law: {
    statement:
      "For every successful navigation, readers of the committed chain share one serialization of its final URL during delivery. While a later resolver waits, each fresh reader serializes the previous success's final URL once and still sees the committed chain.",
    authority:
      "Decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-31 and tests/lifecycle.mjs, activeSerializeProof and freshWhileResolving.",
    limits:
      "One primary task page, two to six readers per phase. The controlled router keeps the committed snapshots and URL tree unchanged until the pending resolver finishes.",
  },
  owns: ["_generated/src/committed.ts#committedChain", "_generated/src/committed.ts#successUrl"],
  histories: {
    arbitrary: history,
    runs: 30,
    fixedSeeds: [1],
    states: ["shared delivery", "pending resolver"],
    constructed: [
      {
        name: witness,
        enters: ["shared delivery", "pending resolver"],
        build: (h: History) => ({ ...h, delivery: 2, pending: 2 }),
      },
    ],
  },
  reached: (h: History) => {
    const states = [];
    if (h.delivery > 1) {
      states.push("shared delivery");
    }
    if (h.pending > 0) {
      states.push("pending resolver");
    }
    return states;
  },
  // The first reader serializes the URL. The others reuse that result.
  // Once delivery ends, each pending read needs its own serialization.
  // Predict each reader's calls from its position alone.
  model: (h: History) => [
    ["success"],
    ...Array.from({ length: h.delivery - 1 }, () => []),
    ...Array.from({ length: h.pending }, () => ["success"]),
  ],
  driver(h: History, observe) {
    const router = controlledRouter();
    const url = `/tasks/${h.task}`;
    const records = installState(router, url, [
      { config: { path: "tasks/:id" }, segments: 2, data: {}, title: undefined },
    ]);
    const success = { id: 1, finalUrl: router.parseUrl(url) };
    router.lastSuccessfulNavigation.set(success);
    router.currentNavigation.set(success);
    const serialize = router.serializeUrl;
    const calls: string[] = [];
    router.serializeUrl = (tree) => {
      calls.push(tree === success.finalUrl ? "success" : "other");
      return serialize(tree);
    };

    // Change only the current navigation. A waiting resolver leaves the
    // previous success and its records in place for committedChain to read.
    for (let i = 0; i < h.delivery + h.pending; i++) {
      if (i === h.delivery) {
        router.currentNavigation.set({ id: 2, finalUrl: router.parseUrl(`/tasks/${h.task + 1}`) });
      }
      const chain = committedChain(router as unknown as Router, success as Navigation);
      const committed =
        chain?.length === records.length &&
        chain.every((route, index) => Object.is(route, records[index]));
      // Drain the calls at each read so a call made by the wrong reader
      // cannot hide behind a correct total for the phase.
      observe(`reader ${i}`, { committed, calls: calls.splice(0) });
    }
  },
  // Each reader must get the same root and page in order, and any call
  // it makes must serialize the successful navigation's exact tree.
  check: (_h, trace, expected) => {
    for (const [i, calls] of expected.entries()) {
      const at = `reader ${i}`;
      const mismatch = differs(at, law, trace[i]?.value, { committed: true, calls });
      if (mismatch) {
        return mismatch;
      }
    }
    return pass;
  },
  calibrations: [
    {
      name: "second delivery reader serializes again",
      law,
      history: { constructed: witness },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "reader 1"
            ? { ...o, value: { committed: true, calls: ["success"] } }
            : o,
        ),
    },
    {
      name: "first pending reader reuses delivery",
      law,
      history: { constructed: witness },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "reader 2" ? { ...o, value: { committed: true, calls: [] } } : o,
        ),
    },
  ],
});
