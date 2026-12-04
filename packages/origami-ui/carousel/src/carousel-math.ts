/**
 * @internal Carousel's framework-free arithmetic, which no entry point exports: steps, rotation
 * delays and rule G's offsets. `carousel-checks.mjs` runs it in Node.
 */

/** The largest delay `setTimeout` honours. */
export const maxDelay = 2 ** 31 - 1;

/**
 * The index a step of `delta` reaches from `index` among `count` slides, wrapping with `wrap`, or
 * -1 with no destination: an end without wrap, or fewer than two slides.
 */
export function stepIndex(index: number, count: number, delta: 1 | -1, wrap: boolean): number {
  if (index < 0 || count < 2) {
    return -1;
  }

  const next = index + delta;

  if (wrap) {
    return (next + count) % count;
  }

  return next >= 0 && next < count ? next : -1;
}

/** The effective rotation delay: a finite interval above 0, clamped to `maxDelay`, else null. */
export function rotationDelay(interval: number | null): number | null {
  if (interval === null || !Number.isFinite(interval) || interval <= 0) {
    return null;
  }

  return Math.min(interval, maxDelay);
}

/** A slide's and the viewport's measured edges, for rule G. */
export interface SnapMeasure {
  readonly slideLeft: number;
  readonly slideRight: number;
  readonly viewportLeft: number;
  readonly viewportRight: number;
  /** The viewport's border width on its inline-start side. */
  readonly borderStart: number;
  /** The computed `scroll-padding-inline-start`, in px; 0 when it isn't a length. */
  readonly paddingStart: number;
  /** The logical scroll offset: `scrollLeft`, negated under RTL. */
  readonly offset: number;
  /** `scrollWidth − clientWidth`. */
  readonly maxOffset: number;
  readonly rtl: boolean;
  /** Rendered px per layout px along the inline axis, from an ancestor's scale; 1 when unscaled. */
  readonly scale: number;
}

/**
 * Rule G: the logical offset that puts the slide's inline start at the snapport's start, measured
 * from the viewport's padding edge, clamped to `[0, maxOffset]`.
 */
export function snapOffsetOf(measure: SnapMeasure): number {
  const rendered = measure.rtl
    ? measure.viewportRight - measure.slideRight
    : measure.slideLeft - measure.viewportLeft;
  // Rects are rendered px, scroll offsets and computed lengths layout px.
  const delta = rendered / measure.scale - measure.borderStart;
  const start = delta + measure.offset - measure.paddingStart;

  return Math.max(0, Math.min(start, Math.max(0, measure.maxOffset)));
}

/** The index of the offset nearest `offset`, ties to the earlier; -1 with none. */
export function nearestOf(offsets: readonly number[], offset: number): number {
  let best = -1;
  let distance = Infinity;

  for (let index = 0; index < offsets.length; index++) {
    const error = Math.abs(offsets[index] - offset);

    if (error < distance) {
      best = index;
      distance = error;
    }
  }

  return best;
}
