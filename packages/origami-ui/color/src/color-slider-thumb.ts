import { DestroyRef, Directive, ElementRef, inject } from "@angular/core";
import { OrigamiSliderThumb } from "@loozo/origami-ui/slider";
import { ColorSliderContext } from "./color-slider-context";

/**
 * A Color slider's Thumb: an `ogSliderThumb`, the focusable `role="slider"`, with its value,
 * bounds, keys and form ARIA. It also binds `aria-valuetext`: the root's `valueText` function's
 * text, or the channel's value in the page's locale, such as `210°` or `50%`. Inside an
 * `ogColorPicker` it joins no Field, since the picker is the Field's control, and carries
 * `aria-invalid` while the picker's Field shows errors and `aria-readonly` while the picker's
 * bound field is readonly. The consumer names it, such as `aria-label="Hue"`. Requires a
 * nearest `ogColorSlider`.
 */
@Directive({
  selector: "[ogColorSliderThumb]",
  hostDirectives: [OrigamiSliderThumb],
  host: {
    "[attr.aria-valuetext]": "valueText()",
  },
})
export class OrigamiColorSliderThumb {
  readonly #context = inject(ColorSliderContext);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);

  /** @internal The default or the consumer's value text. */
  protected readonly valueText = this.#context.valueText;

  /**
   * @internal Registers as its slider's Thumb, which a picker's `focus()` checks for focus, unless
   * its view is already destroyed; removing it never clears a replacement.
   */
  ngOnInit(): void {
    if (this.#destroyRef.destroyed) {
      return;
    }

    this.#context.thumb.set(this.#element);
    this.#destroyRef.onDestroy(() => {
      if (this.#context.thumb() === this.#element) {
        this.#context.thumb.set(null);
      }
    });
  }
}
