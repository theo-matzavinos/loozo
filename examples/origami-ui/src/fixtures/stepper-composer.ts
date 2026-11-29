import { Component, Directive, computed, inject, input, linkedSignal, signal } from "@angular/core";
import { FormField, form, required } from "@angular/forms/signals";
import type { FieldTree } from "@angular/forms/signals";
import {
  OrigamiStepper,
  OrigamiStepperNext,
  OrigamiStepperOptions,
  OrigamiStepperState,
  OrigamiStepperStep,
  OrigamiStepperStepOptions,
  OrigamiStepperStepState,
  OrigamiStepperTrigger,
  OrigamiStepperTriggerOptions,
} from "@loozo/origami-ui/stepper";

// SP17. Consumer parts composing the Stepper's through `hostDirectives` and replacing their whole
// Options: the root's current value is a plain writable signal (no model output), its `linear`
// a required input under the consumer's name; each Step and Trigger exposes the part's required
// `value` under the consumer's name, a Step's `field` comes from the consumer's own input, and a
// Trigger's ID derives from its value. The section rebinds an existing Step's and Trigger's
// value, so the Trigger's derived ID too. A second composer, `touchLock`, derives its root's
// `disabled` from a Step's touched state, which the linear move's own touch changes (SP22).

/** A root whose Options are its own: a plain-signal value, a required `flowLinear` and a fixed switch. */
@Directive({
  selector: "[flowStepper]",
  exportAs: "flowStepper",
  hostDirectives: [OrigamiStepper],
  providers: [OrigamiStepperOptions.provideExisting(() => FlowStepper)],
})
export class FlowStepper implements OrigamiStepperOptions {
  readonly value = signal<string | null>("details");
  readonly linear = input.required<boolean>({ alias: "flowLinear" });
  readonly disabled = computed(() => false);
  readonly state = inject(OrigamiStepperState);
}

/** A Step whose value is `flowStep` and whose tree is the consumer's `flowField`. */
@Directive({
  selector: "[flowStep]",
  exportAs: "flowStep",
  hostDirectives: [{ directive: OrigamiStepperStep, inputs: ["value: flowStep"] }],
  providers: [OrigamiStepperStepOptions.provideExisting(() => FlowStep)],
})
export class FlowStep implements OrigamiStepperStepOptions {
  readonly value = input.required<string>({ alias: "flowStep" });
  readonly field = input<FieldTree<unknown> | undefined>(undefined, { alias: "flowField" });
  readonly disabled = signal(false);
  readonly state = inject(OrigamiStepperStepState);
}

/** A Trigger whose value is `flowTrigger` and whose ID derives from it. */
@Directive({
  selector: "button[flowTrigger]",
  hostDirectives: [{ directive: OrigamiStepperTrigger, inputs: ["value: flowTrigger"] }],
  providers: [OrigamiStepperTriggerOptions.provideExisting(() => FlowTrigger)],
})
export class FlowTrigger implements OrigamiStepperTriggerOptions {
  readonly value = input.required<string>({ alias: "flowTrigger" });
  readonly id = computed(() => `flow-trigger-${this.value()}`);
  readonly focusableWhenDisabled = signal(false);
}

/** A root that locks itself once `touchLock`'s tree is touched, as a host pausing navigation can. */
@Directive({
  selector: "[touchLock]",
  exportAs: "touchLock",
  hostDirectives: [OrigamiStepper],
  providers: [OrigamiStepperOptions.provideExisting(() => TouchLockStepper)],
})
export class TouchLockStepper implements OrigamiStepperOptions {
  readonly lockField = input.required<FieldTree<unknown>>({ alias: "touchLock" });
  readonly start = input<string | null>(null, { alias: "lockStart" });
  readonly value = linkedSignal(() => this.start());
  readonly linear = computed(() => true);
  readonly disabled = computed(() => this.lockField()().touched());
}

@Component({
  selector: "acceptance-stepper-composer",
  imports: [
    FormField,
    FlowStepper,
    FlowStep,
    FlowTrigger,
    OrigamiStepper,
    OrigamiStepperNext,
    OrigamiStepperStep,
    TouchLockStepper,
  ],
  template: `
    <section class="case">
      <h2>Composer</h2>
      <div flowStepper #flow="flowStepper" data-testid="flow" [flowLinear]="true">
        <ol aria-label="Flow progress">
          <li><button flowTrigger="details" data-testid="flow-trigger-details">Details</button></li>
          <li>
            <button [flowTrigger]="confirmTrigger()" data-testid="flow-trigger-confirm">
              Confirm
            </button>
          </li>
        </ol>
        <section
          flowStep="details"
          #details="flowStep"
          data-testid="flow-details"
          [flowField]="bound() ? detailsForm : undefined"
        >
          <label>Email <input data-testid="flow-email" [formField]="detailsForm.email" /></label>
          <output data-testid="flow-details-state"
            >{{ details.state.current() }}|{{ details.state.invalid() }}</output
          >
          <button ogStepperNext data-testid="flow-next">Continue</button>
        </section>
        <section [flowStep]="confirmStep()" data-testid="flow-confirm">Confirm</section>
        <output data-testid="flow-value"
          >{{ flow.value() ?? "null" }}|{{ flow.state.value() }}</output
        >
      </div>
      <button type="button" data-testid="flow-unbind" (click)="bound.set(!bound())">
        Toggle the details field
      </button>
      <button type="button" data-testid="flow-rename-step" (click)="confirmStep.set('review')">
        Rename the confirm Step
      </button>
      <button
        type="button"
        data-testid="flow-rename-trigger"
        (click)="confirmTrigger.set('review')"
      >
        Rename the confirm Trigger
      </button>
    </section>

    <section class="case">
      <h2>Touch lock</h2>
      <div [touchLock]="lockA.one" #a="touchLock" data-testid="lock-a">
        <section ogStepperStep value="one" data-testid="lock-a-one" [field]="lockA.one">
          <label>Name <input data-testid="lock-a-name" [formField]="lockA.one.name" /></label>
        </section>
        <section ogStepperStep value="two" data-testid="lock-a-two" [field]="lockA.two">
          Two
        </section>
        <section ogStepperStep value="three" data-testid="lock-a-three">Three</section>
        <button ogStepperNext data-testid="lock-a-next">Continue</button>
      </div>
      <output data-testid="lock-a-value">{{ a.value() ?? "null" }}</output>

      <div [touchLock]="lockB.one" lockStart="two" #b="touchLock" data-testid="lock-b">
        <section ogStepperStep value="one" data-testid="lock-b-one" [field]="lockB.one">
          <label>Name <input data-testid="lock-b-name" [formField]="lockB.one.name" /></label>
        </section>
        <section ogStepperStep value="two" data-testid="lock-b-two" [field]="lockB.two">
          Two
        </section>
        <section ogStepperStep value="three" data-testid="lock-b-three">Three</section>
        <button ogStepperNext data-testid="lock-b-next">Continue</button>
      </div>
      <output data-testid="lock-b-value">{{ b.value() ?? "null" }}</output>

      <!-- A template-bound lock reaches the root only at the next change detection. -->
      <div ogStepper linear [disabled]="lockC.one().touched()" #c="ogStepper" data-testid="lock-c">
        <section ogStepperStep value="one" data-testid="lock-c-one" [field]="lockC.one">
          <label>Name <input data-testid="lock-c-name" [formField]="lockC.one.name" /></label>
        </section>
        <section ogStepperStep value="two" data-testid="lock-c-two" [field]="lockC.two">
          Two
        </section>
        <section ogStepperStep value="three" data-testid="lock-c-three">Three</section>
        <button ogStepperNext data-testid="lock-c-next">Continue</button>
      </div>
      <output data-testid="lock-c-value">{{ c.state.value() ?? "null" }}</output>
    </section>
  `,
})
export class StepperComposerSection {
  readonly bound = signal(true);
  readonly confirmStep = signal("confirm");
  readonly confirmTrigger = signal("confirm");
  // Valid and untouched: the move's own touch locks the root.
  readonly lockA = form(signal({ one: { name: "Theo" }, two: { card: "4242" } }), (path) => {
    required(path.one.name);
    required(path.two.card);
  });
  // Step one, before the current Step two, has a known error the move would return to.
  readonly lockB = form(signal({ one: { name: "" }, two: { card: "4242" } }), (path) => {
    required(path.one.name);
    required(path.two.card);
  });
  // Valid and untouched, with a lock bound in the template.
  readonly lockC = form(signal({ one: { name: "Theo" }, two: { card: "4242" } }), (path) => {
    required(path.one.name);
    required(path.two.card);
  });
  readonly detailsForm = form(signal({ email: "" }), (path) => {
    required(path.email);
  });
}
