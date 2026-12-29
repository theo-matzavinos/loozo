import type { Provider, Signal } from "@angular/core";
import { ɵReplaceableOptions } from "@loozo/origami-ui/utils";
import type { OrigamiColor } from "./color";

/** Effective Color swatch configuration. */
export abstract class OrigamiColorSwatchOptions extends ɵReplaceableOptions {
  /** The colour the preview shows, or null for none: `--og-color` is then `initial`. */
  abstract readonly color: Signal<OrigamiColor | null>;

  /** Replaces these Options with the object `factory` returns; it may call `inject()`. */
  static provideFactory(factory: () => OrigamiColorSwatchOptions): Provider {
    return { provide: OrigamiColorSwatchOptions, useFactory: factory };
  }
}
