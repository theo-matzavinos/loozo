import { DestroyRef, Directive, ElementRef, afterNextRender, inject, input } from "@angular/core";
import type { OnInit } from "@angular/core";
import { injectUniqueId } from "@loozo/origami-ui/utils";
import { CarouselContext } from "./carousel-context";

/**
 * The carousel's native scroll-snap scroller: binds `overflow-x: auto`, `overflow-y: hidden`
 * and `scroll-snap-type: x mandatory`, `tabindex="-1"` (focus parks here during a move),
 * `aria-atomic="false"` and `aria-live`: `polite`, or `off` while rotation runs. Its `id` is
 * generated unless bound; Previous and Next point `aria-controls` at it.
 *
 * The consumer lays slides out one per view, such as `display: flex` with `flex: 0 0 100%`
 * slides, and owns motion with CSS `scroll-behavior` (smooth under
 * `prefers-reduced-motion: no-preference`). It listens to `scroll`, `wheel` and `touchmove`
 * passively, outside change detection. Requires a nearest Carousel root; one per root.
 */
@Directive({
  selector: "[ogCarouselViewport]",
  host: {
    tabindex: "-1",
    "aria-atomic": "false",
    "[id]": "id()",
    "[attr.aria-live]": "context.rotating() ? 'off' : 'polite'",
    "[style.overflow-x]": "'auto'",
    "[style.overflow-y]": "'hidden'",
    "[style.scroll-snap-type]": "'x mandatory'",
    "(scrollend)": "context.ended()",
    "(pointerdown)": "context.input($event)",
    "(keydown)": "context.input($event)",
  },
})
export class OrigamiCarouselViewport implements OnInit {
  /** Own element ID, generated unless bound. */
  readonly id = input(injectUniqueId("carousel-viewport"));

  /** @internal */
  protected readonly context = inject(CarouselContext);

  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);

  constructor() {
    afterNextRender({ mixedReadWrite: () => this.context.attach() });
  }

  ngOnInit(): void {
    this.context.registerViewport(this.#element, this.id, this.#destroyRef);
  }
}
