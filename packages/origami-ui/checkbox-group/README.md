# Checkbox group

Checkbox group is a set of checkboxes that binds one array of values, such as pizza toppings or notification channels, with an optional "select all" parent. It's an [Angular Signal Forms](https://angular.dev/guide/forms/signals/overview) control, and it joins a [Field](../field/README.md) on its own. Each checkbox is a [Checkbox](../checkbox/README.md) underneath, so it looks, sounds and responds like one.

[src/checkbox-group/pizza-toppings.ts](../snippets/src/checkbox-group/pizza-toppings.ts "both")

| Part                    | Configuration                                                                                                                                           | Put it on                         |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| `ogCheckboxGroup`       | `value: readonly string[]` model (default `[]`), `disabled` (default `false`)                                                                           | any element around the checkboxes |
| `ogCheckboxGroupItem`   | `value` (required), `disabled`, [`focusableWhenDisabled`](../button/README.md#focusable-when-disabled) (both default `false`), `id` (default generated) | a `<button>` inside the group     |
| `ogCheckboxGroupParent` | `disabled`, `focusableWhenDisabled` (both default `false`), `id` (default generated)                                                                    | a `<button>` inside the group     |

```html
<div ogField #field="ogField">
  <span ogFieldLabel>Toppings</span>
  <p ogFieldDescription>Pick at least one.</p>
  <div ogCheckboxGroup [formField]="order.toppings">
    <label><button ogCheckboxGroupParent></button> All available toppings</label>
    @for (topping of toppings; track topping.id) {
    <label>
      <button ogCheckboxGroupItem [value]="topping.id" [disabled]="topping.soldOut"></button>
      {{ topping.label }}
    </label>
    }
  </div>
  @if (field.state.errorsShown()) {
  <p ogFieldError>Pick at least one topping.</p>
  }
</div>
```

## Naming each checkbox

A Field's Label names the group, never a single checkbox, so give every member and the parent a name of its own. A member is a native `<button>`, so a native label works, and clicking its text toggles the checkbox:

```html
<!-- wrapping -->
<label><button ogCheckboxGroupItem value="olive"></button> Olives</label>

<!-- by id -->
<button ogCheckboxGroupItem id="olive" value="olive"></button>
<label for="olive">Olives</label>

<!-- no visible label -->
<button ogCheckboxGroupItem value="olive" aria-label="Olives"></button>
```

The indicator is whatever you put inside the button, or CSS on its attributes; Checkbox's role makes the button's content presentational, so an icon doesn't change its name.

## The value

- A member is checked while the array holds its value. A click or Space adds the value at the end or removes it, in a new array; your array is never mutated. Enter does nothing, as the [ARIA checkbox pattern](https://www.w3.org/WAI/ARIA/apg/patterns/checkbox/) says.
- Values no member has stay in the array, in order, and removing a member doesn't remove its value: the group never writes without a user action.
- Give every member a distinct value. With two members sharing a value, both check together, and a parent treats the value as disabled if either is.
- While the group or a member is disabled, user clicks can't change it, but your own writes to the model, Options or form still apply.

## The parent

The parent summarizes the members it can change: those that aren't disabled, by the group or their own `disabled`, and whose value no disabled member shares.

- **States:** checked while all of them are checked, mixed while some are, unchecked while none is. It shows `aria-checked="mixed"` and `data-mixed` while mixed, never together with `data-checked`.
- **Click or Space:** from mixed or unchecked, checks every one of them, appending their values in the order the members appear; from checked, clears them. One write either way, and disabled members keep their state, so the parent's state always says what the next click does.
- **Disabled members:** a disabled unchecked member doesn't hold the parent at mixed, so the parent shows checked once every other member is. Label it for what it changes, such as "All available toppings".
- **Disabled:** while the group or its own `disabled` is, or while no member can change. Only in that last case, which includes a disabled group, does it summarize every member, so a disabled group with some choices made shows mixed.
- **`aria-controls`:** names every member's `id`, disabled ones included, replacing a static value.
- There's no remembered partial selection: from checked, a click clears, and the next checks all again.
- A member inside a native `<fieldset disabled>` can't be clicked, but it isn't disabled for Origami, so the parent still counts and changes it. Bind the same condition to `[disabled]` on the group or the member.

Any number of parents can sit in one group; each acts on the same members.

## Forms and Fields

- **Signal Forms:** put `[formField]` on the group, with a `string[]` field. It binds the `value` model, writes `disabled` from the field's `disabled()` rules, and marks the field touched when focus leaves the group, not while it moves between its checkboxes. On engines where a click doesn't focus a button (macOS Safari; macOS Firefox by default), clicking from one checkbox to another also marks it touched. While the field is `readonly()`, clicks on members and the parent don't change the value. `focusBoundControl()` calls the group's `focus()`, which focuses the first member that takes focus: an enabled one, else a focusable disabled one. If a member's own focus handler moves focus elsewhere, focus stays there.
- **Validation:** `required()` accepts an empty array, so "pick at least one" is `minLength(path, 1)`, and "at most three" `maxLength(path, 3)`. Both count the whole array, values no member has included, and a parent click can take it past a maximum in one write. A rule about the choices on screen is your own validator.
- **`[formField]` on a member or the parent** is an error (Angular's NG01914): bind the group.
- **Field:** inside an `ogField`, the group's `aria-labelledby` names the Field's Labels, and its `aria-describedby` names the Field's Descriptions, then its mounted Errors. Every member and the parent get `aria-invalid="true"` while the Field shows its errors and `aria-readonly="true"` while the field is readonly; the group itself gets neither, since ARIA doesn't support them on `group`. The group adds no `aria-required` from the form: on a checkbox it would say that checkbox must be checked, so say the rule in a Description instead. An `aria-required` you write on a checkbox yourself stays. Outside a Field, those attributes keep whatever you wrote.
- **Error announcements:** a submit that reveals the Error while focus is on a member doesn't change that member's description, and the Error describes only the group. Announce it from your submit flow, such as with a live region around the Error, or move focus to it.

To wrap the group in your own component, either expose its `value`, `valueChange`, `disabled` and `touch` through `hostDirectives`, or declare your own `value` model and `disabled` input and provide them as the group's Options:

```ts
@Component({
  selector: "app-toppings",
  hostDirectives: [{ directive: OrigamiCheckboxGroup, outputs: ["touch"] }],
  providers: [OrigamiCheckboxGroupOptions.provideExisting(() => Toppings)],
  template: `…members…`,
})
export class Toppings implements OrigamiCheckboxGroupOptions, FormValueControl<readonly string[]> {
  readonly value = model<readonly string[]>([]);
  readonly disabled = input(false, { transform: booleanAttribute });
  readonly #group = inject(OrigamiCheckboxGroup);

  focus(options?: FocusOptions): void {
    this.#group.focus(options);
  }
}
```

Either way Signal Forms calls `focus()` on your component, so define one that calls the group's. Under `[formField]`, the group's Options must be the very `value` and `disabled` that `[formField]` binds: Options with signals of their own would show one array while the form resets and submits another.

## State and attributes

- The group's `state` has `value` and `disabled`. A member's and the parent's `state` is their Checkbox's: `checked`, `mixed` and `disabled`.
- Style each checkbox from `data-checked`, `data-mixed` and `data-disabled`, and the group's error state from the Field's `data-invalid`. The group element itself has `role="group"` and no `data-disabled`: style a disabled group from its checkboxes, the Field's `data-disabled` or its `state.disabled()`.
- Every member and the parent is its own tab stop; there are no arrow keys.

## Replacing Options

Each part has an Options token, `OrigamiCheckboxGroupOptions`, `OrigamiCheckboxGroupItemOptions` and `OrigamiCheckboxGroupParentOptions`, with `provideExisting` and `provideFactory`. A member's Options also drive its Checkbox, so replacing them alone sets its value, disabled and focusable state and `id`. The group reads a member's Options only after Angular has set its inputs, so replacement Options can use required inputs.

## Composition

- Don't add `ogCheckbox` or another button primitive to a member's or the parent's button.
- Don't put `ogCheckboxGroup` on a member's or the parent's own element: their `value` and `disabled` inputs would bind both. A nested group goes inside an element of its own.
- Don't put `ogFieldset` on the group's element; a Checkbox group is one control, so it takes its name from a Field Label. A group nested in another group's non-member element is independent.
- Don't put `ogCheckboxGroup` on an element where another Origami part writes `aria-labelledby`, such as a [Collapsible](../collapsible/README.md) Panel or a [Tabs](../tabs/README.md) Panel: both write the group's name and the last one wins. Put the group inside that part's element.

## Server rendering and hydration

The group's `role`, `aria-labelledby` and `aria-describedby`, every checkbox's `id`, `aria-checked`, `data-checked`, `data-mixed` and disabled attributes, and the parent's `aria-controls` are in the server HTML, also for members that come after the parent or live in a child component, and hydration keeps the nodes and ends with the same attributes. A member in a later child component registers after the parent's first client pass, so during that pass the parent briefly shows its state over the members registered so far; it settles before hydration ends. A click on a member or the parent before hydration is replayed once.

Keep the parent and its members in one hydrate boundary. A member still dehydrated in a separate `@defer` block isn't counted yet: the hydrated parent then summarizes and changes only the hydrated members, and catches up once the rest hydrate. What holds for every primitive is in [Server rendering and hydration](../README.md#server-rendering-and-hydration).

## Not included

No remembered partial selection, nested select-all trees, selection cap enforced by the checkboxes, hidden `<input>` or native form submission, per-member Field, or arrow-key navigation.
