import { forwardRef } from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";

/** Effective configuration of a Carousel slide, replaced as a whole. */
export abstract class OrigamiCarouselSlideOptions {
  /** The slide's authored key, required on the directive and unique among the root's slides. */
  abstract readonly value: Signal<string>;

  /**
   * Replaces slide Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiCarouselSlideOptions> | AbstractType<OrigamiCarouselSlideOptions>,
  ): Provider {
    return { provide: OrigamiCarouselSlideOptions, useExisting: forwardRef(type) };
  }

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
