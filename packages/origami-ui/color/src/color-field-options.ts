import type { Provider, Signal, WritableSignal } from "@angular/core";
import { ɵReplaceableOptions } from "@loozo/origami-ui/utils";
import type { OrigamiColor, OrigamiColorFormat } from "./color";

/**
 * Effective Color field configuration, replaced as a whole rather than merged with unused defaults.
 * A composer under `[formField]` that provides itself must supply the very `value` model and
 * `disabled` input `[formField]` binds.
 */
export abstract class OrigamiColorFieldOptions extends ɵReplaceableOptions {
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
   * Replaces all Color field Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply value, disabled and format.
   * @returns A local provider. Ordinary writable signals do not emit an unused directive model's
   *   output, and `[formField]` binds the model of the directive it finds, not the replacement.
   */
  static provideFactory(factory: () => OrigamiColorFieldOptions): Provider {
    return { provide: OrigamiColorFieldOptions, useFactory: factory };
  }
}
