import { Component, signal } from "@angular/core";
import {
  OrigamiCheckboxGroup,
  OrigamiCheckboxGroupItem,
  OrigamiCheckboxGroupParent,
} from "@loozo/origami-ui/checkbox-group";

@Component({
  selector: "bench-root, bench-checkbox-group",
  imports: [OrigamiCheckboxGroup, OrigamiCheckboxGroupItem, OrigamiCheckboxGroupParent],
  template: `
    <h3 id="toppings-label">Toppings</h3>
    <div ogCheckboxGroup [(value)]="toppings" aria-labelledby="toppings-label">
      <label><button ogCheckboxGroupParent></button> All available toppings</label>
      <label><button ogCheckboxGroupItem value="olive"></button> Olives</label>
      <label><button ogCheckboxGroupItem value="mushroom"></button> Mushrooms</label>
      <label><button ogCheckboxGroupItem value="anchovy" disabled></button> Anchovies</label>
    </div>
  `,
})
export class Workload {
  readonly toppings = signal<readonly string[]>(["olive"]);
}
