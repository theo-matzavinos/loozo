import { forwardRef } from "@angular/core";
import type { AbstractType, Provider, Signal, Type, WritableSignal } from "@angular/core";
import type { OrigamiColor } from "./color";
import type { OrigamiColorValueText } from "./color-slider-options";

/** Effective Color area configuration, replaced as a whole rather than merged with unused defaults. */
export abstract class OrigamiColorAreaOptions {
  /**
   * Writable colour, or null; the direct directive model defaults to null. Inside an
   * `ogColorPicker` it is ignored: the area edits the picker's colour. Only a user's key or
   * pointer input writes it.
   */
  abstract readonly value: WritableSignal<OrigamiColor | null>;
  /**
   * Blocks key and pointer input and removes both axis sliders' tab stops; default false. Inside
   * a picker the area is also disabled while the picker is.
   */
  abstract readonly disabled: Signal<boolean>;
  /**
   * The plane the area edits: `hsb`, the direct default, puts saturation on x and brightness on
   * y; `hsl` puts saturation on x and lightness on y. Any other value throws a `RangeError` when
   * the area first renders.
   */
  abstract readonly space: Signal<"hsb" | "hsl">;
  /**
   * Replaces the axis sliders' default `aria-valuetext`; `undefined`, the direct default, keeps
   * it. Called with the colour in the area's space and the axis's channel.
   */
  abstract readonly valueText: Signal<OrigamiColorValueText | undefined>;

  /**
   * Replaces Color area Options with an existing compatible concrete or abstract provider. A
   * composer under `[formField]` that provides itself must supply the very `value` model and
   * `disabled` input `[formField]` binds.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiColorAreaOptions> | AbstractType<OrigamiColorAreaOptions>,
  ): Provider {
    return { provide: OrigamiColorAreaOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all Color area Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply value, disabled, space and
   *   valueText.
   * @returns A local provider. Ordinary writable signals do not emit an unused directive model's
   *   output, and `[formField]` binds the model of the directive it finds, not the replacement.
   */
  static provideFactory(factory: () => OrigamiColorAreaOptions): Provider {
    return { provide: OrigamiColorAreaOptions, useFactory: factory };
  }
}
