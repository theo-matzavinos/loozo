import { forwardRef } from "@angular/core";
import type { AbstractType, Provider, Signal, Type, WritableSignal } from "@angular/core";
import type { OrigamiSliderOrientation } from "@loozo/origami-ui/slider";
import type { OrigamiColor, OrigamiColorChannel, OrigamiColorSpace } from "./color";

/**
 * Replaces a colour part's default `aria-valuetext`: called with the colour converted to the
 * space the part edits (the null base, `hsb(0 0% 0%)`, while the value is null), and the channel
 * the part edits. `color.get(channel)` is the channel unrounded: the part's value, except that a
 * Thumb snaps a converted value within floating error of a stop to that stop.
 */
export type OrigamiColorValueText = (color: OrigamiColor, channel: OrigamiColorChannel) => string;

/** Effective Color slider configuration, replaced as a whole rather than merged with unused defaults. */
export abstract class OrigamiColorSliderOptions {
  /**
   * Writable colour, or null; the direct directive model defaults to null. Inside an
   * `ogColorPicker` it is ignored: the slider edits the picker's colour. Only a user's key or
   * pointer input writes it.
   */
  abstract readonly value: WritableSignal<OrigamiColor | null>;
  /**
   * Blocks key and pointer input and removes the Thumb's tab stop; default false. Inside a
   * picker the slider is also disabled while the picker is.
   */
  abstract readonly disabled: Signal<boolean>;
  /** The channel the slider edits; required on the directive. */
  abstract readonly channel: Signal<OrigamiColorChannel>;
  /**
   * The edit space of the channel; `undefined`, the direct default, means `rgb` for red, green
   * and blue, `hsl` for lightness and `hsb` for hue, saturation, brightness and alpha. A channel
   * outside the space, such as hue in `rgb`, throws a `RangeError` when the slider first renders.
   */
  abstract readonly space: Signal<OrigamiColorSpace | undefined>;
  /** The axis, as `ogSlider`'s; direct default `horizontal`. */
  abstract readonly orientation: Signal<OrigamiSliderOrientation>;
  /** Replaces the Thumb's default `aria-valuetext`; `undefined`, the direct default, keeps it. */
  abstract readonly valueText: Signal<OrigamiColorValueText | undefined>;

  /**
   * Replaces Color slider Options with an existing compatible concrete or abstract provider. A
   * composer under `[formField]` that provides itself must supply the very `value` model and
   * `disabled` input `[formField]` binds.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiColorSliderOptions> | AbstractType<OrigamiColorSliderOptions>,
  ): Provider {
    return { provide: OrigamiColorSliderOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all Color slider Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply value, disabled, channel,
   *   space, orientation and valueText.
   * @returns A local provider. Ordinary writable signals do not emit an unused directive model's
   *   output, and `[formField]` binds the model of the directive it finds, not the replacement.
   */
  static provideFactory(factory: () => OrigamiColorSliderOptions): Provider {
    return { provide: OrigamiColorSliderOptions, useFactory: factory };
  }
}
