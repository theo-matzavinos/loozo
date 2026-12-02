import { Component } from "@angular/core";
import { NavigationMenuFixture } from "./navigation-menu.js";
import { NavigationMenuServerFixture } from "./navigation-menu-server.js";

@Component({
  selector: "acceptance-navigation-menu-deferred",
  imports: [NavigationMenuFixture],
  template: `
    @defer (hydrate on interaction) {
      <acceptance-navigation-menu-fixture />
    } @placeholder {
      <p>Navigation menu fixture</p>
    }
  `,
})
export class NavigationMenuDeferred {}

@Component({
  selector: "acceptance-navigation-menu-server-deferred",
  imports: [NavigationMenuServerFixture],
  template: `
    @defer (hydrate on interaction) {
      <acceptance-navigation-menu-server-fixture />
    } @placeholder {
      <p>Navigation menu server fixture</p>
    }
  `,
})
export class NavigationMenuServerDeferred {}
