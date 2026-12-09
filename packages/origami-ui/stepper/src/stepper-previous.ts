import { DestroyRef, Directive, ElementRef, computed, inject } from "@angular/core";
import { OrigamiButton, OrigamiButtonOptions } from "@loozo/origami-ui/button";
import { StepperContext } from "./stepper-context";

/**
 * Moves to the last eligible Step before the current one; composes `ogButton`, so it is a native
 * `type="button"`. Natively disabled while the root is disabled or no eligible Step precedes;
 * never gated and touches nothing. Click, Enter or Space focuses it, then, if it is still mounted,
 * the root enabled and a previous Step left, moves, and the new Step
 * takes focus after the render that shows it, unless the application moved focus elsewhere.
 * Requires a nearest Stepper root.
 * A listener that destroys it, replaces its Options or parts, writes its state or moves focus
 * while it's still opening, closing, activating or dragging isn't supported (repository rule).
 */
@Directive({
  selector: "button[ogStepperPrevious]",
  hostDirectives: [OrigamiButton],
  providers: [
    OrigamiButtonOptions.provideFactory(() => {
      const context = inject(StepperContext);

      return {
        disabled: computed(() => context.disabled() || !context.hasPrevious()),
        focusableWhenDisabled: computed(() => false),
      };
    }),
  ],
  host: { "(click)": "activate()" },
})
export class OrigamiStepperPrevious {
  readonly #context = inject(StepperContext);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);

  /**
   * @internal Focuses the button first, so it is the active element even when a consumer
   * prevents `mousedown`'s default. Its focus handlers may remove it, so it re-checks that it is
   * still mounted; the Context's move re-checks the root and the target.
   */
  protected activate(): void {
    if (!this.#context.canMove() || !this.#context.hasPrevious()) {
      return;
    }

    this.#element.focus();

    if (this.#destroyRef.destroyed) {
      return;
    }

    this.#context.previous(this.#element);
  }
}
