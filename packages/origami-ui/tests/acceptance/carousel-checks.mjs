import assert from "node:assert/strict";

// CR1 in Node: Carousel's package-private arithmetic, through its framework-free source, which no
// entry point exports: section 54's steps, rotation availability's delay and rule G's offsets.
// Resolved from this file, so the check runs from the package or from the repository root.
const math = await import(new URL("../../carousel/src/carousel-math.ts", import.meta.url).href);

// Steps go from the target; no destination at an end without wrap or with fewer than two slides.
assert.deepEqual(
  [
    math.stepIndex(0, 6, 1, false),
    math.stepIndex(5, 6, 1, false),
    math.stepIndex(0, 6, -1, false),
    math.stepIndex(5, 6, 1, true),
    math.stepIndex(0, 6, -1, true),
    math.stepIndex(0, 1, 1, true),
    math.stepIndex(-1, 0, 1, true),
    math.stepIndex(-1, 6, 1, false),
  ],
  [1, -1, -1, 0, 5, -1, -1, -1],
);

// Rotation needs a finite interval above 0, clamped to setTimeout's largest delay.
assert.deepEqual(
  [null, 0, -5, Number.NaN, Infinity, 1, 6000, 2 ** 31, 2 ** 40].map(math.rotationDelay),
  [null, null, null, null, null, 1, 6000, 2 ** 31 - 1, 2 ** 31 - 1],
);
assert.equal(math.maxDelay, 2_147_483_647);

// Rule G: from the padding edge, in either direction, with the logical offset and scroll padding.
const ltr = {
  viewportLeft: 100,
  viewportRight: 710,
  borderStart: 5,
  paddingStart: 8,
  maxOffset: 3000,
  rtl: false,
  scale: 1,
};

// Slide 2 of a 600 px row with a 12 px gap, scrolled to slide 1 (offset 612 − 8 = 604).
assert.equal(
  math.snapOffsetOf({ ...ltr, slideLeft: 105 + 1224 - 604, slideRight: 0, offset: 604 }),
  1216,
);
// The first slide at the padding edge: its start, 0 − 8 px of scroll padding, clamps to 0.
assert.equal(math.snapOffsetOf({ ...ltr, slideLeft: 105, slideRight: 0, offset: 0 }), 0);
// Clamped to the scroll range at both ends.
assert.equal(math.snapOffsetOf({ ...ltr, slideLeft: 105 + 5000, slideRight: 0, offset: 0 }), 3000);
assert.equal(
  math.snapOffsetOf({ ...ltr, maxOffset: -4, slideLeft: 500, slideRight: 0, offset: 0 }),
  0,
);

// RTL measures from the right padding edge: the same slide mirrored gives the same offset.
const rtl = { ...ltr, rtl: true };
assert.equal(
  math.snapOffsetOf({ ...rtl, slideLeft: 0, slideRight: 705 - (1224 - 604), offset: 604 }),
  1216,
);

// An ancestor's scale of 0.5: rendered distances are halved; the border stays in layout px.
assert.equal(
  math.snapOffsetOf({
    ...ltr,
    scale: 0.5,
    slideLeft: 100 + (5 + 1224 - 604) / 2,
    slideRight: 0,
    offset: 604,
  }),
  1216,
);
assert.equal(
  math.snapOffsetOf({
    ...rtl,
    scale: 0.5,
    viewportRight: 400,
    slideLeft: 0,
    slideRight: 400 - (5 + 1224 - 604) / 2,
    offset: 604,
  }),
  1216,
);

// The nearest offset, ties to the earlier; none with no slides.
assert.deepEqual(
  [
    math.nearestOf([0, 612, 1224], 300),
    math.nearestOf([0, 612, 1224], 306),
    math.nearestOf([0, 612, 1224], 1000),
    math.nearestOf([], 10),
  ],
  [0, 0, 2, -1],
);

console.log("carousel-checks: section 54 arithmetic holds");
