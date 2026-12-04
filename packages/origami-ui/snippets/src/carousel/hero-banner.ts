import { Component, input, signal } from "@angular/core";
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

interface Product {
  readonly id: string;
  readonly name: string;
  readonly url: string;
}

// An auto-rotating hero banner (APG): the rotation control comes first, each slide and its picker
// button share the slide's title as their name, and CSS owns the motion, smooth only when the
// reader hasn't asked for less.
@Component({
  selector: "app-hero-banner",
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
      aria-label="Featured products"
      [(value)]="slide"
      [rotationInterval]="interval()"
      #carousel="ogCarousel"
      class="hero"
    >
      <button ogCarouselRotation class="control">
        {{ carousel.state.rotating() ? "Stop" : "Start" }} automatic slide show
      </button>
      <div ogCarouselViewport class="viewport">
        @for (product of products; track product.id) {
          <div
            ogCarouselSlide
            [value]="product.id"
            [attr.aria-labelledby]="'hero-title-' + product.id"
            class="slide"
          >
            <a [href]="product.url">
              <span [id]="'hero-title-' + product.id">{{ product.name }}</span>
            </a>
          </div>
        }
      </div>
      <div class="controls">
        <button ogCarouselPrevious aria-label="Previous slide" class="control">‹</button>
        <div ogCarouselPicker aria-label="Choose slide" class="picker">
          @for (product of products; track product.id) {
            <button
              ogCarouselPickerItem
              [value]="product.id"
              [attr.aria-label]="product.name"
              class="dot"
            ></button>
          }
        </div>
        <button ogCarouselNext aria-label="Next slide" class="control">›</button>
      </div>
    </section>
  `,
  styles: `
    .hero {
      display: grid;
      gap: 0.5rem;
      max-width: 40rem;
    }

    .viewport {
      display: flex;
      gap: 12px;
      scrollbar-width: none;
    }

    @media (prefers-reduced-motion: no-preference) {
      .viewport {
        scroll-behavior: smooth;
      }
    }

    .slide {
      flex: 0 0 100%;
      display: grid;
      place-items: center;
      min-height: 12rem;
      border-radius: 0.5rem;
      background: #1f3a5f;
      color: #ffffff;
      font-size: 1.5rem;
    }

    .slide a {
      color: inherit;
    }

    .controls {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 0.5rem;
    }

    .picker {
      display: flex;
      gap: 0.25rem;
    }

    .dot {
      width: 0.75rem;
      height: 0.75rem;
      padding: 0;
      border: 1px solid currentColor;
      border-radius: 50%;
      background: none;
    }

    .dot[data-current] {
      background: currentColor;
    }

    .control[aria-disabled="true"] {
      opacity: 0.5;
    }
  `,
})
export class HeroBanner {
  readonly interval = input(6000);
  protected readonly slide = signal<string | null>(null);
  protected readonly products: readonly Product[] = [
    { id: "spring", name: "Spring collection", url: "/products/spring" },
    { id: "summer", name: "Summer sale", url: "/products/summer" },
    { id: "autumn", name: "Autumn arrivals", url: "/products/autumn" },
  ];
}
