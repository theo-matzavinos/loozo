import type { Provider, Signal } from "@angular/core";
import { ɵReplaceableOptions } from "@loozo/origami-ui/utils";

/** Effective configuration of a Carousel slide, replaced as a whole. */
export abstract class OrigamiCarouselSlideOptions extends ɵReplaceableOptions {
  /** The slide's authored key, required on the directive and unique among the root's slides. */
  abstract readonly value: Signal<string>;

  /**
   * Replaces all slide Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply `value`. The slide registers
   *   in `ngOnInit` and reads it lazily, so it must hold its value by the first change detection.
   * @returns A local provider; unused directive defaults are not merged into the result.
   */
  static provideFactory(factory: () => OrigamiCarouselSlideOptions): Provider {
    return { provide: OrigamiCarouselSlideOptions, useFactory: factory };
  }
}
