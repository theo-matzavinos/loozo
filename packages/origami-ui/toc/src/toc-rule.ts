/**
 * @internal A rendered heading's position: its viewport top minus its `scroll-margin-top`, so a
 * fragment jump to it puts `top` on the root's `scroll-padding-top`.
 */
export interface TocCandidate {
  readonly id: string;
  readonly top: number;
}

/** @internal One measurement of the document scroller and its candidates. */
export interface TocMeasurement {
  /** The candidates in document order. */
  readonly candidates: readonly TocCandidate[];
  /** The resolved `scroll-padding-top`: where fragment navigation puts a heading. */
  readonly base: number;
  readonly scrollTop: number;
  /** `scrollHeight − clientHeight`; 0 or less without a scroll range. */
  readonly maxScroll: number;
}

/**
 * Absorbs fractional landings: a scroll the browser rounds to the device pixel, and a native end
 * that stops short of the integer `maxScroll`.
 */
const tolerance = 1;

const length = /^(-?\d*\.?\d+(?:e[+-]?\d+)?)px$/;
const percentage = /^(-?\d*\.?\d+(?:e[+-]?\d+)?)%$/;
const mixed = /^calc\((-?\d*\.?\d+(?:e[+-]?\d+)?)% ([+-]) (\d*\.?\d+(?:e[+-]?\d+)?)px\)$/;

/**
 * @internal Resolves a computed `scroll-padding-top` against the scrollport height: `auto`, a
 * length, a percentage, or the canonical `calc(<percentage> ± <length>)` serialization every
 * engine gives a mixed value. Anything else counts as 0. Clamped to at least 0, as the used value
 * is.
 */
export function resolveInset(value: string, height: number): number {
  let resolved = 0;
  const lengthMatch = length.exec(value);
  const percentageMatch = percentage.exec(value);
  const mixedMatch = mixed.exec(value);

  if (lengthMatch !== null) {
    resolved = Number.parseFloat(lengthMatch[1]!);
  } else if (percentageMatch !== null) {
    resolved = (Number.parseFloat(percentageMatch[1]!) / 100) * height;
  } else if (mixedMatch !== null) {
    const share = (Number.parseFloat(mixedMatch[1]!) / 100) * height;
    const offset = Number.parseFloat(mixedMatch[3]!);
    const subtracts = mixedMatch[2] === "-";

    if (subtracts) {
      resolved = share - offset;
    } else {
      resolved = share + offset;
    }
  }

  return Math.max(0, resolved);
}

/**
 * @internal The current heading: the last candidate in document order whose top is at or above
 * the line, or null when none is.
 *
 * The line is `base` plus the tolerance. Headings after the last one that can reach it by
 * scrolling (the final short sections) get a sweep: over the scroll left after that heading
 * reaches the line, the line moves down to where the last heading sits at the end, so each of them
 * passes it in turn and the last is current at the end. The sweep starts one tolerance after that
 * heading reaches the line, so a jump to it that the browser rounds up still marks it; with no
 * reachable heading, or one already past the line at the top, it starts at the top. Within the
 * tolerance of `maxScroll` counts as the end, and a fractional position past `maxScroll − 1` (the
 * native end) puts the line at least at the last reachable candidate, which the tolerance can
 * leave a fraction of a pixel below it.
 */
export function selectCurrent(measurement: TocMeasurement): string | null {
  const { candidates, base, scrollTop, maxScroll } = measurement;
  const last = candidates.at(-1);

  if (last === undefined) {
    return null;
  }

  let sweep = 0;
  let floor = Number.NEGATIVE_INFINITY;
  const scrolls = maxScroll > 0;

  if (scrolls) {
    const reachable = findLast(candidates, (candidate) => {
      const alignment = candidate.top + scrollTop - base;

      return alignment <= maxScroll + tolerance;
    });
    // Scroll sizes are integers while the position isn't, so a native end that stops short of
    // `maxScroll` is a fractional position past `maxScroll − 1`; an integer one pixel short isn't.
    const atNativeEnd = scrollTop > maxScroll - tolerance;

    // A heading counts as reachable within the tolerance, so a native end that stops a fraction
    // of a pixel short can leave the last reachable one just below the line: it has still passed.
    if (reachable !== undefined && atNativeEnd) {
      floor = reachable.top;
    }

    if (reachable !== last) {
      let start = 0;

      if (reachable !== undefined) {
        start = Math.max(0, reachable.top + scrollTop - base + tolerance);
      }

      const sweeping = scrollTop > start;

      if (sweeping) {
        const end = maxScroll - tolerance;
        const atEnd = scrollTop >= end || end <= start;
        let progress = 1;

        if (!atEnd) {
          progress = (scrollTop - start) / (end - start);
        }

        const lastTopAtEnd = last.top + scrollTop - maxScroll;

        sweep = progress * (lastTopAtEnd - base);
      }
    }
  }

  const line = Math.max(base + sweep + tolerance, floor);
  const current = findLast(candidates, (candidate) => candidate.top <= line);

  if (current === undefined) {
    return null;
  }

  return current.id;
}

function findLast(
  candidates: readonly TocCandidate[],
  matches: (candidate: TocCandidate) => boolean,
): TocCandidate | undefined {
  for (let index = candidates.length - 1; index >= 0; index -= 1) {
    const candidate = candidates[index]!;

    if (matches(candidate)) {
      return candidate;
    }
  }

  return undefined;
}
