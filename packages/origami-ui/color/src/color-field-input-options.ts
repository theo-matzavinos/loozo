import { forwardRef } from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";

/** Substitutable Color field Input identity. */
export abstract class OrigamiColorFieldInputOptions {
  /**
   * Effective reactive DOM ID; a Field's `<label for>` names it. Generated identity is only the
   * direct directive's default.
   */
  abstract readonly id: Signal<string>;

  /**
   * Replaces Input Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiColorFieldInputOptions> | AbstractType<OrigamiColorFieldInputOptions>,
  ): Provider {
    return { provide: OrigamiColorFieldInputOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces the Input Options without merging unused directive defaults.
   * @param factory - Executes in Angular injection context; supply `id`.
   * @returns A local provider.
   */
  static provideFactory(factory: () => OrigamiColorFieldInputOptions): Provider {
    return { provide: OrigamiColorFieldInputOptions, useFactory: factory };
  }
}
