import { Directive, computed, inject, signal } from "@angular/core";
import { OrigamiButton, OrigamiButtonOptions } from "@loozo/origami-ui/button";
import { CarouselContext } from "./carousel-context";

/**
 * The composed `ogButton`'s whole Options for a step: disabled but focusable while it has no
 * destination, so a focused Next that reaches the last slide keeps focus.
 */
function provideStepButton(delta: 1 | -1) {
  return OrigamiButtonOptions.provideFactory(() => {
    const context = inject(CarouselContext);

    return {
      disabled: computed(() => context.stepTarget(delta) === null),
      focusableWhenDisabled: signal(true).asReadonly(),
    };
  });
}

/**
 * Moves to the slide before the target; composes `ogButton`, so it is a native `type="button"`,
 * and binds `aria-controls` to the viewport. Steps go from the target, so two quick presses move
 * two slides. Disabled but focusable (`aria-disabled="true"`, `data-disabled`) at the first slide
 * without `loop` and with fewer than two slides. A click, Enter or Space writes the destination
 * to `value` once and stops rotation; focus stays on the button. The consumer supplies its
 * accessible name, such as `aria-label="Previous slide"`. Requires a nearest Carousel root.
 */
@Directive({
  selector: "button[ogCarouselPrevious]",
  hostDirectives: [OrigamiButton],
  providers: [provideStepButton(-1)],
  host: { "[attr.aria-controls]": "context.viewportId()", "(click)": "clicked()" },
})
export class OrigamiCarouselPrevious {
  /** @internal */
  protected readonly context = inject(CarouselContext);

  /** @internal A disabled step's click does nothing. */
  protected clicked(): void {
    this.context.press(this.context.stepTarget(-1));
  }
}

/**
 * Moves to the slide after the target, as `ogCarouselPrevious` moves back: disabled but
 * focusable at the last slide without `loop` and with fewer than two slides. The consumer
 * supplies its accessible name, such as `aria-label="Next slide"`. Requires a nearest Carousel
 * root.
 */
@Directive({
  selector: "button[ogCarouselNext]",
  hostDirectives: [OrigamiButton],
  providers: [provideStepButton(1)],
  host: { "[attr.aria-controls]": "context.viewportId()", "(click)": "clicked()" },
})
export class OrigamiCarouselNext {
  /** @internal */
  protected readonly context = inject(CarouselContext);

  /** @internal A disabled step's click does nothing. */
  protected clicked(): void {
    this.context.press(this.context.stepTarget(1));
  }
}
