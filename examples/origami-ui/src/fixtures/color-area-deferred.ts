import { Component } from "@angular/core";
import { ColorAreaFixture } from "./color-area.js";

@Component({
  selector: "acceptance-color-area-deferred",
  imports: [ColorAreaFixture],
  template: `
    @defer (hydrate on interaction) {
      <acceptance-color-area-fixture />
    } @placeholder {
      <p>Deferred colour area</p>
    }
  `,
})
export class ColorAreaDeferred {}
