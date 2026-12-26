import { Directive, booleanAttribute, inject, input, model, numberAttribute } from "@angular/core";
import { outputFromObservable } from "@angular/core/rxjs-interop";
import type { FormValueControl } from "@angular/forms/signals";
import { OtpFieldContext } from "./otp-field-context";
import { OrigamiOtpFieldOptions } from "./otp-field-options";
import { OrigamiOtpFieldState } from "./otp-field-state";

/**
 * A one-time code or PIN, typed into one native input that you draw as a row of cells. The value is
 * a string of digits, `""` when empty, so a leading zero stays. It needs one `ogOtpFieldInput`,
 * laid transparently over cells you render from `state.cells()`. Put `aria-hidden="true"` on the
 * cells: the Input is what screen readers read.
 *
 * Typing, pasting, autofill and input methods can only leave digits, at most `length` of them.
 * Spaces and dashes are dropped, so `123 456` becomes `123456`, and full-width digits become
 * ordinary ones. A value your code writes is kept as it is, even when it isn't a code.
 *
 * There is no event for a complete code: read `state.complete()` in your `valueChange` handler,
 * which runs after every edit that changes the code but not after your own writes. With `mask` the
 * cells get no digits: draw a dot for each `filled` one.
 *
 * It is an Angular Signal Forms control: put `[formField]` on the root, which emits `touch` when
 * focus leaves the Input. It reports no errors, so check the code with `required()` and a
 * `pattern()` for your `length`, such as `/^[0-9]{6}$/` for the default 6. Inside an `ogField` the
 * Input is the Field's control.
 *
 * It writes no attributes. The server renders the value, and digits typed before hydration are kept
 * if they fit the field.
 *
 * @example
 * ```html
 * <div ogOtpField #otp="ogOtpField" class="otp" [formField]="verify.code">
 *   <input ogOtpFieldInput />
 *   <div class="cells" aria-hidden="true">
 *     @for (cell of otp.state.cells(); track cell.index) {
 *       <span class="cell" [class.caret]="cell.caret" [class.selected]="cell.selected">{{ cell.char }}</span>
 *     }
 *   </div>
 * </div>
 * ```
 */
@Directive({
  selector: "[ogOtpField]",
  exportAs: "ogOtpField",
  providers: [
    OrigamiOtpFieldOptions.provideExisting(() => OrigamiOtpField),
    OtpFieldContext,
    OrigamiOtpFieldState,
  ],
})
export class OrigamiOtpField implements OrigamiOtpFieldOptions, FormValueControl<string> {
  /**
   * Own value model, default `""`; `valueChange` emits each code an edit writes to this model,
   * synchronously, and never for a value the application writes. `[formField]` binds it. Replaced
   * Options supply the effective value instead and do not fabricate this output.
   */
  readonly value = model("");
  /**
   * Own length input, default 6, coercing a static attribute to a number: the number of digits and
   * cells. A value that isn't a whole number of at least 1 is unsupported. Replaced Options supply
   * it instead.
   */
  readonly length = input(6, { transform: numberAttribute });
  /**
   * Own mask input, default false with boolean-attribute coercion: masks the code as a PIN, the
   * Input `type="password"` and no cell record carrying its digit. Replaced Options supply it
   * instead.
   */
  readonly mask = input(false, { transform: booleanAttribute });
  /**
   * Own disabled input, default false with boolean-attribute coercion; `[formField]` writes it
   * from the field's `disabled()` rules. Replaced Options supply effective policy instead.
   */
  readonly disabled = input(false, { transform: booleanAttribute });
  /**
   * Own readonly input, default false with boolean-attribute coercion; `[formField]` writes it
   * from the field's `readonly()` rules. Replaced Options supply effective policy instead.
   */
  readonly readonly = input(false, { transform: booleanAttribute });
  /** This root's readonly effective observation, shared with its descendants. */
  readonly state = inject(OrigamiOtpFieldState);

  readonly #context = inject(OtpFieldContext);

  /** Emits when focus leaves the root's `ogOtpFieldInput`; `[formField]` marks its field touched. */
  readonly touch = outputFromObservable(this.#context.touches);

  /**
   * Focuses the mounted Input; nothing while disabled or before an Input is mounted. Signal Forms'
   * `focusBoundControl()` calls it.
   * @param options - Passed to the Input's native `focus()`.
   */
  focus(options?: FocusOptions): void {
    this.#context.focus(options);
  }
}
