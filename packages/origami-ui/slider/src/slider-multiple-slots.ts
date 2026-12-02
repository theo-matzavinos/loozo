import type { Signal } from "@angular/core";
import { ɵdocumentOrder } from "@loozo/origami-ui/collection";
import type { SliderPart } from "./slider-context";
import {
  clampToRun,
  decimalCompare,
  decimalDistance,
  decimalOf,
  decimalProduct,
  multiplePointerValue,
  searchAbove,
  searchBelow,
  snapValue,
  thumbRun,
  trackValue,
  valueAbove,
  valueBelow,
} from "./slider-math";
import type { SliderGrid, SliderRun } from "./slider-math";
import type {
  SliderHandoff,
  SliderPending,
  SliderPress,
  SliderSlots,
  SliderSlotsHost,
} from "./slider-slots";

/** What the several-thumbs rules read from their model. */
export interface SliderMultipleSlotsSource {
  readonly values: Signal<readonly number[]>;
  readonly grid: Signal<SliderGrid | null>;
  readonly min: Signal<number>;
  readonly max: Signal<number>;
  readonly step: Signal<number>;
  readonly gapSteps: Signal<number>;
}

/** −1, 0 or 1 as `value` lies below, at or above `position`. */
function side(value: number, position: number): number {
  return Math.sign(value - position);
}

/**
 * @internal `ogSliderMultiple`'s slots: one value per Thumb in DOM order, each between its
 * neighbours' rendered values plus the gap, compared exactly as decimals. A Track press moves
 * the Thumb nearest to the pointer's raw value, ties to the higher; a press on Thumbs stacked at
 * one value waits for the first move that the stack's end Thumb on that side can make.
 */
export class SliderMultipleSlots implements SliderSlots {
  readonly #source: SliderMultipleSlotsSource;
  readonly #host: SliderSlotsHost;

  constructor(source: SliderMultipleSlotsSource, host: SliderSlotsHost) {
    this.#source = source;
    this.#host = host;
  }

  order(parts: readonly SliderPart[]): readonly SliderPart[] {
    return [...parts].sort((left, right) => ɵdocumentOrder(left.element, right.element));
  }

  /** Between the neighbours' rendered values, at least the gap from each; a missing neighbour doesn't bound. */
  run(index: number): SliderRun | null {
    const grid = this.#source.grid();

    if (grid === null) {
      return null;
    }

    const values = this.#source.values();
    let previous: number | undefined;
    let next: number | undefined;

    if (index > 0) {
      previous = this.#host.now(index - 1);
    }

    if (index < values.length - 1) {
      next = this.#host.now(index + 1);
    }

    const gap = decimalProduct(decimalOf(this.#source.gapSteps()), decimalOf(this.#source.step()));

    return thumbRun(grid, gap, previous, next);
  }

  /**
   * On a valid grid, the run's ends and the slot's own value; only that value while the run is
   * empty. Under an invalid configuration, the bounds as configured.
   */
  bounds(index: number): readonly [number, number] {
    if (this.#source.grid() === null) {
      return [this.#source.min(), this.#source.max()];
    }

    const now = this.#host.now(index);
    const run = this.run(index);

    if (run === null) {
      return [now, now];
    }

    return [Math.min(run.low, now), Math.max(run.high, now)];
  }

  /**
   * Nothing without a Thumb that has a value. A press on a Thumb grabs it, and one on a stack
   * grabs its first Thumb, pending. On the Track it picks the Thumbs nearest to the pointer's raw
   * value, ties to the higher, and of them the last when the snapped value lies above, the first
   * when below, and the first, pending, when it lies on a stack.
   */
  press(hit: SliderPart | undefined, readPosition: () => number | null): SliderPress | null {
    const paired = this.#host.paired();
    const first = paired[0];

    if (first === undefined) {
      return null;
    }

    const grid = this.#source.grid();

    if (hit !== undefined) {
      if (grid === null) {
        return { thumb: hit, direct: true, pending: null };
      }

      return this.#grab(hit, this.#host.now(paired.indexOf(hit)), true);
    }

    const at = readPosition();

    if (grid === null || at === null) {
      return { thumb: first, direct: false, pending: null };
    }

    const pointer = trackValue(grid, at);

    const exact = decimalOf(pointer);
    let position = this.#host.now(0);

    for (let index = 1; index < paired.length; index++) {
      const candidate = this.#host.now(index);
      const order = decimalCompare(
        decimalDistance(exact, decimalOf(candidate)),
        decimalDistance(exact, decimalOf(position)),
      );

      if (order < 0 || (order === 0 && candidate > position)) {
        position = candidate;
      }
    }

    const stack = this.#stackAt(position);
    const snapped = snapValue(grid, pointer);
    const last = stack[stack.length - 1] ?? first;

    if (snapped > position) {
      return { thumb: last, direct: false, pending: null };
    }

    if (snapped < position) {
      return { thumb: stack[0] ?? first, direct: false, pending: null };
    }

    return this.#grab(stack[0] ?? first, position, false);
  }

  /** Pending when two or more Thumbs share the Thumb's rendered value. */
  stuck(thumb: SliderPart, index: number): SliderPending | null {
    const position = this.#host.now(index);

    if (this.#stackAt(position).length < 2) {
      return null;
    }

    return { position, thumb };
  }

  /**
   * The raw value's side of the stack, the snapped value strictly on that side, the stack's end
   * Thumb on that side and its run's clamp of the snapped value, which must change the value and
   * stay strictly on that side.
   */
  handoff(pending: SliderPending, position: number): SliderHandoff | null {
    const grid = this.#source.grid();

    if (grid === null) {
      return null;
    }

    const raw = trackValue(grid, position);

    const direction = side(raw, pending.position);
    const snapped = snapValue(grid, raw);

    if (direction === 0 || side(snapped, pending.position) !== direction) {
      return null;
    }

    const stack = this.#stackAt(pending.position);
    let thumb = stack[0];

    if (direction > 0) {
      thumb = stack[stack.length - 1];
    }

    if (thumb === undefined) {
      return null;
    }

    const index = this.#host.paired().indexOf(thumb);
    const run = this.run(index);

    if (run === null) {
      return null;
    }

    const value = clampToRun(snapped, run);
    const isWrite =
      value !== this.#source.values()[index] && side(value, pending.position) === direction;

    if (!isWrite) {
      return null;
    }

    return { thumb, index, value };
  }

  /** Exact at either end of the Track and at the top allowed value. */
  pointerValue(grid: SliderGrid, position: number, run: SliderRun): number {
    return multiplePointerValue(grid, position, run);
  }

  /**
   * The fixed probes around the value, then, when they find nothing, a search over every index:
   * a fine grid can render one number for more indexes than they probe.
   */
  adjacent(grid: SliderGrid, value: number, up: boolean): number | null {
    if (up) {
      return valueAbove(grid, value) ?? searchAbove(grid, value);
    }

    return valueBelow(grid, value) ?? searchBelow(grid, value);
  }

  /**
   * The first Thumb with a value, in DOM order, that takes focus. A Thumb that is, or contains,
   * the focused element ends the search without being focused again; so does any focus change
   * during an attempt, such as the Thumb taking focus or a focus listener moving it elsewhere.
   */
  focus(options: FocusOptions | undefined): void {
    for (const { element } of this.#host.paired()) {
      if (this.#host.destroyed()) {
        return;
      }

      const document = element.ownerDocument;
      const before = document.activeElement;
      const holdsFocus = before !== null && element.contains(before);

      // A Thumb that is, or contains, the focused element keeps it as it is.
      if (holdsFocus) {
        return;
      }

      let focusMoved = false;
      const moved = (): void => {
        focusMoved = true;
      };

      document.addEventListener("focusin", moved, true);

      try {
        element.focus(options);
      } finally {
        document.removeEventListener("focusin", moved, true);
      }

      const activeChanged = document.activeElement !== before;

      if (focusMoved || activeChanged) {
        return;
      }
    }
  }

  /** A press on a Thumb, or on the Track at its position: pending when Thumbs are stacked there. */
  #grab(thumb: SliderPart, position: number, direct: boolean): SliderPress {
    const stack = this.#stackAt(position);
    const first = stack[0];

    if (stack.length > 1 && first !== undefined) {
      return { thumb: first, direct, pending: { position, thumb: first } };
    }

    return { thumb, direct, pending: null };
  }

  /** The Thumbs with a value rendered at `position`, in DOM order. */
  #stackAt(position: number): SliderPart[] {
    const stack: SliderPart[] = [];
    const paired = this.#host.paired();

    for (let index = 0; index < paired.length; index++) {
      const part = paired[index];

      if (part !== undefined && this.#host.now(index) === position) {
        stack.push(part);
      }
    }

    return stack;
  }
}
