import {
  Directive,
  LOCALE_ID,
  booleanAttribute,
  computed,
  inject,
  input,
  model,
} from "@angular/core";
import { outputFromObservable } from "@angular/core/rxjs-interop";
import type { FormValueControl } from "@angular/forms/signals";
import { DateFieldContext } from "./date-field-context";
import { DateFieldDraft } from "./date-field-draft";
import { OrigamiDateFieldOptions } from "./date-field-options";
import { DateFieldRoot } from "./date-field-root";
import { OrigamiDateFieldState } from "./date-field-state";
import { dateValue } from "./date-value";

/**
 * A date typed into one segment per unit, in the locale's order: `10/27/2026` in `en-US`,
 * `27/10/2026` in `el`. The value is a `YYYY-MM-DD` string or null, never a `Date`, so no time zone
 * can move it. For a time use `ogTimeField`, for both `ogDateTimeField`, and to add a popup
 * Calendar `ogDatePicker`.
 *
 * You render the markup from `state.segments()`: an `ogDateFieldInput` holding an
 * `ogDateFieldSegment` per unit, with the literals between them as plain `aria-hidden` text.
 * Origami computes the order, unit names, keys, focus and ARIA.
 *
 * A complete date that exists is written at once, and emptying every segment writes null. Anything
 * else keeps the last value and reports a parse error, `dateIncomplete` or `dateInvalid`. To empty
 * the field call `clear()`: writing null over a null value leaves a half-typed date in place. It
 * has no minimum or maximum: put them in the form schema.
 *
 * It is an Angular Signal Forms control: put `[formField]` on the root, which receives the parse
 * errors and emits `touch` when focus leaves the Input. Inside an `ogField` the Input is the
 * Field's control.
 *
 * It writes `data-layout` on its element, so a hydrated field keeps the server's order and names
 * even where the browser's `Intl` differs, until `locale` changes.
 *
 * @example
 * ```html
 * <div ogDateField [(value)]="birthDate" #date="ogDateField">
 *   <div ogDateFieldInput aria-label="Date of birth">
 *     @for (part of date.state.segments(); track part.key) {
 *       @if (part.type === "literal") {
 *         <span aria-hidden="true">{{ part.text }}</span>
 *       } @else {
 *         <span [ogDateFieldSegment]="part.type"></span>
 *       }
 *     }
 *   </div>
 * </div>
 * ```
 */
@Directive({
  selector: "[ogDateField]",
  exportAs: "ogDateField",
  providers: [
    OrigamiDateFieldOptions.provideExisting(() => OrigamiDateField),
    DateFieldRoot.provideFactory(() => {
      const options = inject(OrigamiDateFieldOptions);

      return {
        value: options.value,
        locale: options.locale,
        disabled: options.disabled,
        readonly: options.readonly,
        hourCycle: computed(() => null),
        shape: dateValue,
      };
    }),
    DateFieldDraft,
    DateFieldContext,
    OrigamiDateFieldState,
  ],
  host: { "[attr.data-layout]": "layout()" },
})
export class OrigamiDateField implements OrigamiDateFieldOptions, FormValueControl<string | null> {
  /**
   * Own value model, default null; `valueChange` emits values the user commits to this model,
   * and `[formField]` binds it. Replaced Options supply the effective value instead and do not
   * fabricate this output.
   */
  readonly value = model<string | null>(null);
  /** Own locale input, default `LOCALE_ID`; replaced Options supply the effective locale instead. */
  readonly locale = input(inject(LOCALE_ID));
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
  readonly state = inject(OrigamiDateFieldState);

  readonly #context = inject(DateFieldContext);

  /**
   * Emits when focus leaves the root's `ogDateFieldInput`, not when it moves between segments;
   * `[formField]` marks its field touched.
   */
  readonly touch = outputFromObservable(this.#context.touches);

  /** @internal The resolved layout, the hydration seed. */
  protected readonly layout = this.#context.layoutAttribute;

  /**
   * Focuses the first segment in DOM order, or, before any segment is mounted, the first one to
   * mount once it renders; nothing while disabled. Signal Forms' `focusBoundControl()` calls it.
   * @param options - Passed to the segment's native `focus()`.
   */
  focus(options?: FocusOptions): void {
    this.#context.focus(options);
  }

  /**
   * Empties the field: discards the draft, half-typed units included, and the typing session, and
   * commits null to the effective value. `valueChange` emits, and Signal Forms sees the write,
   * only if the value wasn't null already; the parse errors clear and every segment shows its
   * placeholder. Writing null to `value` doesn't do this while the value is already null, since
   * nothing changes, and Signal Forms' `reset()` also resets touched and dirty. A programmatic
   * write: it applies whatever `disabled` and `readonly` say. A segment keeping focus starts its
   * unit over with the next digit.
   */
  clear(): void {
    this.#context.clear();
  }

  /**
   * @internal Package-private: discards the draft, half-typed units included, and the typing
   * session, and shows the committed value again; the parse errors clear and nothing is written,
   * so `valueChange` doesn't emit and Signal Forms sees no write. Called by
   * `@loozo/origami-ui/date-picker` when its Calendar completes a choice, which may be the value
   * already committed. Not an application API.
   */
  ɵdiscardDraft(): void {
    this.#context.discardDraft();
  }
}
