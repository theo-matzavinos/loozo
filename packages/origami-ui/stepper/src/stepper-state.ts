import { Service, inject } from "@angular/core";
import type { Signal } from "@angular/core";
import { StepperContext } from "./stepper-context";

/**
 * Locally provided readonly facade for the nearest Stepper root; nested roots have independent
 * owners. It reports the effective process, which can differ from the raw model: with `value`
 * null, or naming no registered Step, the first eligible Step is current while the model stays
 * as it is until a user move.
 */
@Service({ autoProvided: false })
export class OrigamiStepperState {
  readonly #context = inject(StepperContext);

  /**
   * Effective current Step value: the first registered Step with the model's value, else the
   * first eligible registered Step's, else null. No writable alias is exposed.
   */
  readonly value: Signal<string | null> = this.#context.value;
  /** Index of the current Step among registered Steps in DOM order, or -1 with none. */
  readonly index: Signal<number> = this.#context.index;
  /** Registered Steps, ineligible ones included. */
  readonly count: Signal<number> = this.#context.count;
  /**
   * An eligible Step exists before the current one: what Previous targets. Button availability,
   * not whether the move is allowed now.
   */
  readonly hasPrevious: Signal<boolean> = this.#context.hasPrevious;
  /**
   * An eligible Step exists after the current one: what Next targets. Button availability, not
   * submission readiness or whether the linear gate would let the move through.
   */
  readonly hasNext: Signal<boolean> = this.#context.hasNext;
  /** Effective linear policy. */
  readonly linear: Signal<boolean> = this.#context.linear;
  /** Effective root interaction switch. External Options/model writes remain authoritative while disabled. */
  readonly disabled: Signal<boolean> = this.#context.disabled;
}
