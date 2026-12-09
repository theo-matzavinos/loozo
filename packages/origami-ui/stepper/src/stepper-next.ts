import { DestroyRef, Directive, ElementRef, computed, inject } from "@angular/core";
import { OrigamiButton, OrigamiButtonOptions } from "@loozo/origami-ui/button";
import { StepperContext } from "./stepper-context";

/**
 * Moves to the first eligible Step after the current one; composes `ogButton`, so it is a native
 * button with a static default `type="button"` that doesn't submit an enclosing form. An authored
 * `type`, such as `type="submit"`, overrides that default, and such a Next submits on every
 * activation, also when the gate refuses the move. Natively disabled while the root is disabled or
 * no eligible Step follows; the linear gate never disables it. Click, Enter or Space focuses it,
 * then, if it is still mounted, the root enabled and a next Step left, moves: in linear mode it
 * first touches every eligible Step's field before the target, which flushes drafts and shows their
 * errors, and, if the root is still enabled after that, moves only if every one is `valid()`;
 * otherwise it takes focus to the first focusable invalid control of the first blocking Step with a
 * known error (`invalid()`), else to that Step: the current Step writes nothing, an earlier one is
 * moved back to first. A blocker that is only `pending()` isn't an error: an error on the current
 * or an earlier Step still takes focus behind it, and with no such error nothing moves or focuses.
 * After a move, the new Step takes focus after the render that shows it, unless the application
 * moved focus elsewhere. Put Submit, not Next, in the final Step. Requires a nearest Stepper root.
 * A listener that destroys it, replaces its Options or parts, writes its state or moves focus
 * while it's still opening, closing, activating or dragging isn't supported (repository rule).
 */
@Directive({
  selector: "button[ogStepperNext]",
  hostDirectives: [OrigamiButton],
  providers: [
    OrigamiButtonOptions.provideFactory(() => {
      const context = inject(StepperContext);

      return {
        disabled: computed(() => context.disabled() || !context.hasNext()),
        focusableWhenDisabled: computed(() => false),
      };
    }),
  ],
  host: { "(click)": "activate()" },
})
export class OrigamiStepperNext {
  readonly #context = inject(StepperContext);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);

  /**
   * @internal Focuses the button first, so it is the active element even when a consumer
   * prevents `mousedown`'s default. Its focus handlers may remove it, so it re-checks that it is
   * still mounted; the Context's move re-checks the root and the target.
   */
  protected activate(): void {
    if (!this.#context.canMove() || !this.#context.hasNext()) {
      return;
    }

    this.#element.focus();

    if (this.#destroyRef.destroyed) {
      return;
    }

    this.#context.next(this.#element);
  }
}
