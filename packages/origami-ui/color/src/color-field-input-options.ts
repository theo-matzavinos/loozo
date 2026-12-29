import type { Provider, Signal } from "@angular/core";
import { ɵReplaceableOptions } from "@loozo/origami-ui/utils";

/** Substitutable Color field Input identity. */
export abstract class OrigamiColorFieldInputOptions extends ɵReplaceableOptions {
  /**
   * Effective reactive DOM ID; a Field's `<label for>` names it. Generated identity is only the
   * direct directive's default.
   */
  abstract readonly id: Signal<string>;

  /** Replaces these Options with the object `factory` returns; it may call `inject()`. */
  static provideFactory(factory: () => OrigamiColorFieldInputOptions): Provider {
    return { provide: OrigamiColorFieldInputOptions, useFactory: factory };
  }
}
