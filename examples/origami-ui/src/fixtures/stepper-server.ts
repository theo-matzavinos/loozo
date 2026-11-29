import { Component } from "@angular/core";
import {
  OrigamiStepper,
  OrigamiStepperStep,
  OrigamiStepperTrigger,
} from "@loozo/origami-ui/stepper";

// SSR-only consumer rendered by tests/acceptance/ssr-checks.mjs (SP2); never imported by browser
// routes. Step "one" is in a child component, so it registers after Step "two" although it comes
// first in the DOM; the Triggers come from a `@for` after every Step, and the root's State is read
// before any Step registers.

@Component({
  selector: "server-stepper-early",
  imports: [OrigamiStepperStep],
  template: `<section ogStepperStep value="one" data-testid="server-step-one">One</section>`,
})
export class ServerStepperEarly {}

@Component({
  selector: "server-stepper-app",
  imports: [OrigamiStepper, OrigamiStepperStep, OrigamiStepperTrigger, ServerStepperEarly],
  template: `
    <div ogStepper #root="ogStepper" data-testid="server-stepper">
      <output data-testid="server-stepper-state"
        >{{ root.state.value() }}|{{ root.state.index() }}|{{ root.state.count() }}</output
      >
      <server-stepper-early />
      <section ogStepperStep value="two" data-testid="server-step-two">Two</section>
      <section
        ogStepperStep
        value="three"
        aria-labelledby="server-three-heading"
        data-testid="server-step-three"
      >
        <h2 id="server-three-heading">Three</h2>
      </section>
      <section ogStepperStep value="four" data-testid="server-step-four">Four</section>
      <ol aria-label="Server progress">
        @for (value of triggers; track value) {
          <li>
            <button ogStepperTrigger [value]="value" [attr.data-testid]="'server-trigger-' + value">
              {{ value }}
            </button>
          </li>
        }
      </ol>
    </div>
  `,
})
export class ServerStepperConsumer {
  protected readonly triggers = ["one", "two"];
}
