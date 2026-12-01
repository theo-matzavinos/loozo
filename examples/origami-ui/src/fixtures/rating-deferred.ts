import { Component } from "@angular/core";
import { RatingFixture } from "./rating.js";

@Component({
  selector: "acceptance-rating-deferred",
  imports: [RatingFixture],
  template: `
    @defer (hydrate on interaction) {
      <acceptance-rating-fixture />
    } @placeholder {
      <p>Deferred rating</p>
    }
  `,
})
export class RatingDeferred {}
