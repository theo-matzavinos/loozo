import { Component, signal } from "@angular/core";
import { FormField, FormRoot, disabled, form, required, validate } from "@angular/forms/signals";
import {
  OrigamiField,
  OrigamiFieldControl,
  OrigamiFieldError,
  OrigamiFieldLabel,
} from "@loozo/origami-ui/field";
import {
  OrigamiFieldset,
  OrigamiFieldsetDescription,
  OrigamiFieldsetError,
  OrigamiFieldsetLegend,
} from "@loozo/origami-ui/fieldset";

const cities: Record<string, string> = { "10115": "Berlin", "20095": "Hamburg", "80331": "Munich" };

// The Fieldset names the address group and shows the group's own error, a rule across Postcode and
// City; each member Field keeps its own label and error. Ticking "Same as shipping" disables the
// group's tree, and Signal Forms disables the three inputs bound to its children. Each message
// has a slot whose space is reserved, so a message that a blur mounts as you press Pay doesn't move
// Pay out from under the pointer and swallow the click. The group's slot is a live region, so its
// message is announced when Enter in City stops the submit while focus stays in City.
@Component({
  selector: "app-billing-address",
  imports: [
    FormField,
    FormRoot,
    OrigamiField,
    OrigamiFieldControl,
    OrigamiFieldError,
    OrigamiFieldLabel,
    OrigamiFieldset,
    OrigamiFieldsetDescription,
    OrigamiFieldsetError,
    OrigamiFieldsetLegend,
  ],
  styles: `
    .message {
      min-block-size: 1.5lh;
    }
    .message p {
      margin: 0;
    }
  `,
  template: `
    <form [formRoot]="checkout" class="stack">
      <label
        ><input type="checkbox" [formField]="checkout.sameAsShipping" /> Same as shipping</label
      >

      <fieldset ogFieldset [field]="checkout.address" #address="ogFieldset" class="stack">
        <div ogFieldsetLegend>Billing address</div>
        <p ogFieldsetDescription>Where your card statements go.</p>

        <div ogField #street="ogField">
          <label ogFieldLabel>Street</label>
          <input ogFieldControl [formField]="checkout.address.street" />
          <div class="message">
            @if (street.state.errorsShown()) {
              <p ogFieldError>Enter a street.</p>
            }
          </div>
        </div>
        <div ogField #postcode="ogField">
          <label ogFieldLabel>Postcode</label>
          <input ogFieldControl [formField]="checkout.address.postcode" />
          <div class="message">
            @if (postcode.state.errorsShown()) {
              <p ogFieldError>Enter a postcode.</p>
            }
          </div>
        </div>
        <div ogField #city="ogField">
          <label ogFieldLabel>City</label>
          <input ogFieldControl [formField]="checkout.address.city" />
          <div class="message">
            @if (city.state.errorsShown()) {
              <p ogFieldError>Enter a city.</p>
            }
          </div>
        </div>

        <div class="message" aria-live="polite">
          @if (address.state.errorsShown()) {
            <p ogFieldsetError>{{ address.state.errors()[0]?.message }}</p>
          }
        </div>
      </fieldset>

      <button type="submit">Pay</button>
      @if (paid()) {
        <output>Paid</output>
      }
    </form>
  `,
})
export class BillingAddress {
  readonly paid = signal(false);
  readonly model = signal({
    address: { street: "", postcode: "", city: "" },
    sameAsShipping: false,
  });
  readonly checkout = form(
    this.model,
    (path) => {
      required(path.address.street);
      required(path.address.postcode);
      required(path.address.city);
      validate(path.address, ({ value }) => {
        const { postcode, city } = value();
        const bothFilled = postcode !== "" && city !== "";

        if (!bothFilled || cities[postcode] === city) {
          return null;
        }

        return { kind: "postcode-city", message: "That postcode isn't in this city." };
      });
      disabled(path.address, ({ valueOf }) => valueOf(path.sameAsShipping));
    },
    {
      submission: {
        action: async () => {
          this.paid.set(true);
        },
      },
    },
  );
}
