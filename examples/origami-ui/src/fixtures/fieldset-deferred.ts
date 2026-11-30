import { Component } from "@angular/core";
import { FieldsetFixture } from "./fieldset.js";

@Component({
  selector: "acceptance-fieldset-deferred",
  imports: [FieldsetFixture],
  template: `
    @defer (hydrate on interaction) {
      <acceptance-fieldset-fixture />
    } @placeholder {
      <p>Deferred fieldset</p>
    }
  `,
})
export class FieldsetDeferred {}
