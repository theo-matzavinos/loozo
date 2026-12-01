import type { Signal } from "@angular/core";
import type { SliderPart } from "./slider-context";
import type { SliderGrid, SliderRun } from "./slider-math";

/**
 * A press on Thumbs stacked at one rendered position, waiting for a move to pick the one that
 * moves. Replaced, never mutated, so a move can tell whether it changed during a focus.
 */
export interface SliderPending {
  /** The stack's shared rendered value. */
  readonly position: number;
  /** The Thumb the press focused; it owns the gesture until the pending press resolves. */
  readonly thumb: SliderPart;
}

/** What a press focuses, and whether it grabbed that Thumb or the Track. */
export interface SliderPress {
  readonly thumb: SliderPart | null;
  readonly direct: boolean;
  readonly pending: SliderPending | null;
}

/** A pending press's resolution: the Thumb that moves and its admitted write. */
export interface SliderHandoff {
  readonly thumb: SliderPart;
  readonly index: number;
  readonly value: number;
}

/** What the Context lends a root's slots: its Thumbs that have a value, and each slot's rendered value. */
export interface SliderSlotsHost {
  /** The registered Thumbs with a value, in slot order. */
  readonly paired: Signal<readonly SliderPart[]>;
  /** A slot's rendered value: clamped to the range, or as it is under an invalid configuration. */
  now(index: number): number;
  /** Whether the root is destroyed. */
  destroyed(): boolean;
}

/**
 * @internal The part of the Slider's behaviour that differs between one value and several, which
 * each root's model supplies: how Thumbs are ordered, the values a slot may take, its ARIA
 * bounds, what a press focuses, when a press waits on stacked Thumbs and how it hands off, and
 * how `focus()` picks a Thumb. The Context owns everything else, once.
 */
export interface SliderSlots {
  /** The registered Thumbs in slot order. */
  order(parts: readonly SliderPart[]): readonly SliderPart[];

  /** The allowed values a slot may take on the current grid; null while there are none. */
  run(index: number): SliderRun | null;

  /** A slot's `aria-valuemin` and `aria-valuemax`. */
  bounds(index: number): readonly [number, number];

  /**
   * What a press focuses, chosen without writing, or null for a press that does nothing.
   * @param hit - The Thumb with a value the press landed in, if any.
   * @param readPosition - Reads the pointer's position now, 0 at `min` and 1 at `max`, unclamped;
   *   null without Track geometry or a valid grid.
   */
  press(hit: SliderPart | undefined, readPosition: () => number | null): SliderPress | null;

  /**
   * After the press's focus, a Track press whose write is refused or changes nothing: the
   * pending press it becomes, or null for an ordinary drag.
   */
  stuck(thumb: SliderPart, index: number): SliderPending | null;

  /** The write a pending press resolves to at the pointer's position, or null to keep waiting. */
  handoff(pending: SliderPending, position: number): SliderHandoff | null;

  /**
   * The allowed value next to a rendered value, above it for `up` and below otherwise, or null
   * when none lies that way: what an arrow key targets.
   */
  adjacent(grid: SliderGrid, value: number, up: boolean): number | null;

  /** The value a pointer at `position` writes to a slot whose run is `run`. */
  pointerValue(grid: SliderGrid, position: number, run: SliderRun): number;

  /** Focuses a Thumb for the root's `focus()`. */
  focus(options: FocusOptions | undefined): void;
}
