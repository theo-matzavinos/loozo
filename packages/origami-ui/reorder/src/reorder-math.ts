import type { OrigamiReorderDirection } from "./reorder-move-options";

/**
 * The slot one step in `direction` takes the item at `from` to, in a mounted order of `count`
 * items.
 * @returns The target slot, or null when it's outside `0…count−1` or equals `from`, so the move
 *   does nothing.
 */
export function moveTarget(
  from: number,
  count: number,
  direction: OrigamiReorderDirection,
): number | null {
  let target = from;

  if (direction === "up") {
    target = from - 1;
  } else if (direction === "down") {
    target = from + 1;
  } else if (direction === "first") {
    target = 0;
  } else {
    target = count - 1;
  }

  const isOutside = target < 0 || target > count - 1;

  if (isOutside || target === from) {
    return null;
  }

  return target;
}

/**
 * The value after moving `moved` to `slot`, its final index in `mounted`, the values that have a
 * registered item, in `value`'s order. The moved value is inserted right after the mounted value
 * that ends up before it (or right before the first one at slot 0), so values without an item
 * keep their relative order; their indices shift by one where the moved value crosses them.
 * @returns A new array, or null when the move does nothing or can't be placed: `slot` is outside
 *   `0…mounted.length−1` or is `moved`'s own index, or `moved` or the anchor is missing.
 */
export function reorderedValue<T>(
  value: readonly T[],
  mounted: readonly T[],
  moved: T,
  slot: number,
): T[] | null {
  const from = indexOf(mounted, moved);
  const isOutside = slot < 0 || slot > mounted.length - 1;

  if (from === -1 || isOutside || slot === from) {
    return null;
  }

  const source = indexOf(value, moved);

  if (source === -1) {
    return null;
  }

  const others: T[] = [];

  for (const entry of mounted) {
    if (!Object.is(entry, moved)) {
      others.push(entry);
    }
  }

  const next: T[] = [];

  for (const entry of value) {
    if (!Object.is(entry, moved)) {
      next.push(entry);
    }
  }

  if (slot === 0) {
    const anchor = indexOf(next, others[0]);

    if (anchor === -1) {
      return null;
    }

    next.splice(anchor, 0, moved);

    return next;
  }

  const anchor = indexOf(next, others[slot - 1]);

  if (anchor === -1) {
    return null;
  }

  next.splice(anchor + 1, 0, moved);

  return next;
}

/**
 * The item a move of `moved` to `slot` lands beside, in a mounted order: the one it would precede,
 * or, at the last slot, the last of the others, which it would follow.
 * @returns The item and the side the move lands on, or null when `slot` is `moved`'s own index,
 *   outside `0…mounted.length−1`, or `moved` isn't mounted.
 */
export function dropNeighbour<R>(
  mounted: readonly R[],
  moved: R,
  slot: number,
): { readonly item: R; readonly side: "before" | "after" } | null {
  const from = mounted.indexOf(moved);
  const isOutside = slot < 0 || slot > mounted.length - 1;

  if (from === -1 || isOutside || slot === from) {
    return null;
  }

  // The others are `mounted` without `moved`; the one at `slot` sits at `slot + 1` past `from`.
  const otherCount = mounted.length - 1;

  if (slot < otherCount) {
    return { item: mounted[slot < from ? slot : slot + 1], side: "before" };
  }

  return { item: mounted[from === otherCount ? otherCount - 1 : otherCount], side: "after" };
}

/**
 * The items whose value `value` holds, in `value`'s order, matching with `Object.is` like the
 * write math: `0` and `-0` are different values. A value without an item is skipped; an item
 * whose value `value` doesn't hold takes no part.
 */
export function mountedOrder<T, R>(
  value: readonly T[],
  items: readonly R[],
  valueOf: (item: R) => T,
): R[] {
  // A Map matches with SameValueZero, so negative zero gets its own key.
  const negativeZero = Symbol("-0");
  const byValue = new Map<T | symbol, R>();

  for (const item of items) {
    byValue.set(keyOf(valueOf(item), negativeZero), item);
  }

  const mounted: R[] = [];

  for (const entry of value) {
    const item = byValue.get(keyOf(entry, negativeZero));

    if (item !== undefined) {
      mounted.push(item);
    }
  }

  return mounted;
}

function keyOf<T>(value: T, negativeZero: symbol): T | symbol {
  const isNegativeZero = Object.is(value, -0);

  if (isNegativeZero) {
    return negativeZero;
  }

  return value;
}

function indexOf<T>(values: readonly T[], target: T): number {
  for (let index = 0; index < values.length; index++) {
    if (Object.is(values[index], target)) {
      return index;
    }
  }

  return -1;
}

/** How close to a scroller's visible edge, in CSS pixels, a dragging pointer scrolls it. */
export const autoScrollZone = 40;

/** How far an auto-scroll at or past the edge moves per 16 ms, in CSS pixels. */
const autoScrollSpeed = 12;

/** The longest frame gap one auto-scroll step covers, so a late frame doesn't jump. */
const autoScrollGap = 48;

/**
 * How far, in CSS pixels, an auto-scroll moves in a frame `elapsed` ms long while the pointer is
 * `distance` px inside the scroller's nearer visible edge (negative past it): nothing outside
 * `autoScrollZone`, then linearly faster up to `autoScrollSpeed` per 16 ms at the edge and past
 * it. `elapsed` counts up to `autoScrollGap`.
 */
export function autoScrollDistance(distance: number, elapsed: number): number {
  if (distance >= autoScrollZone) {
    return 0;
  }

  const closeness = Math.min(1, (autoScrollZone - distance) / autoScrollZone);
  const covered = Math.min(Math.max(elapsed, 0), autoScrollGap);

  return closeness * autoScrollSpeed * (covered / 16);
}
