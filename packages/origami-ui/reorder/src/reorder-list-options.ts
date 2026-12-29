import { forwardRef } from "@angular/core";
import type { AbstractType, Provider, Signal, Type, WritableSignal } from "@angular/core";
import type { OrigamiReorderMessages } from "./reorder-messages";

/**
 * Effective Reorder list configuration, replaced as a whole rather than merged with unused
 * defaults. `T` is the item value type, a string, number or boolean, compared with `Object.is`.
 */
export abstract class OrigamiReorderListOptions<
  T extends string | number | boolean = string | number | boolean,
> {
  /**
   * Writable item values in order; the direct directive model defaults to empty. Values must be
   * distinct. A completed move writes one new array, never during a drag: the moved value goes
   * right after the item it now follows, so values without an item keep their relative order.
   * The caller's array is never mutated, and the list never writes without user action. External
   * writes remain authoritative; one during a grab or drag cancels it.
   */
  abstract readonly value: WritableSignal<readonly T[]>;
  /**
   * Blocks every user move, not external writes; default false. Grips and Move buttons show it
   * as disabled, and a grab or drag in progress is canceled.
   */
  abstract readonly disabled: Signal<boolean>;
  /** Announcement and instruction text; the English defaults unless replaced. */
  abstract readonly messages: Signal<OrigamiReorderMessages>;

  /**
   * Replaces these Options with another class on the same element, usually your own directive. A
   * composer under `[formField]` that provides itself must supply the very `value` model and
   * `disabled` input `[formField]` binds.
   */
  static provideExisting<T extends string | number | boolean>(
    type: () => Type<OrigamiReorderListOptions<T>> | AbstractType<OrigamiReorderListOptions<T>>,
  ): Provider {
    return { provide: OrigamiReorderListOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces these Options with the object `factory` returns; it may call `inject()`. `[formField]`
   * still binds the model of the directive it finds, not the replacement.
   */
  static provideFactory<T extends string | number | boolean>(
    factory: () => OrigamiReorderListOptions<T>,
  ): Provider {
    return { provide: OrigamiReorderListOptions, useFactory: factory };
  }
}
