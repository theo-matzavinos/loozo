# Fieldset

Fieldset names a group of related controls, such as an address, and shows the group's own [Signal Forms](https://angular.dev/guide/forms/signals/overview) state: a rule across several members, and whether the group is disabled. Signal Forms owns the values, the validation and disabling; Fieldset adds the `aria-labelledby` and `aria-describedby` links on a native `<fieldset>`, and tells you when to show the group's errors. Each member keeps its own [Field](../field/README.md), label and errors.

[src/fieldset/billing-address.ts](../snippets/src/fieldset/billing-address.ts "both")

| Part                    | Configuration                                                                    | Put it on                                             |
| ----------------------- | -------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `ogFieldset`            | `field: FieldTree<unknown> \| undefined` (default `undefined`), the group's tree | a native `<fieldset>`                                 |
| `ogFieldsetLegend`      | `id` (default generated)                                                         | any element with the group's name, first in the group |
| `ogFieldsetDescription` | `id` (default generated)                                                         | any element with a hint about the whole group         |
| `ogFieldsetError`       | `id` (default generated)                                                         | any element with a group message, under `@if`         |

```html
<form [formRoot]="checkout">
  <fieldset ogFieldset [field]="checkout.address" #address="ogFieldset">
    <div ogFieldsetLegend>Billing address</div>
    <p ogFieldsetDescription>Where your card statements go.</p>

    <div ogField>
      <label ogFieldLabel>Postcode</label>
      <input ogFieldControl [formField]="checkout.address.postcode" />
    </div>
    <div ogField>
      <label ogFieldLabel>City</label>
      <input ogFieldControl [formField]="checkout.address.city" />
    </div>

    <!-- A reserved slot: a message mounting as Pay is pressed doesn't move Pay. It's a live
         region, so the group's message is announced while focus stays in a member. -->
    <div class="message" aria-live="polite">
      @if (address.state.errorsShown()) {
      <p ogFieldsetError>{{ address.state.errors()[0]?.message }}</p>
      }
    </div>
  </fieldset>
  <button type="submit">Pay</button>
</form>
```

The group's error comes from a validator on the group's own path, such as `validate(p.address, …)`, not from its members' validators: those belong to each member's Field.

## Fieldset or Field

- One control, a single checkbox or a single group control such as a [RadioGroup](../radio-group/README.md) or a [ToggleGroup](../toggle-group/README.md): a Field. The group control takes its name from the Field's Label.
- Several controls under one name, such as Street, Postcode and City: a Fieldset around their Fields. Don't wrap a single group control in a Fieldset: that's a group in a group.

## Wiring

- **Legend:** the fieldset's `aria-labelledby` names every `ogFieldsetLegend`, in the order they appeared. Put it on any element, such as a `<div>`, which is easier to style than a native `<legend>`; on a native `<legend>` it works too. Put it first, so the group's name is read before its controls.
- **Descriptions and Errors:** the fieldset's `aria-describedby` names every `ogFieldsetDescription`, then every mounted `ogFieldsetError`, each in the order they appeared. A hint for one member is that member's `ogFieldDescription`: a Field's own Description and Error inside a Fieldset describe only their control.
- **Static values:** while no Legend is registered, a static `aria-labelledby` in your template names the group, and a Legend replaces it. A static `aria-describedby` is kept only while the Fieldset has no Description or Error; see [Utilities](../utils/README.md) for its two hydration edges. After hydration it doesn't come back once the Descriptions and Errors the server rendered unmount: the fieldset's server attribute named those parts, so the attribute goes instead. Make an external hint an `ogFieldsetDescription` when it must outlast them.
- Parts join the nearest `ogFieldset`, so a Fieldset inside another one is independent. Put them inside the fieldset: one on the `<fieldset>` element itself joins that Fieldset too.
- An element with a Fieldset part and another Origami part with an `id` input, such as `<p ogFieldsetDescription ogFieldDescription>`, needs one effective ID for both: an authored `id` that reaches both `id` inputs, replacement Options on both that resolve the same ID, or an authored `id` on one and a replacement resolving that ID on the other (an authored `id` doesn't reach a replacement). Otherwise each part names its own ID, and one association dangles.
- Generate IDs the same way on the server and on the client's first render: a client-only ID can bring the server's ID back after the part unmounts.
- A directive that composes `OrigamiFieldset` through `hostDirectives` must match only `<fieldset>` itself, such as `fieldset[appAddress]`; on another element there's no group role.
- Don't put `ogFieldset` on an element where another Origami part writes `aria-labelledby`, `data-disabled` or `data-invalid`, such as a [Stepper](../stepper/README.md) Step, a [Collapsible](../collapsible/README.md) or a [Field](../field/README.md): both write the attribute and the last one wins. Put the `<fieldset ogFieldset>` inside that part's element.

## Form state

The root exposes `OrigamiFieldsetState` as `state`, which descendants can also inject. It reads the tree in `[field]`:

| Signal        | Value                                                                                                                    |
| ------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `disabled`    | the group's `disabled()`: its own `disabled()` rule or an ancestor's                                                     |
| `touched`     | the group or any member under it was blurred, or marked touched by `submit()` or `markAsTouched()`; false while disabled |
| `errors`      | the group's own errors (`FieldState.errors()`), not its members', as Signal Forms' `ValidationError`                     |
| `errorsShown` | `errors()` isn't empty and `touched()`: the moment to show the group's errors                                            |

Without `[field]` every signal is `false` and `errors` is empty. Render each `ogFieldsetError` under `@if (fieldset.state.errorsShown())`, inside the fieldset; the message text is yours, often from `errors()[0]?.message`.

- **When the message shows:** the group is touched as soon as any member is blurred, so a rule that compares Postcode and City shows while the user is still typing City if Postcode was already left. Keep the validator independent of touch: a readonly member is never touched, so a touch-gated rule lets a mismatch through a submit. If you want the message later, gate your own `@if` in the view; `data-invalid` keeps following `errorsShown()`.
- **The submit button:** any message that mounts when Pay's press blurs a member, the group's Error or a member Field's own error, can push Pay down between press and release and swallow the click. Reserve each message's space, as the `message` slots above do (for example `min-block-size: 1.5lh`), or put the messages where they don't move the button; keep the group's Error inside the fieldset.
- **Announcing it:** on any submit that shows the group's error while focus stays inside the group, such as Enter in City, the focused control's own description doesn't change and the Error describes only the fieldset, so a screen-reader user may not hear why the submit stopped. Announce the error yourself, for example through a live region as the example's message slot is, or move focus to an element that conveys it. Focusing the member that already has focus, or another member, doesn't: the group's Error isn't part of a member's description. Signal Forms' `focusBoundControl()` on the group focuses its first member.

## Disabled

A `disabled()` rule on the group's tree disables every control bound to its children, each with its own native or ARIA disabled, so an Origami control's [`focusableWhenDisabled`](../button/README.md#focusable-when-disabled) keeps working. The fieldset itself only gets `data-disabled`. A control inside the fieldset that isn't bound under the group's tree stays enabled: bind members to the group's children.

To lock everything inside the fieldset the native way, bind `[attr.disabled]="locked() ? '' : null"` on the `<fieldset>` yourself. It disables every descendant button and input, Origami's included: a focusable disabled one loses its focus, and Origami's `data-disabled` isn't set on them. Controls inside the fieldset's first native `<legend>` stay enabled.

## Attributes

| Element                    | Attributes                                                                                                                                                                                                         |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Fieldset                   | `aria-labelledby` (while it has Legends, else your static value), `aria-describedby` (while it has Descriptions or Errors), `data-disabled` while disabled, `data-invalid` while errors are shown; no `role` added |
| Legend, Description, Error | `id`                                                                                                                                                                                                               |

The Fieldset binds no native `disabled`, `aria-disabled`, `aria-invalid` or `aria-required`: ARIA deprecates `aria-invalid` and doesn't support `aria-required` on a group.

## Styling

A `<fieldset>` has browser styles: a border, padding and `min-inline-size: min-content`, which can stop it from shrinking. Reset them in one rule:

```css
fieldset[ogFieldset] {
  border: 0;
  padding: 0;
  margin: 0;
  min-inline-size: 0;
}
```

## Accessibility

- The `<fieldset>` is a `group` named by its Legends; its Descriptions and shown Errors are its description.
- Screen readers differ on reading a group's description: NVDA can skip it when entering a checkbox group. Keep the group's Error visible next to its members.

## Replacing Options

The root's Options carry `field`, for example to choose the tree from a composing directive: `OrigamiFieldsetOptions`. Each part has its own Options with just `id`: `OrigamiFieldsetLegendOptions`, `OrigamiFieldsetDescriptionOptions` and `OrigamiFieldsetErrorOptions`. See [How the primitives fit together](../README.md#how-the-primitives-fit-together).

## Server rendering and hydration

Every `id`, the fieldset's `aria-labelledby`, `aria-describedby` and data attributes are in the server HTML, including an Error the form shows from the start, and hydration keeps them. When the parts hydrate with the fieldset, a Legend or an Error removed after hydration leaves no ID behind.

Keep the Legend, Descriptions and Errors in the fieldset's own hydrate boundary. A part in a separate `@defer` block that hasn't hydrated yet isn't registered:

- **Legend:** a hydrated Legend keeps naming the group; while no hydrated Legend is registered, the fieldset's `aria-labelledby` is your static value, or absent, until the deferred Legend hydrates; it never keeps the server's ID.
- **Description or Error:** while no hydrated part names an ID, the fieldset keeps the server's `aria-describedby`, the dehydrated part's ID included. If the parts change before they hydrate, such as an Error removed first, the server's IDs can stay. See [Utilities](../utils/README.md) for the shared description's hydration edges. What holds for every primitive is in [Server rendering and hydration](../README.md#server-rendering-and-hydration).

## Not included

No native disabling, no `required` marker, no handling of Signal Forms' `hidden()` (use `@if`), no summary of the members' errors (read `errorSummary()` on your tree), no focus move or announcement on submit, and no form submission: those are yours and Signal Forms'. No `<div>` version: the root is always a native `<fieldset>`.
