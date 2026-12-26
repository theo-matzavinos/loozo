# Hover card

A hover card previews a link: resting the pointer on the link, or pausing keyboard focus on it, shows a card next to it after a delay. The card can hold text, links and buttons; the pointer can travel from the link into the card, and Tab from the link moves into it. It closes a moment after the pointer and focus have both left the link and the card. The card is a [Popover](../popover/README.md) underneath: it stays where you author it and is shown in the browser's top layer.

[src/hover-card/profile-preview.ts](../snippets/src/hover-card/profile-preview.ts "playground")

| Part                 | Configuration                                                                                                             |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `ogHoverCard`        | `open` model (default `false`), `disabled` (default `false`), `openDelay` (default `600`, in ms), `closeDelay` (`300` ms) |
| `ogHoverCardTrigger` | none; the link, usually an `<a href>`                                                                                     |
| `ogHoverCardContent` | `id` (default generated), `side` (`"block-end"`), `align` (`"center"`), `gap` (`0`, in CSS px)                            |

Put the root around both parts and author Content right after the Trigger, so Tab reaches it next. One Trigger and one Content are supported per card. Content can be rendered by its own component.

## Semantics are yours

The Trigger binds nothing: the link keeps its own `id`, name, role and what activating it does. Give Content a role and a name that point back to the link:

```html
<span ogHoverCard>
  <a ogHoverCardTrigger href="/people/ada" id="ada-link">@ada</a>
  <span ogHoverCardContent role="dialog" aria-labelledby="ada-link" [gap]="8">…</span>
</span>
```

`role="group"` with an `aria-label` works too. Screen reader users aren't told that a preview exists, and touch users never see it, so **keep the card's information and actions available at the link's destination or elsewhere on the page**. Treat the card as a shortcut, not the only way to follow someone or read their details.

- Inside a paragraph, use phrasing content such as `<span>` for Content and its children, and style it `display: block` (or grid) under `:popover-open`. A `<div>` inside a `<p>` is reparsed by the browser from server HTML and breaks hydration. Or put the root around the paragraph.
- Don't put `autofocus` inside Content: the browser would run it when the card opens on hover.
- Scope a custom `display` to `:popover-open`, and use `gap` rather than margins.

## Opening and closing

- **Hover** with a mouse or pen, or **keyboard focus** on the link, opens the card after `openDelay`, if the pointer or focus is still there then. A Tab straight past the link opens nothing. Focus stays on the link when the card opens.
- **Clicking or pressing Enter on the link** cancels a pending open and leaves an open card open; the link does what it always does.
- **Touch** never opens a card, and neither does a `disabled` root or a Trigger that matches `:disabled`. Writing `open` still opens it.
- **What keeps it open.** A card that opened by hover or focus stays open while the pointer is over the link or the card (including a menu or popover opened from inside the card), while the pointer crosses between them on a direct path, while a press that started inside the card is held (so selecting text and dragging out doesn't close it), and while the link or something inside the card has keyboard focus. When the last of these ends, it closes `closeDelay` later; coming back within that time keeps it open. The hover hold follows one hovering pointer at a time, as Tooltip's does: if a second pointer, such as a pen, hovers the link or the card and leaves, the hover hold ends even while the mouse is still there. When a press that started in the card ends outside it, the card checks where the pointer was released, so a text selection dragged out and released elsewhere closes the card `closeDelay` later even in browsers that report the pointer leaving only on its next move; moving straight back over the card keeps it open, as a hover would.
- **Escape** closes it. If focus was inside the card, focus goes back to the link and the card doesn't reopen; otherwise focus stays where it is. **A click outside** closes it too, as for Popover.
- A card opened by writing `open` stays open until you close it, Escape or a click outside closes it; leaving and blur don't.
- A card you remove a part of, or whose enclosing Popover closes, closes too if it opened by hover or focus. One you opened by writing `open` comes back when the part or the Popover does.

Cards are independent: opening one doesn't close another, and they don't join Tooltip's delay group. With two open, Escape closes the newest first.

## Keyboard

Tab from the link enters the open card in authored order and Tab out of it moves on in the page; the card closes `closeDelay` later unless something else still keeps it open, such as the pointer over the link or the card. Shift+Tab back to the link keeps it open. While the card is opening, a Tab can go either way: before the browser shows it the card isn't a Tab stop yet, so Tab passes it by; once shown but before it's positioned and revealed, Tab can land inside it while it's still transparent.

When the link is also a Menu item (`ogMenuLink`), there's no Tab path into its card: Menu uses Tab to close the menu. Hover and focus still open it.

## Inside other primitives

A card inside Popover or Menu Content shows only while that Popover or Menu does, and Escape closes the card first. A Popover, Menu, Tooltip or another card inside the card's Content nests under the card, so Escape closes it first and closing the card hides it. Inside a Dialog the card works as it does elsewhere.

- A Popover part inside the card's root belongs to the card. To anchor an outer Popover, put its Anchor on an element around the card's root, not on the link.
- Don't put a Popover, Menu or another card root between the card's root and its Content.
- Don't apply `ogHoverCard` to the same element as another Popover's Trigger, Anchor or Content, or a part composing one, such as `ogMenuContent`: the card would take that part from its own Popover. Put the card beside that element, or inside it when it isn't a button, but not around it.

## Replacing Options

`OrigamiHoverCardOptions` and `OrigamiHoverCardContentOptions` can be replaced with `provideExisting` or `provideFactory`, as for every Origami primitive; a replacement supplies every field. A component can be the root through `hostDirectives`.

Delays must be finite and between 0 and 2,147,483,647 ms; an invalid value throws `RangeError` when an open or close is scheduled, and from a timer it's reported through Angular's `ErrorHandler`. 0 acts at once.

## Positioning

Placement is Popover Content's, measured against the link: logical `side` and `align`, flipping and shifting to stay in view, `data-side`, `--og-anchor-width` and `--og-available-height`. See [Popover](../popover/README.md#positioning).

## State and attributes

- `state.open()` on the root (`#card="ogHoverCard"`) is the requested state, `state.disabled()` the effective disabled. `state.open()` on Content is its Presence retention, true through an exit animation.
- Content carries Popover Content's attributes: its `id`, `popover="manual"`, `inert` while not shown, `data-side` and Presence's `data-present`, `data-entering` and `data-leaving`.

## Server rendering and hydration

The server renders Content closed with its children, `popover="manual"`, its `id` and `inert`; the link is rendered as you wrote it. A card that starts open renders `data-present` and shows after its own hydration without replaying its entrance. A hover before hydration isn't replayed, so a pointer already resting on the link does nothing until it leaves and comes back. Keyboard focus on the link before hydration opens the card after hydration only if the link is still focused and matches `:focus-visible` when its focus is replayed. A `mousedown` on the link, replayed or live, sets a latch until it clears: the link's next focus, whatever caused it, is ignored and clears it, and a blur or click of the link, or a reset the `mousedown` schedules for a later task, clears it too; until then any focus of the link is ignored. A link hydrated before its Content (separate `@defer` blocks) can request the card, which shows once Content hydrates.

## Not included

No native `interestfor` or `popover="hint"`, no touch long press, no separate disclosure button or keyboard shortcut, no Tab bridge for Content authored away from the link, no delay group, no Trigger ARIA and no default Content role, no card shared by several links, and no close on scroll.
