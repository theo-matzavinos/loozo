import { Directive, LOCALE_ID, booleanAttribute, inject, input, model } from "@angular/core";
import type { Signal } from "@angular/core";
import { outputFromObservable } from "@angular/core/rxjs-interop";
import type { FormValueControl } from "@angular/forms/signals";
import { DateFieldContext } from "./date-field-context";
import { DateFieldDraft } from "./date-field-draft";
import { DateFieldRoot } from "./date-field-root";
import { OrigamiDateFieldState } from "./date-field-state";
import { OrigamiDateTimeFieldOptions } from "./date-time-field-options";
import { dateTimeValue } from "./date-time-value";
import { hourCycleAttribute } from "./hour-cycle-attribute";

/**
 * A local date and time typed into one segment per unit, in the locale's order. The value is a
 * `YYYY-MM-DDTHH:mm` or `YYYY-MM-DDTHH:mm:ss` string, or null. Either form is accepted: `precision`
 * sets the units shown and the form an edit writes. It has no time zone: a value with an offset or
 * `Z` shows empty segments. If you store instants, convert them in the zone you choose.
 *
 * You render the markup from `state.segments()` with the date field's parts: an `ogDateFieldInput`
 * holding an `ogDateFieldSegment` per unit, with the literals between them as plain `aria-hidden`
 * text. `hourCycle` chooses 12 or 24 hours; null follows the locale.
 *
 * A complete date-time whose date exists is written at once, and emptying every segment writes
 * null. Anything else keeps the last value and reports a parse error, `dateTimeIncomplete` or
 * `dateInvalid`. To empty the field call `clear()`: writing null over a null value leaves a
 * half-typed one in place. It has no minimum or maximum: put them in the form schema.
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
 * <div ogDateTimeField [(value)]="startsAt" #startsAt="ogDateTimeField">
 *   <div ogDateFieldInput aria-label="Starts at">
 *     @for (part of startsAt.state.segments(); track part.key) {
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
  selector: "[ogDateTimeField]",
  exportAs: "ogDateTimeField",
  providers: [
    OrigamiDateTimeFieldOptions.provideExisting(() => OrigamiDateTimeField),
    DateFieldRoot.provideFactory(() => {
      const options = inject(OrigamiDateTimeFieldOptions);

      return {
        value: options.value,
        locale: options.locale,
        disabled: options.disabled,
        readonly: options.readonly,
        hourCycle: options.hourCycle,
        shape: dateTimeValue(options.precision),
      };
    }),
    DateFieldDraft,
    DateFieldContext,
    OrigamiDateFieldState,
  ],
  host: { "[attr.data-layout]": "layout()" },
})
export class OrigamiDateTimeField
  implements OrigamiDateTimeFieldOptions, FormValueControl<string | null>
{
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

  /**
   * @internal Package-private: the day the segments show, for `@loozo/origami-ui/date-picker`'s
   * `ogDateTimePicker`, whose Calendar selects it. The day the draft's year, month and day name
   * when they name a real day, else the committed value's day, else null (a value that isn't
   * canonical names none). Not an application API.
   */
  readonly ɵshownDay: Signal<string | null> = this.#context.shownDay;

  /**
   * @internal Package-private: merges a day chosen in `ogDateTimePicker`'s Calendar. Writes
   * `day`'s year, month and day into the draft and keeps the hour, minute, second and day period
   * as they are, empty ones included; ends the typing session. The write parses as an edit: a
   * complete draft commits at the root's precision (`valueChange` only if the value changed),
   * anything else keeps the last value and reports `dateTimeIncomplete`. Not an application API.
   * @param day - A canonical `YYYY-MM-DD` day.
   * @returns Whether the draft is complete.
   */
  ɵchooseDay(day: string): boolean {
    return this.#context.chooseDay(day);
  }

  /**
   * @internal Package-private: focuses the first segment in DOM order whose unit holds no value,
   * for `ogDateTimePicker` after a choice leaves the time incomplete; nothing when every unit
   * holds one. Not an application API.
   */
  ɵfocusFirstEmpty(): void {
    this.#context.focusFirstEmpty();
  }
}
