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
 * A button that makes the Step with its `value` current, for a list of the steps. It must be a
 * `<button>` anywhere inside an `ogStepper`; without one it throws. Put the Triggers in an `<ol>`
 * with a name. Several can share a Step's value, and the first of them to be mounted names the
 * Step.
 *
 * It is disabled while the root or its Step is, while no Step has its value, and with `linear`
 * while it would move forward past an invalid or pending Step. Going back skips that validation.
 * With `linear`, a click forward first marks the fields of the enabled Steps before its own as
 * touched, and moves only if they are all valid. Otherwise it takes the user to the first error it
 * can reach, as `ogStepperNext` does.
 *
 * Focus stays on the Trigger after a move. One inside the Step it leaves is hidden or removed with
 * it and loses focus, so inside a Step use `ogStepperNext` and `ogStepperPrevious`.
 *
 * It sets `type="button"`, `id`, `aria-current="step"` while its Step is current, and its Step's
 * `data-current`, `data-complete` and `data-invalid`. While disabled it has `aria-disabled="true"`,
 * `data-disabled` and native `disabled`, which `focusableWhenDisabled` leaves out. It composes
 * `ogButton`, so don't add another button primitive to it.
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
