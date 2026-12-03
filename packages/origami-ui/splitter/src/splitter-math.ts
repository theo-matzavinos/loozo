import type { OrigamiSplitterLayout } from "./splitter-options";

/**
 * The layout's entry for `key`: an own property holding a finite number. An inherited, missing
 * or non-finite entry counts as absent.
 */
export function layoutEntry(layout: OrigamiSplitterLayout, key: string): number | undefined {
  if (!Object.hasOwn(layout, key)) {
    return undefined;
  }

  const entry: unknown = layout[key];

  if (typeof entry === "number" && Number.isFinite(entry)) {
    return entry;
  }

  return undefined;
}

/**
 * A new record of the layout's own string-keyed entries, as they are, enumerable or not (the
 * entries `layoutEntry` reads), with `sizes` set over them. Keys are defined, not assigned, so a
 * `__proto__` key is an ordinary key.
 */
export function overlayLayout(
  layout: OrigamiSplitterLayout,
  sizes: Iterable<readonly [string, number]>,
): OrigamiSplitterLayout {
  const entries = new Map<string, number>();

  for (const key of Object.getOwnPropertyNames(layout)) {
    entries.set(key, layout[key]);
  }

  for (const [key, size] of sizes) {
    entries.set(key, size);
  }

  return Object.fromEntries(entries);
}

/** A panel's resize constraints, in percent of the panel space. */
export interface SplitterBounds {
  readonly min: number;
  readonly max: number;
  readonly collapsible: boolean;
  readonly collapsedSize: number;
}

/** The two sizes a write gives a Handle's primary panel and its peer. */
export interface SplitterSizes {
  readonly primary: number;
  readonly peer: number;
}

/**
 * How far apart two sizes may be and still count as one size, in points: far above the residue
 * of float arithmetic on percentages and far below any authored difference.
 */
export const SIZE_TOLERANCE = 1e-9;

/**
 * What a Handle can write for its pair, whose sizes hold `total`: the interval of primary sizes
 * where both panels stay expanded, null when there is none, and the collapse points, in
 * ascending primary order, where a collapsed panel gets exactly its collapsed size and the other
 * the rest. Every size is written through `snap`.
 */
export interface SplitterReach {
  readonly total: number;
  readonly primary: SplitterBounds;
  readonly peer: SplitterBounds;
  readonly expanded: SplitterInterval | null;
  readonly points: readonly SplitterSizes[];
  /** Whether the primary panel is the one after the Handle, so ties resolve in element order. */
  readonly primaryAfter: boolean;
}

const NO_BOUNDS: SplitterBounds = {
  min: Number.NaN,
  max: Number.NaN,
  collapsible: false,
  collapsedSize: 0,
};

/** The reach of an unpaired Handle: nothing. */
export const NO_REACH: SplitterReach = {
  total: Number.NaN,
  primary: NO_BOUNDS,
  peer: NO_BOUNDS,
  expanded: null,
  points: [],
  primaryAfter: false,
};

/** A nonempty interval; an open end is excluded, with every size within the tolerance of it. */
export interface SplitterInterval {
  readonly low: number;
  readonly lowOpen: boolean;
  readonly high: number;
  readonly highOpen: boolean;
}

// Every tolerant comparison is one subtraction against the tolerance, so a size the snap leaves
// alone is never admitted by the bounds check, nor the reverse.
function atMost(a: number, b: number): boolean {
  return a - b <= SIZE_TOLERANCE;
}

function near(a: number, b: number): boolean {
  return atMost(a, b) && atMost(b, a);
}

/**
 * The size a write gives the panel for `value`: the panel's collapsed size, else its `min` or
 * `max` that is itself expanded, when `value` is within the tolerance of it, in that order; else
 * `value`. A bound that renders collapsed is never a target, so an expanded size never snaps
 * onto a collapsed one.
 */
function snap(bounds: SplitterBounds, value: number): number {
  const sizes = [bounds.min, bounds.max].filter((bound) => !rendersCollapsed(bounds, bound));

  if (bounds.collapsible) {
    sizes.unshift(bounds.collapsedSize);
  }

  return sizes.find((size) => near(value, size)) ?? value;
}

/**
 * Whether `value` is an expanded size of the panel: within `[min, max]` and not collapsed, each
 * within the tolerance, so a `min` above `max` by less than it leaves one size. A `NaN` anywhere
 * is never expanded.
 */
export function expandedAt(bounds: SplitterBounds, value: number): boolean {
  return atMost(bounds.min, value) && atMost(value, bounds.max) && !rendersCollapsed(bounds, value);
}

/**
 * Whether a write would give the pair these sizes as they are: each one is left alone by `snap`
 * and is expanded or exactly its collapsed size. The solver can return a press's primary size for
 * a peer just outside its bounds, when the primary snaps back to its own bound at the edge of the
 * tolerance, so the drag's same-state check alone doesn't refuse it.
 */
export function canonicalSizes(reach: SplitterReach, sizes: SplitterSizes): boolean {
  const written = (bounds: SplitterBounds, size: number): boolean =>
    snap(bounds, size) === size &&
    (expandedAt(bounds, size) || (bounds.collapsible && size === bounds.collapsedSize));

  return written(reach.primary, sizes.primary) && written(reach.peer, sizes.peer);
}

/**
 * Whether a panel renders no area at `size`: at or below 0 within the tolerance, or not finite,
 * which `--og-splitter-size` renders as 0. Collapsed or not, such a panel is `inert`.
 */
export function rendersEmpty(size: number): boolean {
  return !Number.isFinite(size) || atMost(size, 0);
}

/**
 * Whether a panel renders collapsed at `size`: collapsible and at or below its collapsed size,
 * within the tolerance, `data-collapsed`.
 */
export function rendersCollapsed(
  bounds: Pick<SplitterBounds, "collapsible" | "collapsedSize">,
  size: number,
): boolean {
  return bounds.collapsible && atMost(size, bounds.collapsedSize);
}

/**
 * The reach of a primary panel whose pair holds `total`. Sizes within `SIZE_TOLERANCE` of each
 * other are one size, so the interval's ends, projected from the peer's bounds by subtraction,
 * agree with the authored bounds and the collapse points, with either panel as primary. A size
 * that leaves either panel between its collapsed size and its expanded range is never reachable.
 * Any non-finite input reaches nothing.
 */
export function splitterReach(
  primary: SplitterBounds,
  peer: SplitterBounds,
  total: number,
  primaryAfter = false,
): SplitterReach {
  const inputs = [
    total,
    primary.min,
    primary.max,
    primary.collapsedSize,
    peer.min,
    peer.max,
    peer.collapsedSize,
  ];

  if (!inputs.every((input) => Number.isFinite(input))) {
    return { total, primary, peer, expanded: null, points: [], primaryAfter };
  }

  // Both collapsed fill the pair: the sizes are fixed, and no size lies between the open ends.
  if (
    primary.collapsible &&
    peer.collapsible &&
    near(primary.collapsedSize + peer.collapsedSize, total)
  ) {
    const points = [{ primary: primary.collapsedSize, peer: peer.collapsedSize }];

    return { total, primary, peer, expanded: null, points, primaryAfter };
  }

  const peerAtCollapsed = total - peer.collapsedSize;
  let low = Math.max(primary.min, total - peer.max);
  let lowOpen = false;
  let high = Math.min(primary.max, total - peer.min);
  let highOpen = false;

  if (primary.collapsible && primary.collapsedSize >= low) {
    low = primary.collapsedSize;
    lowOpen = true;
  }

  if (peer.collapsible && peerAtCollapsed <= high) {
    high = peerAtCollapsed;
    highOpen = true;
  }

  // The first and last sizes the interval admits. Closed ends that cross by less than the
  // tolerance are one size: either end, written through `snap`, gives the same sizes.
  const first = lowOpen ? low + SIZE_TOLERANCE : low;
  const last = highOpen ? high - SIZE_TOLERANCE : high;
  const nonempty = lowOpen || highOpen ? first < last : first <= last + SIZE_TOLERANCE;
  const expanded = nonempty ? { low, lowOpen, high, highOpen } : null;
  const points: SplitterSizes[] = [];

  if (primary.collapsible) {
    const rest = snap(peer, total - primary.collapsedSize);

    if (expandedAt(peer, rest)) {
      points.push({ primary: primary.collapsedSize, peer: rest });
    }
  }

  if (peer.collapsible) {
    const size = snap(primary, peerAtCollapsed);

    if (expandedAt(primary, size)) {
      points.push({ primary: size, peer: peer.collapsedSize });
    }
  }

  points.sort((a, b) => a.primary - b.primary);

  return { total, primary, peer, expanded, points, primaryAfter };
}

/**
 * The sizes an expanded primary size writes, the same with either panel as primary: each panel's
 * size from `value` and the rest of the total beside it, through `snap`. When only one of them
 * snaps, the other is the rest beside the snapped one, through `snap`, so the pair keeps its
 * total; when both snap, each keeps its bound. Null when a snapped size isn't expanded, such as
 * a rest within the tolerance of the peer's collapsed size at an end the interval keeps closed:
 * that pair is a collapse point, never an expanded size.
 */
function expandedSizes(reach: SplitterReach, value: number): SplitterSizes | null {
  const rest = reach.total - value;
  let primary = snap(reach.primary, value);
  let peer = snap(reach.peer, rest);

  if (primary !== value && peer === rest) {
    peer = snap(reach.peer, reach.total - primary);
  } else if (peer !== rest && primary === value) {
    primary = snap(reach.primary, reach.total - peer);
  }

  return expandedAt(reach.primary, primary) && expandedAt(reach.peer, peer)
    ? { primary, peer }
    : null;
}

/**
 * `target` clamped into the interval, or null when that lands on an open end. A size within the
 * tolerance of an open end snaps to the collapse there, which `expandedSizes` refuses.
 */
function clampInto(interval: SplitterInterval, target: number): number | null {
  const value = Math.min(Math.max(target, interval.low), interval.high);

  if (
    (value === interval.low && interval.lowOpen) ||
    (value === interval.high && interval.highOpen)
  ) {
    return null;
  }

  return value;
}

/**
 * The reachable sizes whose primary size is nearest `target` among those `admits` accepts; on a
 * tie, distances within the tolerance included, the expanded one, then the point whose panel
 * before the Handle is smaller, so the pair is the same with either panel as primary. Null when
 * none is admitted.
 */
function nearest(
  reach: SplitterReach,
  target: number,
  admits: (primary: number) => boolean,
): SplitterSizes | null {
  let best: SplitterSizes | null = null;
  let distance = Infinity;
  let bestIsPoint = false;

  if (reach.expanded !== null) {
    const value = clampInto(reach.expanded, target);

    if (value !== null) {
      const sizes = expandedSizes(reach, value);

      if (sizes !== null && admits(sizes.primary)) {
        best = sizes;
        distance = Math.abs(sizes.primary - target);
      }
    }
  }

  // The points ascend by primary size, so a later tied point is smaller in the panel before the
  // Handle only when the primary is the one after it.
  for (const point of reach.points) {
    const offset = Math.abs(point.primary - target);
    const tied = bestIsPoint && reach.primaryAfter && near(distance, offset);

    if (admits(point.primary) && (!atMost(distance, offset) || tied)) {
      best = point;
      distance = offset;
      bestIsPoint = true;
    }
  }

  return best;
}

/**
 * The reachable sizes nearest a drag's primary `target`. A tie between an expanded size and a
 * collapse point, within the tolerance, takes the expanded one, so a panel collapses past halfway
 * between its collapse point and its nearest expanded size.
 */
export function dragTarget(reach: SplitterReach, target: number): SplitterSizes | null {
  if (!Number.isFinite(target)) {
    return null;
  }

  return nearest(reach, target, () => true);
}

/**
 * The reachable sizes whose primary size is nearest `current ± step`, strictly on that side of
 * `current` (`direction` 1 above, -1 below), or null when none lies that way, `current` isn't
 * finite, or `step` isn't finite and positive.
 */
export function stepTarget(
  reach: SplitterReach,
  current: number,
  step: number,
  direction: 1 | -1,
): SplitterSizes | null {
  if (!Number.isFinite(current) || !Number.isFinite(step) || step <= 0) {
    return null;
  }

  if (direction > 0) {
    return nearest(reach, current + step, (primary) => primary > current);
  }

  return nearest(reach, current - step, (primary) => primary < current);
}

/**
 * Enter on a collapsed primary panel: the reachable sizes nearest the first finite candidate
 * above its collapsed size, among those where the primary panel is expanded, the peer's collapse
 * point included; null when no candidate is above it or no such sizes are reachable. A candidate
 * at or below the collapsed size is skipped, never nudged.
 */
export function restoreTarget(
  reach: SplitterReach,
  primary: SplitterBounds,
  candidates: readonly number[],
): SplitterSizes | null {
  const expanded = (value: number): boolean => !rendersCollapsed(primary, value);

  for (const candidate of candidates) {
    if (!Number.isFinite(candidate) || !expanded(candidate)) {
      continue;
    }

    return nearest(reach, candidate, expanded);
  }

  return null;
}

/** Enter on an expanded primary panel: its collapse point, when it is collapsible and reachable. */
export function collapseTarget(
  reach: SplitterReach,
  primary: SplitterBounds,
): SplitterSizes | null {
  if (!primary.collapsible) {
    return null;
  }

  return reach.points.find((point) => point.primary === primary.collapsedSize) ?? null;
}

/** The reachable sizes with the lowest primary size, or null when none is reachable: Home. */
export function reachFirst(reach: SplitterReach): SplitterSizes | null {
  let best: SplitterSizes | null = null;

  if (reach.expanded !== null && !reach.expanded.lowOpen) {
    best = expandedSizes(reach, reach.expanded.low);
  }

  for (const point of reach.points) {
    if (best === null || point.primary < best.primary) {
      best = point;
    }
  }

  return best;
}

/** The reachable sizes with the highest primary size, or null when none is reachable: End. */
export function reachLast(reach: SplitterReach): SplitterSizes | null {
  let best: SplitterSizes | null = null;

  if (reach.expanded !== null && !reach.expanded.highOpen) {
    best = expandedSizes(reach, reach.expanded.high);
  }

  for (const point of reach.points) {
    if (best === null || point.primary > best.primary) {
      best = point;
    }
  }

  return best;
}
