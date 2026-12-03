import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// SR2 in Node: the Splitter's package-private layout and reach math, through its framework-free
// source, which no entry point exports. Sizes are a Handle's primary panel's; the peer takes the
// rest of the pair's total.
const math = await import(pathToFileURL(resolve("splitter/src/splitter-math.ts")).href);

const panel = (bounds = {}) => ({
  min: 0,
  max: 100,
  collapsible: false,
  collapsedSize: 0,
  ...bounds,
});

// Layout records: own finite entries only, own-key overlay.
const parsed = JSON.parse('{"__proto__": 30, "gone": 12, "bad": "x"}');
const hidden = Object.defineProperty({}, "inspector", { value: 35, enumerable: false });

assert.equal(math.layoutEntry(parsed, "__proto__"), 30, "an own __proto__ entry is an entry");
assert.equal(math.layoutEntry({}, "toString"), undefined, "an inherited property isn't");
assert.equal(math.layoutEntry(parsed, "bad"), undefined, "a non-number entry counts as absent");
assert.equal(math.layoutEntry({ a: Number.NaN }, "a"), undefined, "a NaN entry counts as absent");
assert.equal(math.layoutEntry(hidden, "inspector"), 35, "a non-enumerable own entry is read");

const overlaid = math.overlayLayout(parsed, [
  ["a", 25],
  ["c", Number.NaN],
]);

assert.deepEqual(
  Object.getOwnPropertyNames(overlaid),
  ["__proto__", "gone", "bad", "a", "c"],
  "the record's own entries stay, as they are, and every mounted size is set over them",
);
assert.equal(Object.getPrototypeOf(overlaid), Object.prototype, "an ordinary record");
assert.equal(overlaid.bad, "x", "an external entry isn't normalized");
assert.ok(Number.isNaN(overlaid.c), "a mounted non-finite size is kept as it is");
assert.equal(
  math.overlayLayout(hidden, [["a", 50]]).inspector,
  35,
  "a non-enumerable own entry the panel reads survives an overlay",
);

const sizes = (primary, peer) => ({ primary, peer });
const unreachable = (total) => ({ total, expanded: null, points: [] });
// A reach without the bounds it was solved for.
const solved = ({ total, expanded, points }) => ({ total, expanded, points });

// An infeasible collapse: the peer can't take the primary's space (copilot-1 #3).
const blocked = math.splitterReach(panel({ min: 20, collapsible: true }), panel({ max: 80 }), 100);

assert.deepEqual(blocked.points, [], "no collapse point while the peer can't reach 100");
assert.deepEqual(math.reachFirst(blocked), sizes(20, 80), "Home reaches the expanded minimum");
assert.deepEqual(
  math.stepTarget(blocked, 30, 5, -1),
  sizes(25, 75),
  "a decrease above the minimum",
);
assert.equal(math.stepTarget(blocked, 20, 5, -1), null, "at the minimum a decrease writes nothing");
assert.deepEqual(math.dragTarget(blocked, -10), sizes(20, 80), "a drag below stops at the minimum");

// A reachable collapse: halfway between the collapse point and the minimum.
const collapsible = math.splitterReach(panel({ min: 20, collapsible: true }), panel(), 100);

assert.deepEqual(collapsible.points, [sizes(0, 100)], "collapse point at 0");
assert.deepEqual(math.reachFirst(collapsible), sizes(0, 100), "Home reaches the collapse point");
assert.deepEqual(
  math.stepTarget(collapsible, 20, 5, -1),
  sizes(0, 100),
  "a decrease from 20 collapses",
);
assert.deepEqual(
  math.stepTarget(collapsible, 0, 5, 1),
  sizes(20, 80),
  "an increase from 0 expands to 20",
);
assert.deepEqual(
  math.dragTarget(collapsible, 10),
  sizes(20, 80),
  "a halfway tie takes the expanded side",
);
assert.deepEqual(math.dragTarget(collapsible, 9.9), sizes(0, 100), "below halfway collapses");
assert.deepEqual(math.dragTarget(collapsible, 10.1), sizes(20, 80), "above halfway expands to 20");

// Adjacent pair only: three panels [25, 45, 30], minima [10, 40, 20] (copilot-1 #9).
const first = math.splitterReach(panel({ min: 10 }), panel({ min: 40 }), 70);

assert.deepEqual(math.stepTarget(first, 25, 10, 1), sizes(30, 40), "+10 stops at the middle's 40");

// [30, 20, 50] with the middle panel at its minimum of 20 (research-1): no cascading.
const stopped = math.splitterReach(panel(), panel({ min: 20 }), 50);

assert.equal(math.stepTarget(stopped, 30, 10, 1), null, "the first panel can't grow");

// Both panels collapsible: both collapse points, the peer's at the total.
const both = math.splitterReach(
  panel({ min: 15, collapsible: true }),
  panel({ min: 30, collapsible: true }),
  100,
);

assert.deepEqual(both.expanded, {
  low: 15,
  lowOpen: false,
  high: 70,
  highOpen: false,
});
assert.deepEqual(both.points, [sizes(0, 100), sizes(100, 0)], "both collapse points");
assert.deepEqual(math.reachLast(both), sizes(100, 0), "End reaches the peer's collapse point");
assert.deepEqual(math.stepTarget(both, 70, 5, 1), sizes(100, 0), "past 70 the peer collapses");

// min ≤ collapsedSize: expanded sizes start above the collapsed size, which is open.
const low = math.splitterReach(panel({ collapsible: true, collapsedSize: 10 }), panel(), 100);

assert.deepEqual(low.expanded, {
  low: 10,
  lowOpen: true,
  high: 100,
  highOpen: false,
});
assert.deepEqual(math.dragTarget(low, 5), sizes(10, 90), "below the open end the collapse point");
assert.deepEqual(math.dragTarget(low, 10.5), sizes(10.5, 89.5), "just above it is expanded");
assert.deepEqual(math.stepTarget(low, 10, 5, 1), sizes(15, 85), "an increase from collapsed");

// A fractional open end and its collapse point agree (copilot-8 #1): 16.01/14 with collapsed size
// 16 and the peer's max 14.01; 30.01 − 14.01 is 16, and 30.01 − 16, 14.010000000000002, is within
// the tolerance of the max, so the peer is written its max exactly.
const fractional = math.splitterReach(
  panel({ collapsible: true, collapsedSize: 16 }),
  panel({ max: 14.01 }),
  30.01,
);

assert.equal(fractional.expanded?.lowOpen, true, "the open low end is the collapsed size");
assert.deepEqual(math.reachFirst(fractional), sizes(16, 14.01), "Home reaches the collapse");
assert.deepEqual(math.stepTarget(fractional, 16.01, 1, -1), sizes(16, 14.01), "a step collapses");
assert.deepEqual(math.dragTarget(fractional, 10), sizes(16, 14.01), "a drag collapses");

// The same collapse with either panel as primary (copilot-17): A at min 17, collapsed at 16, and B
// at max 14.01, total 30.01. 30.01 − 16 is 14.010000000000002, within the tolerance of B's max;
// both Handles reach the same written sizes, B at its max exactly.
const residueA = panel({ min: 17, collapsible: true, collapsedSize: 16 });
const residueB = panel({ max: 14.01 });
const aPrimary = math.splitterReach(residueA, residueB, 30.01);
const bPrimary = math.splitterReach(residueB, residueA, 30.01);

assert.deepEqual(math.reachFirst(aPrimary), sizes(16, 14.01), "Home collapses A");
assert.deepEqual(math.reachLast(bPrimary), sizes(14.01, 16), "End collapses A as the peer");
assert.deepEqual(
  math.stepTarget(bPrimary, 13, 5, 1),
  sizes(14.01, 16),
  "a step past A's min collapses it",
);

// A collapse writes the collapsed panel's exact size (copilot-8 #2): 100 − 0.2 isn't 0.2 back.
const exact = math.splitterReach(panel(), panel({ collapsible: true, collapsedSize: 0.2 }), 100);

assert.equal(math.reachLast(exact)?.peer, 0.2, "End gives the peer exactly 0.2");
assert.equal(math.stepTarget(exact, 99, 5, 1)?.peer, 0.2, "a step to the peer's collapse too");

// The same written sizes with either panel as primary (review-1 F2): 0.2 collapsed beside 99.8 at
// its max. 100 − 99.8 projects the peer's max onto 0.20000000000000284, above the collapse point,
// but the peer's written size, 100 − 0.2, is exactly 99.8.
const sidebarFirst = math.splitterReach(
  panel({ min: 15, collapsible: true, collapsedSize: 0.2 }),
  panel({ max: 99.8 }),
  100,
);
const sidebarAfter = math.splitterReach(
  panel({ max: 99.8 }),
  panel({ min: 15, collapsible: true, collapsedSize: 0.2 }),
  100,
);

assert.deepEqual(sidebarFirst.points, [sizes(0.2, 99.8)], "the primary's collapse point");
assert.deepEqual(math.reachFirst(sidebarFirst), sizes(0.2, 99.8), "Home collapses the primary");
assert.deepEqual(
  math.collapseTarget(sidebarFirst, panel({ min: 15, collapsible: true, collapsedSize: 0.2 })),
  sizes(0.2, 99.8),
  "Enter collapses the primary",
);
assert.deepEqual(sidebarAfter.points, [sizes(99.8, 0.2)], "the peer's collapse point");
assert.deepEqual(math.reachLast(sidebarAfter), sizes(99.8, 0.2), "End collapses the peer");

// Both collapsed fill the pair (copilot-9 #1): with minima 0, 0.30000000000000004 − 0.2 is
// 0.10000000000000003, which would otherwise open a sliver of "expanded" sizes.
for (const min of [0, 1]) {
  const pair = math.splitterReach(
    panel({ min, collapsible: true, collapsedSize: 0.1 }),
    panel({ min, collapsible: true, collapsedSize: 0.2 }),
    0.1 + 0.2,
  );

  assert.deepEqual(
    solved(pair),
    { total: 0.1 + 0.2, expanded: null, points: [sizes(0.1, 0.2)] },
    `both collapsed at their exact sizes, minima ${min}`,
  );
  assert.deepEqual(math.reachFirst(pair), sizes(0.1, 0.2), "Home keeps both collapsed");
  assert.deepEqual(math.reachLast(pair), sizes(0.1, 0.2), "End keeps both collapsed");
  assert.equal(math.stepTarget(pair, 0.1, 5, 1), null, "no size lies above");
  assert.equal(math.stepTarget(pair, 0.1, 5, -1), null, "no size lies below");
}

// Collapsed sizes that fill the pair within the tolerance are both collapsed (copilot-18 #2):
// 0.2 + 0.7 is 0.8999999999999999, so neither single collapse point is reachable, and both
// Handles reach only the two collapsed sizes.
const roundA = panel({ min: 0.3, collapsible: true, collapsedSize: 0.2 });
const roundB = panel({ min: 0.7, collapsible: true, collapsedSize: 0.7 });

assert.notEqual(0.2 + 0.7, 0.9, "the collapsed sizes miss the total by a residue");
assert.deepEqual(
  solved(math.splitterReach(roundA, roundB, 0.9)),
  { total: 0.9, expanded: null, points: [sizes(0.2, 0.7)] },
  "A primary reaches both collapsed",
);
assert.deepEqual(
  solved(math.splitterReach(roundB, roundA, 0.9)),
  { total: 0.9, expanded: null, points: [sizes(0.7, 0.2)] },
  "B primary reaches both collapsed",
);

// Interval ends that cross by a residue are one size (review-2 F1). The high end 100 − 84.9 is
// 15.099999999999994, within the tolerance of the sidebar's min 15.1, which writes the content
// exactly 84.9: Enter collapses the sidebar and Enter, End and a drag reopen it.
const fineSide = panel({ min: 15.1, max: 40, collapsible: true });
const fineContent = panel({ min: 84.9 });
const fine = math.splitterReach(fineSide, fineContent, 100);

assert.deepEqual(
  [math.reachFirst(fine), math.reachLast(fine)],
  [sizes(0, 100), sizes(15.1, 84.9)],
  "15.1 is reachable as the sidebar's only expanded size",
);
assert.deepEqual(math.collapseTarget(fine, fineSide), sizes(0, 100), "Enter collapses it");
assert.deepEqual(
  math.restoreTarget(fine, fineSide, [Number.NaN, 15.1, 15.1]),
  sizes(15.1, 84.9),
  "Enter reopens it at 15.1",
);
assert.deepEqual(math.reachLast(fine), sizes(15.1, 84.9), "End reopens it");
assert.deepEqual(math.dragTarget(fine, 30), sizes(15.1, 84.9), "a drag reopens it");

// A write gives a panel its own bound when the size it would write is within the tolerance of it
// (copilot-20 #2): with the content as primary, 100 − 84.9 would write the sidebar
// 15.099999999999994, below its min 15.1.
const fineReversed = math.splitterReach(fineContent, fineSide, 100);

assert.deepEqual(math.reachFirst(fineReversed), sizes(84.9, 15.1), "Home writes the sidebar 15.1");
assert.deepEqual(math.reachLast(fineReversed), sizes(100, 0), "End collapses the sidebar");
assert.deepEqual(math.dragTarget(fineReversed, 90), sizes(84.9, 15.1), "a drag writes it too");
assert.deepEqual(
  math.stepTarget(fineReversed, 100, 5, -1),
  sizes(84.9, 15.1),
  "a step from the sidebar's collapse point writes it too",
);

// The other end: the low end 1.1 − 1 is 0.10000000000000009, above the primary's max 0.1 by a
// residue, so Home writes the primary its max and the peer exactly 1.
const tenth = math.splitterReach(panel({ max: 0.1 }), panel({ max: 1 }), 1.1);

assert.deepEqual(math.reachFirst(tenth), sizes(0.1, 1), "Home writes 0.1 and 1");
assert.deepEqual(math.reachLast(tenth), sizes(0.1, 1), "End writes the same one size");
assert.deepEqual(
  math.reachFirst(math.splitterReach(panel({ max: 1 }), panel({ max: 0.1 }), 1.1)),
  sizes(1, 0.1),
  "with the other primary, 1.1 − 1 would write 0.10000000000000009 above the max 0.1",
);

// Bounds within the tolerance of each other are one size (copilot-21 #1): the peer's max 0.01
// is within it of its collapsed size 0.009999999999999998, so the peer has no expanded size and
// Home collapses it.
const narrowPeer = panel({
  min: 0.009999999999999998,
  max: 0.01,
  collapsible: true,
  collapsedSize: 0.009999999999999998,
});

assert.deepEqual(
  math.reachFirst(math.splitterReach(panel(), narrowPeer, 0.05)),
  sizes(0.05 - 0.009999999999999998, 0.009999999999999998),
  "Home collapses the peer whose expanded range is narrower than the tolerance",
);

// Both primary orders write the same in-bounds pair (copilot-21 #2): A's min 0.08, B's min 0.13,
// total 0.21. With A primary End writes 0.08/0.13; with B primary 0.21 − 0.13 would write A
// 0.07999999999999999, so Home writes A its min 0.08.
const resumA = panel({ min: 0.08, collapsible: true });
const resumB = panel({ min: 0.13 });

assert.deepEqual(
  math.reachLast(math.splitterReach(resumA, resumB, 0.21)),
  sizes(0.08, 0.13),
  "End with A primary writes 0.08/0.13",
);
assert.deepEqual(
  math.reachFirst(math.splitterReach(resumB, resumA, 0.21)),
  sizes(0.13, 0.08),
  "Home with B primary writes the same pair",
);

// Authored bounds that fill the total exactly are reached exactly, though neither subtraction
// gives the other back (review-3 F1): 100 − 91.79 is 8.209999999999994 and 100 − 8.21 is
// 91.78999999999999. The sidebar collapses and reopens at 8.21/91.79 with either panel as primary.
const decimalSide = panel({ min: 8.21, collapsible: true });
const decimalContent = panel({ min: 91.79 });
const decimal = math.splitterReach(decimalSide, decimalContent, 100);
const decimalReversed = math.splitterReach(decimalContent, decimalSide, 100);

assert.deepEqual(math.collapseTarget(decimal, decimalSide), sizes(0, 100), "Enter collapses it");
assert.deepEqual(
  math.restoreTarget(decimal, decimalSide, [Number.NaN, 8.21, 8.21]),
  sizes(8.21, 91.79),
  "Enter reopens it at 8.21",
);
assert.deepEqual(math.reachLast(decimal), sizes(8.21, 91.79), "End reopens it");
assert.deepEqual(math.dragTarget(decimal, 20), sizes(8.21, 91.79), "a drag reopens it");
assert.deepEqual(
  math.reachFirst(decimalReversed),
  sizes(91.79, 8.21),
  "Home with the content primary reopens it",
);

// The same at two maxima: 100 − 91.96 is 8.040000000000006, above the max 8.04.
for (const [primary, peer] of [
  [8.04, 91.96],
  [91.96, 8.04],
]) {
  const maxima = math.splitterReach(panel({ max: primary }), panel({ max: peer }), 100);

  assert.deepEqual(math.reachFirst(maxima), sizes(primary, peer), `Home writes ${primary}/${peer}`);
  assert.deepEqual(math.reachLast(maxima), sizes(primary, peer), `End writes ${primary}/${peer}`);
}

// A size within the tolerance of a collapse is that collapse, with either panel as primary
// (review-3 F3): 0.9 − 0.2 is exactly B's collapsed size 0.7, and 0.9 − 0.7 is
// 0.20000000000000007, A's min by a residue. Enter restores A to 0.2 at B's collapse point.
const collapseA = panel({ min: 0.2, collapsible: true });
const collapseB = panel({ min: 0.7, max: 1, collapsible: true, collapsedSize: 0.7 });
const collapseReach = math.splitterReach(collapseA, collapseB, 0.9);

assert.equal(collapseReach.expanded, null, "no size has both expanded");
assert.deepEqual(
  math.restoreTarget(collapseReach, collapseA, [0.2]),
  sizes(0.2, 0.7),
  "Enter restores A at B's collapse point",
);
assert.deepEqual(
  math.reachFirst(math.splitterReach(collapseB, collapseA, 0.9)),
  sizes(0.7, 0.2),
  "Home with B primary writes the same pair",
);

// Bounds within the tolerance are one bound (review-3 F4): a min of 0.1 + 0.2,
// 0.30000000000000004, above a max of 0.3, leaves the one size, with either panel as primary.
const single = panel({ min: 0.1 + 0.2, max: 0.3 });

assert.deepEqual(
  math.reachFirst(math.splitterReach(panel(), single, 100)),
  sizes(99.7, 0.1 + 0.2),
  "Home with the other panel primary",
);
assert.deepEqual(
  math.reachFirst(math.splitterReach(single, panel(), 100)),
  sizes(0.1 + 0.2, 99.7),
  "Home with the one-size panel primary",
);

// The collapsed state uses the tolerance too: a size within it above a collapsed size of 0
// renders collapsed, and Enter skips it as a candidate.
const restoring = panel({ min: 15, collapsible: true });

assert.equal(math.rendersCollapsed(restoring, 1e-12), true, "1e-12 renders collapsed at 0");
assert.deepEqual(
  math.restoreTarget(math.splitterReach(restoring, panel(), 100), restoring, [1e-12, 25]),
  sizes(25, 75),
  "Enter skips a candidate within the tolerance of the collapsed size",
);

// A drag within the tolerance of the peer's collapse lands on its collapse point, written as it
// is, never on an expanded size that would write the peer collapsed.
assert.deepEqual(
  math.dragTarget(
    math.splitterReach(panel(), panel({ min: 0.2, collapsible: true, collapsedSize: 0.2 }), 100),
    99.8 - 5e-10,
  ),
  sizes(99.8, 0.2),
  "the peer's collapse point",
);

// A collapse point judges the snapped size against the same tolerant bounds (copilot-24 #1): A's
// min 0.1 + 0.2 above its max 0.3 is one size, and B collapses beside it at the total
// 0.2 + 0.1, 0.30000000000000004, with either panel as primary.
const oneSize = panel({ min: 0.1 + 0.2, max: 0.3 });
const collapsing = panel({ min: 0.05, collapsible: true });

assert.deepEqual(
  math.reachFirst(math.splitterReach(collapsing, oneSize, 0.2 + 0.1)),
  sizes(0, 0.1 + 0.2),
  "Home with B primary collapses it",
);
assert.deepEqual(
  math.reachLast(math.splitterReach(oneSize, collapsing, 0.2 + 0.1)),
  sizes(0.1 + 0.2, 0),
  "End with A primary collapses B",
);

// An expanded write never snaps onto a size that renders collapsed (copilot-24 #3): a min of
// 0.75e-9 is within the tolerance of the collapsed size 0, so it renders collapsed and isn't a
// snap target; a step to 1.5e-9, beyond the tolerance of 0, is written as it is.
const nearZero = panel({ min: 0.75e-9, collapsible: true });
const nearZeroReach = math.splitterReach(nearZero, panel(), 100);

assert.deepEqual(
  math.stepTarget(nearZeroReach, 0, 1.5e-9, 1),
  sizes(1.5e-9, 100 - 1.5e-9),
  "a 1.5e-9 step expands it, unsnapped",
);
assert.deepEqual(math.stepTarget(nearZeroReach, 0, 5, 1), sizes(5, 95), "a 5 step expands it");
assert.deepEqual(math.reachFirst(nearZeroReach), sizes(0, 100), "Home is the collapse point");

// The tolerance's boundary: 0.9e-9 from a bound is the bound, 2e-9 from it isn't.
const bounded = math.splitterReach(panel({ min: 15, max: 40 }), panel(), 100);

assert.deepEqual(math.dragTarget(bounded, 15 + 0.9e-9), sizes(15, 85), "within: the min");
assert.deepEqual(
  math.dragTarget(bounded, 15 + 2e-9),
  sizes(15 + 2e-9, 100 - (15 + 2e-9)),
  "beyond: the size as it is",
);

// A halfway tie within the tolerance takes the expanded size, with either panel as primary
// (review-4 F1, copilot-25). Targets are computed as a drag computes them: the press size plus
// the pointer's distance times the total over the pair's pixels.
const dragTo = (press, pixels, total, delta) => press + (delta * total) / pixels;
const halfSide = panel({ min: 31.8, max: 50, collapsible: true, collapsedSize: 1 });
const halfContent = panel({ min: 20 });
const halfFirst = math.splitterReach(halfSide, halfContent, 100);
const halfAfter = math.splitterReach(halfContent, halfSide, 100);

assert.deepEqual(
  math.dragTarget(halfFirst, dragTo(35, 1000, 100, -186)),
  sizes(31.8, 68.2),
  "a 186 px shrink to the halfway 16.4 keeps the sidebar open",
);
assert.deepEqual(
  math.dragTarget(halfAfter, dragTo(65, 1000, 100, 186)),
  sizes(68.2, 31.8),
  "the same with the content primary",
);
assert.deepEqual(
  math.stepTarget(halfFirst, 35, 18.6, -1),
  sizes(31.8, 68.2),
  "an 18.6 step to the halfway keeps it open",
);
assert.deepEqual(
  math.dragTarget(halfFirst, 16.4 - 2e-9),
  sizes(1, 99),
  "beyond the tolerance below halfway it collapses",
);
assert.deepEqual(
  math.dragTarget(halfAfter, 83.6 + 2e-9),
  sizes(99, 1),
  "and with the content primary",
);

const tenthSide = panel({ min: 10.2, collapsible: true, collapsedSize: 0.2 });

assert.deepEqual(
  math.dragTarget(math.splitterReach(tenthSide, panel(), 100), dragTo(10.2, 1000, 100, -50)),
  sizes(10.2, 89.8),
  "a 50 px shrink to the halfway 5.2 keeps it open",
);
assert.deepEqual(
  math.dragTarget(math.splitterReach(panel(), tenthSide, 100), dragTo(89.8, 1000, 100, 50)),
  sizes(89.8, 10.2),
  "the same as the peer",
);

// A bound within the tolerance of the collapsed size isn't a snap target, so an expanded end
// beside it stays writable (review-4 F3): B's min 30.00000000075 renders collapsed at 30, and
// the end where B is 30.0000000015 is written as it is.
const nearMaxA = panel({ min: 10, max: 69.9999999985 });
const bandB = panel({ min: 30.00000000075, max: 90, collapsible: true, collapsedSize: 30 });

assert.deepEqual(
  math.reachLast(math.splitterReach(nearMaxA, bandB, 100)),
  sizes(69.9999999985, 100 - 69.9999999985),
  "End with A primary",
);
assert.deepEqual(
  math.reachFirst(math.splitterReach(bandB, nearMaxA, 100)),
  sizes(100 - 69.9999999985, 69.9999999985),
  "Home with B primary",
);
assert.deepEqual(
  math.dragTarget(math.splitterReach(nearMaxA, bandB, 100), 95),
  sizes(69.9999999985, 100 - 69.9999999985),
  "a drag past the end",
);

// Both snaps come from one size, so the pair doesn't depend on the primary (review-4 F6).
const snapA = panel({ min: 20, max: 40 });
const snapB = panel({ min: 59.9999999992, max: 90 });

assert.deepEqual(
  math.dragTarget(math.splitterReach(snapA, snapB, 100), 39.9999999994),
  sizes(40, 59.9999999992),
  "A primary",
);
assert.deepEqual(
  math.dragTarget(math.splitterReach(snapB, snapA, 100), 60.0000000006),
  sizes(59.9999999992, 40),
  "B primary, the same pair",
);

// The bounds check and the snap compare alike (review-4 F7): 70 is 1.0000036e-9 above A's max
// 69.999999999, beyond the tolerance, so B's collapse point at A = 70 isn't reachable.
const tightA = panel({ min: 10, max: 69.999999999 });
const tightB = panel({ min: 35, max: 90, collapsible: true, collapsedSize: 30 });

assert.deepEqual(
  math.reachLast(math.splitterReach(tightA, tightB, 100)),
  sizes(65, 35),
  "End with A primary stops at B's min",
);
assert.deepEqual(
  math.reachFirst(math.splitterReach(tightB, tightA, 100)),
  sizes(35, 65),
  "Home with B primary",
);

// A closed interval end whose rest is within the tolerance of the peer's collapsed size is that
// collapse point, not an expanded size: at 0.07, A is 0.03 exactly and collapses at 0.01, and B
// collapses at its min 0.04; 0.07 − 0.04 is 0.030000000000000006, so the end 0.03 stays closed.
// A drag to 0.02, halfway between the two collapse points, takes the lower one.
const fixedA = panel({ min: 0.03, max: 0.03, collapsible: true, collapsedSize: 0.01 });
const floorB = panel({ min: 0.04, max: 0.065, collapsible: true, collapsedSize: 0.04 });

assert.deepEqual(
  math.dragTarget(math.splitterReach(fixedA, floorB, 0.07), 0.02),
  sizes(0.01, 0.07 - 0.01),
  "a tie between two collapse points takes the lower",
);

// The same tie in element order with either panel as primary (review-5 F2): A–B both collapse
// at 0 with expanded sizes 65–100, so a drag to halfway ties 0/100 with 100/0 and takes A's 0,
// the smaller panel before the Handle, as A primary or as B primary after the Handle.
const twin = panel({ min: 65, collapsible: true });

assert.deepEqual(
  math.dragTarget(math.splitterReach(twin, twin, 100), 50),
  sizes(0, 100),
  "A primary: the tie keeps A collapsed",
);
assert.deepEqual(
  math.dragTarget(math.splitterReach(twin, twin, 100, true), 50),
  sizes(100, 0),
  "B primary after the Handle: the tie still keeps A collapsed",
);
assert.deepEqual(
  math.dragTarget(math.splitterReach(floorB, fixedA, 0.07, true), 0.05),
  sizes(0.07 - 0.01, 0.01),
  "the mirrored 0.07 tie takes the same pair",
);

// Every bound in hundredths: the float solver reaches what the same rules reach in exact integer
// hundredths, and each write is the authored bound when it is within the tolerance of one.
function exactReach(primary, peer, total) {
  if (primary.collapsible && peer.collapsible && primary.cs + peer.cs === total) {
    return { interval: null, points: [primary.cs] };
  }

  const expanded = (bounds, size) =>
    size >= bounds.min && size <= bounds.max && !(bounds.collapsible && size <= bounds.cs);
  let low = Math.max(primary.min, total - peer.max);
  let lowOpen = false;
  let high = Math.min(primary.max, total - peer.min);
  let highOpen = false;

  if (primary.collapsible && primary.cs >= low) {
    [low, lowOpen] = [primary.cs, true];
  }

  if (peer.collapsible && total - peer.cs <= high) {
    [high, highOpen] = [total - peer.cs, true];
  }

  const points = [];

  if (primary.collapsible && expanded(peer, total - primary.cs)) {
    points.push(primary.cs);
  }

  if (peer.collapsible && expanded(primary, total - peer.cs)) {
    points.push(total - peer.cs);
  }

  const nonempty = low < high || (low === high && !lowOpen && !highOpen);

  return { interval: nonempty ? { low, lowOpen, high, highOpen } : null, points };
}

/** On a tie between two points, the one whose panel before the Handle is smaller. */
function exactNearest({ interval, points }, target, admits, primaryAfter) {
  let best = null;
  let distance = Infinity;
  let bestIsPoint = false;

  if (interval !== null) {
    const value = Math.min(Math.max(target, interval.low), interval.high);
    const open =
      (value === interval.low && interval.lowOpen) ||
      (value === interval.high && interval.highOpen);

    if (!open && admits(value)) {
      [best, distance] = [value, Math.abs(value - target)];
    }
  }

  for (const point of [...points].sort((a, b) => a - b)) {
    const offset = Math.abs(point - target);
    const tied = bestIsPoint && primaryAfter && offset === distance;

    if (admits(point) && (offset < distance || tied)) {
      [best, distance, bestIsPoint] = [point, offset, true];
    }
  }

  return best;
}

// Park–Miller: every product stays below 2^53, so each draw is exact.
let seed = 1;
const random = (limit) => {
  seed = (seed * 48271) % 2147483647;

  return seed % limit;
};
const hundredths = (bounds) => ({
  min: bounds.min / 100,
  max: bounds.max / 100,
  collapsible: bounds.collapsible,
  collapsedSize: bounds.cs / 100,
});

/** Checks one primary order of a layout in hundredths against the exact rules. */
/** Checks one primary order, `primaryAfter` when the primary is the panel after the Handle. */
function checkOrder(primary, peer, total, primaryAfter) {
  const exact = exactReach(primary, peer, total);
  const reach = math.splitterReach(
    hundredths(primary),
    hundredths(peer),
    total / 100,
    primaryAfter,
  );
  const label = `total ${total / 100}, ${JSON.stringify([primary, peer])} in hundredths`;
  const written = (bounds, size) =>
    [bounds.min, bounds.max, bounds.cs].find((bound) => Math.abs(size * 100 - bound) < 1e-6);
  const check = (actual, expected, what) => {
    if (expected === null) {
      assert.equal(actual, null, `${what} reaches nothing at ${label}`);

      return;
    }

    assert.ok(actual !== null, `${what} reaches ${expected / 100} at ${label}`);

    for (const [size, bounds, exactSize] of [
      [actual.primary, primary, expected],
      [actual.peer, peer, total - expected],
    ]) {
      const bound = written(bounds, size);

      assert.ok(Math.abs(size * 100 - exactSize) < 1e-6, `${what} writes ${size} at ${label}`);
      assert.ok(bound === undefined || size === bound / 100, `${what} writes a bound at ${label}`);
    }
  };
  const closedEnds = [];

  if (exact.interval !== null && !exact.interval.lowOpen) {
    closedEnds.push(exact.interval.low);
  }

  if (exact.interval !== null && !exact.interval.highOpen) {
    closedEnds.push(exact.interval.high);
  }

  const ends = (pick) => {
    const candidates = [...exact.points, ...closedEnds];

    return candidates.length === 0 ? null : pick(...candidates);
  };

  check(math.reachFirst(reach), ends(Math.min), "Home");
  check(math.reachLast(reach), ends(Math.max), "End");

  // A random target, and every halfway tie between a collapse point and an expanded end that
  // falls on a hundredth, with the hundredths beside it.
  const targets = [random(total + 1)];

  for (const point of exact.points) {
    for (const end of closedEnds) {
      if ((point + end) % 2 === 0) {
        const half = (point + end) / 2;

        targets.push(half - 1, half, half + 1);
      }
    }
  }

  for (const target of targets) {
    check(
      math.dragTarget(reach, target / 100),
      exactNearest(exact, target, () => true, primaryAfter),
      `a drag to ${target / 100}`,
    );
  }

  if (primary.collapsible) {
    const memory = primary.cs + 1 + random(total);

    check(
      math.restoreTarget(reach, hundredths(primary), [memory / 100]),
      exactNearest(exact, memory, (size) => size > primary.cs, primaryAfter),
      `Enter from ${memory / 100}`,
    );
  }
}

for (let round = 0; round < 20000; round++) {
  const total = [10000, 10000, 5000, 21, 90, 110][random(6)];
  const bounds = () => {
    const cs = random(3) === 0 ? random(Math.max(1, total / 4)) : 0;
    const min = cs + random(total);

    return { min, max: Math.min(total, min + random(total)), collapsible: random(2) === 0, cs };
  };
  const primary = bounds();
  const peer = bounds();

  // Bias toward bounds that meet exactly, where float subtraction leaves residues.
  const meet = random(4);

  if (meet === 0) {
    peer.min = Math.max(peer.cs + 1, total - primary.min);
    peer.max = Math.max(peer.max, peer.min);
  } else if (meet === 1) {
    peer.max = Math.max(peer.min, total - primary.max);
  } else if (meet === 2 && peer.collapsible) {
    peer.cs = Math.max(0, total - primary.min);
    peer.min = Math.max(peer.min, peer.cs);
    peer.max = Math.max(peer.max, peer.min);
  }

  checkOrder(primary, peer, total, false);
  checkOrder(peer, primary, total, true);
}

// A press whose peer sits just beyond the tolerance below its min while the primary is at its own
// max: the solver gives the press primary back, snapped at the edge of the tolerance, so only
// `canonicalSizes` keeps a drag back from restoring the peer below its min (copilot-26).
const edgePrimary = panel({ max: 16.1 });
const edgePeer = panel({ min: 83.9 });
const edgePress = sizes(16.1, 83.899999999);
const edgeReach = math.splitterReach(edgePrimary, edgePeer, edgePress.primary + edgePress.peer);

assert.equal(math.dragTarget(edgeReach, 16.1)?.primary, 16.1, "the solver returns the press A");
assert.equal(math.canonicalSizes(edgeReach, edgePress), false, "B below its min isn't restored");
assert.equal(
  math.canonicalSizes(math.splitterReach(edgePrimary, edgePeer, 100), sizes(16.1, 83.9)),
  true,
  "the pair at its bounds is",
);

// A non-collapsible peer never counts at its collapsed size (copilot-6 #2): 3/12, peer min 10.
const rigid = math.splitterReach(panel({ collapsible: true }), panel({ min: 10 }), 15);

assert.deepEqual(math.reachLast(rigid), sizes(5, 10), "15/0 isn't reachable");
assert.deepEqual(rigid.points, [sizes(0, 15)], "only the primary's collapse point");

const rigidOnly = math.splitterReach(
  panel({ min: 20, collapsible: true, collapsedSize: 15 }),
  panel({ min: 10 }),
  15,
);

assert.deepEqual(
  solved(rigidOnly),
  unreachable(15),
  "collapsing to 15 would leave the rigid peer at 0",
);

// Nothing reachable: two 60% minima; both collapsed at 10 in a total of 15 (copilot-5 #4).
const crowded = math.splitterReach(panel({ min: 60 }), panel({ min: 60 }), 100);

assert.deepEqual(solved(crowded), unreachable(100), "two 60% minima reach nothing");
assert.equal(math.reachFirst(crowded), null);
assert.equal(math.dragTarget(crowded, 50), null, "a drag writes nothing");

const squeezed = math.splitterReach(
  panel({ min: 20, collapsible: true, collapsedSize: 10 }),
  panel({ min: 20, collapsible: true, collapsedSize: 10 }),
  15,
);

assert.deepEqual(solved(squeezed), unreachable(15), "10/5 leaves the peer in between");

// An out-of-range current size (copilot-2 #4): [50, 50] with minima 60 and 10.
const outside = math.splitterReach(panel({ min: 60 }), panel({ min: 10 }), 100);

assert.deepEqual(math.reachFirst(outside), sizes(60, 40), "the reach itself starts at 60");
assert.deepEqual(math.stepTarget(outside, 50, 5, 1), sizes(60, 40), "an increase enters the range");
assert.equal(math.stepTarget(outside, 50, 5, -1), null, "a decrease has nowhere to go");

// The keyboard step: a non-finite or nonpositive step moves nothing.
for (const step of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
  assert.equal(math.stepTarget(collapsible, 50, step, 1), null, `step ${step} moves nothing`);
}

// Enter. A collapsed primary restores to the first finite candidate above its collapsed size,
// at the nearest sizes where it is expanded; a candidate at or below the collapsed size is
// skipped, not nudged.
const sidebar = panel({ min: 15, max: 40, collapsible: true });
const opened = math.splitterReach(sidebar, panel({ min: 30 }), 100);

assert.deepEqual(math.restoreTarget(opened, sidebar, [34, 25, 15]), sizes(34, 66), "memory first");
assert.deepEqual(
  math.restoreTarget(opened, sidebar, [Number.NaN, 25, 15]),
  sizes(25, 75),
  "no memory: defaultSize",
);
assert.deepEqual(
  math.restoreTarget(opened, sidebar, [Number.NaN, 0, 15]),
  sizes(15, 85),
  "defaultSize at the collapsed size: min",
);
assert.deepEqual(
  math.restoreTarget(opened, sidebar, [90, 25, 15]),
  sizes(40, 60),
  "a candidate past the reach clamps to its expanded end",
);
assert.deepEqual(
  math.restoreTarget(opened, sidebar, [5, 25, 15]),
  sizes(15, 85),
  "a candidate between the collapsed size and min clamps to min",
);

// At collapsed size 0 with min 0, the interval opens at 0 and the peer's collapse point is the
// only closed expanded size: a 0 candidate is skipped rather than nudged onto it.
const closed = panel({ collapsible: true });
const closedReach = math.splitterReach(closed, panel({ collapsible: true }), 100);

assert.deepEqual(
  closedReach.points.at(-1),
  sizes(100, 0),
  "the peer's collapse point is reachable",
);
assert.equal(
  math.restoreTarget(closedReach, closed, [Number.NaN, 0, 0]),
  null,
  "every candidate at the collapsed size: nothing",
);

// No size has both expanded, yet the primary expands where its peer collapses (copilot-11).
const crowdedPrimary = panel({ min: 30, collapsible: true });
const crowdedPeer = panel({ min: 30, collapsible: true });
const crowdedReach = math.splitterReach(crowdedPrimary, crowdedPeer, 40);

assert.equal(crowdedReach.expanded, null, "no both-expanded interval");
assert.deepEqual(
  math.restoreTarget(crowdedReach, crowdedPrimary, [15, 25, 30]),
  sizes(40, 0),
  "the peer's collapse point restores the primary",
);

// An expanded collapsible primary collapses to its collapse point when it is reachable.
assert.deepEqual(math.collapseTarget(opened, sidebar), sizes(0, 100), "Enter collapses");
assert.equal(
  math.collapseTarget(blocked, panel({ min: 20, collapsible: true })),
  null,
  "infeasible",
);
assert.equal(math.collapseTarget(opened, panel({ min: 15 })), null, "not collapsible");

// Non-finite input reaches nothing.
assert.deepEqual(solved(math.splitterReach(panel(), panel(), Number.NaN)), unreachable(Number.NaN));
assert.deepEqual(
  solved(math.splitterReach(panel({ min: Number.NaN }), panel(), 100)),
  unreachable(100),
  "a non-finite bound is an invalid configuration",
);
assert.equal(math.dragTarget(collapsible, Number.NaN), null);
assert.equal(math.expandedAt(panel(), Number.NaN), false, "NaN is never expanded");

// A panel renders no area, and is inert, at or below 0 within the tolerance or at a non-finite size.
assert.equal(math.rendersEmpty(0), true, "0 renders empty");
assert.equal(math.rendersEmpty(1e-10), true, "a size within the tolerance of 0 renders empty");
assert.equal(math.rendersEmpty(-5), true, "a negative size renders empty");
assert.equal(math.rendersEmpty(Number.NaN), true, "NaN renders 0");
assert.equal(math.rendersEmpty(Number.POSITIVE_INFINITY), true, "Infinity renders 0");
assert.equal(math.rendersEmpty(2e-9), false, "a size past the tolerance has area");

console.log(
  "SR2: layout entries and own-key overlay; reach, collapse points, halfway snap, strict key steps, Home/End, Enter's collapse and restore, infeasible pairs, and sizes within the tolerance against exact hundredths.",
);
