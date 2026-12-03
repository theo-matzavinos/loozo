import { Component } from "@angular/core";
import { SplitterFixture } from "./splitter.js";

@Component({
  selector: "acceptance-splitter-deferred",
  imports: [SplitterFixture],
  template: `
    @defer (hydrate on interaction) {
      <acceptance-splitter-fixture />
    } @placeholder {
      <p>Deferred splitter</p>
    }
  `,
})
export class SplitterDeferred {}
