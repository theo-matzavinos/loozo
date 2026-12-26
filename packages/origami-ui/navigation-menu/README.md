# Navigation menu

A navigation menu is a site header's navigation: top-level links, and buttons that each reveal a panel of links under them. A button opens its panel on click, tap, Enter or Space, and, with a mouse or pen, after resting on it a moment; while one panel is open, moving onto another button switches at once. It follows the [APG disclosure navigation](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/examples/disclosure-navigation/) pattern, not a menu: links stay links, buttons stay buttons, and Tab reaches every control and every visible link in the order you write them. For an application's menu bar of actions, use [Menubar](../menubar/README.md) instead.

[src/navigation-menu/site-header.ts](../snippets/src/navigation-menu/site-header.ts "playground")

| Part                      | Configuration                                                                                                                     |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `ogNavigationMenu`        | `value` model, the value of the item requested open (default `null`), `openDelay` (default `200`, in ms), `closeDelay` (`150` ms) |
| `ogNavigationMenuItem`    | `value` (default generated), `disabled` (default `false`)                                                                         |
| `ogNavigationMenuTrigger` | `id` (default generated), `focusableWhenDisabled` (default `false`); on a `<button>`                                              |
| `ogNavigationMenuPanel`   | `id` (default generated)                                                                                                          |
| `ogNavigationMenuLink`    | none; on an `<a href>`                                                                                                            |

Each Item is a [Collapsible](../collapsible/README.md) underneath: its Trigger is the disclosure button and its Panel the disclosure content, authored right after the Trigger in the same item, so Tab goes from the Trigger into the open panel's links and then on to the next item. One Trigger and one Panel are supported per item. A top-level link needs no Item.

```html
<nav ogNavigationMenu aria-label="Main">
  <ul>
    <li ogNavigationMenuItem value="products">
      <button ogNavigationMenuTrigger>Products</button>
      <ul ogNavigationMenuPanel>
        <li><a ogNavigationMenuLink href="/products/analytics">Analytics</a></li>
      </ul>
    </li>
    <li ogNavigationMenuItem value="docs">
      <a ogNavigationMenuLink href="/docs">Docs</a>
      <button ogNavigationMenuTrigger aria-label="More Docs pages"></button>
      <ul ogNavigationMenuPanel>
        <li><a ogNavigationMenuLink href="/docs/start">Getting started</a></li>
      </ul>
    </li>
    <li><a ogNavigationMenuLink href="/pricing">Pricing</a></li>
  </ul>
</nav>
```

## Semantics are yours

- Name the `<nav>`, with `aria-label` or `aria-labelledby`.
- A Trigger is named by its content. A Trigger next to its item's own link, as Docs above, needs a name of its own that says what it reveals, such as "More Docs pages".
- Give each item a distinct `value`. Two items with the same value aren't supported.
- Panels have no role and need none: a list of links is enough. Give a panel a role and a name only if its content calls for one.
- `aria-current="page"` is yours, for example through Angular's `routerLinkActive` with `ariaCurrentWhenActive="page"`.
- Position each panel yourself, usually `position: absolute` under the list, with the item `position: relative`. Panels stay where you author them; they aren't in the top layer.

## Opening and closing

- **Click, tap, Enter or Space** on a Trigger opens its panel and closes any other. On the open Trigger it closes the panel, unless the panel opened by hover: then the click keeps it open and it stops closing when the pointer leaves, as a clicked panel does. Focus stays on the Trigger.
- **Hover** with a mouse or pen opens a panel after `openDelay` when none is open. With one open, however it opened, moving onto another Trigger switches at once, except while focus is inside the open panel or while the pointer is on a direct path from the open Trigger to its panel: it can cross another Trigger on the way without switching. Touch never hovers.
- **A panel opened by hover** stays while the pointer is over its Trigger or its panel, and closes `closeDelay` after the pointer leaves both; coming back in time keeps it. A click on its Trigger, a press inside it or focus moving into it makes it ignore the pointer leaving, like a clicked one.
- **Escape** closes the open panel. With focus inside the panel, focus goes back to its Trigger; on a Trigger or a top-level link, focus stays there. An open Popover, Menu or Dialog inside the panel takes Escape first.
- **A press outside the nav**, focus leaving the nav, and following a Link close it. A Link closes the menu after its own click listeners have run, so a router link navigates first; Ctrl, Meta, Shift and Alt clicks, which open the link elsewhere, leave it open.
- **Writing `value`** opens and closes items from your code. A panel you open this way ignores the pointer leaving, like a clicked one.
- When a panel closes with focus inside it, focus goes back to a Trigger: the one of the item now open, else its own. Focus you moved elsewhere first stays there.
- A `disabled` item ignores clicks, keys and hover; writing `value` still opens it. With `focusableWhenDisabled` its Trigger stays focusable.
- Removing an item, its Trigger or its Panel leaves `value` alone; putting it back shows the panel again if `value` still names it.

## Keyboard

There are no arrow keys and no roving focus: every Trigger and every visible link is a Tab stop. Tab from an open Trigger enters its panel's links, then moves on to the next item; Shift+Tab from the first panel link returns to the Trigger. In an item with its own link the order is link, Trigger, panel. A panel leaving through its exit animation is `inert`, so Tab and the pointer pass it; after Escape it turns `inert` at once, before the next render, so a Tab pressed right after skips it.

## Closing on route changes

Origami doesn't watch the route. A followed Link closes the menu, and so does a press outside the nav or focus leaving it, which covers clicking or tabbing to a link elsewhere. A navigation that comes with none of those, such as the browser's Back button or a `router.navigate()` from your code, leaves the menu as it is: bind `value` and clear it yourself.

```ts
import { Component, inject, signal } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { NavigationEnd, Router } from "@angular/router";
import {
  OrigamiNavigationMenu,
  OrigamiNavigationMenuItem,
  OrigamiNavigationMenuLink,
  OrigamiNavigationMenuPanel,
  OrigamiNavigationMenuTrigger,
} from "@loozo/origami-ui/navigation-menu";
import { filter } from "rxjs";

@Component({
  selector: "app-site-header",
  imports: [
    OrigamiNavigationMenu,
    OrigamiNavigationMenuItem,
    OrigamiNavigationMenuTrigger,
    OrigamiNavigationMenuPanel,
    OrigamiNavigationMenuLink,
  ],
  template: `<nav ogNavigationMenu aria-label="Main" [(value)]="open">…</nav>`,
})
export class SiteHeader {
  protected readonly open = signal<string | null>(null);

  constructor() {
    inject(Router)
      .events.pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.open.set(null));
  }
}
```

## Inside other primitives and in panels

- A Popover, Menu, Tooltip or Hover card inside a panel works as it does elsewhere and takes Escape first. A native `popover="manual"` element or a non-modal `<dialog>` that you open in a panel owns its own Escape too.
- A navigation menu inside a Dialog closes its panel on the first Escape and leaves the Dialog to the next, also with focus on a control beside the nav in that Dialog.
- Don't author a modal Dialog inside a panel; put it outside the nav.
- A Popover left open in a panel that closes, such as by a panel link's Enter, stays open while the panel hides it, and takes the next Escape. Close it before or with the panel.
- Nested lists of links inside a panel are fine. A navigation menu root inside another one's panel isn't supported.
- Don't put another Collapsible between an Item and its Trigger or Panel.
- Don't apply `ogNavigationMenuPanel` to the same element as another part that writes `inert`, such as a Popover, Tooltip or Hover card Content or a Toast. Put the panel around that part's element.

## Replacing Options

`OrigamiNavigationMenuOptions`, `OrigamiNavigationMenuItemOptions`, `OrigamiNavigationMenuTriggerOptions` and `OrigamiNavigationMenuPanelOptions` can be replaced with `provideExisting` or `provideFactory`, as for every Origami primitive; a replacement supplies every field. Any part can be a component's through `hostDirectives`.

Delays must be finite and between 0 and 2,147,483,647 ms; an invalid value throws `RangeError` when an open or a close is scheduled, and from a timer it's reported through Angular's `ErrorHandler`. 0 acts at once.

## State and attributes

- `state.value()` on the root (`#nav="ogNavigationMenu"`) is the value of the item requested open, `null` for none. It's a request: a value whose item isn't registered yet, such as one in a `@defer` block, shows nothing until that item arrives. On an Item, `state.expanded()` and `state.disabled()` are its composed Collapsible's: `expanded()` says the root requests that item, also while its Panel isn't mounted or hydrated yet. On a mounted Panel, `state.open()` is its Presence retention, true while it's shown and through an exit animation, so read it for what is shown.
- A Trigger carries Collapsible's attributes: `type="button"`, its `id`, `aria-expanded`, `aria-controls` naming its Panel, `data-expanded` and the disabled attributes of a disabled item.
- A Panel carries its `id`, `aria-labelledby` naming its Trigger, `data-expanded`, `hidden` once closed, Presence's `data-present`, `data-entering` and `data-leaving`, and `inert` while it's leaving. A closed panel is `hidden` but not `inert`, so a form's validation can open it and focus a required control inside.
- An Item carries `data-expanded` and `data-disabled`.

Animate with Presence's attributes, and gate the motion on `prefers-reduced-motion: no-preference` so a panel hides at once for someone who asked for less motion.

## Server rendering and hydration

The server renders every Trigger with `aria-expanded` and `aria-controls`, every closed panel `hidden` with its links, and an item open from an initial `value` with its panel shown. Give that item an explicit `value`: generated values aren't kept through hydration. A panel open in server HTML shows after hydration without replaying its entrance. A click on a Trigger before hydration is replayed once, and an Escape in an open panel closes it once replayed. Hover before hydration isn't replayed. A panel in its own `@defer` block starts closed; until it hydrates, its Trigger has no `aria-controls`, and a request made meanwhile shows the panel once it hydrates.

## Not included

No arrow keys or roving focus, no nested sub menus, no top-layer or relocating panels, no Indicator or Viewport yet, no `aria-current` handling and no close on route change, no orientation input, no skip-delay window after a close, no duplicate-value guard, no mega-menu layout styles, and no native `interestfor`, `popover="hint"` or `<details name>`.
