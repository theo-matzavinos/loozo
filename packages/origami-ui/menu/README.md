# Menu

Menu is a list of actions that opens from a button, such as a row's "⋯" actions or a toolbar's "More" (the [menu button](https://www.w3.org/WAI/ARIA/apg/patterns/menu-button/) pattern), or at the pointer when the user right-clicks, long-presses or presses the ContextMenu key in an area (a [context menu](#context-menu)); either way it's an action [menu](https://www.w3.org/WAI/ARIA/apg/patterns/menubar/). Focus moves into the menu: the arrows, typeahead and the mouse move it between the items, and activating one runs your `(select)` and closes the menu. Checkbox and radio items turn options on and off, such as a table's columns and density, and a submenu opens beside its item. The menu is a [Popover](../popover/README.md), so it's presented in the native top layer, positioned against the button (or the point in the area) and dismissed like one.

[src/menu/row-actions.ts](../snippets/src/menu/row-actions.ts "playground")

| Directive              | Configuration                                                                                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ogMenu`               | `open: boolean` model (default `false`), `disabled` (default `false`)                                                                                         |
| `ogMenuTrigger`        | `id` (default generated), `disabled`, [`focusableWhenDisabled`](../button/README.md#focusable-when-disabled) (both default `false`); must be a `<button>`     |
| `ogMenuContent`        | `id` (default generated), `side` (default `block-end`), `align` (default `start`), `gap` (CSS px, default `0`), as on [Popover Content](../popover/README.md) |
| `ogMenuItem`           | `disabled` (default `false`), `label: string \| null` (default `null`); `(select)` output; must be a `<button>`                                               |
| `ogMenuCheckboxItem`   | `checked: boolean` model (default `false`), `disabled` (default `false`), `label: string \| null` (default `null`); `(select)` output; must be a `<button>`   |
| `ogMenuRadioGroup`     | `value: string \| null` model (default `null`)                                                                                                                |
| `ogMenuRadioItem`      | `value: string` (required), `disabled` (default `false`), `label: string \| null` (default `null`); `(select)` output; must be a `<button>`                   |
| `ogMenuLink`           | `label: string \| null` (default `null`); `(select)` output; must be an `<a>`                                                                                 |
| `ogMenuGroup`          | none                                                                                                                                                          |
| `ogMenuGroupLabel`     | `id` (default generated)                                                                                                                                      |
| `ogMenuSeparator`      | none                                                                                                                                                          |
| `ogMenuSub`            | `open: boolean` model (default `false`), `disabled` (default `false`)                                                                                         |
| `ogMenuSubTrigger`     | `id` (default generated), `disabled` (default `false`), `label: string \| null` (default `null`); must be a `<button>`                                        |
| `ogContextMenuTrigger` | none: an area that opens its `ogMenu` at the pointer; [Context menu](#context-menu)                                                                           |

```html
<div ogMenu>
  <button ogMenuTrigger [attr.aria-label]="'Actions for ' + todo.title">⋯</button>
  <div ogMenuContent align="end" class="menu">
    <a ogMenuLink [routerLink]="['/todos', todo.id, 'edit']">Edit</a>
    <div ogMenuSeparator></div>
    <button ogMenuItem (select)="deleteOpen.set(true)">Delete…</button>
  </div>
</div>
<div ogAlertDialog [(open)]="deleteOpen">…</div>
```

```css
.menu:popover-open {
  display: flex;
  flex-direction: column;
}

/* The mouse moves real focus too, so :focus is the highlight. */
.menu [role="menuitem"]:focus {
  background: var(--hover);
  outline: none;
}

.menu [role="menuitem"][data-disabled] {
  opacity: 0.5;
}
```

Put the Trigger and Content inside `ogMenu`, and the items inside Content. Listen to `(select)`, not `(click)`: it runs when an item is activated by a click, Enter or Space, never for a disabled item.

- **Activation** focuses the Trigger, closes the menu, and only then emits `(select)`; in a [submenu](#submenus), that's the root menu's Trigger, and the whole tree closes. So a [Dialog](../dialog/README.md) that your `(select)` opens records the Trigger as the element to return focus to: Cancel and Escape come back to the Trigger. Whatever your listener focuses, such as a dialog's `autofocus` or a page your router opens, wins. If the Trigger can't take focus, because you've removed or detached it, the menu still closes and emits, and your listener runs with focus wherever it was.
- **`open`** is the requested state. Opening, activation and dismissal write it, and you can write it yourself; a menu opened that way moves no focus, until ArrowDown or ArrowUp on the Trigger. Writing it after an opening, even false and back to true before the menu renders, cancels that opening if it hasn't focused its item yet. So does focus moving elsewhere.
- **`disabled`**, on `ogMenu` or on `ogMenuTrigger`, natively disables the Trigger, so the menu can't open from it, and an open menu closes when either becomes disabled. Your own writes still apply.

## Removing the row a menu belongs to

When an item deletes its own row, the row's Trigger goes with it, and nothing is left to return focus to: focus falls to the body. Move it yourself once the row is gone, to the next row's Trigger, to the previous one's after the last row, or, once no row is left, to the list itself, which you give `tabindex="-1"` and a name, as the playground above does:

```html
<ul #list tabindex="-1" aria-label="Todos">
  …
</ul>
```

```ts
private readonly list = viewChild.required<ElementRef<HTMLElement>>("list");
private readonly triggers = viewChildren(OrigamiMenuTrigger, { read: ElementRef });

remove(todo: Todo): void {
  const index = this.todos().indexOf(todo);
  const next = this.triggers()[index + 1] ?? this.triggers()[index - 1];

  this.todos.update((todos) => todos.filter((current) => current !== todo));
  afterNextRender(() => (next ?? this.list()).nativeElement.focus(), { injector: this.#injector });
}
```

Focusing it before the row goes doesn't work when you confirm in a modal Dialog: the rest of the page is inert until the dialog closes.

## Keyboard

Keys with Alt, Ctrl or Meta, keys already `defaultPrevented` and keys during IME composition are ignored.

| Where            | Key                      | Action                                                                                                                          |
| ---------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| Trigger, closed  | Enter, Space, ArrowDown  | open and focus the first item                                                                                                   |
| Trigger, closed  | ArrowUp                  | open and focus the last item                                                                                                    |
| Trigger, opening | Enter, Space             | nothing: the menu keeps opening on the item it was opened for                                                                   |
| Trigger, opening | Escape                   | while the menu is still hidden, close it; an enclosing Dialog or Popover doesn't get the key                                    |
| Trigger, open    | ArrowDown / ArrowUp      | focus the first / last item                                                                                                     |
| Trigger, open    | Enter, Space             | close                                                                                                                           |
| item             | ArrowDown / ArrowUp      | the next / previous item; it wraps                                                                                              |
| item             | Home / End               | the first / last item                                                                                                           |
| item             | characters               | typeahead: the next item whose `label`, else its text, starts with what you typed; repeating one character cycles through them  |
| item             | Enter, Space             | activate: focus the Trigger, close, emit `(select)`; on a disabled item, nothing. Space types a space while a search is running |
| checkable item   | Space                    | toggle or select it; the menu stays open                                                                                        |
| checkable item   | Enter                    | toggle or select it and close: focus the Trigger, close, write, emit `(select)`                                                 |
| item             | Escape                   | close and focus the Trigger                                                                                                     |
| item             | Tab, Shift+Tab           | close; focus moves on from the Trigger's place in the page, after or before it                                                  |
| sub-trigger      | ArrowRight, Enter, Space | open its submenu and focus its first item (ArrowLeft instead of ArrowRight right to left)                                       |
| submenu item     | ArrowLeft, Escape        | close the submenu and focus its sub-trigger (ArrowRight instead of ArrowLeft right to left)                                     |
| submenu item     | Tab, Shift+Tab           | close every menu; focus moves on from the root's Trigger                                                                        |

The Trigger and a sub-trigger handle the keys that open their menu themselves, so your `(click)` on them doesn't run for those keys.

Disabled items are reached by the arrows and typeahead, as the APG asks, but don't activate. Characters typed within 500 ms of each other form one search, matched against the start of an item's `label`, else its text with whitespace collapsed, ignoring case. Separators and group labels aren't items: the keys skip them.

Every item has `tabindex="-1"`, so an open menu adds no Tab stop: Tab from an item leaves the menu from its Trigger, wherever Content sits in the DOM.

## Pointer

A click on the Trigger opens or closes the menu and focuses the Trigger, also in Safari, which doesn't focus a clicked button, unless something else already took focus; a menu it opens focuses its first item once it's shown. Moving the mouse over an item focuses it, a disabled one too; touch and pen don't. After a key, the mouse moves focus again only once it actually moves: an item scrolling under a still cursor doesn't take focus. Clicking an item activates it. A click outside closes the menu and leaves focus where you clicked.

## Links

`ogMenuLink` goes on your own `<a>`, which keeps its `href`, `routerLink`, `target` and `download`. Enter, Space and a plain click follow the link and close the menu, with `(select)`, in the same order as an item. A click with Ctrl, Cmd, Shift or Alt, or with the middle button, keeps the menu open and lets the browser open a tab or a window. The link never prevents a click's default, so `routerLink` always runs.

A link has no `disabled`: an anchor can't stop `routerLink` from navigating. Show an unavailable destination as a disabled `ogMenuItem` instead.

## Disabled items

A disabled `ogMenuItem` is a focusable disabled [Button](../button/README.md): `aria-disabled="true"` and `data-disabled`, never native `disabled`, so it stays in the arrow and typeahead order. It never emits `(select)` and doesn't close the menu. Your own `(click)` on it still runs, as on any focusable disabled button, which you can use to explain why it's unavailable.

## Groups and separators

```html
<div ogMenuContent>
  <div ogMenuGroup>
    <span ogMenuGroupLabel>Sort by</span>
    <button ogMenuItem (select)="sort('name')">Name</button>
    <button ogMenuItem (select)="sort('date')">Date</button>
  </div>
  <div ogMenuSeparator></div>
  <button ogMenuItem (select)="reset()">Reset</button>
</div>
```

A group is `role="group"`, named by its labels through `aria-labelledby`. A separator is `role="separator"`. Neither takes focus.

## Checkbox and radio items

```html
<div ogMenuContent class="menu">
  <div ogMenuGroup>
    <span ogMenuGroupLabel>Columns</span>
    <button ogMenuCheckboxItem #owner="ogMenuCheckboxItem" label="Owner" [(checked)]="showOwner">
      <span aria-hidden="true">{{ owner.state.checked() ? "✓" : "" }}</span> Owner
    </button>
    <button ogMenuCheckboxItem [(checked)]="showDue">Due date</button>
  </div>
  <div ogMenuSeparator></div>
  <div ogMenuRadioGroup [(value)]="density">
    <span ogMenuGroupLabel>Density</span>
    <button ogMenuRadioItem value="compact">Compact</button>
    <button ogMenuRadioItem value="comfortable">Comfortable</button>
  </div>
</div>
```

`ogMenuCheckboxItem` is `role="menuitemcheckbox"` with `aria-checked` from its `checked` model. `ogMenuRadioItem` is `role="menuitemradio"` inside an `ogMenuRadioGroup`, checked while the group's `value` is its `value`; the group is `role="group"`, named by its `ogMenuGroupLabel`s like `ogMenuGroup`. A checked item has `data-checked`, and its `state.checked()`, through a `#item="ogMenuCheckboxItem"` or `"ogMenuRadioItem"` reference, can draw your indicator. If the indicator is text at the start of the item, give the item a `label` for typeahead.

- **Space and a click** toggle a checkbox item or select a radio item, and the menu stays open with focus on the item, so you can change several in a row. Your `(checkedChange)`, `(valueChange)` and `(select)` run in that order, with focus on the item.
- **Enter** toggles or selects the item and closes the menu, in the same order as an action: focus moves to the Trigger, the menu closes, the state is written and `(select)` runs. Your change and `(select)` listeners run with focus on the Trigger and `open` false. The menu handles Enter on the key press itself, so the button gets no `click` event for it: listen to `(select)`, `(checkedChange)` or `(valueChange)`, not `(click)`.
- **Any click**, also your own script's `click()`, toggles or selects the item and keeps the menu open, like a pointer click. Only the Enter key closes.
- **Selecting the checked radio item** writes nothing, so a radio group never clears; `(select)` still runs and Enter still closes. To start with nothing checked, leave `value` null.
- **Disabled** checkable items stay focusable and reachable, like disabled items: they write and emit nothing and keep the menu open, while your own `(click)` on them still runs.
- The arrows, typeahead and the mouse only move focus: they never check anything. Holding Space toggles once, when you release it.

## Submenus

```html
<div ogMenuContent class="menu">
  <button ogMenuItem (select)="rename()">Rename</button>
  <div ogMenuSub>
    <button ogMenuSubTrigger>Move to</button>
    <div ogMenuContent class="menu">
      @for (list of lists(); track list.id) {
      <button ogMenuItem (select)="move(list)">{{ list.name }}</button>
      }
    </div>
  </div>
</div>
```

`ogMenuSub` nests a menu in an item: `ogMenuSubTrigger` is an item of the menu around it, `role="menuitem"` with `aria-haspopup="menu"`, and its own `ogMenuContent` is the submenu, named by the sub-trigger and placed beside it (`side` defaults to `inline-end`; set it like any Content's). A submenu's Content holds the same items as any menu, submenus too.

When the submenu's main edge fits on neither side of the sub-trigger, as on a phone (it may still slide along the sub-trigger to fit; only the edge away from the sub-trigger counts), the submenu is placed like Popover Content with `side="block-end"` instead, among block candidates only: below the sub-trigger, or above it when below has no room and above does (when neither does, whichever it overflows less), in a horizontal writing mode; to one side of it in a vertical one. This applies while its `side` is inline (the default `inline-end` or one you set); a block `side` you set starts that same Popover placement from your side, even when an inline side has room. It covers the menu's other items on that side but never the sub-trigger, and its `data-side` says where it went. Keep a submenu's size independent of its `data-side`: a size that changes with the side can change which side fits, and the submenu then keeps moving between them. On touch, the items it covers come back when it closes: tap the sub-trigger again.

In a horizontal writing mode, a submenu beside its sub-trigger that's taller than the room below slides up into view, and its `--og-available-height` is the viewport's full height; one that opened below or above has the room from the gap to that edge of the viewport. Either way a `max-height: var(--og-available-height)` cap with `box-sizing: border-box` sizes it to fit, and your `overflow` scrolls it; with `content-box`, its padding and borders add to the cap. Both custom properties are physical in every writing mode; see [Sizing to the Anchor](../popover/README.md#sizing-to-the-anchor).

- **Opening**: ArrowRight, Enter and Space on the sub-trigger open the submenu on its first item; ArrowLeft and Escape close it again with focus back on the sub-trigger (VoiceOver can reopen it, see [Accessibility](#accessibility)). Right to left, ArrowLeft opens and ArrowRight closes, from the element's `direction`. A click opens it and leaves focus on the sub-trigger; clicking it again keeps it open, but tapping it again on touch closes it, focus staying on the sub-trigger. While you're typing to search the menu, Space joins the search instead of opening the submenu.
- **The mouse** resting on the sub-trigger for 100 ms opens the submenu (leaving it and coming back starts the count over, at the same point too), without moving focus into it. While it's open, the mouse resting on another item for 100 ms focuses that item and closes the submenu, unless the mouse is heading for the submenu, wherever it's placed: crossing other items on a straight line toward it keeps it open. Touch opens it with a tap.
- **One submenu is open per menu**: opening another closes it, also when you write its `open` true, and so do the arrows moving focus to another item. `open` writes you make together, before Angular runs effects, settle by their final values: of several submenus written open at once, the first in the menu stays open.
- **Activating an item** anywhere in the tree focuses the root menu's Trigger, closes every menu, innermost first, and then emits `(select)`, as in a single menu. A checkbox or radio item's Space and click keep the whole tree open. Tab and a click outside close every menu too.
- **Closing a menu** closes its submenus and writes their `open` false, so reopening it shows them all closed, also when you close and reopen it in one go. A submenu you write open in that same go stays open, by the same final-values rule.
- **Disabled**: `disabled` on `ogMenuSub` or on the sub-trigger leaves the sub-trigger focusable and reachable, like a disabled item, and opens nothing; your own `(click)` on it still runs.

The sub-trigger has no `(select)`: opening a submenu isn't an activation. Its `state` and `ogMenuSub`'s are the submenu's own `OrigamiMenuState`, which the items inside it inject too.

## Inside a Toolbar, a Menubar, a Dialog or a Popover

Inside a [Dialog](../dialog/README.md) or Popover Content, the first Escape closes only the innermost open menu, a click elsewhere in it closes only the menu and its submenus, and activating an item keeps the enclosing layer open. A [Tooltip](../tooltip/README.md) Trigger can share the button with `ogMenuTrigger`; the Tooltip closes when the menu takes focus.

A menu's items have their own focus, separate from an `ogToolbar`'s arrows. Inside a Toolbar, use [`ogToolbarMenuTrigger`](../toolbar/README.md#toolbar-menu-trigger) instead of `ogMenuTrigger`: it's one of the Toolbar's controls and keeps the Toolbar's tab stop while focus is in the menu, and in a vertical Toolbar ArrowDown and ArrowUp move between the controls instead of opening the menu.

For a desktop-style bar of menus, put each `ogMenu` in an [`ogMenubar`](../menubar/README.md) and use `ogMenubarTrigger` as its Trigger: the bar opens one menu at a time, and ArrowLeft and ArrowRight in a menu, the mouse and Enter or Space on an open trigger switch between its menus.

## Context menu

Put `ogContextMenuTrigger` on an area inside `ogMenu`, in place of the Trigger, and the menu opens where the user right-clicks it instead of the browser's menu:

```html
<div ogMenu>
  <div ogContextMenuTrigger class="canvas">
    <button class="node">Node A</button>
  </div>
  <div ogMenuContent aria-label="Canvas actions" class="menu">
    <button ogMenuItem (select)="copy()">Copy</button>
    <button ogMenuItem (select)="paste()">Paste</button>
  </div>
</div>
```

```css
.canvas {
  /* On touch, keep iOS from selecting text or showing its callout during a long-press. */
  -webkit-touch-callout: none;
  user-select: none;
}
```

- **Opening:** a right-click, Ctrl+click on macOS or a screen reader's "show context menu" command opens Content at the pointer; the ContextMenu key and Shift+F10 open it below the focused element in the area; a touch held 500 ms without moving more than 10 px opens it under the finger, and the click of that touch is swallowed. Each opening focuses the first item, and everything after it is the menu's: the keys, typeahead, submenus, Escape and Tab.
- **Placement:** Content's `side` and `align` place it against the point, below and toward the inline end by default, flipping near the viewport's edges; it stays where it opened while the page scrolls. `--og-anchor-width` is `0px`, so size Content some other way.
- **Focus:** opening doesn't scroll the page to the element that had focus; Escape returns it to that element, wherever it was, and activation focuses that element before `(select)` runs; Tab starts from it, so focus moves on to the next element after it. With nothing focused before, that's the area, which takes focus only if you make it focusable. A click or right-click outside leaves focus where it went. A close you write returns focus by Popover's script-close rule: only when focus was in the menu, after that render, and not once focus moved elsewhere meanwhile.
- **Again while open:** a right-click or long-press while the menu is shown closes it and opens it at the new point once it's gone, its exit animation included, so `openChange` emits `false` then `true`; the newest gesture wins. A click elsewhere, a key outside the area or another area's gesture before it reopens cancels that.
- **`open`:** writing it true before the first right-click shows nothing, since there's no point yet; after a close it reopens the menu at the last point.
- **Nesting:** an `ogMenu` with its own area inside another area, outside that area's menu Content, is an independent menu, also when both areas are on their `ogMenu`'s own element: the innermost area takes each gesture, and a right-click inside its open menu stays its own. Its right-click or long-press closes an open outer menu as a click outside does; its keys open it without closing the outer one, as opening any other menu from the keyboard does. An area inside a menu's Content opens its own menu on top, as any Popover in Content does, even when that Content is inside the menu's own area, and a right-click outside closes that whole branch at once, unless a part of it can't be dismissed. While `ogMenu` is `disabled`, the browser's menu shows, and a long-press under way ends.
- **One opener:** a Menu has either one Trigger or one area; a second fails. An area under an `ogMenuSub` fails.

The area gets no role, `tabindex`, ID or ARIA. Name Content with `aria-label`, since there's no Trigger to name it. A context menu is invisible to keyboard and screen-reader users unless you tell them it exists, so offer the same actions elsewhere too, such as in a toolbar or a row's "⋯" menu.

## Items that come and go

Content stays mounted while the menu is closed, so its items are registered before it opens. Items inside `@for`, `@if` or `@defer` register once Angular has set their inputs and unregister when they're destroyed; an item that isn't mounted, or that is in a `@defer` block that hasn't hydrated yet, can't be reached. While a menu opened from the Trigger has no item that takes focus yet, Content itself holds focus (`tabindex="-1"`), and the first item to arrive takes it, unless focus has moved anywhere but the Trigger or the menu meanwhile, even if it came back. For a heavy menu, render the items only while it's open, with `@if (content.state.open())` on a `#content="ogMenuContent"` reference.

## Replacing Options

The root, Trigger, Content, item, checkbox item, radio group, radio item, link, group label, submenu and sub-trigger each have their own Options, `OrigamiMenuOptions`, `OrigamiMenuTriggerOptions`, `OrigamiMenuContentOptions`, `OrigamiMenuItemOptions`, `OrigamiMenuCheckboxItemOptions`, `OrigamiMenuRadioGroupOptions`, `OrigamiMenuRadioItemOptions`, `OrigamiMenuLinkOptions`, `OrigamiMenuGroupLabelOptions`, `OrigamiMenuSubOptions` and `OrigamiMenuSubTriggerOptions`, with the fields in the table above, replaced as a whole with `provideExisting` or `provideFactory`. To wrap an item in your own directive, compose it through `hostDirectives` and expose what you need:

```ts
@Directive({
  selector: "button[appMenuItem]",
  hostDirectives: [
    { directive: OrigamiMenuItem, inputs: ["disabled", "label"], outputs: ["select"] },
  ],
})
export class AppMenuItem {}
```

See [How the primitives fit together](../README.md#how-the-primitives-fit-together).

## State and attributes

`OrigamiMenuState`, the root's `state` and also the Trigger's, and a submenu's own on `ogMenuSub` and its sub-trigger, has `open()`, whether the menu is actually presented and interactive, not the requested `open` (false on the server and during an exit), and `disabled()`, the root's effective disabled policy. Content's `state.open()` is its Presence retention, as on Popover Content. Each item has `OrigamiMenuItemState` as `state`: `disabled()` and `select`, an `Observable` of its activations; descendants of an item can inject it. A checkbox item has `OrigamiMenuCheckboxItemState` and a radio item `OrigamiMenuRadioItemState`, each with `checked()`, `disabled()` and `select`. Links, groups, radio groups, group labels and separators have no `state`.

| Element                   | Attributes                                                                                                                                                                                                                                                                                      |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Trigger                   | `type="button"`, `aria-haspopup="menu"`, `id`, `aria-expanded`, `aria-controls` (mounted Content); the disabled attributes of [Button](../button/README.md)                                                                                                                                     |
| Content                   | `role="menu"`, `tabindex="-1"`, `id`, `aria-labelledby` (the Trigger, once it's mounted), `popover="manual"`, `inert` while not presented, the [Presence](../presence/README.md) attributes, `--og-anchor-width`, `--og-available-height` and [`data-side`](../popover/README.md#resolved-side) |
| Item                      | `type="button"`, `role="menuitem"`, `tabindex="-1"`; when disabled, `aria-disabled="true"` and `data-disabled`                                                                                                                                                                                  |
| Checkbox item, radio item | `type="button"`, `role="menuitemcheckbox"` or `role="menuitemradio"`, `tabindex="-1"`, `aria-checked`; when checked, `data-checked`; when disabled, `aria-disabled="true"` and `data-disabled`                                                                                                  |
| Link                      | `role="menuitem"`, `tabindex="-1"`                                                                                                                                                                                                                                                              |
| Sub-trigger               | `type="button"`, `role="menuitem"`, `aria-haspopup="menu"`, `tabindex="-1"`, `id`, `aria-expanded`, `aria-controls` (the submenu's mounted Content); when disabled, `aria-disabled="true"` and `data-disabled`                                                                                  |
| Group, radio group        | `role="group"`, `aria-labelledby` (its labels, once they're mounted)                                                                                                                                                                                                                            |
| Group label               | `id`                                                                                                                                                                                                                                                                                            |
| Separator                 | `role="separator"`                                                                                                                                                                                                                                                                              |

The Trigger's `aria-expanded` is true while the menu is in the browser's top layer and not closing. A menu that is only requested open doesn't count.

## Accessibility

- Name the Trigger: its text, or `aria-label` on an icon button. The menu takes the Trigger's name.
- Give items readable text and, where the text starts with an icon or a shortcut, a `label` for typeahead.
- In recorded runs with keys sent to the page, NVDA in Chromium and Firefox read each item's name, its disabled state, and whether a checkbox or radio item is checked when focus lands on it. VoiceOver in WebKit does too, but says nothing of an unchecked state and once skipped the name of the item after an open submenu's sub-trigger. NVDA's browse mode and VoiceOver on iOS haven't been tried.
- VoiceOver moves the real pointer onto the focused item, so a submenu can open by itself when focus reaches its sub-trigger, and open again when ArrowLeft or Escape closes it and returns focus there.
- After Space on a checkbox or radio item, VoiceOver repeats the old state; the new one is read when focus returns to the item.

## Server rendering and hydration

The menu is closed in the server HTML. A click on the Trigger replayed after incremental hydration opens the menu once on its first item, and a click on a sub-trigger after hydration opens its submenu. Keyboard interaction before hydration isn't promised. A context-menu area renders nothing of its own; a right-click before it hydrates shows the browser's menu, and the next one after hydration opens yours.

What holds for every primitive is in [Server rendering and hydration](../README.md#server-rendering-and-hydration).

## Not included

No mixed checkbox state, no `disabled` on a radio group, no press-drag-release, shortcut or indicator parts, `closeOnSelect`, `loop` or `modal` options, and no disabled links. A context menu has no `open(point)` API, doesn't move in place when invoked again, and has no pen long-press or configurable delay.
