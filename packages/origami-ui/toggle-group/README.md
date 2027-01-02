# ToggleGroup

ToggleGroup is a set of pressed buttons with one tab stop and arrow-key navigation, such as text alignment or bold, italic and underline. Single presses at most one item; Multiple presses any number. Both roots are [Angular Signal Forms](https://angular.dev/guide/forms/signals/overview) controls, and they join a [Field](../field/README.md) on their own.

[src/toggle-group/text-alignment.ts](../snippets/src/toggle-group/text-alignment.ts "playground")

[src/toggle-group/text-format.ts](../snippets/src/toggle-group/text-format.ts "both")

| Directive                | Configuration                                                                                                                                                                          |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ogToggleGroupSingle`    | `value: string \| null` model (default `null`), `disabled` (default `false`), `orientation` (`"horizontal"` or `"vertical"`, default `"horizontal"`), `deselectable` (default `false`) |
| `ogToggleGroupMultiple`  | `value: readonly string[]` model (default `[]`), `disabled` (default `false`), `orientation` (`"horizontal"` or `"vertical"`, default `"horizontal"`)                                  |
| `ogToggleGroupItem`      | `value: string` (required), `disabled`, [`focusableWhenDisabled`](../button/README.md#focusable-when-disabled) (both default `false`), `id` (default generated); must be a `<button>`  |
| `ogToggleGroupIndicator` | none; an empty, noninteractive element such as a `<span>`, see [Indicator](#indicator)                                                                                                 |

Give each item a `value`; values should be distinct within one group. Don't also put `ogToggle` on an item: the item already composes Toggle.

- Clicking an enabled item, or pressing Enter or Space on it, requests a press once. In Single, an unpressed item writes its value; the pressed item writes `null` with `deselectable` and otherwise does nothing, staying an ordinary enabled pressed button. In Multiple, an item adds its value at the end of a new array or removes it.
- The value is yours. ToggleGroup never writes it without user action: `null` or a value no item has presses nothing and is kept, Multiple keeps values no item has in order, and removing an item doesn't remove its value. Your array is never mutated.
- Root and item `disabled` combine. While disabled, user clicks and keys can't change the value; your own writes still apply.

## Forms and Fields

- **Signal Forms:** put `[formField]` on the Single or Multiple root; Multiple takes a `string[]` field. It binds the `value` model, writes `disabled` from the field's `disabled()` rules, and marks the field touched when focus leaves the group, not while it moves between items. On engines where a click doesn't focus a button (macOS Safari; macOS Firefox by default), clicking from one item to another also marks it touched. While the field is `readonly()`, clicks and keys don't change the value, but focus still moves. `focusBoundControl()` calls the root's `focus()`, which focuses the item holding the tab stop.
- **Field:** inside an `ogField`, give the group a Label on any element, such as `<span ogFieldLabel>`, before or after it. A label can't name a group with `for`, so the group's `aria-labelledby` names every Label of its Field instead, replacing a static one. Don't add `ogFieldControl`. Its `aria-describedby` names the Field's Descriptions and Errors. It binds no `aria-invalid`, `aria-required` or `aria-readonly`, which ARIA doesn't support on `group`; style and announce those from the Field's `data-invalid`, `data-required` and `data-disabled` and its State. See [Field](../field/README.md).
- **Standalone:** without a Field, use `[(value)]` and name the group yourself. It keeps your static `aria-labelledby` and `aria-describedby`.

To wrap a root in your own component through `hostDirectives`, expose `value`, `valueChange`, `disabled` and `touch`, so `[formField]` on your component finds them. Signal Forms then calls `focus()` on your component, not on the root, so give your component a `focus(options?: FocusOptions)` method that calls the injected root's `focus(options)`; without it, `focusBoundControl()` focuses nothing.

Items and the [Toolbar groups](../toolbar/README.md#toolbar-groups) aren't form controls: they never join a Field.

## Keyboard

| Key                    | Horizontal                                           | Vertical               |
| ---------------------- | ---------------------------------------------------- | ---------------------- |
| ArrowRight / ArrowLeft | next / previous item, reversed in right-to-left text | nothing                |
| ArrowDown / ArrowUp    | nothing                                              | next / previous item   |
| Home / End             | first / last item                                    | first / last item      |
| Enter / Space          | press the focused item                               | press the focused item |

Moves skip disabled items, except focusable ones, wrap at both ends and never press. Keys with Alt, Ctrl, Meta or Shift, keys already `defaultPrevented` and keys during IME composition are ignored. Direction comes from the item's computed `direction` when the key is pressed.

Only one item is in the Tab order (`tabindex="0"`): the focused one while focus is in the group, otherwise the first pressed enabled item, otherwise the first enabled item, otherwise the first focusable disabled item. "First" reads DOM order whenever items mount or unmount or focus, disabled state or the value change; a keyed reorder alone doesn't move the tab stop, while arrow keys always follow the current order. A click focuses the item after requesting its press, in every browser, so the next arrow key moves from there. If the focused item is removed or natively disabled and focus hasn't moved elsewhere, focus moves to the new tab stop without pressing it; one that becomes disabled but stays focusable keeps focus.

## Replacing Options

Single, Multiple and the item each have their own Options. Here the alignment lives in an application service, and each item's disabled state comes from a domain record:

[src/toggle-group/editor-alignment.ts](../snippets/src/toggle-group/editor-alignment.ts)

Item Options also drive the composed Toggle, so replacing them alone sets the item's checked (pressed), disabled and focusable state and its `id`; a replacement supplies `id` too, here an input defaulting to a generated ID. Other items read an item's Options only after Angular has set its inputs, so replacement Options can use required inputs, as the snippet does, also in items repeated with `@for`. The item's own `value` input is required, so a directive composing it through `hostDirectives` exposes it; the snippet exposes it under the name of its own `value` input, so one binding sets both.

A root replacement owns the value, so `[formField]` doesn't bind it: a component that replaces the Single or Multiple Options and takes `[formField]` declares its own `value` model. See [How the primitives fit together](../README.md#how-the-primitives-fit-together).

## Indicator

`ogToggleGroupIndicator` puts the pressed item's position and size on an element you style, such as a pill that slides behind a segmented control. Put it inside a Single or Multiple root, or a [Toolbar Toggle Group](../toolbar/README.md#toolbar-groups).

[src/toggle-group/segmented-alignment.ts](../snippets/src/toggle-group/segmented-alignment.ts "both")

- **The element.** An empty, noninteractive HTML element, a `<span>` or `<div>`, usually the last child of the group. Not an `<svg>`, which ignores `hidden`, and not a button or link, which would become a tab stop. It's `aria-hidden="true"`.
- **The variables.** In the browser Origami writes `--og-indicator-left`, `--og-indicator-top`, `--og-indicator-width` and `--og-indicator-height` (CSS px) and `pointer-events: none` on the element's own style, so a press on it reaches the item underneath.
- **The frame.** The values are the pressed item's border box relative to the Indicator's **parent**: from its padding edge, including its scroll offset, in its own CSS px. So give the parent `position: relative`, which makes it the Indicator's containing block, and keep the Indicator's grid placement automatic. An inline or `display: contents` parent hides the Indicator. Place it with `left`, `top`, `width` and `height` from the variables. Any writing mode, direction and scrollbar or `scrollbar-gutter` placement works: Origami reads where the browser put the Indicator's own `left: 0; top: 0` and where it laid out the item, and the parent's exact size from a ResizeObserver. Each value is within 0.5 px of the item's box once the Indicator is shown. A hidden Indicator can't be read, and Origami never writes its `display`, so a reveal is measured from the parent's borders and corrected in the next frame: with a classic scrollbar on the start side (the left in right-to-left text in some engines), the Indicator can show up to one scrollbar width off and then move onto the item, with your transition if it has one. Give the Indicator no `transform`, `translate`, `scale` or `rotate` of its own (animate `left`, `top`, `width` and `height`): with one, each positioned element between the item and the parent adds up to 0.5 px of rounding. A scale on the parent or an ancestor is accounted for, per axis, except on an axis where the parent has no size (a zero-height frame), which is taken as unscaled. Rotation, skew and reflection aren't, and CSS `zoom` on the parent is untested. A parent split across columns works with the pressed item in its first part; a scaled one, or a pressed item in a later part, doesn't. Put the Indicator in the element that scrolls the items, so both scroll together; a sticky pressed item isn't supported. Keep the Indicator inside the parent's padding box, or clip the parent's overflow: an Indicator that adds a scrollbar changes the layout it measures.
- **When it's visible.** Only while exactly one item is pressed and that item is rendered; otherwise it has `hidden`. So `null`, a value no item has, a removed or `display: none` pressed item and two items with the pressed value all hide it, and it reappears in place. It appears once its frame's current size has been observed, at most one frame after the render that pressed an item or showed the frame. A reveal in the same render as a sub-pixel resize of the frame, under a scale, can start slightly off and move onto the item in the next frame. A class of yours that sets `display` overrides `hidden`.
- **When it updates.** After every Angular render, so a selection, an item added, removed or reordered, an orientation change and a bound `dir` or class change move it in the same render, as does a DOM write another render hook makes in its `earlyRead` or `write` phase. A resize of the parent or of any item (a label change, a font loading) and a window resize (a media query) move it in the next animation frame. A parent resized to a fractional size in the same render as a selection, under a scale, puts it slightly off a far item until that frame. A change made outside Angular that resizes nothing and comes with no render and no window resize, such as a script moving an item, shows at the next render or resize. Scrolling needs nothing.
- **Motion.** Origami writes the variables first and removes `hidden` in the same task, and writes nothing that didn't change. With a transition on geometry properties only, the first appearance and every reappearance start from `display: none` and don't animate in from a corner, while a move between items runs your transition, and so does the next-frame correction with a start-side scrollbar (above). For an entrance, give the Indicator a `@starting-style` rule: it supplies the values a first or returning appearance starts from. A `display` transition with `transition-behavior: allow-discrete` doesn't animate an entrance on its own; it keeps the Indicator rendered while it hides, for an exit, and decides what an exit that's interrupted does. Add a `prefers-reduced-motion` rule yourself.
- **Server rendering.** The server sends the Indicator `hidden`, with no variables; the browser measures it at its first render after hydration and shows it once its frame's size has been observed, at most one frame later, and an Indicator or pressed item in a block that hasn't hydrated keeps it hidden until both have. A click that hydrates the ToggleGroup can show the Indicator on the server's selection first and then slide it to the clicked item.
- **Don't co-apply it.** Put the Indicator on its own element: on the same element as another Indicator or a part that sets `hidden` (a Panel, a Collapsible or Accordion Panel, an Avatar fallback), directly or through `hostDirectives`, it's unsupported, since one element has one `hidden` and one set of variables.

- Its `data-orientation` is the root's effective orientation; in a Toolbar Toggle Group, the Toolbar's.

Before hydration, style the pressed item while the Indicator is hidden, as the snippet does: `.segments:has(> .pill[hidden]) > [data-pressed] { … }`. Outside a root, Angular DI fails.

## State and attributes

`OrigamiToggleGroupState` has `disabled()` and `orientation()`, the effective values from the root Options; both modes expose it as `state`. It has no value, because the value's type differs by mode and you already own it. Each item exposes its composed `OrigamiToggleState` as `state` (`#item="ogToggleGroupItem"`), with `checked()` and `disabled()`, the item's effective disabled state from the root's or its own; descendants of an item can inject it.

| Element   | Attributes                                                                                                                                                                                                             |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Root      | `role="group"`, `data-orientation`, `data-disabled`; in a Field, `aria-labelledby` and `aria-describedby` as listed above                                                                                              |
| Item      | `type="button"`, `id`, `aria-pressed` (`"true"` or `"false"`), `tabindex`, `data-pressed` while pressed; when disabled, `aria-disabled="true"`, `data-disabled` and, unless `focusableWhenDisabled`, native `disabled` |
| Indicator | `aria-hidden="true"`, `hidden` unless shown, `data-orientation`; in the browser `--og-indicator-left`, `--og-indicator-top`, `--og-indicator-width`, `--og-indicator-height` and `pointer-events: none` on its `style` |

## Accessibility

- You supply the group's accessible name with a Field Label, `aria-label` or `aria-labelledby`, and each item's. Keep an item's name the same in both states, because `aria-pressed` already announces the state.
- Both modes are a `group` of `aria-pressed` buttons, not a radio group: there's no `aria-orientation` (ARIA doesn't allow it on `group`) and focus never presses. For radio semantics, where arrow keys check, use [RadioGroup](../radio-group/README.md). A static `role` you write on the root replaces `group`.
- There's no typeahead, `aria-activedescendant`, mixed state, `name` or native form value. An item isn't a form control: inside a [Field](../field/README.md) it doesn't join it, and it keeps your static `aria-describedby`. A group inside a non-item descendant of another group is independent of it.

## Inside a Toolbar

`ogToggleGroupSingle` and `ogToggleGroupMultiple` keep their own tab stop inside a [Toolbar](../toolbar/README.md). To share the Toolbar's tab stop, use its [Toolbar groups](../toolbar/README.md#toolbar-groups), `ogToolbarToggleGroupSingle` and `ogToolbarToggleGroupMultiple`, with the same items.
