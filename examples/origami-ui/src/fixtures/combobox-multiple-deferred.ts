import { Component } from "@angular/core";
import { ComboboxMultipleFixture } from "./combobox-multiple.js";

@Component({
  selector: "acceptance-combobox-multiple-deferred",
  imports: [ComboboxMultipleFixture],
  template: `
    @defer (hydrate on interaction) {
      <acceptance-combobox-multiple />
    } @placeholder {
      <p>Combobox multiple fixture</p>
    }
  `,
})
export class ComboboxMultipleDeferred {}
