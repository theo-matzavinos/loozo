import type { Provider, Signal } from "@angular/core";
import { ɵReplaceableOptions } from "@loozo/origami-ui/utils";

/** Effective configuration of a Carousel slide, replaced as a whole. */
export abstract class OrigamiCarouselSlideOptions extends ɵReplaceableOptions {
  /** The slide's authored key, required on the directive and unique among the root's slides. */
  abstract readonly value: Signal<string>;

  /**
   * Replaces these Options with the object `factory` returns; it may call `inject()`. The slide
   * registers in `ngOnInit` and reads `value` lazily, so it must hold its value by the first change
   * detection.
   */
  static provideFactory(factory: () => OrigamiCarouselSlideOptions): Provider {
    return { provide: OrigamiCarouselSlideOptions, useFactory: factory };
  }
}
