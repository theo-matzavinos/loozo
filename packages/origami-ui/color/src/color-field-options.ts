import { forwardRef } from "@angular/core";
import type { AbstractType, Provider, Signal, Type, WritableSignal } from "@angular/core";
import type { OrigamiColor, OrigamiColorFormat } from "./color";

/** Effective Color field configuration, replaced as a whole rather than merged with unused defaults. */
export abstract class OrigamiColorFieldOptions {
  /**
   * Writable colour, or null; the direct directive model defaults to null. Inside an
   * `ogColorPicker` it is ignored: the field edits the picker's colour. Only a commit of edited
   * text, on blur or Enter, writes it.
   */
  abstract readonly value: WritableSignal<OrigamiColor | null>;
  /**
   * Disables the Input natively, so it takes no focus and no edit; default false. Inside a picker
   * the field is also disabled while the picker is.
   */
  abstract readonly disabled: Signal<boolean>;
  /**
   * The text format the Input shows the colour in: `hexa`, the direct default, `hex`, `rgb`,
   * `hsl` or `hsb`. Typed text may use any format the field parses; a commit shows it in this one.
   */
  abstract readonly format: Signal<OrigamiColorFormat>;

  /**
   * Replaces Color field Options with an existing compatible concrete or abstract provider. A
   * composer under `[formField]` that provides itself must supply the very `value` model and
   * `disabled` input `[formField]` binds.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiColorFieldOptions> | AbstractType<OrigamiColorFieldOptions>,
  ): Provider {
    return { provide: OrigamiColorFieldOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all Color field Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply value, disabled and format.
   * @returns A local provider. Ordinary writable signals do not emit an unused directive model's
   *   output, and `[formField]` binds the model of the directive it finds, not the replacement.
   */
  static provideFactory(factory: () => OrigamiColorFieldOptions): Provider {
    return { provide: OrigamiColorFieldOptions, useFactory: factory };
  }
}
