import { isPlatformBrowser } from "@angular/common";
import { Component, PLATFORM_ID, inject, signal } from "@angular/core";
import type { WritableSignal } from "@angular/core";
import { FormField, FormRoot, disabled, form, required, validate } from "@angular/forms/signals";
import { OrigamiCheckbox } from "@loozo/origami-ui/checkbox";
import {
  OrigamiField,
  OrigamiFieldControl,
  OrigamiFieldDescription,
  OrigamiFieldError,
  OrigamiFieldLabel,
} from "@loozo/origami-ui/field";
import {
  OrigamiFieldset,
  OrigamiFieldsetDescription,
  OrigamiFieldsetError,
  OrigamiFieldsetLegend,
} from "@loozo/origami-ui/fieldset";
import type { OrigamiFieldsetState } from "@loozo/origami-ui/fieldset";
import { FieldsetComposerSection } from "./fieldset-composer.js";

// FS2–FS13. `billing` is the consumers' layout: a `form[formRoot]` whose address group has its
// own cross-member rule (Postcode and City must match) and a `disabled()` rule driven by "Same as
// shipping" outside the group; its members are Fields, an Origami Checkbox with
// `focusableWhenDisabled` bound under the group and a native checkbox bound outside it. `names`,
// `statics`, `shared`, `placed` and `bare` cover naming and descriptions without a form; `server` holds
// groups whose state shows from the server HTML on. In the browser, `window.fieldsetFixture` is
// this fixture, so a case can seed values and switch flags without extra buttons.

type Flag = "laterLegend" | "staticLegend" | "staticDescription" | "serverLegend";

type Address = { street: string; postcode: string; city: string; verified: boolean };

type Checkout = { address: Address; newsletter: boolean; sameAsShipping: boolean };

const cities: Record<string, string> = { "10115": "Berlin", "20095": "Hamburg" };

function emptyCheckout(): Checkout {
  return {
    address: { street: "", postcode: "", city: "", verified: false },
    newsletter: false,
    sameAsShipping: false,
  };
}

const mismatching: Address = {
  street: "1 Market Street",
  postcode: "10115",
  city: "Hamburg",
  verified: false,
};

function checkoutForm(
  model: WritableSignal<Checkout>,
  submission: { action: () => Promise<void>; onInvalid: () => void },
) {
  return form(
    model,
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
    { submission },
  );
}

/** A Legend in its own component view, which registers after the root's first binding pass. */
@Component({
  selector: "acceptance-fieldset-child-legend",
  imports: [OrigamiFieldsetLegend],
  template: `<span ogFieldsetLegend data-testid="names-child-legend">Delivery window</span>`,
})
export class FieldsetChildLegend {}

@Component({
  selector: "acceptance-fieldset-fixture",
  host: { "[attr.data-client-rendered]": "clientRendered" },
  imports: [
    FormField,
    FormRoot,
    OrigamiCheckbox,
    OrigamiField,
    OrigamiFieldControl,
    OrigamiFieldDescription,
    OrigamiFieldError,
    OrigamiFieldLabel,
    OrigamiFieldset,
    OrigamiFieldsetDescription,
    OrigamiFieldsetError,
    OrigamiFieldsetLegend,
    FieldsetChildLegend,
    FieldsetComposerSection,
  ],
  styles: `
    fieldset {
      margin-block: 0.5rem;
    }
    fieldset[data-disabled] {
      border-style: dashed;
    }
    fieldset[data-invalid] {
      border-color: #dc2626;
    }
    label {
      display: block;
    }
    /* Reserved, so a message a blur mounts as Pay is pressed doesn't move Pay (README). */
    .message {
      min-block-size: 1.5lh;
    }
    .message p {
      margin: 0;
    }
  `,
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach fieldset behavior
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>

    <section class="case">
      <h2>Billing</h2>
      <form [formRoot]="checkout">
        <label>
          <input
            type="checkbox"
            data-testid="same-as-shipping"
            [formField]="checkout.sameAsShipping"
          />
          Same as shipping
        </label>
        <fieldset ogFieldset [field]="checkout.address" #address="ogFieldset" data-testid="billing">
          <div ogFieldsetLegend data-testid="billing-legend">Billing address</div>
          <p ogFieldsetDescription data-testid="billing-description">
            Where your card statements go.
          </p>

          <div ogField #street="ogField">
            <label ogFieldLabel>Street</label>
            <input ogFieldControl data-testid="street" [formField]="checkout.address.street" />
            <p ogFieldDescription data-testid="street-description">House number and street.</p>
            <div class="message">
              @if (street.state.errorsShown()) {
                <p ogFieldError data-testid="street-error">Enter a street.</p>
              }
            </div>
          </div>
          <div ogField>
            <label ogFieldLabel>Postcode</label>
            <input ogFieldControl data-testid="postcode" [formField]="checkout.address.postcode" />
          </div>
          <div ogField>
            <label ogFieldLabel>City</label>
            <input ogFieldControl data-testid="city" [formField]="checkout.address.city" />
          </div>
          <button
            ogCheckbox
            focusableWhenDisabled
            data-testid="verified"
            [formField]="checkout.address.verified"
          >
            Verified billing address
          </button>
          <label>
            <input type="checkbox" data-testid="newsletter" [formField]="checkout.newsletter" />
            Newsletter
          </label>

          <div class="message">
            @if (address.state.errorsShown()) {
              <p ogFieldsetError data-testid="billing-error">
                {{ address.state.errors()[0]?.message }}
              </p>
            }
          </div>
        </fieldset>
        <output data-testid="billing-state">{{ describe(address.state) }}</output>
        <button type="submit" data-testid="pay">Pay</button>
        <output data-testid="submissions">{{ blocked() }} blocked / {{ paid() }} paid</output>
      </form>
    </section>

    <section class="case">
      <h2>Names</h2>
      <fieldset ogFieldset data-testid="names-div">
        <div ogFieldsetLegend data-testid="names-div-legend">Contact preferences</div>
        <label><input type="checkbox" /> Email</label>
      </fieldset>
      <fieldset ogFieldset data-testid="names-two">
        <span ogFieldsetLegend data-testid="names-two-first">Shipping</span>
        <span ogFieldsetLegend data-testid="names-two-second">options</span>
      </fieldset>
      <fieldset ogFieldset data-testid="names-child">
        <acceptance-fieldset-child-legend />
      </fieldset>
      <fieldset ogFieldset data-testid="names-later">
        @if (flags.laterLegend()) {
          <div ogFieldsetLegend data-testid="names-later-legend">Gift options</div>
        }
      </fieldset>
      <fieldset ogFieldset data-testid="outer">
        <div ogFieldsetLegend>Outer group</div>
        <p ogFieldsetDescription data-testid="outer-description">About the outer group.</p>
        <fieldset ogFieldset data-testid="inner">
          <div ogFieldsetLegend>Inner group</div>
          <p ogFieldsetDescription data-testid="inner-description">About the inner group.</p>
        </fieldset>
      </fieldset>
    </section>

    <section class="case">
      <h2>Static values</h2>
      <span id="external-name">External group name</span>
      <span id="external-hint">External group hint</span>
      <fieldset ogFieldset aria-labelledby="external-name" data-testid="static-label">
        @if (flags.staticLegend()) {
          <div ogFieldsetLegend data-testid="static-legend">Local group name</div>
        }
      </fieldset>
      <fieldset ogFieldset aria-describedby="external-hint" data-testid="static-description">
        <div ogFieldsetLegend>Hinted group</div>
        @if (flags.staticDescription()) {
          <p ogFieldsetDescription data-testid="static-own-description">Local group hint.</p>
        }
      </fieldset>
    </section>

    <section class="case">
      <h2>Shared description</h2>
      <fieldset ogFieldset data-testid="shared">
        <div ogFieldsetLegend>Shared group</div>
        <div ogField>
          <label ogFieldLabel>Shared control</label>
          <input ogFieldControl data-testid="shared-control" />
          <p ogFieldsetDescription ogFieldDescription id="shared-hint" data-testid="shared-hint">
            Applies to the group and this control.
          </p>
        </div>
      </fieldset>
    </section>

    <section class="case">
      <h2>Placed description</h2>
      <fieldset ogFieldset data-testid="placed">
        <div ogFieldsetLegend>Placed group</div>
        <div ogField>
          <label ogFieldLabel>Placed control</label>
          <input ogFieldControl data-testid="placed-control" />
          <p ogFieldsetDescription data-testid="placed-hint">
            A group hint inside a member's Field.
          </p>
        </div>
      </fieldset>
    </section>

    <section class="case">
      <h2>Bare</h2>
      <fieldset ogFieldset #bare="ogFieldset" data-testid="bare">
        <div ogFieldsetLegend>Without a tree</div>
      </fieldset>
      <output data-testid="bare-state">{{ describe(bare.state) }}</output>
    </section>

    <section class="case">
      <h2>Server</h2>
      <fieldset ogFieldset [field]="seeded.address" #server="ogFieldset" data-testid="server-full">
        @if (flags.serverLegend()) {
          <div ogFieldsetLegend data-testid="server-legend">Saved address</div>
        }
        <p ogFieldsetDescription data-testid="server-description">Address on file.</p>
        @if (server.state.errorsShown()) {
          <p ogFieldsetError data-testid="server-error">{{ server.state.errors()[0]?.message }}</p>
        }
      </fieldset>
      <fieldset ogFieldset [field]="seeded.address" #sole="ogFieldset" data-testid="server-sole">
        <div ogFieldsetLegend data-testid="server-sole-legend">Saved address check</div>
        @if (sole.state.errorsShown()) {
          <p ogFieldsetError data-testid="server-sole-error">
            {{ sole.state.errors()[0]?.message }}
          </p>
        }
      </fieldset>
      <fieldset ogFieldset [field]="locked.address" data-testid="server-disabled">
        <div ogFieldsetLegend>Shipping address in use</div>
      </fieldset>
    </section>

    <acceptance-fieldset-composer />
  `,
})
export class FieldsetFixture {
  readonly clientRendered = isPlatformBrowser(inject(PLATFORM_ID)) || null;
  readonly attached = signal(false);
  readonly flags: Record<Flag, WritableSignal<boolean>> = {
    laterLegend: signal(false),
    staticLegend: signal(false),
    staticDescription: signal(false),
    serverLegend: signal(true),
  };
  readonly blocked = signal(0);
  readonly paid = signal(0);
  readonly checkout = checkoutForm(signal(emptyCheckout()), {
    action: async () => {
      this.paid.update((count) => count + 1);
    },
    onInvalid: () => {
      this.blocked.update((count) => count + 1);
    },
  });
  readonly seeded = checkoutForm(signal({ ...emptyCheckout(), address: { ...mismatching } }), {
    action: async () => undefined,
    onInvalid: () => undefined,
  });
  readonly locked = checkoutForm(signal({ ...emptyCheckout(), sameAsShipping: true }), {
    action: async () => undefined,
    onInvalid: () => undefined,
  });

  constructor() {
    // Touched before the first render, so the server HTML already shows the group's error.
    this.seeded.address().markAsTouched();

    if (this.clientRendered) {
      (window as unknown as { fieldsetFixture: FieldsetFixture }).fieldsetFixture = this;
    }
  }

  /** The billing form back to `address`, untouched, with "Same as shipping" off. */
  resetBilling(address: Partial<Address>): void {
    this.checkout().reset({
      ...emptyCheckout(),
      address: { ...emptyCheckout().address, ...address },
    });
  }

  /** Writes the server group's City: `Berlin` matches its postcode, anything else doesn't. */
  setServerCity(city: string): void {
    this.seeded.address.city().value.set(city);
  }

  /** A group's State as `disabled|touched|first error kind or -|errorsShown`. */
  protected describe(state: OrigamiFieldsetState): string {
    return [
      state.disabled(),
      state.touched(),
      state.errors()[0]?.kind ?? "-",
      state.errorsShown(),
    ].join("|");
  }
}
