import { DestroyRef, Directive, booleanAttribute, inject, input, model } from "@angular/core";
import { outputFromObservable } from "@angular/core/rxjs-interop";
import type { FormValueControl } from "@angular/forms/signals";
import type { OrigamiColor, OrigamiColorFormat } from "./color";
import { ColorDraft } from "./color-draft";
import { ColorFieldContext } from "./color-field-context";
import { OrigamiColorFieldOptions } from "./color-field-options";
import { OrigamiColorFieldState } from "./color-field-state";
import { ColorPickerContext } from "./color-picker-context";

/**
 * Edits a colour as text. It needs one `ogColorFieldInput`. The text stays local while the user
 * types, and leaving the Input or pressing Enter commits it: a colour is written and shown in
 * `format`, and empty text writes null. Hex digits without `#` are accepted, and text without alpha
 * keeps the current alpha.
 *
 * Text that isn't a colour stays in the Input, writes nothing and is a `colorParse` error on the
 * bound form field, so the form is invalid. The error has no message: write your own. Any other
 * write of the colour replaces the text and clears the error, also while the user types.
 *
 * Inside an `ogColorPicker` it edits the picker's colour, and its own `value`, `touch` and
 * `valueCommit` aren't used. Don't bind `[formField]` on it there. The `colorParse` error is then
 * on the picker's field. Outside a picker it holds its own colour and is an Angular Signal Forms
 * control: put `[formField]` on it, and it emits `touch` when focus leaves it. Inside an `ogField`
 * its Input is then the Field's control.
 *
 * A colour has one text field: a second mounted Input in the same picker or field throws. It sets
 * `data-disabled` while disabled.
 *
 * @example
 * ```html
 * <div ogField>
 *   <label ogFieldLabel>Accent</label>
 *   <div ogColorField format="hexa" [formField]="form.accent">
 *     <input ogColorFieldInput />
 *   </div>
 *   <span ogFieldError>…</span>
 * </div>
 * ```
 */
@Directive({
  selector: "[ogColorField]",
  exportAs: "ogColorField",
  providers: [
    OrigamiColorFieldOptions.provideExisting(() => OrigamiColorField),
    ColorFieldContext,
    OrigamiColorFieldState,
    {
      provide: ColorDraft,
      useFactory: (): ColorDraft => {
        // One draft per owner: an enclosing picker's, else the field's own.
        if (inject(ColorPickerContext, { optional: true, skipSelf: true }) !== null) {
          return inject(ColorDraft, { skipSelf: true });
        }

        return new ColorDraft();
      },
    },
  ],
  host: {
    "[attr.data-disabled]": "disabledAttribute()",
    "(focusout)": "focusLeft($event)",
  },
})
export class OrigamiColorField
  implements OrigamiColorFieldOptions, FormValueControl<OrigamiColor | null>
{
  /**
   * Own colour model, default null; standalone, `valueChange` emits each committed write to this
   * model and `[formField]` binds it. Ignored inside a picker. Replaced Options supply the
   * effective value instead and do not fabricate this output.
   */
  readonly value = model<OrigamiColor | null>(null);
  /**
   * Own disabled input, default false with boolean-attribute coercion; standalone,
   * `[formField]` writes it from the field's `disabled()` rules. Replaced Options supply
   * effective policy instead.
   */
  readonly disabled = input(false, { transform: booleanAttribute });
  /** Own text format, default `hexa` (`#3366ffff`); also `hex`, `rgb`, `hsl` and `hsb`. */
  readonly format = input<OrigamiColorFormat>("hexa");
  /** This field's readonly effective observation, shared with its descendants. */
  readonly state = inject(OrigamiColorFieldState);

  readonly #context = inject(ColorFieldContext);
  readonly #destroyRef = inject(DestroyRef);

  /**
   * Standalone, emits when focus leaves the field; `[formField]` marks its field touched. Silent
   * inside a picker, whose `touch` emits instead.
   */
  readonly touch = outputFromObservable(this.#context.touches);
  /**
   * Standalone, emits the colour once a commit of edited text wrote it: on blur or Enter, also
   * when replayed from before hydration; never for unparseable text, for text that writes
   * nothing, on destruction or for external writes. A `valueChange` handler that restores the
   * previous colour through the effective model still gets one commit carrying it; restoring only
   * the bound form's value leaves the colour as edited. Silent inside a picker, whose
   * `valueCommit` emits instead.
   */
  readonly valueCommit = outputFromObservable(this.#context.commits);

  /** @internal Joins the nearest picker once inputs are set. */
  ngOnInit(): void {
    if (this.#destroyRef.destroyed) {
      return;
    }

    this.#context.register((options) => this.focus(options));
  }

  /**
   * Focuses the Input; does nothing while disabled and before an Input registers. Signal Forms'
   * `focusBoundControl()` calls it.
   * @param options - Passed to the Input's native `focus()`.
   */
  focus(options?: FocusOptions): void {
    this.#context.focus(options);
  }

  /** @internal Present while disabled. */
  protected disabledAttribute(): "" | null {
    if (this.#context.disabled()) {
      return "";
    }

    return null;
  }

  /** @internal Touch for Signal Forms, only when focus leaves a standalone field's element. */
  protected focusLeft(event: FocusEvent): void {
    this.#context.left(event);
  }
}
