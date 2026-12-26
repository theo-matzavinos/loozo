# Popover

Popover is a non-modal floating surface anchored to an element: Content stays where you author it and is shown in the browser's top layer, positioned next to its Anchor.

[src/popover/task-chooser.ts](../snippets/src/popover/task-chooser.ts "playground")

| Part               | Configuration                                                                                                                                             |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ogPopover`        | `open` model (default `false`), `disabled` (default `false`), `dismissible` (default `true`)                                                              |
| `ogPopoverTrigger` | `id` (default generated), `disabled`, [`focusableWhenDisabled`](../button/README.md#focusable-when-disabled) (both default `false`); must be a `<button>` |
| `ogPopoverAnchor`  | `id` (default generated); may share the Trigger's element, which then uses the Trigger's ID                                                               |
| `ogPopoverContent` | `id` (default generated), `side` (`"block-end"`), `align` (`"start"`), `gap` (`0`, in CSS pixels)                                                         |

The Trigger renders no `aria-haspopup`: add the token that matches Content's role yourself (see [Dismissal and focus](#dismissal-and-focus)).

The flags are boolean attributes: a bare `disabled` is true and `dismissible="false"` is false.

Trigger, Anchor and Content are all required for the Popover to show. When one is missing, or a parent Popover closes, the Content is hidden but `open` keeps its value, so mounting the part again shows it. One of each part is supported per Popover: a second one mounted at the same time throws, and so does a part with no Popover on its element or around it. Content can be rendered by its own component, such as a menu: the Trigger names Content's ID once Angular has set Content's inputs, so the server HTML already has a bound ID.

## Replacing Options

Root, Trigger, Anchor and Content each have their own Options. A Content replacement must supply all four properties:

[src/popover/callout.ts](../snippets/src/popover/callout.ts)

## Native top layer

Content gets `popover="manual"` and is shown with `showPopover()`, so it paints above the page and escapes ancestors that clip or create stacking contexts, while staying in its authored place in the DOM with its Angular bindings intact. Nothing is portaled or moved, so Content can sit inside a scrolling, transformed or clipped container next to its Anchor.

Origami owns the `popover` attribute and the native show/hide calls; don't drive them yourself. It also sets `position: fixed`, `top`/`left` coordinates, resets `right`, `bottom` and `margin`, and suppresses paint and pointer events briefly while it measures; your own `opacity` and `pointer-events`, `!important` included, apply again afterwards. Everything else about the Content's box is yours:

- Give Content stable, measurable dimensions. Origami slides Content into the viewport along its alignment axis but doesn't size it, so content larger than the viewport still overflows; it gives you [the measurements to cap it](#sizing-to-the-anchor).
- Scope any custom `display` to `:popover-open`, so the browser's closed Popover stays hidden.
- Use `gap` for distance from the Anchor, not margins.
- `transform` is free for your animations; positioning doesn't use it. `z-index` doesn't reorder top-layer elements.

## Positioning

`side` and `align` are logical, resolved from the **Anchor's** writing mode and direction, not the Content's. The default places Content below the Anchor with their start edges aligned in horizontal writing. `align` is along the side's cross axis, and `"center"` centers it.

| Anchor writing mode | `block-start` / `block-end` | `inline-start` / `inline-end`, LTR | `inline-start` / `inline-end`, RTL |
| ------------------- | --------------------------- | ---------------------------------- | ---------------------------------- |
| `horizontal-tb`     | top / bottom                | left / right                       | right / left                       |
| `vertical-rl`       | right / left                | top / bottom                       | bottom / top                       |
| `vertical-lr`       | left / right                | top / bottom                       | bottom / top                       |

When the requested placement overflows, Floating UI tries the opposite side, then the opposite alignment, then both (`"center"` has no opposite alignment). If none fits, it prefers a candidate that fits along the main axis with the least cross-axis overflow, and otherwise the one with the least overflow. That isn't a guarantee that Content fits on every edge, or that it moves back to the requested placement.

After that choice, Content that still crosses the viewport along its alignment axis (horizontally when it's above or below the Anchor, vertically beside it) slides inward until it fits, keeping its side and gap. An alignment flip that fits wins, so nothing slides then. The slide stops where Content's edge meets the Anchor's far edge, so Content stays attached to its Anchor: when the Anchor has scrolled fully out of view, Content stays partly clipped beside it instead of floating at the viewport's edge. Content larger than the viewport along that axis can't fit and starts at the viewport's left or top edge, in RTL too. There's no gutter: shifted Content can touch the viewport's edge, so add one in your own styles if you want it.

`gap` must be finite and nonnegative; reading any other effective value throws a `RangeError` rather than clamping it. That's a configuration error, separate from the positioning failure below. All three settings are reactive.

While Content is shown, including during its exit animation while the Anchor is still available, its position follows document and nested scrolling, viewport resizes, Anchor and Content resizes and observed Anchor movement. Tracking stops once Content is fully closed, suppressed or destroyed. It doesn't follow an ancestor that resizes without any of those, or an Anchor moved by a transform animation. A nested Popover is positioned only after its parent has been positioned and revealed.

## Sizing to the Anchor

Each time Content is positioned, Origami sets two custom properties inline on it, in CSS pixels:

- `--og-anchor-width`: the Anchor's border-box width.
- `--og-available-height`: the height Content can take without overflowing the viewport where it was placed, after any flip. Placed above or below, that's from the gap to the viewport's edge; placed beside, the viewport's full height, because Content slides vertically to fit. Never negative.

They size nothing on their own. Use them to match the Anchor's width or to cap the height and scroll:

```css
.options:popover-open {
  min-inline-size: var(--og-anchor-width);
  max-block-size: min(20rem, var(--og-available-height));
  overflow-y: auto;
}
```

Origami measures Content again after they resize it, so the placement uses the final size. They're absent until Content is first positioned, only the browser sets them, and they keep their last values while Content is closed. Both are physical, so in a vertical writing mode they're still a width and a height. Cap with `max-height`: `max-block-size` is a width in a vertical writing mode.

## Resolved side

Content's `data-side` is the side it actually opened on, after any flip: `block-start`, `block-end`, `inline-start` or `inline-end`, in the Anchor's writing mode and direction like `side`. Origami writes it together with the coordinates every time it positions Content, so a styled layer can run directional motion:

```css
.popup[data-side="block-start"][data-entering] {
  animation-name: rise-from-below;
}
.popup[data-side="block-end"][data-entering] {
  animation-name: drop-from-above;
}
```

It's absent in server HTML and until Content is first positioned. It's set when Content first becomes visible, not yet when the browser shows it transparently to measure, so code running synchronously in `showPopover()`, such as a `beforetoggle` listener, sees no side yet or the previous one; a `toggle` event can arrive before or after it's set. It updates on every reposition, such as a flip on scroll or resize, and keeps its last value while Content is closed. Reopened during its exit animation, Content keeps its last position and side until it's positioned again, so an entrance keyed on `data-side` can start from the old side. A flip during an entrance or exit replaces an animation keyed on `data-side`, which [Presence](../presence/README.md) treats as finished, so it ends early. Origami owns the attribute; don't bind your own `data-side` on Content.

## Sharing an element

Don't put a [Menu](../menu/README.md), [Hover card](../hover-card/README.md) or [Autocomplete](../autocomplete/README.md) root on the element of another Popover's Trigger, Anchor or Content: those parts join the nearest Popover, so the root would take them from their own. Wrapping the element in the root does the same. Put the root beside the element, or inside it when it isn't a button. A Hover card's own Trigger can share an element with another Popover's root, because it names its card.

## Dismissal and focus

- **Escape** asks the topmost open Popover or [Tooltip](../tooltip/README.md) to close: the one the browser most recently showed. Reopening a Popover during its exit animation, or repositioning it, doesn't change that order. Events already handled (`defaultPrevented`) or sent during IME composition are ignored. If the Popover's branch refuses to close (see below), Escape is still consumed; it doesn't fall through to a parent or another Popover. On close, focus returns to its Trigger once, if that Trigger is still connected, enabled and not inert.
- **Outside pointer:** a trusted primary-button press whose `pointerdown` and matching `pointerup` are both outside the Popover closes it. A drag that starts inside doesn't, and neither does a mismatched pointer or button, or a `pointercancel` or lost pointer capture before the `pointerup`. The gesture completes at `pointerup`: cancellation or capture loss after it doesn't undo it. The Popover closes after that `pointerup` has been dispatched, so your listeners can still cancel it with `preventDefault()` on either event, and only if the Popover's branch hasn't been replaced meanwhile. Focus stays where the user put it.
- A nested Popover counts as inside its parent. A user dismissal closes the affected branch, descendants before ancestors, only if every open member allows it: one with `dismissible` set to false vetoes the whole request, and nothing closes or emits `openChange`. A root's own Trigger can close it despite its own `dismissible`, but not past a protected descendant.
- Setting `open` to false yourself always closes, regardless of `dismissible`. Open descendants are hidden but keep their own `open`. Focus returns to the Trigger only if it was inside the closing Popover or its open descendants, and then only once, to the closing Popover's own Trigger, under the same conditions as Escape. It returns after Angular has rendered that change, so the Trigger's text is already current when focus lands on it, even inside an `@if` or a child component; focus that fell to the page while the closing Content turned inert still returns, while focus your code moved outside the Popover meanwhile, even to the page's `body`, stays there, and so does a Popover reopened meanwhile.
- `disabled`, on the root or the Trigger, blocks the Trigger, not Escape or outside dismissal. A focusable disabled Trigger stays in the Tab order, and your own `(click)` listeners on it still run; focus is never restored to a disabled Trigger.
- In a [Toolbar](../toolbar/README.md#toolbar-toggle-and-toolbar-popover-trigger), use `ogToolbarPopoverTrigger` instead of adding `ogToolbarItem` to the Trigger.
- Unrelated Popovers stay open independently; opening one doesn't close another.

The Popover is non-modal: there's no focus trap, no scroll lock, no automatic focus and no close when focus leaves. Native `autofocus` on an element inside Content still works when it opens. Tab order follows the DOM, so author Content right after its Trigger if keyboard users should reach it next. While Content runs its exit animation, it's `inert` and the Trigger's `aria-expanded` is already false. You supply Content's role and accessible name; Popover isn't a menu, listbox or dialog. So the Trigger renders no `aria-haspopup`, since it can't know Content's role: when Content has a popup role (`dialog`, `menu`, `listbox`, `tree` or `grid`), add the matching token as a static attribute, on the Trigger's element or on your composing directive's `host`, such as `aria-haspopup="dialog"`. No Popover part binds it, so your value is kept. Leave it off when Content's role is `group` or it has none: `aria-expanded` and `aria-controls` already tell assistive technology that the Trigger opens something.

## State and attributes

`OrigamiPopoverState` has `open()`, `disabled()` and `dismissible()`, the effective values from the root Options; the Trigger's own `disabled` isn't included. `dismissible()` is the permission described above, so false doesn't stop the root's own Trigger from closing it. `open()` reports what was requested, not whether Content is visible. `OrigamiPopoverContentState.open()` is Presence's `open()`: true while Content's children should stay rendered, including the exit.

| Element | Attributes                                                                                                                                                                                                               |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Trigger | `type="button"`, `id`, `aria-controls` (only while Content is mounted), `aria-expanded`; when it or the root is disabled, `aria-disabled="true"`, `data-disabled` and, unless `focusableWhenDisabled`, native `disabled` |
| Content | `id`, `popover="manual"`, `inert` whenever it isn't shown (closed, exiting or suppressed), [`data-side`](#resolved-side), and Presence's `data-entering`, `data-present` and `data-leaving`                              |

`aria-expanded` is true from the moment the browser shows Content, including the short measuring step, and false as soon as a close is accepted. For Popover, `opening` can start before `data-entering` appears: the entering attribute waits until Content has been positioned, so your entrance animation starts in the right place.

## Canceling the show

Origami opens Content with the browser's own `showPopover()`, so a `beforetoggle` listener can cancel it with `preventDefault()`. Content then stays hidden and the Trigger's `aria-expanded` stays false, but `open` keeps its value: Origami never writes `open` from a native event. Content's children stay rendered, without `data-entering`; an initially open Popover from the server keeps its `data-present`. The same attempt isn't retried. While the Popover is still requested open and has all its parts, a new attempt follows when it is closed and reopened, a part is replaced, a value in the Content Options changes or the parent Popover is shown again.

Closing before Content has been revealed skips the exit animation, since nothing was visible. Reopening during the exit animation keeps Content in the top layer, in its place among the other open layers, and doesn't run `autofocus` again.

## Positioning failure

If positioning fails, for example because the Anchor uses an unsupported writing mode, Origami hides the Content immediately, without an exit animation, and reports the error once through Angular's `ErrorHandler`. That applies whether it fails while opening, on a later update, or during a visible exit. Nothing is revealed, no failed coordinates are applied, and the Trigger's `aria-expanded` is false. `open` keeps its value and Presence keeps its phase. The same attempt isn't retried; a new one follows as [after a canceled show](#canceling-the-show). A failure from a calculation that a newer one has already replaced is still reported once, but doesn't hide the newer presentation. Positioning needs `ResizeObserver` and `IntersectionObserver`.

## Server rendering and hydration

Popover Content is in the server HTML with `popover="manual"`, but the browser shows a closed Popover until the Content has hydrated and opened. An initially-open Popover's children are in the server HTML; it appears as a floating surface only once it hydrates.

What holds for every primitive is in [Server rendering and hydration](../README.md#server-rendering-and-hydration).

## Limitations

Popover needs the browser's native Popover API and has no fallback without it; it uses no CSS anchor positioning. It supports the `horizontal-tb`, `vertical-rl` and `vertical-lr` writing modes; others fail positioning. Shifting can't fit content larger than the viewport. Popover doesn't track transform-animated anchors or unobserved ancestor resizes, and doesn't create a source association for Tab order.
