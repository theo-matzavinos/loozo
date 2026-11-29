# Menubar

Menubar is a horizontal bar of menu buttons that behaves like a desktop application's menu bar: the [menubar](https://www.w3.org/WAI/ARIA/apg/patterns/menubar/) pattern over [Menu](../menu/README.md). The whole bar is one Tab stop, the arrow keys move between its buttons, and once a menu is open, the arrows and the mouse switch to the neighbouring menus.

```html
<div ogMenubar aria-label="Editor">
  <div ogMenu>
    <button ogMenubarTrigger>File</button>
    <div ogMenuContent>
      <button ogMenuItem (select)="create()">New</button>
      <div ogMenuSub>
        <button ogMenuSubTrigger>Export</button>
        <div ogMenuContent>
          <button ogMenuItem (select)="export('pdf')">PDF</button>
        </div>
      </div>
    </div>
  </div>
  <div ogMenu>
    <button ogMenubarTrigger>Edit</button>
    <div ogMenuContent>
      <button ogMenuItem (select)="undo()">Undo</button>
    </div>
  </div>
</div>
```

| Directive          | Configuration                                                                                                                                                         |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ogMenubar`        | none                                                                                                                                                                  |
| `ogMenubarTrigger` | as [`ogMenuTrigger`](../menu/README.md): `id`, `disabled`, `focusableWhenDisabled` (both default `false`); must be a `<button>` in an `ogMenu` inside the `ogMenubar` |

Each top-level item is an ordinary `ogMenu` whose Trigger is `ogMenubarTrigger` instead of `ogMenuTrigger`. Its Content, items, groups, checkable items and submenus are the Menu's, and so are its `open` model, `disabled`, `openChange` and State. `ogMenubarTrigger` exposes the Menu's State as `state` (`#file="ogMenubarTrigger"`).

- Only menu triggers go in the bar: no plain, checkable or link items directly in it.
- The bar is horizontal. There's no vertical menubar.
- Don't put `ogMenuTrigger` or another button primitive on the same button.

## Keyboard

On a trigger:

| Key                    | Action                                                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| ArrowRight / ArrowLeft | next / previous trigger, reversed in right-to-left text, wrapping; while a menu is open, open that trigger's menu instead |
| Home / End             | first / last trigger; while a menu is open, open its menu                                                                 |
| ArrowDown / ArrowUp    | open the menu on its first / last item                                                                                    |
| Enter / Space          | open the menu on its first item; on an open menu, as after hovering it open, focus its first item (they never close it)   |
| Tab / Shift+Tab        | close every menu of the bar and move on from the trigger (see the note below)                                             |

In a menu:

| Key                                                 | Action                                                                                                                           |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| ArrowRight (ArrowLeft in right-to-left text)        | on a sub-trigger, open its submenu; on any other item, or on the menu itself, at any depth, open the next menu on its first item |
| ArrowLeft (ArrowRight in right-to-left text)        | in a submenu, close it; in the top-level menu, from an item or the menu itself, open the previous menu on its first item         |
| Tab / Shift+Tab                                     | close every menu of the bar and move on from the menu's trigger                                                                  |
| ArrowDown, ArrowUp, Home, End, Enter, Space, Escape | as in a [Menu](../menu/README.md#keyboard)                                                                                       |

Moves skip disabled triggers that aren't focusable and wrap at both ends. Keys with Alt, Ctrl or Meta, keys already `defaultPrevented` and keys during IME composition are ignored; the bar's arrows also ignore Shift.

Only one trigger is in the Tab order (`tabindex="0"`), none when every trigger is natively disabled: the focused one, otherwise an enabled trigger while focus is in its menu or one of its submenus, otherwise the first enabled trigger, otherwise the first focusable disabled one. Tabbing back into the bar from elsewhere lands on its first enabled trigger, else its first focusable disabled one. Escape in a menu returns focus to its trigger, which keeps the Tab stop.

Tab and Shift+Tab attempt to close every menu of the bar: a close listener that reopens its menu keeps it open. They move on natively from the trigger's place, so a tabbable element you author inside a menu's Content, such as a plain `ogPopoverTrigger`, can take that Tab before the menu hides and lose focus to the page once it does. Give such elements `tabindex="-1"`, as the menu's own items have.

While a menu is open, ArrowLeft, ArrowRight, Home and End on a trigger switch menus. No other key moves between triggers, even when your own listener handles it by focusing another trigger; the opening keys (ArrowDown, ArrowUp, Enter, Space) open the focused trigger's own menu, which switches like any other opening.

## Switching menus

After an opening from the user succeeds, with no listener writing `open`, its menu is the bar's only open one. Opening one, by a click, a tap, a key, an arrow from another menu or the mouse, first closes the one that's open, with its submenus, then opens the new one. Focus moves to the new menu's trigger and, when the opening asks for an item, to that item once the menu is shown.

- **Hover.** Once a menu is open, moving the mouse over another enabled trigger opens its menu at once and focuses the trigger; moving over its items then focuses them. Touch and pen switch by tapping instead. A mouse resting still while the layout moves another trigger under it doesn't switch.
- **Click on the open menu's trigger** closes it, as on `ogMenuTrigger`, also after you hovered it open. A switch to another menu closes the open menu even if a Popover inside it refuses outside dismissal; a click on its own trigger doesn't.
- **Listeners win.** An `openChange` listener of a closing menu that moves focus elsewhere, or blurs the new menu's trigger to the page, cancels the switch (focus moved into the new menu itself keeps it going), also from inside a submenu: menus and submenus it hadn't closed yet stay open, the new menu doesn't open and focus isn't moved again. One that keeps or reopens its menu refuses the switch the same way. A listener that only opens another menu, without moving focus, leaves that menu open beside the new one.
- **Writes are yours.** Writing a Menu's `open` model or replaced Options is never overridden by the bar outside a user's opening or Tab: an opening that succeeds closes the written menus first, and a refused or cancelled one leaves the menus it hadn't closed in place. Any open menu can still close on its own, as an ordinary Menu does, for example when the same click lands outside it.
- **Animation.** The old menu's exit and the new menu's entrance run at the same time. Only the settled state is promised: in the first animation frame after the input, focus can still be on the new trigger and the old menu still shown.

## Disabled triggers

A trigger is disabled while its `disabled` or its Menu's `disabled` is true. A disabled trigger is natively disabled, so the arrows skip it and it's never the Tab stop. The APG menubar keeps disabled items focusable: set `focusableWhenDisabled` for that. A focusable disabled trigger is reached by the arrows, takes focus and closes the open menu, but opens nothing; your own `(click)` listeners on it still run (see [Button](../button/README.md#focusable-when-disabled)).

## Replacing Options

A directive that composes `ogMenubarTrigger` through `hostDirectives` replaces its `id`, `disabled` and `focusableWhenDisabled` with `OrigamiMenuTriggerOptions.provideFactory` or `provideExisting`, as for [`ogToolbarMenuTrigger`](../toolbar/README.md#toolbar-menu-trigger). The bar reads them when a key or the mouse reaches it, so a change takes effect at once.

```ts
@Directive({
  selector: "button[appMenubarTrigger]",
  hostDirectives: [OrigamiMenubarTrigger],
  providers: [
    OrigamiMenuTriggerOptions.provideFactory(() => ({
      id: computed(() => "file-menu"),
      disabled: inject(Session).readOnly,
      focusableWhenDisabled: computed(() => true),
    })),
  ],
})
export class AppMenubarTrigger {}
```

## State and attributes

The bar has no State. Each trigger's `state` is its Menu's: `open` is the menu's participation and `disabled` its effective disabled policy (see [Menu](../menu/README.md#state-and-attributes)).

| Element | Attributes                                                                                                                                                                                                   |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| bar     | `role="menubar"` (your own static `role` wins)                                                                                                                                                               |
| trigger | `role="menuitem"`, `type="button"`, `aria-haspopup="menu"`, `id`, `aria-expanded`, `aria-controls`, `tabindex`, and while disabled `aria-disabled="true"`, `data-disabled` and, unless focusable, `disabled` |

## Accessibility

Name the bar with `aria-label` or `aria-labelledby`; each trigger's text names it and its menu. Style the focused trigger and item with `:focus`, since the arrows and the pointer move real focus.

## Server rendering and hydration

The server renders the bar and triggers with their roles, the Menu Trigger's attributes and the one `tabindex="0"`: on the first enabled trigger, else on the first focusable disabled one, and none when every trigger is natively disabled. Hydration keeps them when the bar and its triggers hydrate together. A click on a trigger that hydrates the bar is replayed once and opens its menu on its first item; keyboard interaction before hydration isn't promised. A trigger in its own `@defer` block joins the arrow sequence when it hydrates, and until then the single Tab stop doesn't account for it: the hydrated triggers choose their stop while the deferred one still carries the server's `tabindex`. A menu's Content in its own block is named in its trigger's `aria-controls` only once it hydrates.

## Not included

No vertical menubar, no plain, checkable or link items in the bar, no typeahead on the bar, no bar-wide `disabled`, no option to stop wrapping, no modal mode, and no pointer aim (safe triangle) from the bar into an open menu.
