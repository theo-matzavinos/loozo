import { Component } from "@angular/core";
import { StepperFixture } from "./stepper.js";

@Component({
  selector: "acceptance-stepper-deferred",
  imports: [StepperFixture],
  template: `
    @defer (hydrate on interaction) {
      <acceptance-stepper-fixture />
    } @placeholder {
      <p>Deferred stepper</p>
    }
  `,
})
export class StepperDeferred {}
