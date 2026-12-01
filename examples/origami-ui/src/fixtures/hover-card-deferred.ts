import { Component } from "@angular/core";
import { HoverCardFixture } from "./hover-card.js";
import { HoverCardServerFixture } from "./hover-card-server.js";

@Component({
  selector: "acceptance-hover-card-deferred",
  imports: [HoverCardFixture],
  template: `
    @defer (hydrate on interaction) {
      <acceptance-hover-card-fixture />
    } @placeholder {
      <p>Hover card fixture</p>
    }
  `,
})
export class HoverCardDeferred {}

@Component({
  selector: "acceptance-hover-card-server-deferred",
  imports: [HoverCardServerFixture],
  template: `
    @defer (hydrate on interaction) {
      <acceptance-hover-card-server-fixture />
    } @placeholder {
      <p>Hover card server fixture</p>
    }
  `,
})
export class HoverCardServerDeferred {}
