import { Component } from "@angular/core";
import { MenubarFixture } from "./menubar.js";

@Component({
  selector: "acceptance-menubar-deferred",
  imports: [MenubarFixture],
  template: `
    @defer (hydrate on interaction) {
      <acceptance-menubar-fixture />
    } @placeholder {
      <p>Menubar fixture</p>
    }
  `,
})
export class MenubarDeferred {}
