# Tabs

Tabs shows one panel at a time, chosen from a list of native buttons with arrow-key navigation.

[src/tabs/demo-views.ts](../snippets/src/tabs/demo-views.ts "both")

| Directive         | Configuration                                                                                                                                                                                                           |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ogTabs`          | `value: string \| null` model (default `null`), `disabled` (default `false`), `orientation` (`"horizontal"` or `"vertical"`, default `"horizontal"`), `activation` (`"automatic"` or `"manual"`, default `"automatic"`) |
| `ogTabsList`      | none                                                                                                                                                                                                                    |
| `ogTabsTrigger`   | `value: string` (required), `id` (default generated), `disabled`, [`focusableWhenDisabled`](../button/README.md#focusable-when-disabled) (both default `false`); must be a `<button>`                                   |
| `ogTabsPanel`     | `value: string` (required), `id` (default generated)                                                                                                                                                                    |
| `ogTabsIndicator` | none; an empty, noninteractive element such as a `<span>`, see [Indicator](#indicator)                                                                                                                                  |

Give each Trigger and its Panel the same `value`; values should be distinct within one Tabs.

- Clicking an enabled Trigger, or pressing Enter or Space on it, selects its value. Selecting the selected tab does nothing; there's no deselection.
- The value is yours, and Tabs never selects a first tab for you. A Panel is visible exactly when its value is the root value, whether or not a Trigger with that value is mounted. So `null` hides every Panel, a value no Trigger or Panel has selects nothing and hides every Panel, and removing the selected Trigger keeps the value while its Panel stays visible.
- Root and Trigger `disabled` combine. While disabled, user clicks and keys can't change the selection; your own writes still apply.

## Keyboard

| Key                    | Horizontal                                              | Vertical                |
| ---------------------- | ------------------------------------------------------- | ----------------------- |
| ArrowRight / ArrowLeft | next / previous Trigger, reversed in right-to-left text | nothing                 |
| ArrowDown / ArrowUp    | nothing                                                 | next / previous Trigger |
| Home / End             | first / last Trigger                                    | first / last Trigger    |

Moves skip disabled Triggers, except focusable ones, and wrap at both ends. With `activation="automatic"` an arrow, Home or End move selects the Trigger it lands on, even the one already focused, unless it's disabled; with `"manual"` focus moves only, and Enter or Space selects. Focus that arrives by Tab, pointer or script doesn't select. Keys with Alt, Ctrl, Meta or Shift, keys already `defaultPrevented` and keys during IME composition are ignored. Direction comes from the Trigger's computed `direction` when the key is pressed, so `dir` on any ancestor works.

Only one Trigger is in the Tab order (`tabindex="0"`): the focused one while focus is in the list, otherwise the first selected enabled Trigger, otherwise the first enabled Trigger, otherwise the first focusable disabled Trigger. Tabbing back into the list lands on the selected tab. "First" reads DOM order whenever Triggers mount or unmount or focus, disabled state or the selection changes; a keyed reorder alone doesn't move the tab stop, while arrow keys always follow the current order. A click focuses the Trigger it selects in every browser, so the next arrow key moves from there. If the focused Trigger is removed or natively disabled and focus hasn't moved elsewhere, focus moves to the new tab stop without selecting it; one that becomes disabled but stays focusable keeps focus.

## Replacing Options

Root, Trigger and Panel each have their own Options. Here the selection lives in an application service, and the Trigger derives its ID from its value:

[src/tabs/settings-tabs.ts](../snippets/src/tabs/settings-tabs.ts)

Other parts read a Trigger's or Panel's Options only after Angular has set its inputs, so replacement Options can use required inputs, also in Triggers and Panels repeated with `@for`. A Trigger's and a Panel's own `value` input is required, so a directive composing one through `hostDirectives` exposes it; the snippet exposes it under the name of its own `value` input, so one binding sets both.

## Indicator

`ogTabsIndicator` puts the selected Trigger's position and size on an element you style, such as an underline that slides between tabs. Origami only measures; every visual and every transition is your CSS.

[src/tabs/underlined-views.ts](../snippets/src/tabs/underlined-views.ts "both")

- **The element.** An empty, noninteractive HTML element, a `<span>` or `<div>`, inside the root, usually the last child of the List. Not an `<svg>`, which ignores `hidden`, and not a button or link, which would become a tab stop. It's `aria-hidden="true"`.
- **The variables.** In the browser Origami writes `--og-indicator-left`, `--og-indicator-top`, `--og-indicator-width` and `--og-indicator-height` (CSS px) and `pointer-events: none` on the element's own style, so a press on it reaches the Trigger underneath.
- **The frame.** The values are the selected Trigger's border box relative to the Indicator's **parent**: from its padding edge, including its scroll offset, in its own CSS px. So give the parent `position: relative`, which makes it the Indicator's containing block, and keep the Indicator's grid placement automatic. An inline or `display: contents` parent hides the Indicator. Place it with `left`, `top`, `width` and `height` from the variables. Any writing mode, direction and scrollbar or `scrollbar-gutter` placement works: Origami reads where the browser put the Indicator's own `left: 0; top: 0` and where it laid out the Trigger, and the parent's exact size from a ResizeObserver. Each value is within 0.5 px of the Trigger's box once the Indicator is shown. A hidden Indicator can't be read, and Origami never writes its `display`, so a reveal is measured from the parent's borders and corrected in the next frame: with a classic scrollbar on the start side (the left in right-to-left text in some engines), the Indicator can show up to one scrollbar width off and then move onto the Trigger, with your transition if it has one. Give the Indicator no `transform`, `translate`, `scale` or `rotate` of its own (animate `left`, `top`, `width` and `height`): with one, each positioned element between the Trigger and the parent adds up to 0.5 px of rounding. A scale on the parent or an ancestor is accounted for, per axis, except on an axis where the parent has no size (a zero-height frame), which is taken as unscaled. Rotation, skew and reflection aren't, and CSS `zoom` on the parent is untested. A parent split across columns works with the selected Trigger in its first part; a scaled one, or a selected Trigger in a later part, doesn't. Put the Indicator in the element that scrolls the Triggers, so both scroll together; a sticky selected Trigger isn't supported. Keep the Indicator inside the parent's padding box, or clip the parent's overflow: an Indicator that adds a scrollbar changes the layout it measures.
- **When it's visible.** Only while exactly one Trigger is selected and that Trigger is rendered; otherwise it has `hidden`. So `null`, a value no Trigger has, a removed or `display: none` selected Trigger and two Triggers with the selected value all hide it, and it reappears in place. It appears once its frame's current size has been observed, at most one frame after the render that selected a Trigger or showed the frame. A reveal in the same render as a sub-pixel resize of the frame, under a scale, can start slightly off and move onto the Trigger in the next frame. A class of yours that sets `display` overrides `hidden`.
- **When it updates.** After every Angular render, so a selection, a Trigger added, removed or reordered, an orientation change and a bound `dir` or class change move it in the same render, as does a DOM write another render hook makes in its `earlyRead` or `write` phase. A resize of the parent or of any Trigger (a label change, a font loading) and a window resize (a media query) move it in the next animation frame. A parent resized to a fractional size in the same render as a selection, under a scale, puts it slightly off a far Trigger until that frame. A change made outside Angular that resizes nothing and comes with no render and no window resize, such as a script moving a Trigger, shows at the next render or resize. Scrolling needs nothing.
- **Motion.** Origami writes the variables first and removes `hidden` in the same task, and writes nothing that didn't change. With a transition on geometry properties only, the first appearance and every reappearance start from `display: none` and don't animate in from a corner, while a move between Triggers runs your transition, and so does the next-frame correction with a start-side scrollbar (above). For an entrance, give the Indicator a `@starting-style` rule: it supplies the values a first or returning appearance starts from. A `display` transition with `transition-behavior: allow-discrete` doesn't animate an entrance on its own; it keeps the Indicator rendered while it hides, for an exit, and decides what an exit that's interrupted does. Add a `prefers-reduced-motion` rule yourself.
- **Server rendering.** The server sends the Indicator `hidden`, with no variables; the browser measures it at its first render after hydration and shows it once its frame's size has been observed, at most one frame later, and an Indicator or selected Trigger in a block that hasn't hydrated keeps it hidden until both have. To mark the selection before that, style the selected Trigger while the Indicator is hidden, as the snippet does: `.list:has(> .underline[hidden]) > [data-selected] { … }`. A click that hydrates the Tabs can show the Indicator on the server's selection first and then slide it to the clicked Trigger.
- **Don't co-apply it.** Put the Indicator on its own element: on the same element as another Indicator or a part that sets `hidden` (a Panel, a Collapsible or Accordion Panel, an Avatar fallback), directly or through `hostDirectives`, it's unsupported, since one element has one `hidden` and one set of variables.

A Tabs root inside a Panel has its own Indicator. The Indicator needs a Tabs root; outside one, Angular DI fails.

## State and attributes

`OrigamiTabsState` has `value()`, `disabled()`, `orientation()` and `activation()`, the effective values from the root Options. The root exposes it as `state`; use it to render a Panel's heavy content only while that Panel is selected.

| Element   | Attributes                                                                                                                                                                                                                                                                                                                  |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Root      | `data-orientation`, `data-disabled`                                                                                                                                                                                                                                                                                         |
| List      | `role="tablist"`, `aria-orientation`                                                                                                                                                                                                                                                                                        |
| Trigger   | `role="tab"`, `type="button"`, `id`, `aria-selected` (`"true"` or `"false"`), `aria-controls` (only while a Panel with its value is mounted), `tabindex`, `data-selected` while selected, `data-orientation`; when disabled, `aria-disabled="true"`, `data-disabled` and, unless `focusableWhenDisabled`, native `disabled` |
| Panel     | `role="tabpanel"`, `tabindex="0"`, `id`, `aria-labelledby` (only while a Trigger with its value is mounted), `hidden` unless selected, `data-selected` while selected, `data-orientation`                                                                                                                                   |
| Indicator | `aria-hidden="true"`, `hidden` unless shown, `data-orientation`; in the browser `--og-indicator-left`, `--og-indicator-top`, `--og-indicator-width`, `--og-indicator-height` and `pointer-events: none` on its `style`                                                                                                      |

`data-orientation` on the Trigger, Panel and Indicator is always present, `"horizontal"` or `"vertical"`, from the nearest root's effective orientation. Key orientation styles on the part itself: a selector through the root's `data-orientation` also matches a Tabs nested in a Panel.

## Accessibility

- You supply the List's accessible name with `aria-label` or `aria-labelledby`, and each Trigger's label.
- A Panel is a tab stop (`tabindex="0"`), so its content is reachable even when it has nothing focusable. Write a static `tabindex="-1"` on a Panel whose content starts with a focusable element.
- A disabled Trigger is natively disabled, so it can't be focused, unless it's `focusableWhenDisabled`: then arrows and clicks focus it without selecting it, and your own `(click)` listeners on it still run. A disabled selected Trigger stays `aria-selected="true"` and shows its Panel.
- There's no typeahead, `aria-activedescendant` or enter/exit animation on Panels, and Tabs isn't a form control. A Tabs inside a Panel is independent of the outer one.

## Server rendering and hydration

Tabs' selection, roles, associations, hidden Panels, `data-orientation` on the root, Triggers and Panels, and single `tabindex="0"` are in the server HTML, also when Triggers and Panels repeat in `@for`, and hydration doesn't change them. The Indicator is hidden in server HTML until the browser measures it ([Indicator](#indicator)).

What holds for every primitive is in [Server rendering and hydration](../README.md#server-rendering-and-hydration).
