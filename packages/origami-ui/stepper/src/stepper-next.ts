import { DestroyRef, Directive, ElementRef, computed, inject } from "@angular/core";
import { OrigamiButton, OrigamiButtonOptions } from "@loozo/origami-ui/button";
import { StepperContext } from "./stepper-context";

/**
 * A button that moves an `ogStepper` to the next Step that isn't disabled. It must be a `<button>`
 * inside the root; without one it throws. In the last Step put your own submit button instead.
 *
 * With `linear`, a click first marks the fields of the enabled Steps before the next one as
 * touched, so their errors show. It moves only if they are all valid. Otherwise focus goes to the
 * first invalid control of the first Step with an error, or to that Step if none can take focus; if
 * that is an earlier Step, the Stepper moves back to it. If no Step has an error but a validator is
 * still pending, the Stepper stays where it is, so show that yourself.
 *
 * After a move the new Step takes focus once it renders, unless you moved focus elsewhere first.
 *
 * It is natively disabled while the root is, or while no Step that isn't disabled follows. An
 * invalid Step never disables it, so that a click can show why it can't move.
 *
 * It sets `type="button"`, `aria-disabled` and `data-disabled`. Don't write `type="submit"`: a
 * click would then submit your form even when the Stepper doesn't move. It composes `ogButton`, so
 * don't add another button primitive to it.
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
