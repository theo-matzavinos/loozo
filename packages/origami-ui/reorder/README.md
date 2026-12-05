# Reorder list

Reorder list lets the user put a list's items in a new order: by dragging an item's Grip with a mouse, pen or finger, by picking the item up with the keyboard or a screen reader on the Grip, or with Move buttons, which work with a single click. The list binds one array of item values in order and writes a new array once per completed move. It moves items within one list, on the vertical axis; it doesn't move items between lists, displace the other rows during a drag, or render a drag preview.

[src/reorder/tasks.ts](../snippets/src/reorder/tasks.ts "playground")

| Directive               | Configuration                                                                                                                                  |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `ogReorderList`         | `value: readonly T[]` model (default `[]`), `disabled` (default `false`), `messages: OrigamiReorderMessages` (default English); `touch` output |
| `ogReorderItem`         | `value: T` (required), `label: string \| null` (default `null`, the item's text) and `disabled` (default `false`)                              |
| `button[ogReorderGrip]` | none; one per item. Drag it, or press Space or Enter on it                                                                                     |
| `button[ogReorderMove]` | the direction, through the selector: `ogReorderMove="up"`, `"down"`, `"first"` or `"last"`                                                     |
| `ogReorderInstructions` | `id` (default a generated ID); shows the keyboard instructions every Grip names in `aria-describedby`. One per list                            |
| `ogReorderStatus`       | none; a `role="status"` live region announcing each pick-up, step, drop and cancel                                                             |

`T` is `string`, `number` or `boolean`.

```html
<div ogReorderList [(value)]="order" #list="ogReorderList">
  <ol>
    @for (id of list.state.value(); track id) {
    <li ogReorderItem [value]="id" [label]="titles[id]" class="row">
      <button ogReorderGrip [attr.aria-label]="'Reorder ' + titles[id]" class="grip">⠿</button>
      {{ titles[id] }}
      <button ogReorderMove="up" [attr.aria-label]="'Move ' + titles[id] + ' up'">↑</button>
      <button ogReorderMove="down" [attr.aria-label]="'Move ' + titles[id] + ' down'">↓</button>
    </li>
    }
  </ol>
  <p ogReorderInstructions class="sr-only"></p>
  <div ogReorderStatus class="sr-only"></div>
</div>
```

## Value

The value is the item values in their order, such as `["triage", "review", "release"]`. Each `ogReorderItem` names its value; values match with `Object.is`, so `0` and `-0` differ, and should be distinct within a list. Angular's `@for` treats `0` and `-0` as one track key, though, so a list that holds both tracks a key that tells them apart, such as `track key(id)` with a `Symbol` made once for `-0`, which no ID can equal: `key = (id: string | number) => (Object.is(id, -0) ? negativeZero : id)`, where `const negativeZero = Symbol("-0")`.

- Render the items from `state.value()`, in its order, keyed by value (`track id`). Filtering is fine, by leaving filtered rows out of the template (`@if`); re-sorting isn't. A row hidden with `hidden` or `display: none` stays an item: it still counts in the order, the Move buttons' slots and the drag's geometry, so give every row that takes part a layout box. The list reads the order from the value, not from the DOM, so a row rendered out of order moves by the value's order. An element Angular rebinds to another value isn't the item that moved, so neither its announcement nor its focus follows it.
- Positions count the items that take part: the values that have a rendered `ogReorderItem`. A value without an item is skipped, and an item whose value the list doesn't hold takes no part.
- A move writes one new array, with one `set`: the moved value goes right after the value of the item that ends up before it, or right before the first one when it moves to the top. Values without an item keep their order relative to the others, though their indices can shift by one where the moved value crosses them: in `[a, hidden, b, c]`, moving `a` down one visible position gives `[hidden, b, a, c]`. Nothing is written during a drag or while an item is picked up.
- Your own writes are authoritative. One that changes the order while an item is picked up or dragged cancels that move.
- `valueChange` fires once per completed move. To reject or adjust a move, answer it with a new array: the rows render what you keep, and Status announces where the moved row settled: the drop at the position it renders at, or a cancel ("Reorder of Billing canceled.") when you put it back where it started. Positions count the rows that take part, so an answer that also adds or removes rows can make a moved row read as back at its start, or the reverse. Re-emitting the same array reference you bound before doesn't reach the list, because Angular skips an unchanged input, so the list keeps the moved order while your value doesn't; copy it (`[...previous]`).

### Filtered view

Render only the matching values. The hidden ones keep their order relative to the others, and positions count the visible rows only.

```html
<div ogReorderList [(value)]="order" #list="ogReorderList">
  @for (id of list.state.value(); track id) { @if (matches(id)) {
  <div ogReorderItem [value]="id">…</div>
  } } …
</div>
```

## Forms

The list is an Angular Signal Forms value control: bind it with `[formField]` on the root.

```html
<div ogReorderList [formField]="form.priorities" #list="ogReorderList">…</div>
```

`[formField]` binds `value` and writes `disabled`; the list emits `touch` when focus leaves it, not while a move's own re-render briefly drops focus. While the field is readonly or disabled, the Grips are disabled and the Move buttons read as disabled; a field disabled by a handler in the same turn as a Move's click already stops that click's move. `focusBoundControl()` focuses the first Grip that can move.

A reset or other value change that doesn't come from the list can move or re-render the row whose Grip has focus. The list didn't act, so it doesn't restore focus: focus falls to `body`, and in Chromium that focus loss marks the field touched.

## Grip and keyboard

The Grip is a native button that starts both a drag and a keyboard move. Give it an accessible name that says which item it moves, such as `aria-label="Reorder Billing"`.

| Key                      | Does                                                                         |
| ------------------------ | ---------------------------------------------------------------------------- |
| Space or Enter           | picks the item up; again, drops it at its new position                       |
| ArrowUp / ArrowDown      | moves it one position, stopping at the ends                                  |
| Home / End               | moves it to the first or last position                                       |
| Escape                   | puts it back; a surrounding Dialog stays open, and a second Escape closes it |
| Tab, Shift+Tab or a blur | puts it back, and focus moves on                                             |

The Grip picks up on any button activation that reports no pointer (`detail` 0), which is what Enter and Space send and what a screen reader's activation of a button usually sends; no screen-reader run has qualified it. While picked up, though, a reader in browse mode, such as NVDA's or JAWS', keeps the arrow keys for reading, so they reach the Grip only in focus mode. The instructions say what to press; give rows Move buttons too, the route that needs neither the arrows nor a drag.

`state.active()` reads the picked-up or dragged item's value, or null. While an item is picked up, each step scrolls the item beside its new position into view; the Grip keeps focus, so it can be offscreen until a drop or Escape brings it back into view. The Grip is disabled while its item can't move: the item or the list is disabled, the list's form field is readonly, or the item's value isn't in the list's value.

## Move buttons

`ogReorderMove` moves its item one position up or down, or to the first or last position, with one click, Enter or Space: the route for users who can't drag (WCAG 2.5.7) or don't want to pick up and drop. Focus stays on the button, also after Angular moves the row, and scrolls into view with it; Status announces the drop unless newer feedback started since, such as a `valueChange` handler that picks up another item, even if that feedback ends up publishing nothing. At the top, "up" and "first" read as disabled (`aria-disabled="true"`, `data-disabled`) but stay focusable, so a button that just moved its item to the top keeps focus.

## Pointer

A primary press on the Grip captures the pointer and becomes a drag once it travels 4 px; a shorter press is an ordinary click that does nothing. During the drag the item follows the pointer, and its new position is the number of other items whose midpoint is above the pointer. Releasing inside the visible part of the list drops it there; releasing anywhere else, including below a pane that clips the list (a pane clips only what it contains: a fixed or absolutely positioned list it doesn't contain escapes it), `pointercancel` or Escape puts it back. A Grip or row taken out of the page mid-drag without Angular destroying it ends the drag as a change, by the next animation frame, pointer event or the release.

Within 40 px of the visible top or bottom edge of the list's scroller (the list itself if it scrolls, else its nearest scrolling ancestor that contains it, `<body>` included when it scrolls itself, as under an `html` whose `overflow` isn't `visible` on both axes or with containment, else the page; none for a fixed list no ancestor contains, which the page's scrolling wouldn't move), a still pointer scrolls it, faster nearer the edge. It stops when the list's first or last item is in view, at the scroller's own limit, when clipping ancestors leave none of the scroller visible, or when the scroller stops letting the user scroll, as a page a modal Dialog locks does. The visible edge counts ancestors that clip the scroller, such as a pane or a `<body>` with `overflow: hidden`, but only that one scroller scrolls: an outer scroller doesn't take over, and rows an outer clip hides beyond the scroller's limit stay hidden. Only the pointer's height counts, so a pointer beside the list in the edge band still scrolls; releasing it there, outside the list, cancels.

Give the Grip `touch-action: none`, so a touch drag isn't a page scroll. Acceptance drives the mouse in three engines and touch in Chromium; pen input and physical devices aren't qualified.

## Styling

The list moves nothing itself. While dragged, an item carries `data-dragging` and `--og-reorder-offset`, its distance from where it sits in pixels; translate the item by exactly that, with no transition and no scaled ancestor, because the drag measures the item's layout as its box less the offset:

```css
.grip {
  touch-action: none;
}

.row {
  position: relative;
  background: Canvas;
}

.row[data-dragging] {
  z-index: 1;
  translate: 0 var(--og-reorder-offset);
}

.row[data-drop]::after {
  content: "";
  position: absolute;
  z-index: 2;
  inset-inline: 0;
  border-block-start: 3px solid currentColor;
  pointer-events: none;
}

.row[data-drop="before"]::after {
  inset-block-start: -1.5px;
}

.row[data-drop="after"]::after {
  inset-block-end: -1.5px;
}

@media (forced-colors: active) {
  .row[data-drop]::after {
    border-color: Highlight;
  }
}
```

Give the row an opaque background, so the dragged row covers the rows it passes. The other rows stay put; the row the item would land beside carries `data-drop="before"` or `"after"` to draw the insertion line. The line is a border on a positioned pseudo-element, which leaves the rows' geometry as it is, stacks above the dragged row where the two overlap (2 over its 1), and survives forced colors, which drop `box-shadow`; there it takes `Highlight`. While dragged, the item also sets its own `overflow-anchor: none`, so the browser's scroll anchoring doesn't scroll the page to follow the translation. An item picked up with the keyboard carries `data-grabbed` (a pointer drag marks `data-dragging` instead), a disabled item or list `data-disabled`, and the list `data-dragging` during a drag.

## Instructions and Status

`ogReorderInstructions` shows how to move an item with the keyboard, and every Grip names it in `aria-describedby`, keeping an authored description too. `ogReorderStatus` announces each pick-up, step, drop and cancel. Hide both visually, not with `hidden` or `display: none`, so they're still read:

```css
.sr-only {
  position: absolute;
  inline-size: 1px;
  block-size: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
```

Status's text is the latest message; the same text twice in a row leaves it unchanged, so a screen reader may not repeat it. It says "Picked up Billing, position 2 of 4.", "Billing, position 3 of 4.", "Moved Billing to position 3 of 4." and "Billing returned to position 2 of 4." An item's name in them is its `label`, or its trimmed text when `label` is null. That text is every descendant's text, button text included, but not an input's current value or an `aria-label`, so pass `label` whenever a row holds more than its name.

To translate, bind `messages` to a whole `OrigamiReorderMessages`: the `instructions` text and `grabbed`, `moved`, `dropped` and `canceled` functions of `{ label, position, total, from }`, plus a `reason` for `canceled`, `"user"` when the user put it back and `"changed"` when the list changed underneath or your `valueChange` handler put the item back. Nothing merges with the English defaults.

```ts
readonly messages: OrigamiReorderMessages = {
  instructions: "Pulsa Espacio o Intro para coger. Flechas para mover, Espacio o Intro para soltar, Escape para cancelar.",
  grabbed: ({ label, position, total }) => `${label} cogido, posición ${position} de ${total}.`,
  moved: ({ label, position, total }) => `${label}, posición ${position} de ${total}.`,
  dropped: ({ label, position, total }) => `${label} movido a la posición ${position} de ${total}.`,
  canceled: ({ label, from, total, reason }) =>
    reason === "changed" ? `Se canceló mover ${label}.` : `${label} vuelve a la posición ${from} de ${total}.`,
};
```

## Table rows

The list and items write no `role` or ARIA, so table rows work. Put the list on an element around the table, so Instructions and Status sit beside it rather than inside `<tbody>`, the Grip in a cell and the Move buttons in another:

```html
<div ogReorderList [(value)]="order" #list="ogReorderList">
  <table>
    <tbody>
      @for (id of list.state.value(); track id) {
      <tr ogReorderItem [value]="id" [label]="names[id]" class="row">
        <td>
          <button ogReorderGrip [attr.aria-label]="'Reorder ' + names[id]" class="grip">⠿</button>
        </td>
        <td>{{ names[id] }}</td>
        <td>
          <button ogReorderMove="up" [attr.aria-label]="'Move ' + names[id] + ' up'">↑</button>
          <button ogReorderMove="down" [attr.aria-label]="'Move ' + names[id] + ' down'">↓</button>
        </td>
      </tr>
      }
    </tbody>
  </table>
  <p ogReorderInstructions class="sr-only"></p>
  <div ogReorderStatus class="sr-only"></div>
</div>
```

## In a Dialog

A list inside an `ogDialog` needs nothing extra. Escape while an item is picked up only puts it back, and the next Escape closes the Dialog. A list that scrolls inside the Dialog auto-scrolls that scroller during a drag; the page behind stays put.

## Replacing Options

Composers can replace `OrigamiReorderListOptions` (`value`, `disabled`, `messages`), `OrigamiReorderItemOptions` (`value`, `label`, `disabled`) and `OrigamiReorderMoveOptions` (`direction`) with `provideExisting` or `provideFactory`. Replacement Options receive the list's `set` on each move, and the list fabricates no `valueChange` for them. A directive that applies `ogReorderItem` through `hostDirectives` must expose its required `value`, and one that applies `ogReorderMove` its `ogReorderMove` direction, because Angular rejects an unexposed required input; its replacement Options still supply the effective values.

## State and attributes

`OrigamiReorderListState`, on the list's element and `list.state`: `value` (the effective value), `disabled`, `active` (the picked-up or dragged item's value, or null; null while a press hasn't travelled 4 px) and `status` (the latest announcement).

| Element | Attributes                                                                                                                                         |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| List    | `data-disabled`, `data-dragging` during a drag                                                                                                     |
| Item    | `data-disabled`, `data-grabbed`, `data-dragging`, `data-drop="before" \| "after"`, `--og-reorder-offset` and `overflow-anchor: none` while dragged |
| Grip    | `type="button"`, native `disabled`, `aria-describedby` naming the Instructions                                                                     |
| Move    | `type="button"`, `aria-disabled` and `data-disabled` with nowhere to go                                                                            |

## Server rendering and hydration

The server renders the Instructions' text and ID, every Grip's description and disabled state, the Move buttons' disabled ends and an empty Status, and hydration keeps them. Angular replays a key, click or press made before the list hydrates; the list ignores those replayed events, unlike most Origami buttons, which act once on a replayed press (SPEC section 17). A press held through hydration never becomes a drag, while input after hydration, even later in the same gesture, is live: press again once the page is interactive.

With incremental hydration, a row in a `@defer` block that hasn't hydrated yet isn't registered: positions count only the hydrated rows, and a move writes past the dormant row's value, which keeps its order relative to the others. It isn't offered as a destination until it hydrates, and a row hydrating during a move cancels that move.

## Limits

- One list per value, moved on the vertical axis only, top to bottom: no moves between lists, horizontal or right-to-left lists, `canDrop` rule, multi-item drags, file drops or virtualization. A sortable Tree isn't included.
- Only the list's own scroller auto-scrolls; an outer scroller doesn't take over at its end.
- A list nested inside an item is supported. In Chromium, a keyboard move in the inner list briefly drops focus with no target, and the outer list sees that `focusout` too, so an outer list bound with `[formField]` is marked touched.
- Unsupported, and not guarded: the list or an item on an element with another Origami part that writes `data-dragging` (a Slider root, `ogColorArea`, `ogSplitter` or `ogSplitterHandle`) or `data-disabled` (such as a Tabs root, `ogCollapsible`, `ogFieldset` or `ogStepperStep`); `ogReorderList` on an item's element; Instructions or Status on an element whose content something else owns, Status with another part that writes `role`, and Instructions with another part that writes `id`. Grip and Move are button parts, so co-applying another button part with them is unsupported too. Put the list inside the other part's element, and Instructions and Status on their own elements.
