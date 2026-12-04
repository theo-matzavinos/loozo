import { Component } from "@angular/core";
import { ReorderFixture } from "./reorder.js";

@Component({
  selector: "acceptance-reorder-deferred",
  imports: [ReorderFixture],
  template: `
    @defer (hydrate on interaction) {
      <acceptance-reorder-fixture />
    } @placeholder {
      <p>Deferred reorder list</p>
    }
  `,
})
export class ReorderDeferred {}
