import { forwardRef } from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";

/**
 * Effective item configuration. The list reads it only once the item has registered in
 * `ngOnInit`, after Angular set its inputs, so replacement Options may use the required `value`.
 */
export abstract class OrigamiReorderItemOptions<
  T extends string | number | boolean = string | number | boolean,
> {
  /**
   * The value this item stands for in the list's value; values within one list must be distinct.
   * An item whose value isn't in the list's value takes no part: its Grip and Move buttons are
   * disabled.
   */
  abstract readonly value: Signal<T>;
  /**
   * The item's name in announcements; null uses the item element's trimmed text, read when a
   * message is built.
   */
  abstract readonly label: Signal<string | null>;
  /** Blocks moving this item, combined with the root's disabled policy; other items still pass it. */
  abstract readonly disabled: Signal<boolean>;

  /**
   * Replaces item Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting<T extends string | number | boolean>(
    type: () => Type<OrigamiReorderItemOptions<T>> | AbstractType<OrigamiReorderItemOptions<T>>,
  ): Provider {
    return { provide: OrigamiReorderItemOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all item Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply value, label and disabled.
   * @returns A local provider; unused directive defaults are not merged into the result.
   */
  static provideFactory<T extends string | number | boolean>(
    factory: () => OrigamiReorderItemOptions<T>,
  ): Provider {
    return { provide: OrigamiReorderItemOptions, useFactory: factory };
  }
}
