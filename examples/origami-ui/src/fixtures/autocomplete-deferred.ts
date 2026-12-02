import { Component } from "@angular/core";
import { AutocompleteFixture } from "./autocomplete.js";
import { AutocompleteServerFixture } from "./autocomplete-server.js";

@Component({
  selector: "acceptance-autocomplete-deferred",
  imports: [AutocompleteFixture],
  template: `
    @defer (hydrate on interaction) {
      <acceptance-autocomplete-fixture />
    } @placeholder {
      <p>Autocomplete fixture</p>
    }
  `,
})
export class AutocompleteDeferred {}

@Component({
  selector: "acceptance-autocomplete-server-deferred",
  imports: [AutocompleteServerFixture],
  template: `
    @defer (hydrate on interaction) {
      <acceptance-autocomplete-server-fixture />
    } @placeholder {
      <p>Autocomplete server fixture</p>
    }
  `,
})
export class AutocompleteServerDeferred {}
