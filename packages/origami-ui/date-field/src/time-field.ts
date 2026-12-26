import { Directive, LOCALE_ID, booleanAttribute, inject, input, model } from "@angular/core";
import { outputFromObservable } from "@angular/core/rxjs-interop";
import type { FormValueControl } from "@angular/forms/signals";
import { DateFieldContext } from "./date-field-context";
import { DateFieldDraft } from "./date-field-draft";
import { DateFieldRoot } from "./date-field-root";
import { OrigamiDateFieldState } from "./date-field-state";
import { hourCycleAttribute } from "./hour-cycle-attribute";
import { OrigamiTimeFieldOptions } from "./time-field-options";
import { timeValue } from "./time-value";

/**
 * A time of day typed into one segment per unit, in the locale's order. The value is a 24-hour
 * `HH:mm` or `HH:mm:ss` string, or null, with no date and no time zone. Either form is accepted:
 * `precision` sets the units shown and the form an edit writes.
 *
 * You render the markup from `state.segments()` with the date field's parts: an `ogDateFieldInput`
 * holding an `ogDateFieldSegment` per unit, with the literals between them as plain `aria-hidden`
 * text. A 12-hour field also has a day period segment, AM or PM in the locale's words. `hourCycle`
 * chooses 12 or 24 hours; null follows the locale.
 *
 * A complete time is written at once, and emptying every segment writes null. Anything else keeps
 * the last value and reports the parse error `timeIncomplete`. To empty the field call `clear()`:
 * writing null over a null value leaves a half-typed time in place. A value of the other precision
 * is shown, and the next edit that completes a time writes this field's.
 *
 * It is an Angular Signal Forms control: put `[formField]` on the root, which receives the parse
 * errors and emits `touch` when focus leaves the Input. Inside an `ogField` the Input is the
 * Field's control.
 *
 * It writes `data-layout` on its element, so a hydrated field keeps the server's layout until
 * `locale`, `precision` or the hour cycle changes.
 *
 * @example
 * ```html
 * <div ogTimeField [(value)]="opensAt" hourCycle="24" #time="ogTimeField">
 *   <div ogDateFieldInput aria-label="Opens at">
 *     @for (part of time.state.segments(); track part.key) {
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
  selector: "[ogTimeField]",
  exportAs: "ogTimeField",
  providers: [
    OrigamiTimeFieldOptions.provideExisting(() => OrigamiTimeField),
    DateFieldRoot.provideFactory(() => {
      const options = inject(OrigamiTimeFieldOptions);

      return {
        value: options.value,
        locale: options.locale,
        disabled: options.disabled,
        readonly: options.readonly,
        hourCycle: options.hourCycle,
        shape: timeValue(options.precision),
      };
    }),
    DateFieldDraft,
    DateFieldContext,
    OrigamiDateFieldState,
  ],
  host: { "[attr.data-layout]": "layout()" },
})
export class OrigamiTimeField implements OrigamiTimeFieldOptions, FormValueControl<string | null> {
  /**
   * Own value model, default null; `valueChange` emits values the user commits to this model,
   * and `[formField]` binds it. Replaced Options supply the effective value instead and do not
   * fabricate this output.
   */
  readonly value = model<string | null>(null);
  /** Own locale input, default `LOCALE_ID`; replaced Options supply the effective locale instead. */
  readonly locale = input(inject(LOCALE_ID));
  /** Own precision input, default `"minute"`; replaced Options supply the effective one instead. */
  readonly precision = input<"minute" | "second">("minute");
  /**
   * Own hour cycle input, default null (the locale's), also from a static `hourCycle="12"` or
   * `"24"` attribute; replaced Options supply the effective one instead.
   */
  readonly hourCycle = input(null, { transform: hourCycleAttribute });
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
}
