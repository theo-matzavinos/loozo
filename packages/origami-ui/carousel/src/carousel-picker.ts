import { Directive, inject } from "@angular/core";
import { CarouselContext } from "./carousel-context";

/**
 * The grouped slide picker (APG grouped variant): `role="group"` around one
 * `ogCarouselPickerItem` per slide. The consumer names it, such as `aria-label="Choose slide"`.
 * Requires a nearest Carousel root.
 */
@Directive({
  selector: "[ogCarouselPicker]",
  host: { role: "group" },
})
export class OrigamiCarouselPicker {
  // Required, not read: a picker outside a root fails through Angular DI like every other part.
  protected readonly context = inject(CarouselContext);
}
