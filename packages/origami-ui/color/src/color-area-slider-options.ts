import { forwardRef } from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";

/** Effective Color area slider configuration, replaced as a whole. */
export abstract class OrigamiColorAreaSliderOptions {
  /**
   * The axis the slider edits: `x` (saturation) or `y` (brightness or lightness); required on the
   * directive. Read once when the slider registers with its area and fixed from then on.
   */
  abstract readonly axis: Signal<"x" | "y">;

  /**
   * Replaces Color area slider Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiColorAreaSliderOptions> | AbstractType<OrigamiColorAreaSliderOptions>,
  ): Provider {
    return { provide: OrigamiColorAreaSliderOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all Color area slider Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply `axis`.
   * @returns A local provider.
   */
  static provideFactory(factory: () => OrigamiColorAreaSliderOptions): Provider {
    return { provide: OrigamiColorAreaSliderOptions, useFactory: factory };
  }
}
