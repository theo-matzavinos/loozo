import { isPlatformBrowser } from "@angular/common";
import { Component, PLATFORM_ID, inject, resource, signal } from "@angular/core";
import type { WritableSignal } from "@angular/core";
import {
  FormField,
  debounce,
  form,
  required,
  validate,
  validateAsync,
} from "@angular/forms/signals";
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
import type { OrigamiStepperState } from "@loozo/origami-ui/stepper";
import { StepperComposerSection } from "./stepper-composer.js";

// SP2–SP19. Each section is its own root: `checkout` is the consumers' layout (an ordered list of
// Triggers, active-only Step content with Back and Continue inside each Step), `registry` the
// fallback and registration rules, `labels` the Step's name, `gate` the linear rule over mounted
// content, `pending` an async validator, `whole` focus targets outside the Step, `draft` and
// `skip` drafts still buffered when a move starts (time-debounced, written without focus), and `replay`
// clicks before hydration. In the browser, `window.stepperFixture` is this fixture, so a case
// can seed form values and switch flags without extra buttons.

type Flag =
  | "checkoutDisabled"
  | "hiddenDuplicate"
  | "footer"
  | "chain"
  | "steal"
  | "preventMousedown"
  | "registryDisabled"
  | "aDisabled"
  | "bDisabled"
  | "cDisabled"
  | "xMounted"
  | "oneTrigger"
  | "threeList"
  | "threeSheet"
  | "gateLinear"
  | "threeIneligible"
  | "pendingOn"
  | "branchError"
  | "handoff"
  | "jump"
  | "bounce"
  | "requireNick";

/** The replay section's Steps, in their own component view. */
@Component({
  selector: "acceptance-stepper-replay-steps",
  imports: [FormField, OrigamiStepperStep, OrigamiStepperNext],
  template: `
    <section
      ogStepperStep
      value="one"
      data-testid="replay-one"
      [field]="fixture.replayForm"
      #one="ogStepperStep"
    >
      @if (one.state.current()) {
        <label
          >Name <input data-testid="replay-name" [formField]="fixture.replayForm.name"
        /></label>
        <button
          ogStepperNext
          data-testid="replay-next"
          (click)="fixture.replayClicks.set(fixture.replayClicks() + 1)"
        >
          Continue
        </button>
      }
    </section>
    <section ogStepperStep value="two" data-testid="replay-two">Two</section>
    <section ogStepperStep value="three" data-testid="replay-three">Three</section>
  `,
})
export class StepperReplaySteps {
  protected readonly fixture = inject(StepperFixture);
}

@Component({
  selector: "acceptance-stepper-fixture",
  host: { "[attr.data-client-rendered]": "clientRendered" },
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
    StepperComposerSection,
    StepperReplaySteps,
  ],
  styles: `
    .case {
      margin-block: 1rem;
    }
    ol {
      display: flex;
      gap: 0.5rem;
      padding: 0;
      list-style: none;
    }
    [ogStepperStep] {
      padding: 0.5rem;
      border: 1px solid #94a3b8;
    }
    [ogStepperStep]:focus {
      outline: 2px solid #2563eb;
    }
    label {
      display: block;
    }
  `,
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach stepper behavior
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>

    <section class="case">
      <h2>Checkout</h2>
      <div
        ogStepper
        linear
        #checkout="ogStepper"
        data-testid="checkout"
        [(value)]="checkoutStep"
        [disabled]="flags.checkoutDisabled()"
        (valueChange)="checkoutChanged($event)"
      >
        <output data-testid="checkout-state">{{ describe(checkout.state) }}</output>
        <ol aria-label="Checkout progress">
          <li>
            <button
              ogStepperTrigger
              value="shipping"
              id="checkout-trigger-shipping"
              data-testid="checkout-trigger-shipping"
              (mousedown)="mousedown($event)"
            >
              Shipping
            </button>
          </li>
          <li>
            <button
              ogStepperTrigger
              value="payment"
              id="checkout-trigger-payment"
              data-testid="checkout-trigger-payment"
              (mousedown)="mousedown($event)"
            >
              Payment
            </button>
          </li>
          <li>
            <button
              ogStepperTrigger
              value="review"
              id="checkout-trigger-review"
              data-testid="checkout-trigger-review"
              (mousedown)="mousedown($event)"
            >
              Review
            </button>
          </li>
        </ol>

        <section
          ogStepperStep
          value="shipping"
          id="checkout-shipping"
          data-testid="checkout-shipping"
          [field]="checkoutForm.shipping"
          #shipping="ogStepperStep"
        >
          @if (shipping.state.current()) {
            <h3>Shipping</h3>
            @if (flags.hiddenDuplicate()) {
              <input
                data-testid="checkout-name-hidden"
                style="display: none"
                [formField]="checkoutForm.shipping.name"
              />
            }
            @for (part of shippingOrder(); track part) {
              @if (part === "name") {
                <div ogField #name="ogField">
                  <label ogFieldLabel>Name</label>
                  <input
                    ogFieldControl
                    data-testid="checkout-name"
                    [formField]="checkoutForm.shipping.name"
                    (focus)="nameFocused(elsewhere, checkout)"
                  />
                  @if (name.state.errorsShown()) {
                    <p ogFieldError data-testid="checkout-name-error">Enter a name</p>
                  }
                </div>
              } @else {
                <div ogField #address="ogField">
                  <label ogFieldLabel>Address</label>
                  <input
                    ogFieldControl
                    data-testid="checkout-address"
                    [formField]="checkoutForm.shipping.address"
                  />
                  @if (address.state.errorsShown()) {
                    <p ogFieldError data-testid="checkout-address-error">Enter an address</p>
                  }
                </div>
              }
            }
            <button
              ogStepperNext
              data-testid="checkout-shipping-next"
              (mousedown)="mousedown($event)"
              (click)="steal(elsewhere)"
            >
              Continue
            </button>
          }
        </section>

        <section
          ogStepperStep
          value="payment"
          id="checkout-payment"
          data-testid="checkout-payment"
          [field]="checkoutForm.payment"
          #payment="ogStepperStep"
        >
          @if (payment.state.current()) {
            <h3>Payment</h3>
            <div ogField #card="ogField">
              <label ogFieldLabel>Card</label>
              <input
                ogFieldControl
                data-testid="checkout-card"
                [formField]="checkoutForm.payment.card"
              />
              @if (card.state.errorsShown()) {
                <p ogFieldError data-testid="checkout-card-error">Enter a card</p>
              }
            </div>
            <button ogStepperPrevious data-testid="checkout-payment-previous">Back</button>
            <button ogStepperNext data-testid="checkout-payment-next">Continue</button>
          }
        </section>

        <section
          ogStepperStep
          value="review"
          id="checkout-review"
          data-testid="checkout-review"
          #review="ogStepperStep"
        >
          @if (review.state.current()) {
            <h3>Review</h3>
            <button ogStepperPrevious data-testid="checkout-review-previous">Back</button>
            <button type="button" data-testid="checkout-submit">Place order</button>
          }
        </section>

        @if (flags.footer()) {
          <footer>
            <label>Notes <input data-testid="checkout-notes" /></label>
            <button
              ogStepperPrevious
              data-testid="checkout-footer-previous"
              (mousedown)="mousedown($event)"
            >
              Back
            </button>
            <button
              ogStepperNext
              data-testid="checkout-footer-next"
              (mousedown)="mousedown($event)"
            >
              Continue
            </button>
          </footer>
        }
      </div>
      <button type="button" data-testid="checkout-elsewhere" #elsewhere>Elsewhere</button>
      <output data-testid="checkout-value">{{ checkoutStep() ?? "null" }}</output>
      <output data-testid="checkout-log">{{ checkoutLog().join(",") }}</output>
    </section>

    <section class="case">
      <h2>Registry</h2>
      <div
        ogStepper
        #registry="ogStepper"
        data-testid="registry"
        [(value)]="registryStep"
        [disabled]="flags.registryDisabled()"
        (valueChange)="registryLog.set(registryLog().concat($event ?? 'null'))"
      >
        <output data-testid="registry-state">{{ describe(registry.state) }}</output>
        <ol aria-label="Registry progress">
          <li><button ogStepperTrigger value="a" data-testid="registry-trigger-a">A</button></li>
          <li><button ogStepperTrigger value="b" data-testid="registry-trigger-b">B</button></li>
          <li><button ogStepperTrigger value="c" data-testid="registry-trigger-c">C</button></li>
          <li>
            <button
              ogStepperTrigger
              value="x"
              focusableWhenDisabled
              data-testid="registry-trigger-x"
            >
              X
            </button>
          </li>
        </ol>
        <section ogStepperStep value="a" data-testid="registry-a" [disabled]="flags.aDisabled()">
          A
        </section>
        <section ogStepperStep value="b" data-testid="registry-b" [disabled]="flags.bDisabled()">
          B
        </section>
        <section ogStepperStep value="c" data-testid="registry-c" [disabled]="flags.cDisabled()">
          C
        </section>
        @if (flags.xMounted()) {
          <section ogStepperStep value="x" data-testid="registry-x">X</section>
        }
        <button ogStepperPrevious data-testid="registry-previous">Back</button>
        <button ogStepperNext data-testid="registry-next">Continue</button>
      </div>
      <output data-testid="registry-value">{{ registryStep() ?? "null" }}</output>
      <output data-testid="registry-log">{{ registryLog().join(",") }}</output>
    </section>

    <section class="case">
      <h2>Labels</h2>
      <div ogStepper data-testid="labels" [(value)]="labelsStep">
        <ol aria-label="Labels progress">
          @if (flags.oneTrigger()) {
            <li>
              <button
                ogStepperTrigger
                value="one"
                id="labels-trigger-one"
                data-testid="labels-trigger-one"
              >
                One
              </button>
            </li>
          }
          @if (flags.threeList()) {
            <li>
              <button
                ogStepperTrigger
                value="three"
                id="labels-three-list"
                data-testid="labels-three-list"
              >
                Three
              </button>
            </li>
          }
        </ol>
        @if (flags.threeSheet()) {
          <div data-testid="labels-sheet">
            <button
              ogStepperTrigger
              value="three"
              id="labels-three-sheet"
              data-testid="labels-three-sheet"
            >
              Three
            </button>
          </div>
        }
        <section
          ogStepperStep
          value="one"
          aria-labelledby="labels-one-heading"
          data-testid="labels-one"
        >
          <h3 id="labels-one-heading">One heading</h3>
        </section>
        <section ogStepperStep value="two" data-testid="labels-two">Two</section>
        <section ogStepperStep value="three" data-testid="labels-three">Three</section>
      </div>
    </section>

    <section class="case">
      <h2>Gate</h2>
      <div
        ogStepper
        #gate="ogStepper"
        data-testid="gate"
        [(value)]="gateStep"
        [linear]="flags.gateLinear()"
      >
        <output data-testid="gate-state">{{ describe(gate.state) }}</output>
        <ol aria-label="Gate progress">
          <li><button ogStepperTrigger value="one" data-testid="gate-trigger-one">One</button></li>
          <li><button ogStepperTrigger value="two" data-testid="gate-trigger-two">Two</button></li>
          <li>
            <button ogStepperTrigger value="three" data-testid="gate-trigger-three">Three</button>
          </li>
          <li>
            <button ogStepperTrigger value="four" data-testid="gate-trigger-four">Four</button>
          </li>
        </ol>
        <section ogStepperStep value="one" data-testid="gate-one" [field]="gateForm.one">
          <label>X <input data-testid="gate-x" [formField]="gateForm.one.x" /></label>
        </section>
        <section ogStepperStep value="two" data-testid="gate-two" [field]="gateForm.two">
          <label>Y <input data-testid="gate-y" [formField]="gateForm.two.y" /></label>
        </section>
        <section
          ogStepperStep
          value="three"
          data-testid="gate-three"
          [disabled]="flags.threeIneligible()"
        >
          Three
        </section>
        <section ogStepperStep value="four" data-testid="gate-four">Four</section>
        <button ogStepperPrevious data-testid="gate-previous">Back</button>
        <button ogStepperNext data-testid="gate-next">Continue</button>
      </div>
      <output data-testid="gate-value">{{ gateStep() ?? "null" }}</output>
    </section>

    <section class="case">
      <h2>Pending</h2>
      <div ogStepper linear data-testid="pending" [(value)]="pendingStep">
        <section
          ogStepperStep
          value="shipping"
          data-testid="pending-shipping"
          [field]="pendingForm.shipping"
        >
          <label
            >Address
            <input data-testid="pending-address" [formField]="pendingForm.shipping.address"
          /></label>
        </section>
        <section
          ogStepperStep
          value="payment"
          data-testid="pending-payment"
          [field]="pendingForm.payment"
        >
          <label
            >Card <input data-testid="pending-card" [formField]="pendingForm.payment.card"
          /></label>
          <button ogStepperNext data-testid="pending-next">Continue</button>
        </section>
        <section ogStepperStep value="review" data-testid="pending-review">Review</section>
      </div>
      <output data-testid="pending-value">{{ pendingStep() ?? "null" }}</output>
      <output data-testid="pending-shipping-pending">{{ pendingForm.shipping().pending() }}</output>
    </section>

    <section class="case">
      <h2>Whole form</h2>
      <div ogStepper linear data-testid="whole" [(value)]="wholeStep">
        <section ogStepperStep value="a" data-testid="whole-a" [field]="wholeForm">
          <p>The whole form, whose code lives in the next step.</p>
        </section>
        <section ogStepperStep value="b" data-testid="whole-b">
          <label>Code <input data-testid="whole-code" [formField]="wholeForm.code" /></label>
        </section>
        <section ogStepperStep value="c" data-testid="whole-c" [field]="branchForm">
          <p>A form whose only error is its own, with no bound control.</p>
          <label>Note <input data-testid="whole-note" [formField]="branchForm.note" /></label>
        </section>
        <section ogStepperStep value="d" data-testid="whole-d">Done</section>
        <button ogStepperNext data-testid="whole-next">Continue</button>
      </div>
      <output data-testid="whole-value">{{ wholeStep() ?? "null" }}</output>
    </section>

    <section class="case">
      <h2>Replay</h2>
      <div
        ogStepper
        linear
        data-testid="replay"
        [(value)]="replayStep"
        (valueChange)="replayLog.set(replayLog().concat($event ?? 'null'))"
      >
        <ol aria-label="Replay progress">
          <li>
            <button
              ogStepperTrigger
              value="one"
              data-testid="replay-trigger-one"
              (click)="replayClicks.set(replayClicks() + 1)"
            >
              One
            </button>
          </li>
          <li>
            <button
              ogStepperTrigger
              value="two"
              data-testid="replay-trigger-two"
              (click)="replayClicks.set(replayClicks() + 1)"
            >
              Two
            </button>
          </li>
          <li>
            <button ogStepperTrigger value="three" data-testid="replay-trigger-three">Three</button>
          </li>
        </ol>
        <!-- A child component's view: its Steps register after the Triggers' first binding pass. -->
        <acceptance-stepper-replay-steps />
      </div>
      <output data-testid="replay-value">{{ replayStep() ?? "null" }}</output>
      <output data-testid="replay-log">{{ replayLog().join(",") }}</output>
      <output data-testid="replay-clicks">{{ replayClicks() }}</output>
    </section>

    <section class="case">
      <h2>Buffered drafts</h2>
      <div ogStepper linear data-testid="draft" [(value)]="draftStep">
        <ol aria-label="Draft progress">
          <li><button ogStepperTrigger value="one" data-testid="draft-trigger-one">One</button></li>
          <li>
            <button
              ogStepperTrigger
              value="two"
              data-testid="draft-trigger-two"
              (mousedown)="$event.preventDefault()"
              (focus)="draftTriggerFocused()"
            >
              Two
            </button>
          </li>
          <li>
            <button ogStepperTrigger value="three" data-testid="draft-trigger-three">Three</button>
          </li>
        </ol>
        <section ogStepperStep value="one" data-testid="draft-one" [field]="draftForm">
          <label>Name <input data-testid="draft-name" [formField]="draftForm.name" /></label>
          <label>Nickname <input data-testid="draft-nick" [formField]="draftForm.nick" /></label>
          <button ogStepperNext data-testid="draft-next">Continue</button>
        </section>
        <section ogStepperStep value="two" data-testid="draft-two">
          <button ogStepperPrevious data-testid="draft-previous">Back</button>
        </section>
        <section ogStepperStep value="three" data-testid="draft-three">Three</section>
      </div>
      <output data-testid="draft-value">{{ draftStep() ?? "null" }}</output>
      <output data-testid="draft-committed">{{ draftForm.name().value() }}</output>
      <output data-testid="draft-nick-committed">{{ draftForm.nick().value() }}</output>
    </section>

    <section class="case">
      <h2>Intermediate errors</h2>
      <div ogStepper linear data-testid="skip" [(value)]="skipStep">
        <ol aria-label="Skip progress">
          <li><button ogStepperTrigger value="one" data-testid="skip-trigger-one">One</button></li>
          <li><button ogStepperTrigger value="two" data-testid="skip-trigger-two">Two</button></li>
          <li>
            <button ogStepperTrigger value="three" data-testid="skip-trigger-three">Three</button>
          </li>
        </ol>
        <section ogStepperStep value="one" data-testid="skip-one" [field]="skipForm.one">
          <label>Code <input data-testid="skip-code" [formField]="skipForm.one.code" /></label>
        </section>
        <section ogStepperStep value="two" data-testid="skip-two" [field]="skipForm.two">
          <label>Card <input data-testid="skip-card" [formField]="skipForm.two.card" /></label>
        </section>
        <section ogStepperStep value="three" data-testid="skip-three">Three</section>
      </div>
      <output data-testid="skip-value">{{ skipStep() ?? "null" }}</output>
      <output data-testid="skip-pending">{{ skipForm.one().pending() }}</output>
    </section>

    <acceptance-stepper-composer />
  `,
})
export class StepperFixture {
  readonly clientRendered = isPlatformBrowser(inject(PLATFORM_ID)) || null;
  readonly attached = signal(false);
  readonly flags: Record<Flag, WritableSignal<boolean>> = {
    checkoutDisabled: signal(false),
    hiddenDuplicate: signal(false),
    footer: signal(false),
    chain: signal(false),
    steal: signal(false),
    preventMousedown: signal(false),
    registryDisabled: signal(false),
    aDisabled: signal(false),
    bDisabled: signal(false),
    cDisabled: signal(false),
    xMounted: signal(false),
    oneTrigger: signal(true),
    threeList: signal(true),
    threeSheet: signal(false),
    gateLinear: signal(false),
    threeIneligible: signal(false),
    pendingOn: signal(false),
    branchError: signal(true),
    handoff: signal(false),
    jump: signal(false),
    bounce: signal(false),
    requireNick: signal(false),
  };

  readonly checkoutStep = signal<string | null>(null);
  readonly checkoutLog = signal<readonly string[]>([]);
  readonly shippingOrder = signal<readonly string[]>(["name", "address"]);
  readonly checkoutForm = form(
    signal({ shipping: { name: "", address: "" }, payment: { card: "" } }),
    (path) => {
      required(path.shipping.name);
      required(path.shipping.address);
      required(path.payment.card);
      debounce(path.shipping.name, "blur");
    },
  );

  readonly registryStep = signal<string | null>(null);
  readonly registryLog = signal<readonly string[]>([]);
  readonly labelsStep = signal<string | null>(null);

  readonly gateStep = signal<string | null>(null);
  readonly gateForm = form(signal({ one: { x: "" }, two: { y: "" } }), (path) => {
    required(path.one.x);
    required(path.two.y);
  });

  readonly pendingStep = signal<string | null>("payment");
  #releasePending: () => void = () => {};
  readonly pendingForm = form(
    signal({ shipping: { address: "Main" }, payment: { card: "" } }),
    (path) => {
      required(path.payment.card);
      validateAsync(path.shipping.address, {
        params: ({ value }) => {
          if (this.flags.pendingOn()) {
            return value();
          }

          return undefined;
        },
        factory: (params) =>
          resource({
            params,
            loader: () =>
              new Promise<boolean>((resolve) => {
                this.#releasePending = () => resolve(true);
              }),
          }),
        onSuccess: () => undefined,
        onError: () => ({ kind: "address-check", message: "The address check failed." }),
      });
    },
  );

  readonly wholeStep = signal<string | null>(null);
  readonly wholeForm = form(signal({ code: "" }), (path) => {
    required(path.code);
  });
  readonly branchForm = form(signal({ note: "" }), (path) => {
    validate(path, () => {
      if (this.flags.branchError()) {
        return { kind: "branch", message: "Confirm the whole step." };
      }

      return undefined;
    });
  });

  readonly replayStep = signal<string | null>(null);
  readonly replayLog = signal<readonly string[]>([]);
  readonly replayClicks = signal(0);

  readonly draftStep = signal<string | null>(null);
  // A long time debounce: a value written into the input without focus, as autofill does, stays
  // a draft until something flushes it, and no blur happens to flush it.
  readonly nickRequired = signal(false);
  readonly draftForm = form(signal({ name: "", nick: "" }), (path) => {
    required(path.name);
    debounce(path.name, 60_000);
    required(path.nick, { when: () => this.nickRequired() });
    debounce(path.nick, 60_000);
  });

  readonly skipStep = signal<string | null>(null);
  readonly skipForm = form(signal({ one: { code: "ok" }, two: { card: "4242" } }), (path) => {
    required(path.two.card);
    debounce(path.one.code, 60_000);
    debounce(path.two.card, 60_000);
    // "check" starts a check that never settles: the Step is pending only.
    validateAsync(path.one.code, {
      params: ({ value }) => {
        if (value() === "check") {
          return value();
        }

        return undefined;
      },
      factory: (params) =>
        resource({
          params,
          loader: () => new Promise<boolean>(() => {}),
        }),
      onSuccess: () => undefined,
      onError: () => ({ kind: "code-check", message: "The code check failed." }),
    });
  });
  readonly replayForm = form(signal({ name: "Theo" }), (path) => {
    required(path.name);
  });

  constructor() {
    if (this.clientRendered) {
      (window as unknown as { stepperFixture: StepperFixture }).stepperFixture = this;
    }
  }

  /** Every State signal of a root, `|`-separated: value, index, count, hasPrevious, hasNext, linear, disabled. */
  protected describe(state: OrigamiStepperState): string {
    return [
      state.value() ?? "null",
      state.index(),
      state.count(),
      state.hasPrevious(),
      state.hasNext(),
      state.linear(),
      state.disabled(),
    ].join("|");
  }

  /** Seeds the checkout form's committed values. */
  seedCheckout(values: { name?: string; address?: string; card?: string }): void {
    const model = this.checkoutForm().value;
    const current = model();

    model.set({
      shipping: {
        name: values.name ?? current.shipping.name,
        address: values.address ?? current.shipping.address,
      },
      payment: { card: values.card ?? current.payment.card },
    });
  }

  /** Writes the gate form's committed values. */
  seedGate(x: string, y: string): void {
    this.gateForm().value.set({ one: { x }, two: { y } });
  }

  /** Commits the draft form's name, as a model write. */
  seedDraft(name: string): void {
    this.nickRequired.set(false);
    this.draftForm().value.set({ name, nick: "" });
  }

  /** Commits the intermediate-error form's values and makes Step one current. */
  resetSkip(): void {
    this.skipForm().value.set({ one: { code: "ok" }, two: { card: "4242" } });
    this.skipStep.set("one");
  }

  /** Writes the whole form's code, whose control lives in another Step. */
  seedWhole(code: string): void {
    this.wholeForm().value.set({ code });
  }

  /** Resolves the address check `pendingOn` started. */
  releasePending(): void {
    this.#releasePending();
  }

  /** Puts the address field before the name field, a keyed move of the same nodes. */
  reverseShipping(): void {
    this.shippingOrder.set(["address", "name"]);
  }

  protected checkoutChanged(value: string | null): void {
    this.checkoutLog.update((log) => log.concat(value ?? "null"));

    // A synchronous nested move from inside `valueChange`, through the persistent footer Next.
    if (this.flags.chain() && value === "payment") {
      const next = document.querySelector<HTMLButtonElement>("[data-testid=checkout-footer-next]");

      next?.click();
    }
  }

  /**
   * Name's own focus handler: `handoff` moves focus on to an application element, as a control
   * opening its own dialog does; `jump` writes the root's own model, so Payment is current at once,
   * and puts focus back where it was; `bounce` only puts focus back on Continue, as a control
   * refusing focus does.
   */
  protected nameFocused(elsewhere: HTMLElement, stepper: OrigamiStepper): void {
    if (this.flags.handoff()) {
      elsewhere.focus();
    }

    if (this.flags.jump()) {
      stepper.value.set("payment");
      document.querySelector<HTMLElement>("[data-testid=checkout-shipping-next]")?.focus();
    }

    if (this.flags.bounce()) {
      document.querySelector<HTMLElement>("[data-testid=checkout-shipping-next]")?.focus();
    }
  }

  /**
   * With `requireNick`, Trigger two's focus turns on a requirement the committed empty nick fails.
   * The Trigger prevents `mousedown`'s default, so that focus is its own activation's.
   */
  protected draftTriggerFocused(): void {
    if (this.flags.requireNick()) {
      this.nickRequired.set(true);
    }
  }

  /** A consumer that keeps focus on its pointer target, as a custom control can. */
  protected mousedown(event: MouseEvent): void {
    if (this.flags.preventMousedown()) {
      event.preventDefault();
    }
  }

  /** A consumer `(click)` that moves focus elsewhere after the move. */
  protected steal(target: HTMLElement): void {
    if (this.flags.steal()) {
      target.focus();
    }
  }
}
