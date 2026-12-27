import { Directive, ElementRef, computed, inject } from "@angular/core";
import { OrigamiButton, OrigamiButtonOptions } from "@loozo/origami-ui/button";
import { StepperContext } from "./stepper-context";

/**
 * Moves to the last eligible Step before the current one; composes `ogButton`, so it is a native
 * `type="button"`. Natively disabled while the root is disabled or no eligible Step precedes;
 * never gated and touches nothing. Click, Enter or Space focuses it, then, if the root is
 * still enabled and a previous Step is left, moves, and the new Step takes focus after the render
 * that shows it, unless the application moved focus elsewhere.
 * Requires a nearest Stepper root.
 * A listener that destroys it, replaces its Options or parts, writes its state or moves focus
 * while it's still opening, closing, activating or dragging isn't supported.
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

  /**
   * @internal Focuses the button first, so it is the active element even when a consumer
   * prevents `mousedown`'s default. The control that loses focus may flush a draft that disables
   * the root, so the Context's move checks the root and the target again.
   */
  protected activate(): void {
    if (this.#context.disabled() || !this.#context.hasPrevious()) {
      return;
    }

    this.#element.focus();

    this.#context.previous(this.#element);
  }
}
