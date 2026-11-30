import { Component } from "@angular/core";
import { SelectionIndicatorFixture } from "./selection-indicator.js";

@Component({
  selector: "acceptance-selection-indicator-deferred",
  imports: [SelectionIndicatorFixture],
  template: `
    @defer (hydrate on interaction) {
      <acceptance-selection-indicator-fixture />
    } @placeholder {
      <p>Deferred selection indicator</p>
    }
  `,
})
export class SelectionIndicatorDeferred {}
