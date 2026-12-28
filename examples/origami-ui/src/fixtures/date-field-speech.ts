import { Component, signal } from "@angular/core";
import { FormField, form, required } from "@angular/forms/signals";
import { OrigamiDateField, OrigamiTimeField } from "@loozo/origami-ui/date-field";
import {
  OrigamiField,
  OrigamiFieldDescription,
  OrigamiFieldError,
  OrigamiFieldLabel,
} from "@loozo/origami-ui/field";
import { DateSegments } from "./date-field.js";

// The Screen reader workflow's speech-only date field page (date-field.spec.ts): nothing on it is
// live, so a reader's capture holds only what focus and the fields' own changes caused. Date of
// birth is a required date field in a Field with its errors; Opens at a 12-hour time field.

const errorMessages: Record<string, string> = {
  required: "Enter your date of birth",
  dateIncomplete: "Enter a complete date",
  dateInvalid: "Enter a date that exists",
};

@Component({
  selector: "acceptance-date-field-speech-fixture",
  imports: [
    FormField,
    OrigamiDateField,
    OrigamiTimeField,
    OrigamiField,
    OrigamiFieldLabel,
    OrigamiFieldDescription,
    OrigamiFieldError,
    DateSegments,
  ],
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach the page
    </button>
    <span data-testid="fixture-attached">{{ attached() }}</span>

    <section>
      <h2>Applicant</h2>
      <button type="button" data-testid="birth-before">Before the date of birth</button>
      <div ogField #birthField="ogField">
        <span ogFieldLabel>Date of birth</span>
        <div ogDateField locale="en-US" data-testid="birth-root" [formField]="applicant.birth">
          <date-segments group="birth-group" />
        </div>
        <p ogFieldDescription>Month, day, year</p>
        @if (birthField.state.errorsShown()) {
          <p ogFieldError>{{ message(birthField.state.errors()[0]?.kind) }}</p>
        }
      </div>
      <button type="button" data-testid="birth-after">After the date of birth</button>
    </section>

    <section>
      <h2>Shop</h2>
      <button type="button" data-testid="opens-before">Before the opening time</button>
      <div ogField>
        <span ogFieldLabel>Opens at</span>
        <div
          ogTimeField
          locale="en-US"
          data-testid="opens-root"
          [hourCycle]="12"
          [(value)]="opensAt"
        >
          <date-segments group="opens-group" />
        </div>
      </div>
      <button type="button" data-testid="opens-after">After the opening time</button>
    </section>
  `,
  styles: `
    [role="group"] {
      display: inline-flex;
      gap: 2px;
      padding: 4px;
      border: 1px solid #555555;
    }

    [role="spinbutton"]:focus {
      background: #444466;
      outline: none;
    }

    [data-placeholder] {
      opacity: 0.6;
    }
  `,
})
export class DateFieldSpeechFixture {
  readonly attached = signal(false);
  readonly model = signal({ birth: null as string | null });
  readonly applicant = form(this.model, (path) => {
    required(path.birth);
  });
  readonly opensAt = signal<string | null>("09:30");

  message(kind: string | undefined): string {
    if (kind === undefined) {
      return "";
    }

    return errorMessages[kind] ?? kind;
  }
}
