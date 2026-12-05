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
 * Color field root: colour text in an `ogColorFieldInput`, committed on blur or Enter. While the
 * user types, the text stays local; a commit of edited text parses it: valid text writes the
 * colour once and shows it in `format`, empty text writes null, and unparseable or incomplete
 * text stays, writes nothing and is a `colorParse` parse error, with no `message`, on the owner's
 * `[formField]`, so the form is invalid and `submit()` skips its action. Bare hex digits (`3366ff`) read as hex;
 * text without alpha keeps the current alpha; text naming the colour the value already renders
 * writes nothing, keeping its stored channels. A blur without an edit, or an edit that ends at
 * the shown text, commits nothing. Any write to the colour, another part's, the effective model's
 * or a form `reset()` included, replaces the text and clears the parse error, also while the user
 * types. A bound form's own write reaches the colour when Signal Forms next updates the binding,
 * at change detection, so a commit after it in the same task replaces it.
 *
 * Inside an `ogColorPicker` it edits the picker's colour, ignores its own `value` model, is
 * disabled while the picker is, and commits and touches through the picker; binding
 * `[formField]` on it there is unsupported, and the parse error is on the picker's. Standalone
 * it owns its colour. One field per colour owner: a second mounted Input on the same owner throws.
 * Binds `data-disabled` while disabled.
 *
 * Standalone it is an Angular Signal Forms value control: `[formField]` binds its `value` model,
 * writes its `disabled` input and listens to `touch`, which it emits when focus leaves the field;
 * `focusBoundControl()` calls `focus()`. Its Input joins the nearest `ogField`.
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
