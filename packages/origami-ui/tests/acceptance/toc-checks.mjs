import assert from "node:assert/strict";

// TC1 in Node: the table of contents' package-private current-heading rule and inset resolution,
// through their framework-free source, which no entry point exports. Positions are in CSS pixels;
// `at(headings, scrollTop)` turns adjusted document positions into the viewport tops a measurement
// reads. Resolved from this file, so the check runs from the package or from the repository root.
const { resolveInset, selectCurrent } = await import(
  new URL("../../toc/src/toc-rule.ts", import.meta.url).href
);

function at(headings, scrollTop) {
  const candidates = [];

  for (const [id, position] of headings) {
    candidates.push({ id, top: position - scrollTop });
  }

  return candidates;
}

function current(headings, base, scrollTop, maxScroll) {
  return selectCurrent({ candidates: at(headings, scrollTop), base, scrollTop, maxScroll });
}

let checked = 0;

function expect(label, actual, wanted) {
  assert.equal(actual, wanted, label);
  checked++;
}

// The line rule: none above the first heading, the last passed one after, no scroll range.
const article = [
  ["intro", 200],
  ["install", 900],
  ["usage", 1700],
];

expect("above the first heading", current(article, 80, 0, 3000), null);
expect("first heading on the line", current(article, 80, 120, 3000), "intro");
expect("within the tolerance", current(article, 80, 119, 3000), "intro");
expect("a pixel short", current(article, 80, 118.9, 3000), null);
expect("long section, no heading on screen", current(article, 80, 600, 3000), "intro");
expect(
  "no candidates",
  selectCurrent({ candidates: [], base: 80, scrollTop: 0, maxScroll: 0 }),
  null,
);
expect("no scroll range, heading on the line", current([["a", 80]], 80, 0, 0), "a");
expect("no scroll range, heading below the line", current([["a", 82]], 80, 0, 0), null);

// Review-1 F1: a jump to a reachable heading inside the old sweep range keeps it; the end marks
// the last.
const tail = [
  ["a", 930],
  ["b", 970],
  ["last", 1280],
];

expect("jump to A", current(tail, 80, 850, 1000), "a");
expect("jump to B", current(tail, 80, 890, 1000), "b");
expect("the end", current(tail, 80, 1000, 1000), "last");

// Prototype-2's fractional tail: a reachable heading needing 999.625 of a 1,000 px range keeps its
// mark at the bottom, where the browser rounds the landing to 1,000; the tail is never current.
expect(
  "fractional tail",
  current(
    [
      ["reachable", 1079.625],
      ["last", 1480],
    ],
    80,
    1000,
    1000,
  ),
  "reachable",
);

// Review-2 F18: no reachable heading; the sweep covers the whole range, even a 1 px one.
expect("no reachable heading at the top", current([["last", 120]], 80, 0, 1), null);
expect("no reachable heading at the end", current([["last", 120]], 80, 1, 1), "last");

// Review-3 F25: a reachable heading already past the line at the top protects nothing.
const above = [
  ["a", 50],
  ["last", 120],
];

expect("heading above the line at the top", current(above, 80, 0, 1), "a");
expect("heading above the line, at the end", current(above, 80, 1, 1), "last");

// Review-3 F26: a fractional native end (page zoom) short of the integer range counts as the end.
const zoomed = [
  ["a", 1070],
  ["last", 1401],
];

expect("fractional native end", current(zoomed, 80, 1000.8, 1001), "last");
expect("mid-sweep", current(zoomed, 80, 995, 1001), "a");

// Implementation review F2: the last heading is reachable only within the tolerance, and the
// native end stops short of the integer range, leaving it 0.1 px below the line: still current.
const barely = [
  ["a", 1070],
  ["last", 1081.9],
];

expect("reachable last heading at a fractional end", current(barely, 80, 1000.8, 1001), "last");
expect("reachable last heading before the end", current(barely, 80, 999, 1001), "a");

// Implementation review F13: an integer position one pixel short of the end isn't the end. A jump
// to A lands at 1000 with Last 1.9 px lower, outside the tolerance: A stays current. A lone heading
// 2 px below the line with a 1 px range isn't current at the top, and is at the end.
const close = [
  ["a", 1080],
  ["last", 1081.9],
];

expect("jump to A one pixel short of the end", current(close, 80, 1000, 1001), "a");
expect("the same layout at a fractional end", current(close, 80, 1000.8, 1001), "last");
expect("lone heading below the line at the top", current([["last", 82]], 80, 0, 1), null);
expect("lone heading at the end of a 1 px range", current([["last", 82]], 80, 1, 1), "last");

// Implementation review F20: the last reachable heading isn't the last one. At a fractional end
// it sits 0.1 px below the line with the sweep not yet started: it is current, not the one before.
const reachableTail = [
  ["a", 1070],
  ["b", 1081.9],
  ["last", 1401],
];

expect(
  "last reachable before an unreachable tail, fractional end",
  current(reachableTail, 80, 1000.8, 1001),
  "b",
);
expect("the same layout one pixel short of the end", current(reachableTail, 80, 1000, 1001), "a");

// Review-1 F2: document order wins over a later heading's larger scroll-margin-top.
const mixed = [
  ["a", 500],
  ["b", 450],
];

expect("later heading with a larger margin, passing first", current(mixed, 80, 370, 430), "b");
expect("both passed", current(mixed, 80, 420, 430), "b");
expect("mixed margins at the end", current(mixed, 80, 430, 430), "b");

// The sweep marks every unreachable section in order and never moves backwards.
const sections = [
  ["reachable", 800],
  ["short-1", 1180],
  ["short-2", 1320],
  ["short-3", 1460],
];
const order = ["reachable", "short-1", "short-2", "short-3"];
const seen = [];
let furthest = -1;

for (let scrollTop = 600; scrollTop <= 1000; scrollTop += 0.5) {
  const id = current(sections, 80, scrollTop, 1000);
  const index = order.indexOf(id);

  assert.ok(index >= furthest, `sweep moved backwards at ${scrollTop}`);
  furthest = index;

  if (id !== null && !seen.includes(id)) {
    seen.push(id);
  }
}

assert.deepEqual(seen, order, "every final section marked in document order");
checked++;

// Insets: auto, lengths, percentages, the canonical mixed serialization, and the clamp at 0.
expect("auto", resolveInset("auto", 600), 0);
expect("length", resolveInset("80px", 600), 80);
expect("zero", resolveInset("0px", 600), 0);
expect("percentage", resolveInset("12.5%", 600), 75);
expect("mixed sum", resolveInset("calc(10% + 20px)", 600), 80);
expect("mixed difference", resolveInset("calc(10% - 20px)", 600), 40);
expect("mixed difference below zero", resolveInset("calc(10% - 100px)", 600), 0);
expect("mixed difference across a resize", resolveInset("calc(10% - 100px)", 1200), 20);
expect("unsupported form", resolveInset("max(10px, 5%)", 600), 0);

console.log(`Table of contents rule checks passed (${checked} checks).`);
