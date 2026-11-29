import { Component, signal } from "@angular/core";
import { FormField, form, required } from "@angular/forms/signals";
import {
  OrigamiStepper,
  OrigamiStepperNext,
  OrigamiStepperPrevious,
  OrigamiStepperStep,
  OrigamiStepperTrigger,
} from "@loozo/origami-ui/stepper";

// Linear mode gates on Signal Forms validity, so the documented anatomy needs a form.
@Component({
  selector: "bench-root, bench-stepper",
  imports: [
    FormField,
    OrigamiStepper,
    OrigamiStepperStep,
    OrigamiStepperTrigger,
    OrigamiStepperNext,
    OrigamiStepperPrevious,
  ],
  template: `
    <div ogStepper linear [(value)]="step">
      <ol aria-label="Checkout progress">
        <li><button ogStepperTrigger value="shipping">Shipping</button></li>
        <li><button ogStepperTrigger value="review">Review</button></li>
      </ol>
      <section ogStepperStep value="shipping" [field]="checkout.shipping" #shipping="ogStepperStep">
        @if (shipping.state.current()) {
          <input aria-label="Name" [formField]="checkout.shipping.name" />
          <button ogStepperNext>Continue</button>
        }
      </section>
      <section ogStepperStep value="review" #review="ogStepperStep">
        @if (review.state.current()) {
          <button ogStepperPrevious>Back</button>
        }
      </section>
    </div>
  `,
})
export class Workload {
  readonly step = signal<string | null>(null);
  readonly checkout = form(signal({ shipping: { name: "" } }), (path) => {
    required(path.shipping.name);
  });
}
