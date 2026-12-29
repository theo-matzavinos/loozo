import type { Provider, Signal } from "@angular/core";
import { ɵReplaceableOptions } from "@loozo/origami-ui/utils";
import type { OrigamiColor } from "./color";

/** Effective Color swatch configuration. */
export abstract class OrigamiColorSwatchOptions extends ɵReplaceableOptions {
  /** The colour the preview shows, or null for none: `--og-color` is then `initial`. */
  abstract readonly color: Signal<OrigamiColor | null>;

  /**
   * Replaces the Color swatch Options.
   * @param factory - Executes in Angular injection context; supply color.
   * @returns A local provider.
   */
  static provideFactory(factory: () => OrigamiColorSwatchOptions): Provider {
    return { provide: OrigamiColorSwatchOptions, useFactory: factory };
  }
}
