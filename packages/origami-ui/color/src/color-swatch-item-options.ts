import type { Provider, Signal } from "@angular/core";
import { ɵReplaceableOptions } from "@loozo/origami-ui/utils";
import type { OrigamiColor } from "./color";

/** Effective Color swatch item configuration, replaced as a whole rather than merged with unused defaults. */
export abstract class OrigamiColorSwatchItemOptions extends ɵReplaceableOptions {
  /** The colour activating this swatch writes, in its own space; it is checked while the value renders the same. */
  abstract readonly color: Signal<OrigamiColor>;
  /**
   * Blocks this swatch's activation, combined with the group's disabled policy; the disabled
   * swatch leaves the arrow sequence and the tab stop.
   */
  abstract readonly disabled: Signal<boolean>;

  /** Replaces these Options with the object `factory` returns; it may call `inject()`. */
  static provideFactory(factory: () => OrigamiColorSwatchItemOptions): Provider {
    return { provide: OrigamiColorSwatchItemOptions, useFactory: factory };
  }
}
