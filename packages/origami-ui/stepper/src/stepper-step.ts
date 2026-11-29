import {
  DestroyRef,
  Directive,
  ElementRef,
  Service,
  booleanAttribute,
  computed,
  forwardRef,
  inject,
  input,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import type { FieldTree } from "@angular/forms/signals";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { StepperContext } from "./stepper-context";
import type { StepperStepRecord } from "./stepper-context";

/**
 * Effective Step configuration. Other parts read it only once the Step has registered in
 * `ngOnInit`, after Angular set its inputs, so replacement Options may use required inputs.
 */
export abstract class OrigamiStepperStepOptions {
  /** The Step's value: unique within its root, and paired with the Triggers of the same value. */
  abstract readonly value: Signal<string>;
  /**
   * This Step's own Signal Forms tree: a standalone `form()` for the step, or the branch of a
   * shared form whose controls live in this Step, such as `checkout.shipping`. Undefined never
   * blocks. The Stepper reads `valid()`, `invalid()`, `touched()`, `errorSummary()` and the bound
   * controls of the summary's fields, and writes only `markAsTouched()`, in linear mode, when a
   * forward user move passes this Step. A tree that includes another Step's required fields keeps
   * the gate shut, since the user can't fix them here.
   */
  abstract readonly field: Signal<FieldTree<unknown> | undefined>;
  /**
   * Makes the Step ineligible: Next and Previous skip it, its Triggers are disabled, the gate
   * ignores its field and it is never complete. The root's `disabled` is a separate switch.
   */
  abstract readonly disabled: Signal<boolean>;

  /**
   * Replaces Step Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiStepperStepOptions> | AbstractType<OrigamiStepperStepOptions>,
  ): Provider {
    return { provide: OrigamiStepperStepOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all Step Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply value, field and disabled.
   * @returns A local provider; unused directive defaults are not merged into the result.
   */
  static provideFactory(factory: () => OrigamiStepperStepOptions): Provider {
    return { provide: OrigamiStepperStepOptions, useFactory: factory };
  }
}

/** @internal A Step's registration record and its derived process facts. */
@Service({ autoProvided: false })
export class StepperStepContext implements StepperStepRecord {
  readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly options = injectDeferred(OrigamiStepperStepOptions);

  // A Step belongs to the root around its element, never to one on its own host.
  readonly #context = inject(StepperContext, { skipSelf: true });

  readonly current = computed(() => this.#context.isCurrent(this));
  readonly complete = computed(() => this.#context.isComplete(this));
  readonly reachable = computed(() => this.#context.isReachable(this));
  readonly invalid = computed(() => this.#context.isInvalid(this));
  readonly disabled = computed(() => this.options().disabled());
}

/** Locally provided readonly facade for one Step, read through its `state` or by injection. */
@Service({ autoProvided: false })
export class OrigamiStepperStepState {
  readonly #step = inject(StepperStepContext);

  /** This registered Step is the root's effective current Step. */
  readonly current: Signal<boolean> = this.#step.current;
  /** Before the current Step, eligible, and its field (if any) `valid()`. */
  readonly complete: Signal<boolean> = this.#step.complete;
  /**
   * A user move could make this Step current now, the root's disabled switch aside: it is
   * eligible, and at or before the current Step, or the root isn't linear, or every eligible
   * Step before it is `valid()`.
   */
  readonly reachable: Signal<boolean> = this.#step.reachable;
  /** Its field is `invalid()` and `touched()`: Field's shown-errors policy. */
  readonly invalid: Signal<boolean> = this.#step.invalid;
  /** The Step's own effective `disabled`: it is ineligible. */
  readonly disabled: Signal<boolean> = this.#step.disabled;
}

/**
 * One step of the nearest Stepper root: a static `role="group"` that is `hidden` unless it is
 * the current Step, with a static `tabindex="-1"` so it can take focus after a Next or Previous
 * (a consumer's static `tabindex` overrides it). Its `aria-labelledby` names the first registered
 * Trigger with its value, else its own static `aria-labelledby`, else it is absent: give it a
 * heading's ID statically for a Step whose Trigger may not be mounted. Empty `data-current`,
 * `data-complete`, `data-invalid` and `data-disabled` follow its State.
 *
 * It registers once Angular has set its inputs, and order is the DOM order of the registered
 * Steps. Put lazy content inside it, such as `@if (step.state.current())`; a Step inside its
 * own `@defer` or a later-created view is unsupported. Active-only content destroys its
 * controls on every move, so their drafts are dropped. Style `[hidden]` when CSS sets the Step's
 * `display`. Requires a Stepper root around its element. A nested Stepper goes on an element
 * inside the Step; on the Step's own host it's unsupported, since both declare `value` and
 * `disabled`.
 */
@Directive({
  selector: "[ogStepperStep]",
  exportAs: "ogStepperStep",
  providers: [
    StepperStepContext,
    OrigamiStepperStepState,
    OrigamiStepperStepOptions.provideExisting(() => OrigamiStepperStep),
  ],
  host: {
    role: "group",
    tabindex: "-1",
    // The static default a consumer's static value overrides. Hydration writes the static
    // attributes onto the server's element before the Step is created, so the constructor reads
    // this default or the consumer's value rather than the server's naming of a Trigger.
    "aria-labelledby": "",
    "[attr.aria-labelledby]": "labelledBy()",
    "[attr.hidden]": "hiddenAttribute()",
    "[attr.data-current]": "currentAttribute()",
    "[attr.data-complete]": "completeAttribute()",
    "[attr.data-invalid]": "invalidAttribute()",
    "[attr.data-disabled]": "disabledAttribute()",
  },
})
export class OrigamiStepperStep implements OrigamiStepperStepOptions {
  /**
   * Own value input, required: give each Step a value unique within its root, and its Triggers
   * the same value. Replaced Options supply the effective value.
   */
  readonly value = input.required<string>();
  /** Own Signal Forms tree, default undefined, which never blocks; replaced Options supply the effective tree. */
  readonly field = input<FieldTree<unknown> | undefined>(undefined);
  /** Own disabled input, default false with boolean-attribute coercion: the Step is ineligible while true. */
  readonly disabled = input(false, { transform: booleanAttribute });
  /** This Step's readonly process facts. */
  readonly state = inject(OrigamiStepperStepState);

  readonly #context = inject(StepperContext, { skipSelf: true });
  readonly #step = inject(StepperStepContext);
  readonly #destroyRef = inject(DestroyRef);
  readonly #staticLabelledBy = this.#step.element.getAttribute("aria-labelledby");

  /** @internal The first registered Trigger's ID, else the static value, else absent. */
  protected readonly labelledBy = computed(() => {
    const triggerId = this.#context.triggerId(this.#step.options().value());

    if (triggerId !== null) {
      return triggerId;
    }

    if (this.#staticLabelledBy === null || this.#staticLabelledBy === "") {
      return null;
    }

    return this.#staticLabelledBy;
  });

  /** @internal Hidden unless current. */
  protected readonly hiddenAttribute = computed(() => {
    if (this.#step.current()) {
      return null;
    }

    return "";
  });

  /** @internal Current host marker. */
  protected readonly currentAttribute = computed(() => marker(this.#step.current()));
  /** @internal Complete host marker. */
  protected readonly completeAttribute = computed(() => marker(this.#step.complete()));
  /** @internal Shown-errors host marker. */
  protected readonly invalidAttribute = computed(() => marker(this.#step.invalid()));
  /** @internal Ineligible host marker. */
  protected readonly disabledAttribute = computed(() => marker(this.#step.disabled()));

  /** @internal Registers this Step once Angular has set its inputs. */
  ngOnInit(): void {
    this.#context.registerStep(this.#step, this.#destroyRef);
  }
}

function marker(on: boolean): "" | null {
  if (on) {
    return "";
  }

  return null;
}
