import { Component, input, signal } from "@angular/core";
import { FormField, form, required } from "@angular/forms/signals";
import {
  OrigamiField,
  OrigamiFieldControl,
  OrigamiFieldError,
  OrigamiFieldLabel,
} from "@loozo/origami-ui/field";
import {
  OrigamiStepper,
  OrigamiStepperNext,
  OrigamiStepperPrevious,
  OrigamiStepperStep,
  OrigamiStepperTrigger,
} from "@loozo/origami-ui/stepper";

// A three-step checkout. The progress list is an ordered list of Triggers; each Step is a shell
// whose content renders only while it's current, with Back and Continue inside it and Place order
// instead of Continue on the last one. Each Step's `field` is its own branch of one form, so in
// linear mode Continue touches the branch, shows its errors and takes focus to the first one
// instead of moving on.
@Component({
  selector: "app-checkout",
  imports: [
    FormField,
    OrigamiField,
    OrigamiFieldControl,
    OrigamiFieldError,
    OrigamiFieldLabel,
    OrigamiStepper,
    OrigamiStepperStep,
    OrigamiStepperTrigger,
    OrigamiStepperNext,
    OrigamiStepperPrevious,
  ],
  template: `
    <div ogStepper class="stepper" [linear]="linear()" [(value)]="step" #stepper="ogStepper">
      <ol aria-label="Checkout progress" class="progress">
        <li><button ogStepperTrigger value="shipping">Shipping</button></li>
        <li><button ogStepperTrigger value="payment">Payment</button></li>
        <li><button ogStepperTrigger value="review">Review</button></li>
      </ol>
      <p class="count">Step {{ stepper.state.index() + 1 }} of {{ stepper.state.count() }}</p>

      <section ogStepperStep value="shipping" [field]="checkout.shipping" #shipping="ogStepperStep">
        @if (shipping.state.current()) {
          <h3>Shipping</h3>
          <div ogField #name="ogField" class="field">
            <label ogFieldLabel>Name</label>
            <input ogFieldControl [formField]="checkout.shipping.name" autocomplete="name" />
            @if (name.state.errorsShown()) {
              <p ogFieldError>Enter the recipient's name.</p>
            }
          </div>
          <div ogField #address="ogField" class="field">
            <label ogFieldLabel>Address</label>
            <input
              ogFieldControl
              [formField]="checkout.shipping.address"
              autocomplete="street-address"
            />
            @if (address.state.errorsShown()) {
              <p ogFieldError>Enter a delivery address.</p>
            }
          </div>
          <div class="actions"><button ogStepperNext>Continue</button></div>
        }
      </section>

      <section ogStepperStep value="payment" [field]="checkout.payment" #payment="ogStepperStep">
        @if (payment.state.current()) {
          <h3>Payment</h3>
          <div ogField #card="ogField" class="field">
            <label ogFieldLabel>Card number</label>
            <input ogFieldControl [formField]="checkout.payment.card" autocomplete="cc-number" />
            @if (card.state.errorsShown()) {
              <p ogFieldError>Enter a card number.</p>
            }
          </div>
          <div class="actions">
            <button ogStepperPrevious>Back</button>
            <button ogStepperNext>Continue</button>
          </div>
        }
      </section>

      <section ogStepperStep value="review" #review="ogStepperStep">
        @if (review.state.current()) {
          <h3>Review</h3>
          <p>{{ checkout.shipping.name().value() }}, {{ checkout.shipping.address().value() }}</p>
          <div class="actions">
            <button ogStepperPrevious>Back</button>
            <button type="button" (click)="placed.set(true)">Place order</button>
          </div>
          @if (placed()) {
            <p role="status">Order placed.</p>
          }
        }
      </section>
    </div>
  `,
  styles: `
    .stepper {
      display: grid;
      gap: 0.75rem;
      max-inline-size: 28rem;
    }
    .progress {
      display: flex;
      gap: 0.5rem;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .progress button {
      border: 1px solid #94a3b8;
      border-radius: 999px;
      padding: 0.25rem 0.75rem;
      background: transparent;
      color: inherit;
    }
    .progress button[aria-current="step"] {
      background: #2563eb;
      border-color: #2563eb;
      color: white;
    }
    .progress button[data-complete]::before {
      content: "✓ ";
    }
    .progress button[data-invalid] {
      border-color: #dc2626;
    }
    .progress button:disabled {
      opacity: 0.5;
    }
    .count {
      margin: 0;
      font-size: 0.875rem;
    }
    [ogStepperStep] {
      padding: 1rem;
      border: 1px solid #cbd5e1;
      border-radius: 0.5rem;
    }
    [ogStepperStep][hidden] {
      display: none;
    }
    [ogStepperStep]:focus-visible {
      outline: 2px solid #2563eb;
      outline-offset: 2px;
    }
    h3 {
      margin-block-start: 0;
    }
    .field {
      display: grid;
      gap: 0.25rem;
      margin-block-end: 0.75rem;
    }
    [ogFieldError] {
      margin: 0;
      color: #dc2626;
    }
    .actions {
      display: flex;
      gap: 0.5rem;
    }
  `,
})
export class Checkout {
  /** Whether Continue and forward Triggers need every earlier step to be valid. */
  readonly linear = input(true);
  protected readonly step = signal<string | null>(null);
  protected readonly placed = signal(false);
  protected readonly checkout = form(
    signal({ shipping: { name: "", address: "" }, payment: { card: "" } }),
    (path) => {
      required(path.shipping.name);
      required(path.shipping.address);
      required(path.payment.card);
    },
  );
}
