import { Component } from "@angular/core";
import { ContextMenuFixture } from "./context-menu.js";

@Component({
  selector: "acceptance-context-menu-deferred",
  imports: [ContextMenuFixture],
  template: `
    @defer (hydrate on interaction) {
      <acceptance-context-menu-fixture />
    } @placeholder {
      <p>Context menu fixture</p>
    }
  `,
})
export class ContextMenuDeferred {}
