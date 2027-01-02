# Tabs

Tabs shows one panel at a time, chosen from a list of native buttons with arrow-key navigation.

[src/tabs/demo-views.ts](../snippets/src/tabs/demo-views.ts "both")

| Directive         | Inputs                                                                                                                                                                |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ogTabs`          | `value` model (string or null, initially null), `orientation` (horizontal or vertical, default horizontal), `activationMode` (automatic or manual, default automatic) |
| `ogTabsList`      | none                                                                                                                                                                  |
| `ogTabsTrigger`   | required string `value`, boolean `disabled` (default false)                                                                                                           |
| `ogTabsPanel`     | required string `value`                                                                                                                                               |
| `ogTabsIndicator` | none                                                                                                                                                                  |

Give each Trigger and its Panel the same nonempty, whitespace-free key, unique to that pair within the root. For example, use `value="monthly-reports"` with the label **Monthly reports**. Zag uses the keys in generated DOM IDs. Leave the IDs of all five parts to Tabs.

**Keep an enabled tab selected whenever there are enabled tabs.** The selected Trigger is the entry point when you Tab into the List. If you remove or disable the selected Trigger, update the selection at the same time and move focus if needed. Tabs supplies no fallback. When disabling every Trigger, you can keep the selection or set it to `null` to hide all Panels. Restore a valid selection when enabling the buttons again.

## Keyboard

Left and Right move along a horizontal List, following its computed reading direction at the key press. Up and Down move along a vertical List. Navigation skips disabled buttons and wraps. Home and End go to the first and last available buttons.

In automatic mode navigation selects the destination. With `activationMode="manual"`, it moves focus only. Tab or Shift+Tab leaves the List in one press. Returning lands on the selected button. Press Enter or Space to select the focused button. Clicking the selected button keeps it selected.

Zag handles modified keys too. For example, Shift+Right can navigate. Up and Down on a horizontal List remain available for browser scrolling. Cancel a shortcut before it reaches the List to handle it yourself. A pending arrow move can override a selection written in the same frame, and two arrows in one frame can land on the same destination.

## Replacing Options

In Settings, an application service owns selection and disables each Trigger while saving. The wrapper supplies root Options without exposing a `value` binding.

[src/tabs/settings-tabs.ts](../snippets/src/tabs/settings-tabs.ts)

Root, Trigger and Panel Options are replaceable. Expose the required Trigger and Panel `value` inputs when composing them with `hostDirectives`. The wrapper can alias the input and bind both directives with one attribute. Replacement Options can read required inputs, including inside `@for`.

## Indicator

For a sliding underline, put an empty `<span ogTabsIndicator>` inside the List. Give the List `position: relative` so the Indicator and Triggers share a positioning context.

[src/tabs/underlined-views.ts](../snippets/src/tabs/underlined-views.ts "both")

**Mount the Indicator with the List and keep it there.** To hide the underline, toggle a CSS class with `display: none`. If you remove it with `@if`, select another tab and recreate it, it can return under the previous tab. An Indicator first added after the List mounts can stay hidden until selection changes. Defer the whole Tabs together.

Zag positions the Indicator absolutely and sets `left` for horizontal tabs or `top` for vertical tabs. Use `--width` for a horizontal underline or `--height` for a vertical one. For a highlight covering the button, set all four edges and dimensions with `left: var(--left)`, `top: var(--top)`, `width: var(--width)` and `height: var(--height)`. These measurements use rounded CSS pixels. A press passes through the Indicator to the button.

Set `--transition-duration` to control movement, including `0ms` for reduced motion. The server renders the Indicator hidden. Style the selected button directly while the Indicator is hidden so the selection is visible before hydration.

Zag measures on startup, selection, orientation and direction changes, List scrolling and observed resizes. Angular checks the List's computed direction after renders with an Indicator. Inserting, removing or reordering buttons can move the selected Trigger without resizing an observed box. For example, adding Team before Reports can leave the underline under Team while Reports stays selected. The new button may also be unobserved until selection, orientation or direction changes. A direction change outside an Angular render can likewise leave stale geometry. For lists that change membership, style `[data-selected]` directly for a reliable selection cue.

## State and attributes

Read the effective selection through `#tabs="ogTabs"` and `tabs.state.value()`, or inject `OrigamiTabsState` in a descendant and read `value()`. Each nested Tabs has its own State.

All parts expose `data-orientation`. Style the Trigger or Panel directly with `[data-selected]`, and the Trigger with `[data-disabled]` or `[data-focus]`. This avoids matching descendants of nested tabs.

## Accessibility

Give the List an accessible name with `aria-label` or `aria-labelledby`. Use a native button for each Trigger and give it an accessible label. Keep the matching Panels mounted. The selected Trigger points to its Panel with `aria-controls`. Each Panel names its Trigger through `aria-labelledby` and is hidden when unselected. Tab lands on the Panel by default so introductory text is reachable before its controls. When a tabbable control comes first, set `tabindex="-1"` on the Panel to go directly to that control.

## Composition

Use separate elements for any two parts that write an ID. For example, put a Collapsible Panel inside a Tabs Panel. Keep the Indicator separate from anything else that sets `hidden`. A Trigger owns its native disabled state, so it cannot share a button with `ogButton` or a part composing it. Keep the root separate from other roving keyboard groups and the Panel separate from tree roots, items and groups.
