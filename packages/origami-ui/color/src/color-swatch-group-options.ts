import { forwardRef } from "@angular/core";
import type { AbstractType, Provider, Signal, Type, WritableSignal } from "@angular/core";
import type { OrigamiColor } from "./color";

/** Effective Color swatch group configuration, replaced as a whole rather than merged with unused defaults. */
export abstract class OrigamiColorSwatchGroupOptions {
  /**
   * Writable colour, or null; the direct directive model defaults to null. Inside an
   * `ogColorPicker` it is ignored: the group edits the picker's colour. Only a user's activation
   * of a swatch writes it.
   */
  abstract readonly value: WritableSignal<OrigamiColor | null>;
  /**
   * Blocks every swatch's activation and removes the group's tab stop; default false. Inside a
   * picker the group is also disabled while the picker is.
   */
  abstract readonly disabled: Signal<boolean>;

  /**
   * Replaces Color swatch group Options with an existing compatible concrete or abstract
   * provider. A composer under `[formField]` that provides itself must supply the very `value`
   * model and `disabled` input `[formField]` binds.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiColorSwatchGroupOptions> | AbstractType<OrigamiColorSwatchGroupOptions>,
  ): Provider {
    return { provide: OrigamiColorSwatchGroupOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all Color swatch group Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply value and disabled.
   * @returns A local provider. Ordinary writable signals do not emit an unused directive model's
   *   output, and `[formField]` binds the model of the directive it finds, not the replacement.
   */
  static provideFactory(factory: () => OrigamiColorSwatchGroupOptions): Provider {
    return { provide: OrigamiColorSwatchGroupOptions, useFactory: factory };
  }
}
