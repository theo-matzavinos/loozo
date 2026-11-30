import { Component } from "@angular/core";
import { SortFixture } from "./sort.js";

@Component({
  selector: "acceptance-sort-deferred",
  imports: [SortFixture],
  template: `
    @defer (hydrate on interaction) {
      <acceptance-sort-fixture />
    } @placeholder {
      <p>Deferred sort</p>
    }
  `,
})
export class SortDeferred {}
