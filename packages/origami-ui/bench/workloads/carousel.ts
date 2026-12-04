import { Component, signal } from "@angular/core";
import {
  OrigamiCarousel,
  OrigamiCarouselNext,
  OrigamiCarouselPicker,
  OrigamiCarouselPickerItem,
  OrigamiCarouselPrevious,
  OrigamiCarouselRotation,
  OrigamiCarouselSlide,
  OrigamiCarouselViewport,
} from "@loozo/origami-ui/carousel";

@Component({
  selector: "bench-root, bench-carousel",
  imports: [
    OrigamiCarousel,
    OrigamiCarouselViewport,
    OrigamiCarouselSlide,
    OrigamiCarouselPrevious,
    OrigamiCarouselNext,
    OrigamiCarouselPicker,
    OrigamiCarouselPickerItem,
    OrigamiCarouselRotation,
  ],
  template: `
    <section
      ogCarousel
      #carousel="ogCarousel"
      aria-label="Featured products"
      [(value)]="slide"
      [rotationInterval]="6000"
    >
      <button ogCarouselRotation>
        {{ carousel.state.rotating() ? "Stop" : "Start" }} automatic slide show
      </button>
      <div ogCarouselViewport>
        @for (product of products; track product) {
          <div ogCarouselSlide [value]="product" [attr.aria-label]="product">{{ product }}</div>
        }
      </div>
      <button ogCarouselPrevious aria-label="Previous slide">‹</button>
      <button ogCarouselNext aria-label="Next slide">›</button>
      <div ogCarouselPicker aria-label="Choose slide">
        @for (product of products; track product) {
          <button ogCarouselPickerItem [value]="product" [attr.aria-label]="product"></button>
        }
      </div>
    </section>
  `,
})
export class Workload {
  readonly slide = signal<string | null>(null);
  readonly products = ["Lamp", "Chair", "Desk"];
}
