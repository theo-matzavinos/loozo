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

  /** Replaces these Options with another class on the same element, usually your own directive. */
  static provideExisting<T extends string | number | boolean>(
    type: () => Type<OrigamiReorderItemOptions<T>> | AbstractType<OrigamiReorderItemOptions<T>>,
  ): Provider {
    return { provide: OrigamiReorderItemOptions, useExisting: forwardRef(type) };
  }

  /** Replaces these Options with the object `factory` returns; it may call `inject()`. */
  static provideFactory<T extends string | number | boolean>(
    factory: () => OrigamiReorderItemOptions<T>,
  ): Provider {
    return { provide: OrigamiReorderItemOptions, useFactory: factory };
  }
}
