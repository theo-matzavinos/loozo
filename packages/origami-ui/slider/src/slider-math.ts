/**
 * A valid Slider configuration and its allowed values: `min + k·step` for every whole `k` from 0
 * to `last`, the highest one that doesn't pass `max`. Private to the Slider entry point.
 */
export interface SliderGrid {
  readonly min: number;
  readonly max: number;
  readonly step: number;
  /** Decimal places a computed value is rounded to: the most of `step`'s and `min`'s. */
  readonly precision: number;
  /** The index of the last allowed value. */
  readonly last: number;
}

/** `toFixed` accepts at most 100 fraction digits. */
const maximumPrecision = 100;

/** The decimal places a number is written with, exponent notation included (`1e-7` has 7). */
function decimals(value: number): number {
  const [mantissa = "", exponent = "0"] = String(value).toLowerCase().split("e");
  const fraction = mantissa.split(".")[1] ?? "";
  const places = fraction.length - Number(exponent);

  return Math.min(Math.max(places, 0), maximumPrecision);
}

/** Drops floating error from a computed value, such as `0.1 + 0.2`. */
function round(grid: Pick<SliderGrid, "precision">, value: number): number {
  return Number(value.toFixed(grid.precision));
}

/**
 * The allowed values of a configuration, or null for an invalid one: a non-finite bound or step,
 * `min ≥ max` or `step ≤ 0`.
 */
export function sliderGrid(min: number, max: number, step: number): SliderGrid | null {
  if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(step)) {
    return null;
  }

  if (min >= max || step <= 0) {
    return null;
  }

  const precision = Math.max(decimals(step), decimals(min));
  const draft = { min, max, step, precision, last: 0 };
  // The quotient can land just under or just over a whole number: (0.3 - 0) / 0.1 is 2.999….
  let last = Math.floor((max - min) / step);

  if (gridValue(draft, last + 1) <= max) {
    last += 1;
  }

  if (gridValue(draft, last) > max) {
    last -= 1;
  }

  return { ...draft, last };
}

/** The allowed value at an index. */
export function gridValue(grid: Omit<SliderGrid, "last">, index: number): number {
  return round(grid, grid.min + index * grid.step);
}

/** The value as rendered: clamped to `[min, max]`; a non-finite value renders as `min`. */
export function renderedValue(grid: SliderGrid, value: number): number {
  if (!Number.isFinite(value)) {
    return grid.min;
  }

  return Math.min(Math.max(value, grid.min), grid.max);
}

/** The rendered value's position in the range, 0–1. */
export function fraction(grid: SliderGrid, value: number): number {
  return (renderedValue(grid, value) - grid.min) / (grid.max - grid.min);
}

/** The allowed value nearest to a value, clamped to the first and last allowed values. */
export function nearestValue(grid: SliderGrid, value: number): number {
  const index = Math.round((value - grid.min) / grid.step);

  return gridValue(grid, Math.min(Math.max(index, 0), grid.last));
}

/**
 * How many indexes a neighbour search tries: the quotient lands at most two indexes short of the
 * neighbour, whatever its floating error.
 */
const searchLength = 3;

/**
 * The first allowed value above a rendered value, or null at or past the last one, and when no
 * representable allowed value lies above it: past 2^53 an index plus one can round back to the
 * same index.
 */
export function valueAbove(grid: SliderGrid, value: number): number | null {
  const start = Math.max(Math.floor((value - grid.min) / grid.step), 0);

  for (let offset = 0; offset < searchLength; offset += 1) {
    const index = start + offset;

    if (index > grid.last) {
      return null;
    }

    const candidate = gridValue(grid, index);

    if (candidate > value) {
      return candidate;
    }
  }

  return null;
}

/**
 * The last allowed value below a rendered value, or null at `min`, and when no representable
 * allowed value lies below it.
 */
export function valueBelow(grid: SliderGrid, value: number): number | null {
  const start = Math.min(Math.ceil((value - grid.min) / grid.step), grid.last);

  for (let offset = 0; offset < searchLength; offset += 1) {
    const index = start - offset;

    if (index < 0) {
      return null;
    }

    const candidate = gridValue(grid, index);

    if (candidate < value) {
      return candidate;
    }
  }

  return null;
}

/** PageUp and PageDown's distance: a tenth of the range in whole steps, at least one step. */
export function pageDistance(grid: SliderGrid): number {
  return Math.max(1, Math.round((grid.max - grid.min) / 10 / grid.step)) * grid.step;
}

/** The last allowed value: `max` when it lies on the grid. */
export function lastValue(grid: SliderGrid): number {
  return gridValue(grid, grid.last);
}

/**
 * The value at a position along the range, 0 at `min` and 1 at `max`, unclamped: a position past
 * either end gives a value past it, and on a span that overflows a double, an infinite one.
 */
export function positionValue(grid: SliderGrid, position: number): number {
  return grid.min + position * (grid.max - grid.min);
}

/** The allowed values one thumb may take between its neighbours: `low` to `high`, both allowed. */
export interface SliderRun {
  readonly low: number;
  readonly high: number;
}

/** A value clamped into a run. */
export function clampToRun(value: number, run: SliderRun): number {
  return Math.min(Math.max(value, run.low), run.high);
}

/**
 * The value a pointer at `position` writes to a slot whose run is `run`: the allowed value
 * nearest to the position's value, snapped first and clamped into the run after, so a position
 * past an end, also of a span that overflows a double, writes that end.
 */
export function pointerValue(grid: SliderGrid, position: number, run: SliderRun): number {
  return clampToRun(nearestValue(grid, positionValue(grid, position)), run);
}

/**
 * The pointer's raw value for several thumbs: its position clamped to the Track, with either end
 * exactly `min` or `max` rather than computed from the span, which can overflow or round inward.
 */
export function trackValue(grid: SliderGrid, position: number): number {
  if (position >= 1) {
    return grid.max;
  }

  if (position <= 0) {
    return grid.min;
  }

  return positionValue(grid, position);
}

/**
 * The allowed value nearest to a raw value for several thumbs, by exact decimal distance with
 * ties to the higher, as their press ranking compares: the index quotient can land one short on a
 * fine grid or round `0.44999999999999996` up to a tie on `0.3`'s. The ends snap to the first and
 * last allowed values.
 */
export function snapValue(grid: SliderGrid, raw: number): number {
  const top = lastValue(grid);

  if (raw >= top) {
    return top;
  }

  if (raw <= grid.min) {
    return gridValue(grid, 0);
  }

  // `raw` lies strictly between the first and last allowed values, so `index` is in `[1, last]`.
  const index = firstIndex(grid.last, (candidate) => gridValue(grid, candidate) > raw);
  const above = gridValue(grid, index);
  const below = gridValue(grid, index - 1);
  const exact = decimalOf(raw);
  const order = decimalCompare(
    decimalDistance(decimalOf(above), exact),
    decimalDistance(exact, decimalOf(below)),
  );

  return order <= 0 ? above : below;
}

/** The value a pointer at `position` writes to one of several thumbs whose run is `run`. */
export function multiplePointerValue(grid: SliderGrid, position: number, run: SliderRun): number {
  return clampToRun(snapValue(grid, trackValue(grid, position)), run);
}

/**
 * A finite number as an exact decimal, its shortest round-trip form, `String(value)` with any
 * exponent expanded: `0.7999999999999999` is that decimal, not the binary fraction nearest to it,
 * so `0.7999999999999999 − 0.5` is exactly `0.2999999999999999`. Several thumbs compare their
 * gaps and pointer distances with it.
 */
export interface SliderDecimal {
  /** The digits, signed: the value is `coefficient / 10^scale`. */
  readonly coefficient: bigint;
  /** Decimal places, never negative. */
  readonly scale: number;
}

/** A finite number's shortest round-trip decimal: `1.5e-7` has 8 places, `1e+21` none. */
export function decimalOf(value: number): SliderDecimal {
  const [mantissa = "", exponent = "0"] = String(value).split("e");
  const [whole = "", fraction = ""] = mantissa.split(".");
  const coefficient = BigInt(whole + fraction);
  const scale = fraction.length - Number(exponent);

  if (scale < 0) {
    return { coefficient: coefficient * 10n ** BigInt(-scale), scale: 0 };
  }

  return { coefficient, scale };
}

/** Both coefficients at the larger scale. */
function aligned(left: SliderDecimal, right: SliderDecimal): readonly [bigint, bigint, number] {
  const scale = Math.max(left.scale, right.scale);

  return [
    left.coefficient * 10n ** BigInt(scale - left.scale),
    right.coefficient * 10n ** BigInt(scale - right.scale),
    scale,
  ];
}

/** `left − right`, exactly. */
export function decimalDifference(left: SliderDecimal, right: SliderDecimal): SliderDecimal {
  const [a, b, scale] = aligned(left, right);

  return { coefficient: a - b, scale };
}

/** `left × right`, exactly. */
export function decimalProduct(left: SliderDecimal, right: SliderDecimal): SliderDecimal {
  return {
    coefficient: left.coefficient * right.coefficient,
    scale: left.scale + right.scale,
  };
}

/** −1, 0 or 1 as `left` is below, equal to or above `right`. */
export function decimalCompare(left: SliderDecimal, right: SliderDecimal): number {
  const [a, b] = aligned(left, right);

  if (a < b) {
    return -1;
  }

  if (a > b) {
    return 1;
  }

  return 0;
}

/** `|left − right|`, exactly. */
export function decimalDistance(left: SliderDecimal, right: SliderDecimal): SliderDecimal {
  const { coefficient, scale } = decimalDifference(left, right);

  if (coefficient < 0n) {
    return { coefficient: -coefficient, scale };
  }

  return { coefficient, scale };
}

/** How many indexes past `sliderGrid`'s last one several thumbs look for a value at or below `max`. */
const lastSlack = 4;

/**
 * The allowed values of a configuration with several thumbs, or null for an invalid one: what
 * `sliderGrid` rejects, a gap that isn't a whole number of steps from 0 up or whose size isn't
 * finite, a range whose step count isn't finite or whose last index isn't a safe integer,
 * and a `step` or `min` written with more decimal places than `gridValue` can round to. Its last
 * index is the greatest whose value renders at or below `max`.
 */
export function multipleGrid(
  min: number,
  max: number,
  step: number,
  gapSteps: number,
): SliderGrid | null {
  const grid = sliderGrid(min, max, step);

  if (grid === null) {
    return null;
  }

  // `Number.isInteger` rejects non-finite counts too.
  const isWholeGap = Number.isInteger(gapSteps) && gapSteps >= 0;

  if (!isWholeGap || !Number.isFinite(gapSteps * step)) {
    return null;
  }

  const isCountable = Number.isFinite((max - min) / step) && Number.isSafeInteger(grid.last);

  if (!isCountable) {
    return null;
  }

  const isRoundable =
    decimalOf(step).scale <= maximumPrecision && decimalOf(min).scale <= maximumPrecision;

  if (!isRoundable) {
    return null;
  }

  // On a fine grid `sliderGrid`'s one correction can leave its last index a few short of, or its
  // last value above, `max`: several thumbs take the greatest index, up to a few past it, that
  // renders at or below it.
  const ceiling = Math.min(grid.last + lastSlack, Number.MAX_SAFE_INTEGER);
  const firstAbove = firstIndex(ceiling, (index) => gridValue(grid, index) > max);

  if (firstAbove === 0) {
    return null;
  }

  return { ...grid, last: firstAbove - 1 };
}

/**
 * The first allowed value above a rendered value, searched over every index, or null when none
 * lies above: for several thumbs, whose fine grid can render one number for more indexes than
 * `valueAbove` probes.
 */
export function searchAbove(grid: SliderGrid, value: number): number | null {
  const index = firstIndex(grid.last, (candidate) => gridValue(grid, candidate) > value);

  if (index > grid.last) {
    return null;
  }

  return gridValue(grid, index);
}

/** The last allowed value below a rendered value, searched over every index, or null. */
export function searchBelow(grid: SliderGrid, value: number): number | null {
  const index = firstIndex(grid.last, (candidate) => gridValue(grid, candidate) >= value) - 1;

  if (index < 0) {
    return null;
  }

  return gridValue(grid, index);
}

/**
 * The first index in `[0, last]` where `matches` holds, or `last + 1` when it never does;
 * `matches` must be false, then true, over the indexes. At most 54 probes for a safe `last`.
 */
function firstIndex(last: number, matches: (index: number) => boolean): number {
  let low = 0;
  let high = last;

  while (low <= high) {
    const middle = low + Math.floor((high - low) / 2);

    if (matches(middle)) {
      high = middle - 1;
    } else {
      low = middle + 1;
    }
  }

  return low;
}

/**
 * The run of a thumb: the allowed values at least `gap` above the rendered `previous` neighbour
 * and at least `gap` below the rendered `next` one, compared exactly as decimals; an absent
 * neighbour doesn't bound it. Null when no allowed value qualifies, because the neighbours are
 * crossed or no grid value fits between them.
 */
export function thumbRun(
  grid: SliderGrid,
  gap: SliderDecimal,
  previous: number | undefined,
  next: number | undefined,
): SliderRun | null {
  let lowIndex = 0;
  let highIndex = grid.last;

  if (previous !== undefined) {
    const neighbour = decimalOf(previous);

    lowIndex = firstIndex(grid.last, (index) => {
      const above = decimalDifference(decimalOf(gridValue(grid, index)), neighbour);

      return decimalCompare(above, gap) >= 0;
    });
  }

  if (next !== undefined) {
    const neighbour = decimalOf(next);
    const firstTooHigh = firstIndex(grid.last, (index) => {
      const below = decimalDifference(neighbour, decimalOf(gridValue(grid, index)));

      return decimalCompare(below, gap) < 0;
    });

    highIndex = firstTooHigh - 1;
  }

  if (lowIndex > highIndex) {
    return null;
  }

  return { low: gridValue(grid, lowIndex), high: gridValue(grid, highIndex) };
}
