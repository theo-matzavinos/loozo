import { Component } from "@angular/core";
import { ColorFieldFixture } from "./color-field.js";

@Component({
  selector: "acceptance-color-field-deferred",
  imports: [ColorFieldFixture],
  template: `
    @defer (hydrate on interaction) {
      <acceptance-color-field-fixture />
    } @placeholder {
      <p>Deferred colour field</p>
    }
  `,
})
export class ColorFieldDeferred {}
