import { Component } from "@angular/core";
import { TreeFixture } from "./tree.js";

@Component({
  selector: "acceptance-tree-deferred",
  imports: [TreeFixture],
  template: `
    @defer (hydrate on interaction) {
      <acceptance-tree-fixture />
    } @placeholder {
      <p>Deferred tree</p>
    }
  `,
})
export class TreeDeferred {}
