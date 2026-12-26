import { Directive, booleanAttribute, inject, input, model } from "@angular/core";
import { outputFromObservable } from "@angular/core/rxjs-interop";
import type { FormValueControl } from "@angular/forms/signals";
import { FileFieldContext } from "./file-field-context";
import { OrigamiFileFieldOptions } from "./file-field-options";
import { OrigamiFileFieldState } from "./file-field-state";

/**
 * Takes one file, from the browser's file picker or dropped. The value is a `File` or null. It
 * needs one `ogFileFieldInput`, which you hide visually and name with a `<label>`, and can have an
 * `ogFileFieldDropZone` and an `ogFileFieldClear` button. You supply the markup, the visible file
 * name, previews, uploading and error messages.
 *
 * A pick or a drop writes the first file; there is no `multiple`. Writing null also empties the
 * native input, so the user can choose the same file again. `accept` is only a hint to the picker:
 * check the size and type in the form schema, and again on your server.
 *
 * It is an Angular Signal Forms control for a `File | null` field: put `[formField]` on the root,
 * which emits `touch` when focus leaves the Input and after each pick or drop. A form `reset()`
 * without a value keeps the file, so pass one: `reset({ file: null })`. A form's readonly rule has
 * no effect: use `disabled()`. Inside an `ogField` the Input is the Field's control.
 *
 * A file dropped outside every hydrated zone gets the browser's default, which can replace the
 * page: the README has a guard for that. A file picked before hydration is kept.
 *
 * It writes no attributes. It has no `name` and no native form submission.
 *
 * @example
 * ```html
 * <div ogFileField [formField]="billing.invoice" #picker="ogFileField">
 *   <label ogFieldLabel ogFileFieldDropZone class="drop-zone">
 *     <span class="button-look">Choose a file</span> or drag it here
 *     <input ogFileFieldInput class="sr-only" accept=".pdf,.jpg,.jpeg,.png" />
 *   </label>
 * </div>
 * ```
 */
@Directive({
  selector: "[ogFileField]",
  exportAs: "ogFileField",
  providers: [
    OrigamiFileFieldOptions.provideExisting(() => OrigamiFileField),
    FileFieldContext,
    OrigamiFileFieldState,
  ],
})
export class OrigamiFileField implements OrigamiFileFieldOptions, FormValueControl<File | null> {
  /**
   * Own value model, default null; `valueChange` emits the files the user chooses into this model
   * by picking, dropping or picking before hydration, and `[formField]` binds it. Replaced Options
   * supply the effective value instead and do not fabricate this output.
   */
  readonly value = model<File | null>(null);
  /**
   * Own disabled input, default false with boolean-attribute coercion; `[formField]` writes it
   * from the field's `disabled()` rules. Replaced Options supply effective policy instead.
   */
  readonly disabled = input(false, { transform: booleanAttribute });
  /** This root's readonly effective observation, shared with its descendants. */
  readonly state = inject(OrigamiFileFieldState);

  readonly #context = inject(FileFieldContext);

  /**
   * Emits when the field is touched: focus left the root's `ogFileFieldInput`, or the user picked,
   * dropped or, before hydration, picked a file; never before the root's first browser render,
   * when requests made earlier are delivered once. `[formField]` marks its field touched.
   */
  readonly touch = outputFromObservable(this.#context.touches);

  /**
   * Focuses the mounted Input; nothing without one, before it mounts or while disabled. Signal
   * Forms' `focusBoundControl()` calls it.
   * @param options - Passed to the Input's native `focus()`.
   */
  focus(options?: FocusOptions): void {
    this.#context.focus(options);
  }
}
