import { DestroyRef, Directive, computed, inject, signal } from "@angular/core";
import type { OnInit } from "@angular/core";
import { OrigamiButton, OrigamiButtonOptions } from "@loozo/origami-ui/button";
import { CarouselContext } from "./carousel-context";
import { replayed } from "./replayed";

/**
 * The rotation control (APG): a button that stops rotation while it runs and starts it while it
 * is stopped; composes `ogButton`. It has no `aria-pressed`: label it from `state.rotating()`,
 * such as "Stop automatic slide show" and "Start automatic slide show", and place it first in
 * the carousel. Rotation is available only while one is registered; it is disabled but
 * focusable while rotation is unavailable (no valid `rotationInterval`, fewer than two slides).
 *
 * Keyboard focus anywhere in the carousel, this control included, any user navigation and any
 * viewport scrolling stop rotation until an explicit Start; pointer focus and hover don't (hover
 * pauses). A press that Angular replays after hydration only ever stops. Requires a nearest
 * Carousel root.
 */
@Directive({
  selector: "button[ogCarouselRotation]",
  hostDirectives: [OrigamiButton],
  providers: [
    OrigamiButtonOptions.provideFactory(() => {
      const context = inject(CarouselContext);

      return {
        disabled: computed(() => !context.available()),
        focusableWhenDisabled: signal(true).asReadonly(),
      };
    }),
  ],
  host: { "(click)": "clicked($event)" },
})
export class OrigamiCarouselRotation implements OnInit {
  readonly #context = inject(CarouselContext);
  readonly #destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    this.#context.registerRotation(this.#destroyRef);
  }

  /** @internal */
  protected clicked(event: Event): void {
    this.#context.toggleRotation(replayed(event));
  }
}
