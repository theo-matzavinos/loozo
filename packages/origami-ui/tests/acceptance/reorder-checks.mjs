import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// DN1 in Node: the Reorder list's package-private write math, through its framework-free source,
// which no entry point exports. `mounted` is the value filtered to values with a registered item;
// a slot is the moved value's final index in it.
const math = await import(pathToFileURL(resolve("reorder/src/reorder-math.ts")).href);

// moveTarget: one step, both ends, and no-ops at the edges.
assert.equal(math.moveTarget(1, 4, "up"), 0, "up moves one slot towards the start");
assert.equal(math.moveTarget(1, 4, "down"), 2, "down moves one slot towards the end");
assert.equal(math.moveTarget(2, 4, "first"), 0, "first moves to slot 0");
assert.equal(math.moveTarget(1, 4, "last"), 3, "last moves to the last slot");
assert.equal(math.moveTarget(0, 4, "up"), null, "up at the start does nothing");
assert.equal(math.moveTarget(3, 4, "down"), null, "down at the end does nothing");
assert.equal(math.moveTarget(0, 4, "first"), null, "first at the start does nothing");
assert.equal(math.moveTarget(3, 4, "last"), null, "last at the end does nothing");
assert.equal(math.moveTarget(0, 1, "down"), null, "a single item has nowhere to go");
assert.equal(math.moveTarget(0, 1, "last"), null, "a single item is already last");

// reorderedValue: values without an item keep their place relative to their neighbours.
const value = Object.freeze(["A", "X", "B", "C"]);
const mounted = Object.freeze(["A", "B", "C"]);

assert.deepEqual(
  math.reorderedValue(value, mounted, "B", 2),
  ["A", "X", "C", "B"],
  "B goes right after C, the mounted value it now follows; X stays after A",
);
assert.equal(
  math.reorderedValue(value, mounted, "B", 1),
  null,
  "B's own slot is a no-op, not a rewrite to [A, B, X, C]",
);
assert.deepEqual(
  math.reorderedValue(value, mounted, "C", 0),
  ["C", "A", "X", "B"],
  "slot 0 goes right before the first mounted value",
);
assert.deepEqual(
  math.reorderedValue(value, mounted, "A", 1),
  ["X", "B", "A", "C"],
  "A crosses X: X keeps its order relative to B and C, its index shifts by one",
);
assert.deepEqual(
  math.reorderedValue(value, mounted, "A", 2),
  ["X", "B", "C", "A"],
  "the last slot goes right after the last other mounted value",
);
assert.deepEqual(value, ["A", "X", "B", "C"], "the caller's array is untouched");

const pair = ["A", "B"];
const result = math.reorderedValue(pair, pair, "A", 1);

assert.deepEqual(result, ["B", "A"], "a plain swap");
assert.notEqual(result, pair, "a new array, not the input");
assert.deepEqual(pair, ["A", "B"], "the input is untouched");

assert.equal(math.reorderedValue(["A"], ["A"], "A", 0), null, "a single item can't move");
assert.equal(math.reorderedValue(value, mounted, "B", -1), null, "a slot before the start");
assert.equal(math.reorderedValue(value, mounted, "B", 3), null, "a slot past the end");
assert.equal(math.reorderedValue(value, mounted, "X", 0), null, "a value without an item");
assert.equal(
  math.reorderedValue(["A", "C"], ["A", "B", "C"], "B", 0),
  null,
  "a moved value missing from the value",
);
assert.equal(
  math.reorderedValue(["B", "C"], ["A", "B", "C"], "B", 1),
  null,
  "an anchor missing from the value",
);
assert.deepEqual(
  math.reorderedValue([1, 0, true, "1"], [1, 0, true, "1"], 0, 3),
  [1, true, "1", 0],
  "numbers, booleans and strings compare by Object.is: 1, true and '1' stay apart",
);

// dropNeighbour: the item a slot lands beside, without the moved item, and the side.
const order = Object.freeze(["A", "B", "C", "D"]);

assert.deepEqual(
  math.dropNeighbour(order, "A", 1),
  { item: "C", side: "before" },
  "A to 1 precedes C",
);
assert.deepEqual(
  math.dropNeighbour(order, "A", 3),
  { item: "D", side: "after" },
  "A to the end follows D",
);
assert.deepEqual(
  math.dropNeighbour(order, "D", 0),
  { item: "A", side: "before" },
  "D to 0 precedes A",
);
assert.deepEqual(
  math.dropNeighbour(order, "D", 2),
  { item: "C", side: "before" },
  "D to 2 precedes C",
);
assert.deepEqual(
  math.dropNeighbour(order, "C", 3),
  { item: "D", side: "after" },
  "C to the end follows D, the last of the others",
);
assert.deepEqual(
  math.dropNeighbour(order, "B", 0),
  { item: "A", side: "before" },
  "B to 0 precedes A",
);
assert.equal(math.dropNeighbour(order, "B", 1), null, "its own slot lands beside nothing");
assert.equal(math.dropNeighbour(order, "B", 4), null, "a slot past the end lands nowhere");
assert.equal(math.dropNeighbour(order, "Z", 0), null, "an unmounted item lands nowhere");
assert.equal(math.dropNeighbour(["A"], "A", 0), null, "a single item has no neighbour");

// autoScrollDistance: nothing outside the 40 px zone, 12 px per 16 ms at or past the edge, linear
// in between, with frame gaps counted up to 48 ms.
assert.equal(math.autoScrollZone, 40);
assert.equal(math.autoScrollDistance(40, 16), 0, "the zone's boundary doesn't scroll");
assert.equal(math.autoScrollDistance(400, 16), 0, "far from the edge doesn't scroll");
assert.equal(math.autoScrollDistance(0, 16), 12, "at the edge, 12 px per 16 ms");
assert.equal(math.autoScrollDistance(-30, 16), 12, "past the edge, no faster");
assert.equal(math.autoScrollDistance(20, 16), 6, "halfway into the zone, half speed");
assert.equal(math.autoScrollDistance(30, 32), 6, "a quarter speed over two frames");
assert.equal(math.autoScrollDistance(0, 1000), 36, "a late frame covers 48 ms at most");
assert.equal(math.autoScrollDistance(0, -5), 0, "a clock step back scrolls nothing");

// mountedOrder: the value's order, Object.is matching, unmatched values and items skipped.
const row = (id) => ({ id });
const byId = (item) => item.id;
const rows = [row("C"), row("A"), row("Z")];

assert.deepEqual(
  math.mountedOrder(["A", "X", "C"], rows, byId),
  [rows[1], rows[0]],
  "the value's order, not registration order; X has no item, Z isn't in the value",
);

const zero = row(0);
const negativeZero = row(-0);
const seven = row(7);

assert.deepEqual(
  math.mountedOrder([-0, 7], [zero, seven], byId),
  [seven],
  "an item bound to 0 doesn't take part for a value holding -0",
);
assert.deepEqual(
  math.mountedOrder([0, -0], [negativeZero, zero], byId),
  [zero, negativeZero],
  "0 and -0 each match their own item, never the same one twice",
);
assert.deepEqual(
  math.mountedOrder([1, true, "1"], [row("1"), row(true), row(1)], byId).map(byId),
  [1, true, "1"],
  "1, true and '1' each match their own item",
);

console.log("reorder checks passed");
