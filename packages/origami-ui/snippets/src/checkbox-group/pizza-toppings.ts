import { Component, signal } from "@angular/core";
import { FormField, form, minLength } from "@angular/forms/signals";
import {
  OrigamiCheckboxGroup,
  OrigamiCheckboxGroupItem,
  OrigamiCheckboxGroupParent,
} from "@loozo/origami-ui/checkbox-group";
import {
  OrigamiField,
  OrigamiFieldDescription,
  OrigamiFieldError,
  OrigamiFieldLabel,
} from "@loozo/origami-ui/field";

// The Field names the group and describes it; the group binds the toppings array. The parent
// checks or clears every topping it can change: Anchovies are sold out, so they stay out of it and
// the parent's label says "available". `minLength(1)` is the "pick at least one" rule, since
// `required()` accepts an empty array. Each checkbox takes its name from its own label, wrapping or
// with `for`; the indicator inside each button is plain CSS on `data-checked` and `data-mixed`.
@Component({
  selector: "app-pizza-toppings",
  imports: [
    FormField,
    OrigamiCheckboxGroup,
    OrigamiCheckboxGroupItem,
    OrigamiCheckboxGroupParent,
    OrigamiField,
    OrigamiFieldDescription,
    OrigamiFieldError,
    OrigamiFieldLabel,
  ],
  template: `
    <div ogField #field="ogField" class="stack">
      <span ogFieldLabel>Toppings</span>
      <p ogFieldDescription>Pick at least one.</p>

      <div ogCheckboxGroup [formField]="order.toppings" class="stack">
        <label class="row"
          ><button ogCheckboxGroupParent class="box"></button> All available toppings</label
        >
        @for (topping of toppings; track topping.id) {
          <label class="row nested">
            <button
              ogCheckboxGroupItem
              class="box"
              [value]="topping.id"
              [disabled]="topping.soldOut"
            ></button>
            {{ topping.label }}
          </label>
        }
        <div class="row nested">
          <button ogCheckboxGroupItem id="topping-basil" class="box" value="basil"></button>
          <label for="topping-basil">Basil</label>
        </div>
      </div>

      <div class="message">
        @if (field.state.errorsShown()) {
          <p ogFieldError>Pick at least one topping.</p>
        }
      </div>
    </div>
  `,
  styles: `
    .row {
      display: flex;
      gap: 0.5rem;
      align-items: center;
    }

    .nested {
      padding-inline-start: 1.75rem;
    }

    .message {
      min-block-size: 1.5lh;
    }

    .message p {
      margin: 0;
    }

    .box {
      display: grid;
      place-items: center;
      inline-size: 1.25rem;
      block-size: 1.25rem;
      padding: 0;
      border: 1px solid currentColor;
      border-radius: 4px;
      background: none;
      color: inherit;
    }

    .box[data-checked],
    .box[data-mixed] {
      background: var(--accent);
    }

    .box[data-checked]::after {
      content: "✓";
    }

    .box[data-mixed]::after {
      content: "−";
    }

    .box[data-disabled] {
      opacity: 0.5;
    }
  `,
})
export class PizzaToppings {
  readonly toppings = [
    { id: "olive", label: "Olives", soldOut: false },
    { id: "mushroom", label: "Mushrooms", soldOut: false },
    { id: "anchovy", label: "Anchovies", soldOut: true },
  ];
  readonly model = signal({ toppings: ["olive"] as readonly string[] });
  readonly order = form(this.model, (path) => {
    minLength(path.toppings, 1);
  });
}
