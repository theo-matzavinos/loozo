import { forwardRef } from "@angular/core";
import type { AbstractType, Provider, Signal, Type, WritableSignal } from "@angular/core";

/** Effective Carousel configuration, replaced as a whole rather than merged with unused defaults. */
export abstract class OrigamiCarouselOptions {
  /**
   * The requested slide's `value`; direct default null, which requests the first slide. It is
   * never corrected: a value that names no registered slide keeps the current slide and moves
   * the carousel once a slide with that value registers. Previous, Next, a picker item, a
   * rotation tick and a native scroll that settles on another slide write it once each.
   */
  abstract readonly value: WritableSignal<string | null>;
  /** Whether Previous and Next wrap at the ends; direct default false. Rotation always wraps. */
  abstract readonly loop: Signal<boolean>;
  /**
   * The auto-rotation delay in milliseconds; direct default null, no rotation. Rotation is
   * available while it is finite and above 0 (clamped to 2³¹−1), at least two slides and an
   * `ogCarouselRotation` control are registered.
   */
  abstract readonly rotationInterval: Signal<number | null>;
  /** The root's `aria-roledescription`; direct default "carousel". */
  abstract readonly roleDescription: Signal<string>;
  /** Every slide's `aria-roledescription`; direct default "slide". */
  abstract readonly slideRoleDescription: Signal<string>;

  /**
   * Replaces Carousel Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiCarouselOptions> | AbstractType<OrigamiCarouselOptions>,
  ): Provider {
    return { provide: OrigamiCarouselOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all Carousel Options with a structurally compatible result, without merging unused
   * directive defaults.
   * @param factory - Executes in Angular injection context; supply `value`, `loop`,
   *   `rotationInterval`, `roleDescription` and `slideRoleDescription`. Its signals are first read
   *   by the parts' host bindings in the first change detection, so they must hold their values
   *   by then. `value` may be a plain writable signal: writing it emits nothing from the unused
   *   directive's `valueChange`.
   * @returns A local provider.
   */
  static provideFactory(factory: () => OrigamiCarouselOptions): Provider {
    return { provide: OrigamiCarouselOptions, useFactory: factory };
  }
}
