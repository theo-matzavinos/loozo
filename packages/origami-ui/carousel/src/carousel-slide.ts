import { DestroyRef, Directive, ElementRef, computed, inject, input } from "@angular/core";
import type { OnInit } from "@angular/core";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { CarouselContext } from "./carousel-context";
import type { CarouselSlideRecord } from "./carousel-context";
import { OrigamiCarouselSlideOptions } from "./carousel-slide-options";

/**
 * One slide in the viewport: `role="group"` with the root's slide `aria-roledescription` and
 * `tabindex="-1"`, so focus can be handed to it. Only the settled slide is interactive; every
 * other slide, and every slide while a control's move scrolls, is `inert`. The target slide has
 * empty `data-current` and `scroll-initial-target: nearest`; every slide has
 * `scroll-snap-align: start`.
 *
 * The consumer names it: `aria-labelledby` its title, or `aria-label="2 of 5"`. Requires a
 * nearest Carousel root; render it inside the `ogCarouselViewport`.
 */
@Directive({
  selector: "[ogCarouselSlide]",
  providers: [OrigamiCarouselSlideOptions.provideExisting(() => OrigamiCarouselSlide)],
  host: {
    role: "group",
    tabindex: "-1",
    "[attr.aria-roledescription]": "context.slideRoleDescription()",
    "[attr.inert]": "interactive() ? null : ''",
    "[attr.data-current]": "current() ? '' : null",
    "[style.scroll-snap-align]": "'start'",
    "[style.scroll-initial-target]": "current() ? 'nearest' : null",
  },
})
export class OrigamiCarouselSlide implements OrigamiCarouselSlideOptions, OnInit {
  /**
   * Own authored key, required and unique among the root's slides. Replaced Options supply the
   * effective key instead; a composer still exposes and binds this input.
   */
  readonly value = input.required<string>();

  /** @internal */
  protected readonly context = inject(CarouselContext);
  readonly #destroyRef = inject(DestroyRef);
  readonly #record: CarouselSlideRecord = {
    element: inject<ElementRef<HTMLElement>>(ElementRef).nativeElement,
    options: injectDeferred(OrigamiCarouselSlideOptions),
  };

  /** @internal */
  protected readonly interactive = computed(() => this.context.interactive(this.#record));
  /** @internal */
  protected readonly current = computed(() => this.context.target() === this.#record);

  ngOnInit(): void {
    this.context.registerSlide(this.#record, this.#destroyRef);
  }
}
