import type { Provider, Signal, WritableSignal } from "@angular/core";
import { ɵReplaceableOptions } from "@loozo/origami-ui/utils";

/**
 * Effective Checkbox group configuration, replaced as a whole rather than merged with unused defaults.
 * A composer under `[formField]` that provides itself must supply the very `value` model and
 * `disabled` input `[formField]` binds.
 */
export abstract class OrigamiCheckboxGroupOptions extends ɵReplaceableOptions {
  /**
   * Writable checked values; the direct directive model defaults to empty. A member's activation
   * adds its value at the end or removes it, and a Parent's adds or removes every changeable
   * member's value, each in one new array that keeps every other value, including values no
   * member has, in order. The caller's array is never mutated and the group never writes without
   * user action. External writes remain authoritative.
   */
  abstract readonly value: WritableSignal<readonly string[]>;
  /**
   * Blocks every member's and the Parent's user activation, not external writes; default false.
   * Every member and the Parent show it as disabled.
   */
  abstract readonly disabled: Signal<boolean>;

  /**
   * Replaces all Checkbox group Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply `value` and `disabled`.
   * @returns A local provider. Ordinary writable signals do not emit an unused directive model's
   *   output, and `[formField]` binds the model of the directive it finds, not the replacement.
   */
  static provideFactory(factory: () => OrigamiCheckboxGroupOptions): Provider {
    return { provide: OrigamiCheckboxGroupOptions, useFactory: factory };
  }
}
