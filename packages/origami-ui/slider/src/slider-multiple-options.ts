import { forwardRef } from "@angular/core";
import type { AbstractType, Provider, Signal, Type, WritableSignal } from "@angular/core";
import type { OrigamiSliderOrientation } from "./slider-options";

/**
 * Effective configuration of a Slider with several thumbs, replaced as a whole rather than merged
 * with unused defaults. Its bounds are `minValue` and `maxValue` because Signal Forms reserves
 * `min` and `max` on a `[formField]` host for number fields.
 */
export abstract class OrigamiSliderMultipleOptions {
  /**
   * Writable values, one per Thumb in DOM order; the direct directive model defaults to `[]`. Only
   * a user's key or pointer input writes it: a fresh array with one value changed to an allowed
   * one, never another value or the length. External values are never normalized or written
   * back: unordered, off-grid, out-of-range or non-finite ones are kept as they are and only
   * render clamped (a non-finite one at `minValue`).
   */
  abstract readonly value: WritableSignal<readonly number[]>;
  /** The lowest value; direct default 0. */
  abstract readonly minValue: Signal<number>;
  /**
   * The highest value; direct default 100. The last allowed value is `maxValue` only when it lies
   * on the grid of `minValue + k·step`; otherwise it is the grid value below it.
   */
  abstract readonly maxValue: Signal<number>;
  /**
   * The distance between allowed values, counted from `minValue`; direct default 1. Values are
   * rounded to the decimal places of `step` and `minValue`. A non-finite or nonpositive step, a
   * non-finite bound, `minValue ≥ maxValue`, a step count that isn't a safe integer and a `step`
   * or `minValue` with more than 100 decimal places are an invalid configuration: it isn't
   * validated, every Thumb renders at 0% and every user write is dropped.
   */
  abstract readonly step: Signal<number>;
  /**
   * The least distance between neighbouring Thumbs, in whole steps; direct default 0, which lets
   * Thumbs share a value. A negative, fractional or non-finite count is an invalid configuration.
   */
  abstract readonly minStepsBetweenThumbs: Signal<number>;
  /**
   * Blocks key and pointer input and removes every Thumb's tab stop; default false. External
   * writes remain authoritative.
   */
  abstract readonly disabled: Signal<boolean>;
  /**
   * The axis keys and the pointer follow; direct default `horizontal`. `vertical` puts
   * `minValue` at the Track's bottom edge, and ArrowLeft and ArrowRight no longer swap in
   * right-to-left text. Any other value is horizontal.
   */
  abstract readonly orientation: Signal<OrigamiSliderOrientation>;

  /**
   * Replaces the Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiSliderMultipleOptions> | AbstractType<OrigamiSliderMultipleOptions>,
  ): Provider {
    return { provide: OrigamiSliderMultipleOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply value, minValue, maxValue,
   *   step, minStepsBetweenThumbs, disabled and orientation.
   * @returns A local provider. Ordinary writable signals do not emit an unused directive model's output.
   */
  static provideFactory(factory: () => OrigamiSliderMultipleOptions): Provider {
    return { provide: OrigamiSliderMultipleOptions, useFactory: factory };
  }
}
