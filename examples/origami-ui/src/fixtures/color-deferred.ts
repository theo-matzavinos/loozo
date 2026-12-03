import { Component } from "@angular/core";
import { ColorFixture } from "./color.js";

@Component({
  selector: "acceptance-color-deferred",
  imports: [ColorFixture],
  template: `
    @defer (hydrate on interaction) {
      <acceptance-color-fixture />
    } @placeholder {
      <p>Deferred color</p>
    }
  `,
})
export class ColorDeferred {}
