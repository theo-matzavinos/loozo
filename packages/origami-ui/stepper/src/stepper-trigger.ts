import {
  DestroyRef,
  Directive,
  ElementRef,
  booleanAttribute,
  computed,
  forwardRef,
  inject,
  input,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import { OrigamiButton, OrigamiButtonOptions } from "@loozo/origami-ui/button";
import { injectDeferred, injectUniqueId } from "@loozo/origami-ui/utils";
import { StepperContext } from "./stepper-context";

/**
 * Effective Trigger configuration. Other parts read it only once the Trigger has registered in
 * `ngOnInit`, after Angular set its inputs, so replacement Options may use required inputs.
 */
export abstract class OrigamiStepperTriggerOptions {
  /** The value of the Step this Trigger makes current and mirrors. */
  abstract readonly value: Signal<string>;
  /** Effective DOM ID, named by its Step's `aria-labelledby` while it is the first registered Trigger with that value. */
  abstract readonly id: Signal<string>;
  /**
   * While the Trigger is disabled (root disabled, no registered Step, an ineligible Step, or a
   * Step linear mode locks), it stays focusable: `aria-disabled="true"` and `data-disabled`
   * without native `disabled`. Activation stays blocked, but the button's own `(click)` listeners
   * still run. Default false.
   */
  abstract readonly focusableWhenDisabled: Signal<boolean>;

  /**
   * Replaces Trigger Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiStepperTriggerOptions> | AbstractType<OrigamiStepperTriggerOptions>,
  ): Provider {
    return { provide: OrigamiStepperTriggerOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all Trigger Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply value, id and
   *   focusableWhenDisabled.
   * @returns A local provider; unused directive defaults are not merged into the result.
   */
  static provideFactory(factory: () => OrigamiStepperTriggerOptions): Provider {
    return { provide: OrigamiStepperTriggerOptions, useFactory: factory };
  }
}

/**
 * A native `type="button"` that makes its Step current, for the consumer's progress list (an
 * `<ol>` of Triggers). `aria-current="step"` while its Step is current, whether or not it is
 * disabled; empty `data-current`, `data-complete` and `data-invalid` mirror its Step. The composed
 * `ogButton` is disabled while the root is disabled, while no registered Step has its value,
 * while its Step is ineligible, and while its Step is neither current nor reachable (linear mode
 * locks it): native `disabled`, `aria-disabled` and `data-disabled`, or without native `disabled`
 * when `focusableWhenDisabled`.
 *
 * Click, Enter or Space focuses it; a focusable disabled Trigger stops there. An enabled one then,
 * if it is still mounted, the root enabled and its Step registered and eligible, moves: its current
 * Step writes nothing, a backward or non-linear move writes the model, and a forward move in linear
 * mode touches every eligible Step's field before its Step, then, if the root is still enabled,
 * moves if the gate passes, or else takes focus to the first known error: the current Step writes
 * nothing, an earlier Step is moved back to first, and a Step between the current one and this
 * Trigger's Step is moved to first while it is reachable; when a pending-only blocker precedes it
 * nothing moves or focuses. Focus stays on the Trigger after a move while it stays mounted and
 * visible; a Trigger inside the Step it leaves loses it with that Step's content, so inline
 * navigation uses Next and Previous or the consumer's own focus handoff.
 * Several Triggers may share a value, such as a list and a sheet's copy; each mirrors the Step,
 * and the Step is named by the first registered one. Requires a nearest Stepper root.
 * A listener that destroys it, replaces its Options or parts, writes its state or moves focus
 * while it's still opening, closing, activating or dragging isn't supported (repository rule).
 */
@Directive({
  selector: "button[ogStepperTrigger]",
  hostDirectives: [OrigamiButton],
  providers: [
    OrigamiStepperTriggerOptions.provideExisting(() => OrigamiStepperTrigger),
    OrigamiButtonOptions.provideFactory(() => {
      const trigger = inject(OrigamiStepperTriggerOptions);
      const context = inject(StepperContext);

      return {
        disabled: computed(() => context.isTriggerDisabled(trigger.value())),
        focusableWhenDisabled: trigger.focusableWhenDisabled,
      };
    }),
  ],
  host: {
    "[id]": "effectiveId()",
    "[attr.aria-current]": "ariaCurrent()",
    "[attr.data-current]": "currentAttribute()",
    "[attr.data-complete]": "completeAttribute()",
    "[attr.data-invalid]": "invalidAttribute()",
    "(click)": "activate()",
  },
})
export class OrigamiStepperTrigger implements OrigamiStepperTriggerOptions {
  /** Own value input, required: the value of the Step it makes current. Replaced Options supply the effective value. */
  readonly value = input.required<string>();
  /** Own ID input, default opaque hydration-stable generated identity; replaced Options supply the effective ID. */
  readonly id = input(injectUniqueId("stepper-trigger"));
  /** Own input keeping the disabled Trigger focusable, default false with boolean-attribute coercion; replaced Options supply effective policy instead. */
  readonly focusableWhenDisabled = input(false, { transform: booleanAttribute });

  readonly #options = injectDeferred(OrigamiStepperTriggerOptions);

  readonly #context = inject(StepperContext);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);
  #destroyed = false;

  /** The first registered Step with this Trigger's value, or null. */
  readonly #step = computed(() => this.#context.stepFor(this.#options().value()));
  /** The composed Button's disabled policy, read live at activation. */
  readonly #disabled = computed(() => this.#context.isTriggerDisabled(this.#options().value()));

  /** @internal Readonly effective host identity. */
  protected readonly effectiveId = computed(() => this.#options().id());
  readonly #current = computed(() => {
    const step = this.#step();

    return step !== null && this.#context.isCurrent(step);
  });
  /** @internal `step` while its Step is current. */
  protected readonly ariaCurrent = computed(() => {
    if (this.#current()) {
      return "step";
    }

    return null;
  });
  /** @internal Current host marker. */
  protected readonly currentAttribute = computed(() => marker(this.#current()));
  /** @internal Complete host marker, mirroring the Step. */
  protected readonly completeAttribute = computed(() => {
    const step = this.#step();

    return marker(step !== null && this.#context.isComplete(step));
  });
  /** @internal Shown-errors host marker, mirroring the Step. */
  protected readonly invalidAttribute = computed(() => {
    const step = this.#step();

    return marker(step !== null && this.#context.isInvalid(step));
  });

  /** Resolves the nearest Stepper root synchronously; an orphan fails Angular DI clearly. */
  constructor() {
    this.#destroyRef.onDestroy(() => {
      this.#destroyed = true;
    });
  }

  /** @internal Registers this Trigger once Angular has set its inputs. */
  ngOnInit(): void {
    this.#context.registerTrigger(this.#options, this.#destroyRef);
  }

  /**
   * @internal Live native activation request. Not every engine focuses a clicked button, so
   * activation focuses this Trigger first, also while it is disabled but focusable; that focus
   * never moves. Its focus handlers may remove it, disable the root or the Step, or blur a
   * control whose flush closes the gate, so the guard runs again once focus returns; a closed
   * gate is the gated move's to handle, not a reason to return.
   */
  protected activate(): void {
    if (this.#destroyed) {
      return;
    }

    const wasEnabled = !this.#disabled();

    if (!wasEnabled && !this.#options().focusableWhenDisabled()) {
      return;
    }

    this.#element.focus();

    if (!wasEnabled || this.#destroyed || !this.#context.canMove()) {
      return;
    }

    const step = this.#step();

    if (step === null || step.options().disabled()) {
      return;
    }

    this.#context.goTo(step, this.#element);
  }
}

function marker(on: boolean): "" | null {
  if (on) {
    return "";
  }

  return null;
}
