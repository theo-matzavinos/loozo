import { Component } from "@angular/core";
import { TocFixture } from "./toc.js";

@Component({
  selector: "acceptance-toc-deferred",
  imports: [TocFixture],
  template: `
    @defer (hydrate on interaction) {
      <acceptance-toc-fixture />
    } @placeholder {
      <p>Deferred table of contents</p>
    }
  `,
})
export class TocDeferred {}
