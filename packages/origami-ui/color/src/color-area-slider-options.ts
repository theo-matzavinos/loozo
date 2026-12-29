import type { Provider, Signal } from "@angular/core";
import { ɵReplaceableOptions } from "@loozo/origami-ui/utils";

/** Effective Color area slider configuration, replaced as a whole. */
export abstract class OrigamiColorAreaSliderOptions extends ɵReplaceableOptions {
  /**
   * The axis the slider edits: `x` (saturation) or `y` (brightness or lightness); required on the
   * directive. Read once when the slider registers with its area and fixed from then on.
   */
  abstract readonly axis: Signal<"x" | "y">;

  /**
   * Replaces all Color area slider Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply `axis`.
   * @returns A local provider.
   */
  static provideFactory(factory: () => OrigamiColorAreaSliderOptions): Provider {
    return { provide: OrigamiColorAreaSliderOptions, useFactory: factory };
  }
}
