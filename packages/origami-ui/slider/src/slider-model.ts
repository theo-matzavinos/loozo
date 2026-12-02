import type { Signal } from "@angular/core";
import type { SliderGrid } from "./slider-math";
import type { OrigamiSliderOrientation } from "./slider-options";
import type { SliderSlots, SliderSlotsHost } from "./slider-slots";

/** The form ARIA a root that is its Field's group control manages on each of its Thumbs. */
export interface SliderGroupMembership {
  /** Whether the root is its nearest Field's registered control. */
  readonly managed: Signal<boolean>;
  /** `"true"` while the Field shows its errors. */
  readonly invalid: Signal<string | null>;
  /** `"true"` while the bound field is readonly. */
  readonly readonly: Signal<string | null>;
}

/**
 * @internal What the Slider's Context reads from and writes to its root: the values by Thumb
 * index and the root's configuration, every member reading the root's Options lazily, never while
 * the Context, State or a composer is being constructed.
 */
export abstract class SliderModel {
  /**
   * `one`: a single value, slot 0, that exists with or without a registered Thumb; a second Thumb
   * fails and the Thumb joins its Field itself. `many`: one value per Thumb in DOM order, a Thumb
   * without a value is inert and the root is its Field's group control.
   */
  abstract readonly kind: "one" | "many";
  /** The values by Thumb index, as they are. */
  abstract readonly values: Signal<readonly number[]>;
  /** The effective lowest value. */
  abstract readonly min: Signal<number>;
  /** The effective highest value. */
  abstract readonly max: Signal<number>;
  /** The allowed values, or null for an invalid configuration. */
  abstract readonly grid: Signal<SliderGrid | null>;
  abstract readonly disabled: Signal<boolean>;
  abstract readonly orientation: Signal<OrigamiSliderOrientation>;
  /** The root's Field group membership for `many`; null for `one`, whose Thumb joins itself. */
  abstract readonly group: SliderGroupMembership | null;

  /** The rules that differ between one value and several, over the Context's Thumbs and slots. */
  abstract slots(host: SliderSlotsHost): SliderSlots;

  /** Writes one slot's value, leaving every other slot and the length as they are. */
  abstract write(index: number, value: number): void;

  /**
   * Emits a commit on the root's and its State's `valueCommit`: the effective value as it is,
   * read once for every subscriber.
   */
  abstract commit(): void;

  /** Completes `valueCommit`, also during a delivery, once the root is destroyed. */
  abstract complete(): void;
}
