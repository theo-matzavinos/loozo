import { DestroyRef, Directive, ElementRef, inject } from "@angular/core";
import { ColorAreaContext } from "./color-area-context";

/**
 * A Color area's Thumb: the colour's position, which a press grabs, keeping its offset, instead
 * of moving the colour to the pointer. It binds nothing; the consumer positions it from the
 * root's `--og-color-area-x` and `--og-color-area-y` and usually puts both axis sliders in it.
 * One per area. Requires a nearest `ogColorArea`.
 */
@Directive({ selector: "[ogColorAreaThumb]" })
export class OrigamiColorAreaThumb {
  readonly #context = inject(ColorAreaContext);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);

  /** @internal Registers as its area's Thumb, unless its view is already destroyed. */
  ngOnInit(): void {
    this.#context.registerThumb(this.#element, this.#destroyRef);
  }
}
