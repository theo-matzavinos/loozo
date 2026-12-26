import {
  Directive,
  LOCALE_ID,
  booleanAttribute,
  inject,
  input,
  model,
  numberAttribute,
} from "@angular/core";
import { outputFromObservable } from "@angular/core/rxjs-interop";
import type { FormValueControl } from "@angular/forms/signals";
import { NumberFieldContext } from "./number-field-context";
import { NumberFieldDraft } from "./number-field-draft";
import { OrigamiNumberFieldOptions } from "./number-field-options";
import { OrigamiNumberFieldState } from "./number-field-state";

/** A bound from a template: absent (undefined or null) is none, anything else a number. */
function boundAttribute(value: unknown): number | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }

  return numberAttribute(value);
}

/** Fraction digits from a template: absent (undefined or null) is `Intl`'s default, null. */
function digitsAttribute(value: unknown): number | null {
  if (value === undefined || value === null) {
    return null;
  }

  return numberAttribute(value);
}

/**
 * A number typed as text in the locale's format, such as `1.234,50` in `el`, and stepped with the
 * arrow keys. The value is a finite number or null, never the text. It needs one
 * `ogNumberFieldInput`, and can have `ogNumberFieldIncrement` and `ogNumberFieldDecrement` buttons.
 * Show a currency sign or a unit beside the Input.
 *
 * A complete number, such as `2.5` in English, is written at once, and empty text writes null. Text
 * that isn't a number yet, or is grouped wrongly, keeps the last value and reports a parse error,
 * `numberIncomplete` or `numberInvalid`. While a grouped number is being typed the value is the
 * last complete number, so `1.5` on the way to `1.500` in `el` has written 1. Typed numbers are
 * never clamped or rounded to a step.
 *
 * ArrowUp and ArrowDown, or the buttons, move to the next multiple of `step` counted from `min`, or
 * from 0 without one, and stop at `min` and `max`. From an empty field, up writes `min` and down
 * `max`, or without one 0, kept within the other bound. Digits past about 15 significant ones
 * aren't kept exactly.
 *
 * It is an Angular Signal Forms control: put `[formField]` on the root, which receives the parse
 * errors and emits `touch` when focus leaves the Input. The field's `min()` and `max()` rules set
 * `min` and `max`, so don't write those next to it. Inside an `ogField` the Input is the Field's
 * control.
 *
 * It writes no attributes. The server renders the text, and text typed before hydration is kept if
 * the Input would have accepted it.
 *
 * @example
 * ```html
 * <div ogNumberField [formField]="deposit.amount" minimumFractionDigits="2" maximumFractionDigits="2">
 *   <button ogNumberFieldDecrement aria-label="Decrease">−</button>
 *   <input ogNumberFieldInput placeholder="0,00" />
 *   <button ogNumberFieldIncrement aria-label="Increase">+</button>
 * </div>
 * ```
 */
@Directive({
  selector: "[ogNumberField]",
  exportAs: "ogNumberField",
  providers: [
    OrigamiNumberFieldOptions.provideExisting(() => OrigamiNumberField),
    NumberFieldDraft,
    NumberFieldContext,
    OrigamiNumberFieldState,
  ],
})
export class OrigamiNumberField
  implements OrigamiNumberFieldOptions, FormValueControl<number | null>
{
  /**
   * Own value model, default null; `valueChange` emits values the user commits to this model by
   * typing or stepping, and `[formField]` binds it. Replaced Options supply the effective value
   * instead and do not fabricate this output.
   */
  readonly value = model<number | null>(null);
  /**
   * Own locale input, default `LOCALE_ID`; replaced Options supply the effective locale instead. A
   * locale `Intl` refuses throws `Intl`'s `RangeError` when the field formats, at render, on the
   * server too.
   */
  readonly locale = input(inject(LOCALE_ID));
  /**
   * Own lower stepping bound, default undefined (none), coercing a static attribute to a number;
   * `[formField]` writes it from the schema's `min()`. Replaced Options supply it instead.
   */
  readonly min = input<number | undefined, unknown>(undefined, { transform: boundAttribute });
  /**
   * Own upper stepping bound, default undefined (none), coercing a static attribute to a number;
   * `[formField]` writes it from the schema's `max()`. Replaced Options supply it instead.
   */
  readonly max = input<number | undefined, unknown>(undefined, { transform: boundAttribute });
  /** Own step input, default 1, coercing a static attribute to a number. */
  readonly step = input(1, { transform: numberAttribute });
  /**
   * Own minimum fraction digits input, default null (`Intl.NumberFormat`'s, 0), coercing a static
   * attribute to a number. A count outside `Intl`'s range (0 to 100), or above
   * `maximumFractionDigits`, throws `Intl`'s `RangeError` when the field formats, at render, on the
   * server too.
   */
  readonly minimumFractionDigits = input<number | null, unknown>(null, {
    transform: digitsAttribute,
  });
  /**
   * Own maximum fraction digits input, default null (`Intl.NumberFormat`'s: the larger of the
   * minimum and 3), coercing a static attribute to a number. A count outside `Intl`'s range (0 to
   * 100), or below `minimumFractionDigits`, throws `Intl`'s `RangeError` when the field formats, at
   * render, on the server too.
   */
  readonly maximumFractionDigits = input<number | null, unknown>(null, {
    transform: digitsAttribute,
  });
  /** Own grouping input, default true (the locale's), with boolean-attribute coercion. */
  readonly useGrouping = input(true, { transform: booleanAttribute });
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
  readonly state = inject(OrigamiNumberFieldState);

  readonly #context = inject(NumberFieldContext);

  /** Emits when focus leaves the root's `ogNumberFieldInput`; `[formField]` marks its field touched. */
  readonly touch = outputFromObservable(this.#context.touches);

  /**
   * Focuses the Input, or, before it is mounted, the Input once it renders; nothing while
   * disabled. Signal Forms' `focusBoundControl()` calls it.
   * @param options - Passed to the Input's native `focus()`.
   */
  focus(options?: FocusOptions): void {
    this.#context.focus(options);
  }
}
