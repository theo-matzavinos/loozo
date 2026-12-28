import assert from "node:assert/strict";

// SL13 and SL31 in Node: the Slider's package-private grid math, through its framework-free
// source, which no entry point exports. Resolved from this file, so the check runs from the package
// or from the repository root.
const math = await import(new URL("../../slider/src/slider-math.ts", import.meta.url).href);

/** The gap between two thumbs, `steps` steps apart. */
const gap = (steps, step) => math.decimalProduct(math.decimalOf(steps), math.decimalOf(step));
const distance = (origin, value) =>
  math.decimalDistance(math.decimalOf(origin), math.decimalOf(value));

// One value: the neighbours of an allowed value.
const decimal = math.sliderGrid(0, 1, 0.1);

assert.equal(math.valueAbove(decimal, 0.3), 0.4);
assert.equal(math.valueBelow(decimal, 0.3), 0.2);
assert.equal(math.valueAbove(decimal, 1), null, "nothing above the maximum");
assert.equal(math.valueBelow(decimal, 0), null, "nothing below the minimum");

// Past 2^53 an index plus or minus one can round back to the same index.
const huge = math.sliderGrid(0, 1e16, 1);

assert.equal(huge.last, 1e16);
assert.equal(math.valueAbove(huge, 1e16), null, "nothing representable lies above 1e16");
assert.equal(math.valueBelow(huge, 1e16), 9999999999999998, "the next representable value below");

const sparse = math.sliderGrid(0, 2 ** 56, 1);

assert.notEqual(sparse, null, "a single value keeps its grid at 0 to 2^56");
assert.equal(math.valueAbove(sparse, 2 ** 55), null, "no representable value within reach above");
assert.equal(math.valueBelow(sparse, 2 ** 55), null, "nor below");

// The pointer value both roots write: snapped first, then clamped into the run, so a drag past the
// minimum of a span that overflows a double still writes the finite minimum.
const overflow = math.sliderGrid(-1e308, 1e308, 1);
const whole = { low: math.gridValue(overflow, 0), high: math.lastValue(overflow) };

assert.equal(math.pointerValue(overflow, -0.1, whole), -1e308);

// Several thumbs reject these configurations.
for (const [reason, min, max, step, steps] of [
  ["an unsafe step count", 0, 2 ** 56, 1, 0],
  ["a non-finite step count", -1e308, 1e308, 1e-300, 0],
  ["a step needing over 100 decimals", 1e-110, 5e-110, 1e-110, 0],
  ["a fractional gap", 0, 100, 1, 1.5],
  ["a negative gap", 0, 100, 1, -1],
  ["an overflowing gap", 0, 100, 1e300, 1e10],
  ["an unsafe last index whose ends render distinct neighbours", -1, 0.99999999999999, 2e-16, 0],
]) {
  assert.equal(math.multipleGrid(min, max, step, steps), null, reason);
}

// Runs: the values a thumb may take between its neighbours.
const percent = math.multipleGrid(0, 100, 1, 2);
const safe = math.multipleGrid(0, Number.MAX_SAFE_INTEGER, 1, 0);
const tiny = math.multipleGrid(0, 1e-6, 1e-7, 1);

assert.deepEqual(math.thumbRun(percent, gap(2, 1), 70, 90), { low: 72, high: 88 });
assert.equal(math.thumbRun(percent, gap(2, 1), 90, 70), null, "crossed neighbours");
assert.equal(math.thumbRun(percent, gap(2, 1), undefined, 1), null, "too near the minimum");
assert.equal(math.thumbRun(percent, gap(2, 1), 99, undefined), null, "too near the maximum");
assert.deepEqual(
  math.thumbRun(safe, gap(0, 1), Number.MAX_SAFE_INTEGER, undefined),
  { low: Number.MAX_SAFE_INTEGER, high: Number.MAX_SAFE_INTEGER },
  "a run at the last safe index",
);
assert.deepEqual(
  math.thumbRun(tiny, gap(1, 1e-7), 1e-7, 3e-7),
  { low: 2e-7, high: 2e-7 },
  "a run of exponent-written decimals",
);

// Gaps and distances compare as exact decimals.
assert.deepEqual(
  math.thumbRun(math.multipleGrid(0, 1, 0.1, 2), gap(2, 0.1), undefined, 0.7999999999999999),
  { low: 0, high: 0.5 },
  "0.6 is short of a 0.2 gap below 0.7999999999999999",
);
assert.deepEqual(
  math.thumbRun(math.multipleGrid(0, 1, 0.1, 3), gap(3, 0.1), 0.39999999999999997, undefined),
  { low: 0.7, high: 1 },
  "0.7 is past a 0.3 gap above 0.39999999999999997",
);
assert.equal(math.decimalCompare(distance(0.15, 0.1), distance(0.15, 0.2)), 0, "0.15 is midway");
assert.equal(
  math.decimalCompare(distance(1.5e21, 1e21), distance(1.5e21, 2e21)),
  0,
  "1.5e21 is midway",
);

// Fine grids that render one number for more indexes than the fixed probes try: the searches over
// every index find the next distinct value, where the probes find none.
const plateau = math.multipleGrid(-1, -0.5, 5.7e-17, 0);

assert.equal(math.valueAbove(plateau, -0.75), null, "the probes find nothing past a plateau");
assert.equal(math.searchAbove(plateau, -0.75), -0.7499999999999999);
assert.equal(math.searchBelow(plateau, -0.75), -0.7500000000000001);

const fine = math.multipleGrid(1e9, 1e9 + 1, 1e-8, 0);

assert.equal(math.valueAbove(fine, 1e9), null);
assert.equal(math.searchAbove(fine, 1e9), 1000000000.0000001);
assert.equal(math.valueBelow(fine, 1e9 + 1), null);
assert.equal(math.searchBelow(fine, 1e9 + 1), 1000000000.9999999);
assert.equal(math.searchAbove(fine, 1e9 + 1), null, "nothing above the last value");
assert.equal(math.searchBelow(fine, 1e9), null, "nothing below the first");

// On -1 to 0.1 by 1.3e-16 the last allowed value stays at or below the maximum; `ogSlider`'s single
// correction leaves one above it.
const capped = math.multipleGrid(-1, 0.1, 1.3e-16, 0);
const cappedRun = math.thumbRun(capped, gap(0, 1.3e-16), 0, undefined);

assert.equal(math.lastValue(capped), 0.09999999999999987);
assert.equal(cappedRun.high, 0.09999999999999987, "End");
assert.equal(math.multiplePointerValue(capped, 1, cappedRun), 0.09999999999999987, "the pointer");
assert.equal(math.lastValue(math.sliderGrid(-1, 0.1, 1.3e-16)), 0.10000000000000009, "`ogSlider`");

// Their last index reaches past `ogSlider`'s when a later index still renders at or below the
// maximum: on -1.3 to 2 by 4.1e-16 the top value is 2.
const reach = math.multipleGrid(-1.3, 2, 4.1e-16, 0);
const reachRun = math.thumbRun(reach, gap(0, 4.1e-16), 0, undefined);

assert.equal(math.lastValue(reach), 2);
assert.equal(reachRun.high, 2, "End");
assert.equal(math.multiplePointerValue(reach, 1, reachRun), 2, "the pointer");
assert.equal(math.lastValue(math.sliderGrid(-1.3, 2, 4.1e-16)), 1.9999999999999998, "`ogSlider`");

// A pointer at or past either end of the Track takes exactly the end value, where one computed from
// the span would overflow or round inward.
const overflowing = math.multipleGrid(3 * 2 ** 970, Number.MAX_VALUE, 1e307, 0);
const inward = math.multipleGrid(-0.2, 0.5, 1e-16, 0);

assert.equal(math.trackValue(overflowing, 1), Number.MAX_VALUE);
assert.equal(math.trackValue(inward, 1), 0.5);
assert.equal(math.trackValue(inward, -0.5), -0.2);
assert.equal(
  math.decimalCompare(distance(Number.MAX_VALUE, 1e308), distance(Number.MAX_VALUE, 1e307)),
  -1,
  "a press at the maximum ranks the Thumb at 1e308 nearer than the one at 1e307",
);

// A raw value at or above the top allowed value snaps to it.
const top = math.multipleGrid(0, 2, 2.7e-16, 0);
const topRun = math.thumbRun(top, gap(0, 2.7e-16), 0, undefined);

assert.equal(math.multiplePointerValue(top, 1, topRun), 2);
assert.equal(math.multiplePointerValue(top, 1.001, topRun), 2);
assert.equal(
  math.pointerValue(math.sliderGrid(0, 2, 2.7e-16), 1, topRun),
  1.9999999999999998,
  "`ogSlider` keeps its own pointer value",
);

// Several thumbs snap by exact decimal distance: 150 px of a 400 px Track on 0 to 1.2 by 0.3 is
// 0.44999999999999996, nearer 0.3, which `ogSlider`'s index quotient rounds up to 0.6.
const coarse = math.multipleGrid(0, 1.2, 0.3, 0);

assert.equal(math.snapValue(coarse, math.trackValue(coarse, 150 / 400)), 0.3);
assert.equal(math.multiplePointerValue(coarse, 150 / 400, { low: 0, high: 1.2 }), 0.3);
assert.equal(math.nearestValue(math.sliderGrid(0, 1.2, 0.3), 0.44999999999999996), 0.6);

console.log("Slider grid math checks passed.");
