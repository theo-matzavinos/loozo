import { forwardRef } from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";

/** Where a Move button takes its item: one slot up or down, or to the first or last slot. */
export type OrigamiReorderDirection = "up" | "down" | "first" | "last";

/**
 * Effective Move button configuration. It's read only once the button acts or renders, after
 * Angular set its inputs, so replacement Options may use the required direction.
 */
export abstract class OrigamiReorderMoveOptions {
  /** Where a click takes the button's item, among the items that take part. */
  abstract readonly direction: Signal<OrigamiReorderDirection>;

  /**
   * Replaces Move Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiReorderMoveOptions> | AbstractType<OrigamiReorderMoveOptions>,
  ): Provider {
    return { provide: OrigamiReorderMoveOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all Move Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply direction.
   * @returns A local provider; unused directive defaults are not merged into the result.
   */
  static provideFactory(factory: () => OrigamiReorderMoveOptions): Provider {
    return { provide: OrigamiReorderMoveOptions, useFactory: factory };
  }
}
