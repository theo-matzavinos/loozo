import type { Provider, Signal } from "@angular/core";
import { ɵReplaceableOptions } from "@loozo/origami-ui/utils";

/** Substitutable Color field Input identity. */
export abstract class OrigamiColorFieldInputOptions extends ɵReplaceableOptions {
  /**
   * Effective reactive DOM ID; a Field's `<label for>` names it. Generated identity is only the
   * direct directive's default.
   */
  abstract readonly id: Signal<string>;

  /**
   * Replaces the Input Options without merging unused directive defaults.
   * @param factory - Executes in Angular injection context; supply `id`.
   * @returns A local provider.
   */
  static provideFactory(factory: () => OrigamiColorFieldInputOptions): Provider {
    return { provide: OrigamiColorFieldInputOptions, useFactory: factory };
  }
}
