import { Component, Directive, Service, inject, signal } from "@angular/core";
import { OrigamiCalendar, OrigamiCalendarGrid } from "@loozo/origami-ui/calendar";
import {
  OrigamiDatePicker,
  OrigamiDatePickerContent,
  OrigamiDatePickerContentOptions,
  OrigamiDatePickerOptions,
  OrigamiDatePickerState,
  OrigamiDatePickerTrigger,
  OrigamiDatePickerTriggerOptions,
} from "@loozo/origami-ui/date-picker";
import { OrigamiDateFieldState } from "@loozo/origami-ui/date-field";
import type { OrigamiDateFieldPart } from "@loozo/origami-ui/date-field";
import { OrigamiField, OrigamiFieldLabel } from "@loozo/origami-ui/field";
import type { OrigamiPopoverAlign, OrigamiPopoverSide } from "@loozo/origami-ui/popover";
import { CalendarViewRows } from "./calendar-views.js";

// DP13 (O1, O3): consumers compose every Date picker part through `hostDirectives`, exposing its
// own inputs with contradicting values, and replace its Options with ordinary signals
// through `provideExisting`. Trigger and Content replace only the picker's Options, never the
// Popover's they compose.

const caseLabel = "date-picker-existing";

/** Ordinary non-model replacement signals shared only by one consumer root. */
@Service({ autoProvided: false })
export class DatePickerPrecedenceSettings {
  readonly label = caseLabel;
  readonly value = signal<string | null>("2026-10-15");
  readonly open = signal(false);
  readonly disabled = signal(true);
  readonly readonly = signal(false);
  readonly locale = signal("en-US");
  // Element IDs that match between server and client: derived from the case, not allocated.
  readonly triggerId = signal(`${this.label}-trigger`);
  readonly triggerDisabled = signal(false);
  readonly focusableWhenDisabled = signal(false);
  readonly contentId = signal(`${this.label}-content`);
  readonly side = signal<OrigamiPopoverSide>("inline-end");
  readonly align = signal<OrigamiPopoverAlign>("center");
  readonly gap = signal(11);
  readonly unusedOutputs = signal(0);
  readonly increment = (value: number): number => value + 1;

  changeIds(): void {
    this.triggerId.set(`${this.triggerId()}-changed`);
    this.contentId.set(`${this.contentId()}-changed`);
  }
}

const rootComposition = {
  directive: OrigamiDatePicker,
  inputs: ["value", "open", "disabled", "readonly", "locale"],
  outputs: ["valueChange", "openChange"],
};
const triggerComposition = {
  directive: OrigamiDatePickerTrigger,
  inputs: ["id", "disabled", "focusableWhenDisabled"],
};
const contentComposition = {
  directive: OrigamiDatePickerContent,
  inputs: ["id", "side", "align", "gap"],
};

@Directive({
  selector: "[precedenceExistingDatePicker]",
  exportAs: "precedenceDatePicker",
  hostDirectives: [rootComposition],
  providers: [
    DatePickerPrecedenceSettings,
    OrigamiDatePickerOptions.provideExisting(() => PrecedenceExistingDatePicker),
  ],
})
export class PrecedenceExistingDatePicker implements OrigamiDatePickerOptions {
  readonly settings = inject(DatePickerPrecedenceSettings);
  readonly value = this.settings.value;
  readonly open = this.settings.open;
  readonly disabled = this.settings.disabled;
  readonly readonly = this.settings.readonly;
  readonly locale = this.settings.locale;
  readonly state = inject(OrigamiDatePickerState);
  /** The composed date field's own State, a lower observation of the policies. */
  readonly dateField = inject(OrigamiDateFieldState);
}

@Directive({
  selector: "button[precedenceExistingDatePickerTrigger]",
  hostDirectives: [triggerComposition],
  providers: [
    OrigamiDatePickerTriggerOptions.provideExisting(() => PrecedenceExistingDatePickerTrigger),
  ],
})
export class PrecedenceExistingDatePickerTrigger implements OrigamiDatePickerTriggerOptions {
  readonly #settings = inject(DatePickerPrecedenceSettings);
  readonly id = this.#settings.triggerId;
  readonly disabled = this.#settings.triggerDisabled;
  readonly focusableWhenDisabled = this.#settings.focusableWhenDisabled;
}

@Directive({
  selector: "[precedenceExistingDatePickerContent]",
  hostDirectives: [contentComposition],
  providers: [
    OrigamiDatePickerContentOptions.provideExisting(() => PrecedenceExistingDatePickerContent),
  ],
})
export class PrecedenceExistingDatePickerContent implements OrigamiDatePickerContentOptions {
  readonly #settings = inject(DatePickerPrecedenceSettings);
  readonly id = this.#settings.contentId;
  readonly side = this.#settings.side;
  readonly align = this.#settings.align;
  readonly gap = this.#settings.gap;
}

// Every part exposes the composed directive's own inputs with values that contradict the
// replacement. Those inputs must remain unused while a replacement is present.
const datePickerTemplate = `
  <div ogField>
    <span ogFieldLabel [id]="label + '-label'">Departure</span>
    <div precedenceExistingDatePicker #root="precedenceDatePicker" value="2026-01-05" [open]="true" [disabled]="false"
      [readonly]="true" locale="de-DE"
      (valueChange)="root.settings.unusedOutputs.update(root.settings.increment)"
      (openChange)="root.settings.unusedOutputs.update(root.settings.increment)">
      <button precedenceExistingDatePickerTrigger id="unused-direct-trigger" [disabled]="true" [focusableWhenDisabled]="true" class="anchor"
        data-co="trigger" [attr.data-testid]="label + '-trigger'">{{ root.state.value() ?? "Choose" }}</button>
      <div precedenceExistingDatePickerContent id="unused-direct-content" side="block-start" align="end" [gap]="99"
        class="surface" data-co="content" [attr.data-testid]="label + '-content'">
        <div ogCalendar #cal="ogCalendar" today="2026-10-27" locale="en-US">
          <table ogCalendarGrid calendarViewRows data-co="grid" [view]="cal.state.view()"
            [weeks]="cal.state.weeks()" [months]="cal.state.months()" [years]="cal.state.years()"></table>
        </div>
      </div>
    </div>
  </div>
  <output data-co="value">{{ root.settings.value() ?? "null" }} {{ root.state.value() ?? "null" }}</output>
  <output data-co="open">{{ root.settings.open() }} {{ root.state.open() }}</output>
  <output data-co="policy">{{ root.state.disabled() }} {{ root.state.readonly() }}</output>
  <output data-co="lower-policy">{{ root.dateField.disabled() }} {{ root.dateField.readonly() }} {{ cal.state.disabled() }}</output>
  <output data-co="segments">{{ segments(root.state.segments()) }}</output>
  <output data-co="unused-outputs">{{ root.settings.unusedOutputs() }}</output>
  <button type="button" data-co="disable" (click)="root.settings.disabled.set(!root.settings.disabled())">
    Disable
  </button>
  <button type="button" data-co="readonly" (click)="root.settings.readonly.set(!root.settings.readonly())">
    Readonly
  </button>
  <button type="button" data-co="trigger-disable"
    (click)="root.settings.triggerDisabled.set(!root.settings.triggerDisabled())">
    Disable the Trigger
  </button>
  <button type="button" data-co="ids" (click)="root.settings.changeIds()">IDs</button>
`;

const datePickerStyles = `
  :host { display: block; padding-block: 24px; margin-block-end: 24rem; }
  output { display: block; }
  .anchor { inline-size: 120px; block-size: 30px; margin-inline-start: 20px; }
  .surface { box-sizing: border-box; margin: 0; padding: 8px;
    background: #333333; color: inherit; border: 1px solid #777777; }
`;

@Component({
  selector: "date-picker-precedence-existing",
  imports: [
    OrigamiField,
    OrigamiFieldLabel,
    OrigamiCalendar,
    OrigamiCalendarGrid,
    CalendarViewRows,
    PrecedenceExistingDatePicker,
    PrecedenceExistingDatePickerTrigger,
    PrecedenceExistingDatePickerContent,
  ],
  host: { "data-case": caseLabel },
  template: datePickerTemplate,
  styles: datePickerStyles,
})
export class DatePickerPrecedenceExisting {
  readonly label = caseLabel;

  /** The composed date field's segment text, joined. */
  segments(parts: readonly OrigamiDateFieldPart[]): string {
    return parts.map((part) => part.text).join("");
  }
}
