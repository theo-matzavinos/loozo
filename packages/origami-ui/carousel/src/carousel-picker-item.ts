import { Directive, computed, forwardRef, inject, input, signal } from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import { OrigamiButton, OrigamiButtonOptions } from "@loozo/origami-ui/button";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { CarouselContext } from "./carousel-context";

/** Effective configuration of a slide picker item, replaced as a whole. */
export abstract class OrigamiCarouselPickerItemOptions {
  /** The `value` of the slide this item jumps to, required on the directive. */
  abstract readonly value: Signal<string>;

  /**
   * Replaces picker item Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () =>
      | Type<OrigamiCarouselPickerItemOptions>
      | AbstractType<OrigamiCarouselPickerItemOptions>,
  ): Provider {
    return { provide: OrigamiCarouselPickerItemOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all picker item Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply `value`. It is first read by
   *   the item's host bindings in the first change detection, so it must hold its value by then.
   * @returns A local provider; unused directive defaults are not merged into the result.
   */
  static provideFactory(factory: () => OrigamiCarouselPickerItemOptions): Provider {
    return { provide: OrigamiCarouselPickerItemOptions, useFactory: factory };
  }
}

/** The registered slide an item stands for, or null. */
function injectSlide() {
  const context = inject(CarouselContext);
  const options = injectDeferred(OrigamiCarouselPickerItemOptions);

  return computed(() => context.slideFor(options().value()));
}

/**
 * A slide picker button that jumps to its slide; composes `ogButton`, so it is a native
 * `type="button"`. Empty `data-current` marks the target's item, which is disabled but focusable
 * (`aria-disabled="true"`, `data-disabled`) and stays in the Tab order, as is an item naming no
 * registered slide. A click, Enter or Space writes its slide's value once, stops rotation and
 * keeps focus on the item. The consumer names it like its slide with `aria-label`, such as the
 * slide's title text: an `aria-labelledby` into an `inert` slide gives no name in Chromium. Requires a nearest Carousel root; render it inside the `ogCarouselPicker`.
 */
@Directive({
  selector: "button[ogCarouselPickerItem]",
  hostDirectives: [OrigamiButton],
  providers: [
    OrigamiCarouselPickerItemOptions.provideExisting(() => OrigamiCarouselPickerItem),
    OrigamiButtonOptions.provideFactory(() => {
      const context = inject(CarouselContext);
      const slide = injectSlide();

      return {
        disabled: computed(() => slide() === null || slide() === context.target()),
        focusableWhenDisabled: signal(true).asReadonly(),
      };
    }),
  ],
  host: { "[attr.data-current]": "current() ? '' : null", "(click)": "clicked()" },
})
export class OrigamiCarouselPickerItem implements OrigamiCarouselPickerItemOptions {
  /** Own slide `value`, required. Replaced Options supply the effective one instead. */
  readonly value = input.required<string>();

  readonly #context = inject(CarouselContext);
  readonly #slide = injectSlide();

  /** @internal */
  protected readonly current = computed(() => {
    const slide = this.#slide();

    return slide !== null && slide === this.#context.target();
  });

  /** @internal A disabled item's click does nothing. */
  protected clicked(): void {
    this.#context.press(this.#slide());
  }
}
