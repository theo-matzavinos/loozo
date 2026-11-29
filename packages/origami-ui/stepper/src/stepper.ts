import { Directive, booleanAttribute, inject, input, model } from "@angular/core";
import { StepperContext } from "./stepper-context";
import { OrigamiStepperOptions } from "./stepper-options";
import { OrigamiStepperState } from "./stepper-state";

/**
 * Stepper root: owns one current Step value for its Steps, Triggers, Next and Previous through
 * nearest logical Angular DI. Order is the DOM order of the registered Steps; Triggers pair with
 * Steps by value and never define order. While the value is null or names no registered Step,
 * the first eligible Step is current; the model is never written without a user move, and
 * external writes stay authoritative. In linear mode a forward user move needs every eligible
 * earlier Step's Signal Forms `field` to be `valid()`: the move first touches those fields, and a
 * blocked one takes focus to the first known error, also behind a Step that is only pending when
 * the error is on the current or an earlier Step. Root `data-linear` and `data-disabled`
 * reflect effective Options; the root has no role. The consumer owns the progress list's markup
 * and name, labels, Step content, Submit and styling.
 *
 * Every Step of the process registers with its root: author Steps as shells and put lazy content
 * inside a Step, never a `@defer` or later-created view around a Step. Step values are unique
 * within a root.
 *
 * @example
 * ```html
 * <div ogStepper linear [(value)]="step">
 *   <ol aria-label="Checkout progress">
 *     <li><button ogStepperTrigger value="shipping">Shipping</button></li>
 *     <li><button ogStepperTrigger value="payment">Payment</button></li>
 *   </ol>
 *   <section ogStepperStep value="shipping" [field]="checkout.shipping" #shipping="ogStepperStep">
 *     @if (shipping.state.current()) {
 *       …
 *       <button ogStepperNext>Continue</button>
 *     }
 *   </section>
 *   <section ogStepperStep value="payment" #payment="ogStepperStep">
 *     @if (payment.state.current()) {
 *       …
 *       <button ogStepperPrevious>Back</button>
 *     }
 *   </section>
 * </div>
 * ```
 */
@Directive({
  selector: "[ogStepper]",
  exportAs: "ogStepper",
  providers: [
    StepperContext,
    OrigamiStepperState,
    OrigamiStepperOptions.provideExisting(() => OrigamiStepper),
  ],
  host: {
    "[attr.data-linear]": "linearAttribute()",
    "[attr.data-disabled]": "disabledAttribute()",
  },
})
export class OrigamiStepper implements OrigamiStepperOptions {
  /**
   * Own current-Step model, default null; `valueChange` emits user moves written to this model.
   * Replaced Options supply the effective value instead and do not fabricate this output.
   */
  readonly value = model<string | null>(null);
  /** Own linear input, default false with boolean-attribute coercion; replaced Options supply effective policy instead. */
  readonly linear = input(false, { transform: booleanAttribute });
  /** Own disabled input, default false with boolean-attribute coercion; replaced Options supply effective policy instead. */
  readonly disabled = input(false, { transform: booleanAttribute });
  /** This root's readonly effective observation, shared with its descendants. */
  readonly state = inject(OrigamiStepperState);

  readonly #context = inject(StepperContext);

  /** @internal Linear host marker. */
  protected readonly linearAttribute = this.#context.linearAttribute;
  /** @internal Disabled host marker. */
  protected readonly disabledAttribute = this.#context.disabledAttribute;
}
