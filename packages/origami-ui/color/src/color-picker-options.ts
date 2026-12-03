import { forwardRef } from "@angular/core";
import type { AbstractType, Provider, Signal, Type, WritableSignal } from "@angular/core";
import type { OrigamiColor } from "./color";

/** Effective Color picker configuration, replaced as a whole rather than merged with unused defaults. */
export abstract class OrigamiColorPickerOptions {
  /**
   * Writable colour, or null for none; the direct directive model defaults to null. Only its
   * parts' user edits write it, each a new colour in the edit space the part works in. External
   * writes remain authoritative and are never normalized.
   */
  abstract readonly value: WritableSignal<OrigamiColor | null>;
  /** Blocks every part's user edits, not external writes; default false. */
  abstract readonly disabled: Signal<boolean>;

  /**
   * Replaces Color picker Options with an existing compatible concrete or abstract provider. A
   * composer under `[formField]` that provides itself must supply the very `value` model and
   * `disabled` input `[formField]` binds.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiColorPickerOptions> | AbstractType<OrigamiColorPickerOptions>,
  ): Provider {
    return { provide: OrigamiColorPickerOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all Color picker Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply `value` and `disabled`.
   * @returns A local provider. Ordinary writable signals do not emit an unused directive model's
   *   output, and `[formField]` binds the model of the directive it finds, not the replacement.
   */
  static provideFactory(factory: () => OrigamiColorPickerOptions): Provider {
    return { provide: OrigamiColorPickerOptions, useFactory: factory };
  }
}
