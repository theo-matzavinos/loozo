import { Component } from "@angular/core";
import { CheckboxGroupFixture } from "./checkbox-group.js";

@Component({
  selector: "acceptance-checkbox-group-deferred",
  imports: [CheckboxGroupFixture],
  template: `
    @defer (hydrate on interaction) {
      <acceptance-checkbox-group-fixture />
    } @placeholder {
      <p>Deferred checkbox group</p>
    }
  `,
})
export class CheckboxGroupDeferred {}
