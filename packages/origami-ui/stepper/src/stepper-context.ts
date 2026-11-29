import {
  DOCUMENT,
  DestroyRef,
  Injector,
  Service,
  afterNextRender,
  computed,
  inject,
  signal,
} from "@angular/core";
import type { WritableSignal } from "@angular/core";
import type { FormFieldBinding } from "@angular/forms/signals";
import { ɵdocumentOrder } from "@loozo/origami-ui/collection";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { OrigamiStepperOptions } from "./stepper-options";
import type { OrigamiStepperStepOptions } from "./stepper-step";
import type { OrigamiStepperTriggerOptions } from "./stepper-trigger";

/** One registered Step: its host element and its live effective Options. */
export interface StepperStepRecord {
  readonly element: HTMLElement;
  readonly options: () => OrigamiStepperStepOptions;
}

/** Where focus goes after the render that follows a move: the Step itself, or its first error. */
type FocusIntent = "step" | "error";

interface FocusRequest {
  readonly sequence: number;
  readonly record: StepperStepRecord;
  readonly intent: FocusIntent;
  /** The button whose activation made the request. */
  readonly origin: HTMLElement;
}

/**
 * @internal The Stepper root's private owner: the Step and Trigger registries, DOM order, the
 * effective current Step, the linear gate, the user moves and the one pending focus request.
 */
@Service({ autoProvided: false })
export class StepperContext {
  readonly #options = injectDeferred(OrigamiStepperOptions);
  readonly #injector = inject(Injector);
  readonly #document = inject(DOCUMENT);
  readonly #registeredSteps = signal<readonly StepperStepRecord[]>([]);
  readonly #triggers = signal<readonly (() => OrigamiStepperTriggerOptions)[]>([]);
  #destroyed = false;
  #focusSequence = 0;
  #pendingFocus: FocusRequest | null = null;

  readonly linear = computed(() => this.#options().linear());
  readonly disabled = computed(() => this.#options().disabled());

  /** Registered Steps in DOM order, sorted again only when membership changes. */
  readonly steps = computed(() => {
    const ordered = [...this.#registeredSteps()];

    ordered.sort((left, right) => ɵdocumentOrder(left.element, right.element));

    return ordered;
  });

  /** The first registered Step with the model's value, else the first eligible one, else null. */
  readonly current = computed<StepperStepRecord | null>(() => {
    const value = this.#options().value();
    const steps = this.steps();

    if (value !== null) {
      for (const step of steps) {
        if (step.options().value() === value) {
          return step;
        }
      }
    }

    for (const step of steps) {
      if (isEligible(step)) {
        return step;
      }
    }

    return null;
  });

  /** The current Step's index in DOM order, or -1. */
  readonly index = computed(() => {
    const current = this.current();

    if (current === null) {
      return -1;
    }

    return this.steps().indexOf(current);
  });

  /** The effective current Step's value, or null. */
  readonly value = computed(() => {
    const current = this.current();

    if (current === null) {
      return null;
    }

    return current.options().value();
  });

  readonly count = computed(() => this.steps().length);

  /** The first eligible Step after the current one, or null. */
  readonly nextTarget = computed(() => {
    const steps = this.steps();

    for (let index = this.index() + 1; index < steps.length; index++) {
      if (isEligible(steps[index])) {
        return steps[index];
      }
    }

    return null;
  });

  /** The last eligible Step before the current one, or null. */
  readonly previousTarget = computed(() => {
    const steps = this.steps();

    for (let index = this.index() - 1; index >= 0; index--) {
      if (isEligible(steps[index])) {
        return steps[index];
      }
    }

    return null;
  });

  readonly hasNext = computed(() => this.nextTarget() !== null);
  readonly hasPrevious = computed(() => this.previousTarget() !== null);

  /** Index of the first eligible Step whose field isn't `valid()`, or -1: what the gate stops at. */
  readonly #firstBlocker = computed(() => {
    const steps = this.steps();

    for (let index = 0; index < steps.length; index++) {
      if (!passesGate(steps[index])) {
        return index;
      }
    }

    return -1;
  });

  readonly linearAttribute = computed(() => {
    if (this.linear()) {
      return "";
    }

    return null;
  });

  readonly disabledAttribute = computed(() => {
    if (this.disabled()) {
      return "";
    }

    return null;
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.#destroyed = true;
    });
  }

  /** Registers a Step from its `ngOnInit`, unless its view is already destroyed; `destroyRef` removes it. */
  registerStep(record: StepperStepRecord, destroyRef: DestroyRef): void {
    register(this.#registeredSteps, record, destroyRef);
  }

  /** Registers a Trigger from its `ngOnInit`, unless its view is already destroyed; `destroyRef` removes it. */
  registerTrigger(options: () => OrigamiStepperTriggerOptions, destroyRef: DestroyRef): void {
    register(this.#triggers, options, destroyRef);
  }

  /** The first registered Step in DOM order with `value`, or null. */
  stepFor(value: string): StepperStepRecord | null {
    for (const step of this.steps()) {
      if (step.options().value() === value) {
        return step;
      }
    }

    return null;
  }

  /** ID of the first registered Trigger with `value`, or null. */
  triggerId(value: string): string | null {
    for (const trigger of this.#triggers()) {
      const options = trigger();

      if (options.value() === value) {
        return options.id();
      }
    }

    return null;
  }

  isCurrent(step: StepperStepRecord): boolean {
    return this.current() === step;
  }

  /** Before the current Step, eligible, and its field (if any) `valid()`. */
  isComplete(step: StepperStepRecord): boolean {
    const index = this.steps().indexOf(step);
    const isBeforeCurrent = index !== -1 && index < this.index();

    if (!isBeforeCurrent || !isEligible(step)) {
      return false;
    }

    const field = step.options().field();

    return field === undefined || field().valid();
  }

  /**
   * A user move could make this Step current now, the root's disabled switch aside: it is
   * eligible, and it is at or before the current Step, or the root isn't linear, or every Step
   * before it passes the gate.
   */
  isReachable(step: StepperStepRecord): boolean {
    const index = this.steps().indexOf(step);

    if (index === -1 || !isEligible(step)) {
      return false;
    }

    const isAtOrBeforeCurrent = index <= this.index();

    if (isAtOrBeforeCurrent || !this.linear()) {
      return true;
    }

    const blocker = this.#firstBlocker();

    return blocker === -1 || index <= blocker;
  }

  /** Its field is `invalid()` and `touched()`: Field's shown-errors policy. */
  isInvalid(step: StepperStepRecord): boolean {
    const field = step.options().field();

    if (field === undefined) {
      return false;
    }

    const state = field();

    return state.invalid() && state.touched();
  }

  /**
   * A Trigger with `value` is disabled while the root is disabled, while no registered Step has
   * the value, while that Step is ineligible, and while it is neither current nor reachable.
   */
  isTriggerDisabled(value: string): boolean {
    if (this.disabled()) {
      return true;
    }

    const step = this.stepFor(value);

    if (step === null || !isEligible(step)) {
      return true;
    }

    return !this.isCurrent(step) && !this.isReachable(step);
  }

  /** Whether a user move may run at all: the root is mounted and its interaction switch is on. */
  canMove(): boolean {
    return !this.#destroyed && !this.disabled();
  }

  /**
   * A Trigger's move to its Step, after the Trigger's own guard: the current Step writes
   * nothing, a backward or non-linear move just moves, and a forward move in linear mode takes
   * Next's gated path. A Trigger's successful move queues no focus; focus stays on it.
   */
  goTo(target: StepperStepRecord, origin: HTMLElement): void {
    if (!this.canMove() || target === this.current()) {
      return;
    }

    const isForward = this.steps().indexOf(target) > this.index();

    if (isForward && this.linear()) {
      this.#gatedForward(target, origin, null);
      return;
    }

    this.#commit(target, null, origin);
  }

  /** Next's move to the first eligible Step after the current one, gated in linear mode. */
  next(origin: HTMLElement): void {
    const target = this.nextTarget();

    if (!this.canMove() || target === null) {
      return;
    }

    if (this.linear()) {
      this.#gatedForward(target, origin, "step");
      return;
    }

    this.#commit(target, "step", origin);
  }

  /** Previous's move to the last eligible Step before the current one; never gated. */
  previous(origin: HTMLElement): void {
    const target = this.previousTarget();

    if (!this.canMove() || target === null) {
      return;
    }

    this.#commit(target, "step", origin);
  }

  /**
   * Touches every eligible Step's field before `target`, which flushes drafts, then, if the root
   * is still enabled, evaluates the gate once. A blocked move takes the user to the first blocking
   * Step with a known error (`invalid()`) and queues an error focus request for it: the current
   * Step writes nothing; an earlier Step, or a later one between the current Step and the target,
   * is moved to while it is reachable. When a pending-only blocker precedes that Step, nothing
   * moves or focuses.
   */
  #gatedForward(target: StepperStepRecord, origin: HTMLElement, intent: FocusIntent | null): void {
    const steps = this.steps();
    const targetIndex = steps.indexOf(target);

    for (let index = 0; index < targetIndex; index++) {
      const step = steps[index];
      const field = step.options().field();

      if (isEligible(step) && field !== undefined) {
        field().markAsTouched();
      }
    }

    // Touching flushes drafts and changes touched state synchronously, which a consumer's root
    // `disabled` can derive from: the move, the redirect and the error focus all need it still on.
    if (!this.canMove()) {
      return;
    }

    if (this.isReachable(target)) {
      this.#commit(target, intent, origin);
      return;
    }

    for (let index = 0; index < targetIndex; index++) {
      const step = steps[index];
      const field = step.options().field();
      const hasKnownError = isEligible(step) && field !== undefined && field().invalid();

      if (!hasKnownError) {
        continue;
      }

      // The current Step stays: only its error takes focus. Another Step is moved to first.
      if (step === this.current()) {
        this.#requestFocus(step, "error", origin);
      } else if (this.isReachable(step)) {
        this.#commit(step, "error", origin);
      }

      return;
    }
  }

  /**
   * Reserves the focus request before the model write, so a nested move made by a synchronous
   * `valueChange` listener reserves a later one and wins, then writes the target's value.
   */
  #commit(target: StepperStepRecord, intent: FocusIntent | null, origin: HTMLElement): void {
    if (intent !== null) {
      this.#requestFocus(target, intent, origin);
    }

    const options = this.#options();
    const value = target.options().value();

    if (options.value() !== value) {
      options.value.set(value);
    }
  }

  /**
   * Keeps only the latest request and runs it once after the next render, scheduled with the
   * root's injector so it outlives the button that made the move.
   */
  #requestFocus(record: StepperStepRecord, intent: FocusIntent, origin: HTMLElement): void {
    const isScheduled = this.#pendingFocus !== null;

    this.#focusSequence++;
    this.#pendingFocus = { sequence: this.#focusSequence, record, intent, origin };

    if (isScheduled) {
      return;
    }

    afterNextRender(
      () => {
        const request = this.#pendingFocus;

        this.#pendingFocus = null;

        if (request !== null && request.sequence === this.#focusSequence) {
          this.#runFocus(request);
        }
      },
      { injector: this.#injector },
    );
  }

  /**
   * Focuses the Step, or for an error its first focusable invalid control, unless the Step is no
   * longer registered and current or the application already moved focus: it runs only while
   * focus is on the activating button, on the body, nowhere, or inside a hidden Step.
   */
  #runFocus(request: FocusRequest): void {
    const { record, intent, origin } = request;

    if (this.#destroyed || this.current() !== record) {
      return;
    }

    const active = this.#document.activeElement;
    const isFocusLeftBehind =
      active === null ||
      active === this.#document.body ||
      active === origin ||
      this.#isInsideHiddenStep(active);

    if (!isFocusLeftBehind) {
      return;
    }

    if (intent === "error" && this.#focusFirstError(request)) {
      return;
    }

    record.element.focus();
  }

  #isInsideHiddenStep(element: Element): boolean {
    for (const step of this.steps()) {
      if (step.element.hidden && step.element.contains(element)) {
        return true;
      }
    }

    return false;
  }

  /**
   * Tries each bound control of the Step's errors inside the Step, in live DOM order. An attempt
   * that fires no `focusin` and leaves the active element unchanged (a hidden duplicate, a control that can't take focus)
   * falls through to the next one. An attempt that moves focus ends the request, with no fallback
   * to the Step: into the candidate, it succeeded; anywhere else, the application's focus handlers
   * handed focus off, and the request never takes it back. It also ends, as handled, when an
   * attempt's handlers changed the current Step or reserved a later request.
   * @returns Whether the request is done; false falls back to focusing the Step.
   */
  #focusFirstError(request: FocusRequest): boolean {
    const { record, sequence } = request;
    const field = record.options().field();

    if (field === undefined) {
      return false;
    }

    const candidates: FormFieldBinding[] = [];

    for (const error of field().errorSummary()) {
      for (const binding of error.fieldTree().formFieldBindings()) {
        const isInsideStep = record.element.contains(binding.element);

        if (isInsideStep && !candidates.includes(binding)) {
          candidates.push(binding);
        }
      }
    }

    candidates.sort((left, right) => ɵdocumentOrder(left.element, right.element));

    for (const binding of candidates) {
      const before = this.#document.activeElement;
      // Any focus transition during the attempt counts, also one that ends back on the activating
      // button: the application's handlers took focus and keep it.
      let hasFocusMoved = false;
      const onFocusIn = (): void => {
        hasFocusMoved = true;
      };

      this.#document.addEventListener("focusin", onFocusIn, true);

      try {
        binding.focus();
      } finally {
        this.#document.removeEventListener("focusin", onFocusIn, true);
      }

      const isSuperseded =
        this.#destroyed || this.current() !== record || sequence !== this.#focusSequence;

      if (isSuperseded) {
        return true;
      }

      const isUnchanged = !hasFocusMoved && this.#document.activeElement === before;

      if (!isUnchanged) {
        return true;
      }
    }

    return false;
  }
}

/** A Step's own `disabled` makes it ineligible: skipped by Next/Previous and ignored by the gate. */
function isEligible(step: StepperStepRecord): boolean {
  return !step.options().disabled();
}

/** An ineligible Step, a Step without a field and a `valid()` field pass the linear gate. */
function passesGate(step: StepperStepRecord): boolean {
  if (!isEligible(step)) {
    return true;
  }

  const field = step.options().field();

  return field === undefined || field().valid();
}

/** A hook earlier in the part's view can destroy that view before the part's `ngOnInit` runs. */
function register<T>(slot: WritableSignal<readonly T[]>, part: T, destroyRef: DestroyRef): void {
  if (destroyRef.destroyed) {
    return;
  }

  slot.update((parts) => [...parts, part]);
  destroyRef.onDestroy(() => {
    const remaining: T[] = [];

    for (const mounted of slot()) {
      if (mounted !== part) {
        remaining.push(mounted);
      }
    }

    slot.set(remaining);
  });
}
