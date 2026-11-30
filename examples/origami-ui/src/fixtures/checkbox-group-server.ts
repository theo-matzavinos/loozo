import { Component, signal } from "@angular/core";
import {
  OrigamiCheckboxGroup,
  OrigamiCheckboxGroupItem,
  OrigamiCheckboxGroupParent,
} from "@loozo/origami-ui/checkbox-group";
import { OrigamiField, OrigamiFieldDescription, OrigamiFieldLabel } from "@loozo/origami-ui/field";

// SSR-only consumer rendered by tests/acceptance/ssr-checks.mjs (CG1); never imported by browser
// routes. In `menu` the Parent comes before a `@for` of members, one disabled, inside a Field; in
// `later` it comes before Olive, and Mushroom is in a child component after both, so each member
// registers after the Parent's first binding pass.

@Component({
  selector: "server-checkbox-group-mushroom",
  imports: [OrigamiCheckboxGroupItem],
  template: `<button ogCheckboxGroupItem value="mushroom" data-testid="server-later-mushroom">
    Mushroom
  </button>`,
})
export class ServerCheckboxGroupMushroom {}

@Component({
  selector: "server-checkbox-group-app",
  imports: [
    OrigamiCheckboxGroup,
    OrigamiCheckboxGroupItem,
    OrigamiCheckboxGroupParent,
    OrigamiField,
    OrigamiFieldDescription,
    OrigamiFieldLabel,
    ServerCheckboxGroupMushroom,
  ],
  template: `
    <div ogField>
      <span ogFieldLabel data-testid="server-menu-label">Toppings</span>
      <p ogFieldDescription data-testid="server-menu-description">Pick at least one.</p>
      <div ogCheckboxGroup [(value)]="menu" data-testid="server-menu">
        <button ogCheckboxGroupParent data-testid="server-menu-parent">All available</button>
        @for (topping of toppings; track topping.value) {
          <button
            ogCheckboxGroupItem
            [value]="topping.value"
            [disabled]="topping.soldOut"
            [attr.data-testid]="'server-menu-' + topping.value"
          >
            {{ topping.value }}
          </button>
        }
      </div>
    </div>

    <div ogCheckboxGroup [(value)]="later" aria-label="Later" data-testid="server-later">
      <button ogCheckboxGroupParent data-testid="server-later-parent">All later</button>
      <button ogCheckboxGroupItem value="olive" data-testid="server-later-olive">Olive</button>
      <server-checkbox-group-mushroom />
    </div>
  `,
})
export class ServerCheckboxGroupConsumer {
  protected readonly toppings = [
    { value: "olive", soldOut: false },
    { value: "mushroom", soldOut: false },
    { value: "pepper", soldOut: true },
  ];
  readonly menu = signal<readonly string[]>(["olive"]);
  readonly later = signal<readonly string[]>(["olive"]);
}
