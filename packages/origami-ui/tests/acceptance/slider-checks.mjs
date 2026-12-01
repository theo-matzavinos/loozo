import assert from "node:assert/strict";
import { once } from "node:events";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";

// SL13 and SL31 in Node: the Slider's package-private grid math, through its framework-free
// source, which no entry point exports. The searches run in a worker, so one that stops making
// progress fails this check after a bound instead of hanging it.
const math = pathToFileURL(resolve("slider/src/slider-math.ts")).href;
const bound = 10_000;

const worker = new Worker(
  `
    const { parentPort, workerData } = require("node:worker_threads");

    import(workerData).then((math) => {
      const decimal = math.sliderGrid(0, 1, 0.1);
      // Past 2^53 an index plus or minus one can round back to the same index.
      const huge = math.sliderGrid(0, 1e16, 1);
      const sparse = math.sliderGrid(0, 2 ** 56, 1);

      // SL31: several thumbs' configurations, runs and exact decimals.
      const gap = (steps, step) => math.decimalProduct(math.decimalOf(steps), math.decimalOf(step));
      const percent = math.multipleGrid(0, 100, 1, 2);
      const safe = math.multipleGrid(0, Number.MAX_SAFE_INTEGER, 1, 0);
      const tiny = math.multipleGrid(0, 1e-6, 1e-7, 1);
      const distance = (origin, value) =>
        math.decimalDistance(math.decimalOf(origin), math.decimalOf(value));
      const multiple = {
        invalid: [
          math.multipleGrid(0, 2 ** 56, 1, 0),
          math.multipleGrid(-1e308, 1e308, 1e-300, 0),
          math.multipleGrid(1e-110, 5e-110, 1e-110, 0),
          math.multipleGrid(0, 100, 1, 1.5),
          math.multipleGrid(0, 100, 1, -1),
          math.multipleGrid(0, 100, 1e300, 1e10),
          // A last index past 2^53 whose ends still render distinct neighbours.
          math.multipleGrid(-1, 0.99999999999999, 2e-16, 0),
        ],
        // The scalar grid keeps the configurations several thumbs reject.
        scalar: math.sliderGrid(0, 2 ** 56, 1) !== null,
        runs: [
          math.thumbRun(percent, gap(2, 1), 70, 90),
          math.thumbRun(percent, gap(2, 1), 90, 70),
          math.thumbRun(percent, gap(2, 1), undefined, 1),
          math.thumbRun(percent, gap(2, 1), 99, undefined),
          math.thumbRun(safe, gap(0, 1), Number.MAX_SAFE_INTEGER, undefined),
          math.thumbRun(tiny, gap(1, 1e-7), 1e-7, 3e-7),
        ],
        decimals: [
          math.thumbRun(math.multipleGrid(0, 1, 0.1, 2), gap(2, 0.1), undefined, 0.7999999999999999),
          math.thumbRun(math.multipleGrid(0, 1, 0.1, 3), gap(3, 0.1), 0.39999999999999997, undefined),
          math.decimalCompare(distance(0.15, 0.1), distance(0.15, 0.2)),
          math.decimalCompare(distance(1.5e21, 1e21), distance(1.5e21, 2e21)),
        ],
      };

      // The pointer value both roots write: snapped first, then clamped into the run, so a drag
      // past the minimum of a span that overflows a double still writes the finite minimum.
      const overflow = math.sliderGrid(-1e308, 1e308, 1);
      const whole = { low: math.gridValue(overflow, 0), high: math.lastValue(overflow) };

      // Fine grids that render one number for more indexes than the fixed probes try: the
      // searches over every index find the next distinct value, where the probes find none.
      const plateau = math.multipleGrid(-1, -0.5, 5.7e-17, 0);
      const fine = math.multipleGrid(1e9, 1e9 + 1, 1e-8, 0);
      const fineScalar = math.sliderGrid(1e9, 1e9 + 1, 1e-8);
      const searches = [
        math.valueAbove(plateau, -0.75),
        math.searchAbove(plateau, -0.75),
        math.searchBelow(plateau, -0.75),
        math.valueAbove(fine, 1e9),
        math.searchAbove(fine, 1e9),
        math.valueBelow(fine, 1e9 + 1),
        math.searchBelow(fine, 1e9 + 1),
        math.searchAbove(fine, 1e9 + 1),
        math.searchBelow(fine, 1e9),
        // The scalar keeps its fixed probes.
        math.valueAbove(fineScalar, 1e9),
      ];
      // On -1 to 0.1 by 1.3e-16 the last allowed value stays at or below the maximum.
      const capped = math.multipleGrid(-1, 0.1, 1.3e-16, 0);
      const cappedRun = math.thumbRun(capped, gap(0, 1.3e-16), 0, undefined);
      const cap = [
        math.lastValue(capped),
        cappedRun.high,
        math.multiplePointerValue(capped, 1, cappedRun),
        // The scalar grid is as on main.
        math.lastValue(math.sliderGrid(-1, 0.1, 1.3e-16)),
      ];

      // A pointer at either end of the Track takes exactly the end value for several thumbs, so the
      // nearest-Thumb ranking neither overflows nor rounds inward; a raw value at or above the top
      // allowed value snaps to it.
      const nearest = (pointer, values) => {
        try {
          const exact = math.decimalOf(pointer);
          let best = 0;

          for (let index = 1; index < values.length; index++) {
            const order = math.decimalCompare(
              math.decimalDistance(exact, math.decimalOf(values[index])),
              math.decimalDistance(exact, math.decimalOf(values[best])),
            );

            if (order < 0 || (order === 0 && values[index] > values[best])) {
              best = index;
            }
          }

          return best;
        } catch (error) {
          return String(error);
        }
      };
      const overflowing = math.multipleGrid(3 * 2 ** 970, Number.MAX_VALUE, 1e307, 0);
      const inward = math.multipleGrid(-0.2, 0.5, 1e-16, 0);
      const top = math.multipleGrid(0, 2, 2.7e-16, 0);
      const topRun = math.thumbRun(top, gap(0, 2.7e-16), 0, undefined);
      const edges = [
        nearest(math.trackValue(overflowing, 1), [1e307, 1e308]),
        nearest(math.trackValue(inward, 1), [0.4999999999999999, 0.5]),
        math.trackValue(inward, -0.5),
        math.multiplePointerValue(top, 1, topRun),
        math.multiplePointerValue(top, 1.001, topRun),
        // The scalar keeps its pointer value.
        math.pointerValue(math.sliderGrid(0, 2, 2.7e-16), 1, topRun),
      ];

      // Several thumbs snap by exact decimal distance: 150 px of a 400 px Track on 0 to 1.2 by
      // 0.3 is 0.44999999999999996, nearer 0.3, which the index quotient rounds up to 0.6. Their
      // last index reaches past the scalar's estimate when the next index still renders at or
      // below the maximum: on -1.3 to 2 by 4.1e-16 the top value is 2.
      const coarse = math.multipleGrid(0, 1.2, 0.3, 0);
      const reach = math.multipleGrid(-1.3, 2, 4.1e-16, 0);
      const reachRun = math.thumbRun(reach, gap(0, 4.1e-16), 0, undefined);
      const exact = [
        math.snapValue(coarse, math.trackValue(coarse, 150 / 400)),
        math.multiplePointerValue(coarse, 150 / 400, { low: 0, high: 1.2 }),
        math.lastValue(reach),
        reachRun.high,
        math.multiplePointerValue(reach, 1, reachRun),
        // The scalar keeps its snap and last value.
        math.nearestValue(math.sliderGrid(0, 1.2, 0.3), 0.44999999999999996),
        math.lastValue(math.sliderGrid(-1.3, 2, 4.1e-16)),
      ];

      parentPort.postMessage({
        exact,
        edges,
        searches,
        cap,
        overflow: math.pointerValue(overflow, -0.1, whole),
        multiple,
        decimal: [
          math.valueAbove(decimal, 0.3),
          math.valueBelow(decimal, 0.3),
          math.valueAbove(decimal, 1),
          math.valueBelow(decimal, 0),
        ],
        huge: [huge.last, math.valueAbove(huge, 1e16), math.valueBelow(huge, 1e16)],
        sparse: [math.valueAbove(sparse, 2 ** 55), math.valueBelow(sparse, 2 ** 55)],
      });
    });
  `,
  { eval: true, workerData: math },
);
const timer = setTimeout(() => {
  void worker.terminate();
}, bound);
const [message] = await Promise.race([
  once(worker, "message"),
  once(worker, "exit").then(([code]) => {
    throw new Error(`The grid searches didn't finish within ${bound} ms (worker exit ${code}).`);
  }),
]);

clearTimeout(timer);
await worker.terminate();

assert.deepEqual(message.decimal, [0.4, 0.2, null, null], "ordinary decimal neighbours");
assert.deepEqual(
  message.huge,
  [1e16, null, 9999999999999998],
  "at 1e16 nothing representable lies above; below, the next representable allowed value",
);
assert.deepEqual(
  message.sparse,
  [null, null],
  "at 2^55 with step 1, no representable allowed value lies within reach either way",
);

assert.deepEqual(
  message.multiple.invalid,
  [null, null, null, null, null, null, null],
  "several thumbs reject an unsafe step count, also one whose ends render distinct neighbours, a non-finite quotient, a step needing over 100 decimals, and a fractional, negative or overflowing gap",
);
assert.deepEqual(
  message.searches,
  [
    null,
    -0.7499999999999999,
    -0.7500000000000001,
    null,
    1000000000.0000001,
    null,
    1000000000.9999999,
    null,
    null,
    null,
  ],
  "past a plateau the probes find nothing and the searches find the next distinct value either way, nothing past the ends; the scalar keeps its probes",
);
assert.deepEqual(
  message.cap,
  [0.09999999999999987, 0.09999999999999987, 0.09999999999999987, 0.10000000000000009],
  "several thumbs cap the last value, the run's high end (End) and the pointer at the maximum; the scalar grid is as on main",
);
assert.equal(
  message.overflow,
  -1e308,
  "on -1e308 to 1e308 by 1, a pointer past the minimum writes the finite minimum, as on main",
);
assert.equal(message.multiple.scalar, true, "a single value keeps its grid at 0 to 2^56");
assert.deepEqual(
  message.multiple.runs,
  [
    { low: 72, high: 88 },
    null,
    null,
    null,
    { low: Number.MAX_SAFE_INTEGER, high: Number.MAX_SAFE_INTEGER },
    { low: 2e-7, high: 2e-7 },
  ],
  "an interior run; crossed neighbours and a neighbour too near either end leave none; a run at the last safe index; a run of exponent-written decimals",
);
assert.deepEqual(
  message.multiple.decimals,
  [{ low: 0, high: 0.5 }, { low: 0.7, high: 1 }, 0, 0],
  "exact decimal gaps refuse 0.6 below 0.7999999999999999 and admit 0.7 above 0.39999999999999997; 0.15 and 1.5e21 lie exactly midway",
);

assert.deepEqual(
  message.edges,
  [1, 1, -0.2, 2, 2, 1.9999999999999998],
  "a pointer at the max edge of 3·2^970 to MAX_VALUE ranks without overflowing and picks the higher Thumb, at the max edge of -0.2 to 0.5 by 1e-16 picks 0.5's Thumb, past the min edge takes the minimum, and at 100% of 0 to 2 by 2.7e-16 writes the top value 2, as past it; the scalar keeps its pointer value",
);

assert.deepEqual(
  message.exact,
  [0.3, 0.3, 2, 2, 2, 0.6, 1.9999999999999998],
  "several thumbs snap 0.44999999999999996 on 0 to 1.2 by 0.3 to the nearer 0.3, and on -1.3 to 2 by 4.1e-16 reach the top value 2 for the last value, End and the pointer at 100%; the scalar keeps its snap and last value",
);

console.log("Slider grid math checks passed.");
