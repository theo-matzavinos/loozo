import { forwardRef } from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import type { OrigamiColor } from "./color";

/** Effective Color swatch configuration. */
export abstract class OrigamiColorSwatchOptions {
  /** The colour the preview shows, or null for none: `--og-color` is then `initial`. */
  abstract readonly color: Signal<OrigamiColor | null>;

  /**
   * Replaces Color swatch Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiColorSwatchOptions> | AbstractType<OrigamiColorSwatchOptions>,
  ): Provider {
    return { provide: OrigamiColorSwatchOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces the Color swatch Options.
   * @param factory - Executes in Angular injection context; supply color.
   * @returns A local provider.
   */
  static provideFactory(factory: () => OrigamiColorSwatchOptions): Provider {
    return { provide: OrigamiColorSwatchOptions, useFactory: factory };
  }
}
