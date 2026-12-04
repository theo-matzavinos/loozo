import { Component } from "@angular/core";
import { CarouselFixture } from "./carousel.js";

@Component({
  selector: "acceptance-carousel-deferred",
  imports: [CarouselFixture],
  template: `
    @defer (hydrate on interaction) {
      <acceptance-carousel-fixture />
    } @placeholder {
      <p>Carousel fixture</p>
    }
  `,
})
export class CarouselDeferred {}
