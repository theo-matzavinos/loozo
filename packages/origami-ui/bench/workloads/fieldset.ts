import { Component, signal } from "@angular/core";
import { FormField, form, required, validate } from "@angular/forms/signals";
import {
  OrigamiFieldset,
  OrigamiFieldsetDescription,
  OrigamiFieldsetError,
  OrigamiFieldsetLegend,
} from "@loozo/origami-ui/fieldset";

// The Fieldset shows its group's own Signal Forms errors, so its documented anatomy needs a form.
@Component({
  selector: "bench-root, bench-fieldset",
  imports: [
    FormField,
    OrigamiFieldset,
    OrigamiFieldsetLegend,
    OrigamiFieldsetDescription,
    OrigamiFieldsetError,
  ],
  template: `
    <fieldset ogFieldset [field]="checkout.address" #address="ogFieldset">
      <div ogFieldsetLegend>Billing address</div>
      <p ogFieldsetDescription>Where your card statements go.</p>
      <input aria-label="Postcode" [formField]="checkout.address.postcode" />
      <input aria-label="City" [formField]="checkout.address.city" />
      @if (address.state.errorsShown()) {
        <p ogFieldsetError>{{ address.state.errors()[0]?.message }}</p>
      }
    </fieldset>
  `,
})
export class Workload {
  readonly model = signal({ address: { postcode: "", city: "" } });
  readonly checkout = form(this.model, (path) => {
    required(path.address.postcode);
    required(path.address.city);
    validate(path.address, ({ value }) => {
      const { postcode, city } = value();

      if (postcode === "10115" && city !== "Berlin") {
        return { kind: "postcode-city", message: "That postcode isn't in this city." };
      }

      return null;
    });
  });
}
