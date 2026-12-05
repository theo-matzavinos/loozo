import { forwardRef } from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import type { OrigamiColor } from "./color";

/** Effective Color swatch item configuration, replaced as a whole rather than merged with unused defaults. */
export abstract class OrigamiColorSwatchItemOptions {
  /** The colour activating this swatch writes, in its own space; it is checked while the value renders the same. */
  abstract readonly color: Signal<OrigamiColor>;
  /**
   * Blocks this swatch's activation, combined with the group's disabled policy; the disabled
   * swatch leaves the arrow sequence and the tab stop.
   */
  abstract readonly disabled: Signal<boolean>;

  /**
   * Replaces Color swatch item Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiColorSwatchItemOptions> | AbstractType<OrigamiColorSwatchItemOptions>,
  ): Provider {
    return { provide: OrigamiColorSwatchItemOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all Color swatch item Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply color and disabled.
   * @returns A local provider.
   */
  static provideFactory(factory: () => OrigamiColorSwatchItemOptions): Provider {
    return { provide: OrigamiColorSwatchItemOptions, useFactory: factory };
  }
}
