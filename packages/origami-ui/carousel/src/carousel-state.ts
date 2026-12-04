import { Service, inject } from "@angular/core";
import type { Signal } from "@angular/core";
import { CarouselContext } from "./carousel-context";

/**
 * Locally provided readonly facade for the nearest Carousel root; nested roots have independent
 * owners. Inject it anywhere and read it in a template, a host binding, a lazy `computed` or
 * later.
 */
@Service({ autoProvided: false })
export class OrigamiCarouselState {
  readonly #context = inject(CarouselContext);

  /**
   * The target slide's `value`: where the carousel is or is heading, so it changes at a click,
   * before the scroll ends. Null only with no slides. The requested model can differ: a value
   * naming no slide is never corrected.
   */
  readonly value: Signal<string | null> = this.#context.value;
  /** The target slide's index in DOM order; -1 with no slides. */
  readonly index: Signal<number> = this.#context.index;
  /** The number of registered slides. */
  readonly count: Signal<number> = this.#context.count;
  /** Previous's destination's `value` (wrapping with `loop`); null at the start or with one slide. */
  readonly previous: Signal<string | null> = this.#context.previous;
  /** Next's destination's `value`; null at the end without `loop` or with one slide. */
  readonly next: Signal<string | null> = this.#context.next;
  /** Whether a move is live: a control, rotation or model write is scrolling the viewport. */
  readonly moving: Signal<boolean> = this.#context.moving;
  /** Whether rotation runs: available and not stopped. Label the rotation control from it. */
  readonly rotating: Signal<boolean> = this.#context.rotating;
}
