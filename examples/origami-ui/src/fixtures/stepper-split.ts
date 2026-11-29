import { isPlatformBrowser } from "@angular/common";
import { Component, PLATFORM_ID, inject, signal } from "@angular/core";
import { FormField, form, required } from "@angular/forms/signals";
import {
  OrigamiStepper,
  OrigamiStepperNext,
  OrigamiStepperStep,
  OrigamiStepperTrigger,
} from "@loozo/origami-ui/stepper";

// SP19. One linear root in the fixture's view whose Trigger for "two" sits in its own
// `@defer (hydrate on viewport)` below the fold, so it stays dehydrated until it's scrolled into
// view. Step "two" falls back to its static `aria-labelledby` while that Trigger isn't
// registered. Without incremental hydration the server renders the boundary's placeholder.

@Component({
  selector: "acceptance-stepper-split-fixture",
  host: { "[attr.data-client-rendered]": "clientRendered" },
  imports: [
    FormField,
    OrigamiStepper,
    OrigamiStepperStep,
    OrigamiStepperTrigger,
    OrigamiStepperNext,
  ],
  styles: `
    ol {
      padding: 0;
      list-style: none;
    }
    .fold {
      block-size: 150vh;
    }
  `,
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach split stepper behavior
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>

    <div ogStepper linear data-testid="split" [(value)]="step">
      <section ogStepperStep value="one" id="split-one" [field]="splitForm">
        <label>Name <input data-testid="split-name" [formField]="splitForm.name" /></label>
        <button ogStepperNext data-testid="split-next">Continue</button>
      </section>
      <section ogStepperStep value="two" id="split-two" aria-labelledby="split-two-heading">
        <h3 id="split-two-heading">Two</h3>
      </section>
      <ol aria-label="Split progress">
        <li>
          <button
            ogStepperTrigger
            value="one"
            id="split-trigger-one"
            data-testid="split-trigger-one"
          >
            One
          </button>
        </li>
        <li class="fold"></li>
        <li>
          @defer (hydrate on viewport) {
            <button
              ogStepperTrigger
              value="two"
              id="split-trigger-two"
              data-testid="split-trigger-two"
            >
              Two
            </button>
          } @placeholder {
            <span>Two</span>
          }
        </li>
      </ol>
    </div>
    <output data-testid="split-value">{{ step() ?? "null" }}</output>
  `,
})
export class StepperSplitFixture {
  readonly clientRendered = isPlatformBrowser(inject(PLATFORM_ID)) || null;
  readonly attached = signal(false);
  readonly step = signal<string | null>(null);
  readonly splitForm = form(signal({ name: "" }), (path) => {
    required(path.name);
  });
}
