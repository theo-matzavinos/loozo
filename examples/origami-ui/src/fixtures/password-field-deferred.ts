import { Component } from "@angular/core";
import { PasswordFieldFixture } from "./password-field.js";

@Component({
  selector: "acceptance-password-field-deferred",
  imports: [PasswordFieldFixture],
  template: `
    @defer (hydrate on interaction) {
      <acceptance-password-field-fixture />
    } @placeholder {
      <p>Deferred password field</p>
    }
  `,
})
export class PasswordFieldDeferred {}
