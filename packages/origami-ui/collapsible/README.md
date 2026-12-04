# Collapsible

Collapsible is a disclosure: a native button that shows and hides one panel.

[src/collapsible/details.ts](../snippets/src/collapsible/details.ts "playground")

The root has an `expanded` model (default `false`), a `disabled` input (default `false`) and a `hiding` input (default `"hidden"`). The Trigger has its own `disabled` and `focusableWhenDisabled` inputs (both default `false`); it's disabled while either it or the root is. A Collapsible supports one Trigger and one Panel; either may be missing, which removes its ARIA association. They can be rendered by different components: each names the other's ID once Angular has set the other's inputs, so the server HTML already has the bound IDs.

## Replacing Options

Root, Trigger and Panel each have their own Options. This root replacement makes `until-found` its own default:

[src/collapsible/searchable-section.ts](../snippets/src/collapsible/searchable-section.ts)

## Navigation sidebar

A site's or a guide's navigation sidebar is nested lists of links where each section is a Collapsible: its Trigger sits next to the section's own link, and its pages are in its Panel. That's the [APG disclosure navigation](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/examples/disclosure-navigation-hybrid/) pattern with section links, not a tree view: every visible page keeps the native link role that screen readers' link navigation looks for, and Tab follows the visible links and Triggers in the order you write them, skipping closed sections; which of them take focus is the browser's keyboard setting (Safari on macOS skips links unless full keyboard access is on). Screen readers haven't been measured in a deep sidebar. [Tree](../tree/README.md) has no links variant: APG's navigation tree example gives each link the `treeitem` role, so link-only navigation can skip it, and joins each link to its children through `aria-owns`; ARIA-AT's [test plan request](https://github.com/w3c-cg/aria-at/issues/389) for it is still open, and a TalkBack user [reported](https://github.com/w3c/aria-practices/issues/2477) being unable to expand its sections.

[src/collapsible/docs-sidebar.ts](../snippets/src/collapsible/docs-sidebar.ts)

- The router marks the current page: `routerLinkActive` with `ariaCurrentWhenActive="page"` puts `aria-current="page"` on its link. Match the path exactly, or a section's link is current on all of its pages, and ignore the query and fragment, or a deep link with a query marks nothing.
- Open the sections that hold the current page yourself: the recipe finds the router's path in its own list, segment by segment, so a page can sit in a section whose path isn't a prefix of its own, and adds those sections to its open list whenever a navigation ends, successful or not, and when it's created between navigations. The current page is the last successful navigation's, so a sidebar in the app shell stays closed until the first navigation succeeds. It never closes a section, so a reader can still collapse one after a deep link or Back.
- Write each `path` once as a RouterLink path: absolute, unescaped (`/guides/café`, not `/guides/caf%C3%A9`), without a trailing slash except `/`, in the primary outlet alone. A secondary outlet in the URL, such as `/(aside:help)`, can hide a page from the lookup or keep its link unmarked. A section with no pages, such as `children: []`, renders as a plain link.
- Name each Trigger for what it reveals, such as "Guides pages"; its `aria-expanded` says whether the section is open. A section with no page of its own has no link: give its Trigger the visible title and key it by something other than a path.
- Moving focus after a navigation is the app's: focus the new page's heading or `main` when the reader came for its content. If focus stays in the sidebar, tell the reader the page changed some other way too: a changed `aria-current` alone isn't reliably announced.

## State and attributes

`OrigamiCollapsibleState` has `expanded()` and `disabled()`, the effective values from the root Options. Neither State nor the root's `data-disabled` includes the Trigger's own `disabled`. The Panel exposes its composed `OrigamiPresenceState` as `state` (`#panel="ogCollapsiblePanel"`); gate content on `panel.state.open()` to keep it through the exit animation.

| Element | Attributes                                                                                                                                                                                                              |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Root    | `data-expanded`, `data-disabled`                                                                                                                                                                                        |
| Trigger | `type="button"`, `id`, `aria-expanded`, `aria-controls` (only while a Panel is mounted), `data-expanded`; when disabled, `aria-disabled="true"`, `data-disabled` and, unless `focusableWhenDisabled`, native `disabled` |
| Panel   | `id`, `aria-labelledby` (only while a Trigger is mounted), `data-expanded`, `hidden` once collapsed, and Presence's `data-entering`, `data-present` and `data-leaving`                                                  |

`data-expanded` follows the requested state, not the exit animation: it's removed as soon as the panel starts closing. The Panel stays visible through its finite exit animation and gets `hidden` once Presence closes.

## Accessibility

- The Trigger is a native button. Enter and Space work natively; there's no custom keyboard handling.
- An enabled click toggles `expanded`. While disabled, user clicks can't change it, but your own writes to the model or Options still apply.
- `focusableWhenDisabled` keeps a disabled Trigger in the Tab order, so keyboard and screen reader users can still find it: it gets `aria-disabled="true"` instead of native `disabled`. Origami ignores its activation, but the browser still dispatches its clicks, so your own `(click)` listeners on the button still run.
- You supply the heading, any `role="region"` on the Panel, and the content's semantics. The Panel's `aria-labelledby` names the Trigger.
- `hiding="until-found"` lets the browser's find-in-page reveal collapsed content where `beforematch` is supported; the reveal expands the Collapsible. Elsewhere it behaves like `hidden`, with no polyfill. A disabled Collapsible uses plain `hidden`, so find-in-page can't expand it.
- Native form validation reaches collapsed content in either hiding mode. When a form without `novalidate` is submitted, or `reportValidity()` runs, and its first invalid control is inside a collapsed Panel, the Collapsible expands before the browser reports that control, so the browser can focus it and show its message, unless something else keeps the control hidden. Only that control's Panels expand, so a Single Accordion opens the item holding the first error. The first invalid control is read from the form, so if your code cancels an earlier field's `invalid` event, or hides that field itself, later sections stay collapsed and focusing their fields is up to you. A disabled Collapsible stays collapsed. Keep required fields mounted: a field gated on `panel.state.open()` isn't in the form while collapsed, so the browser doesn't validate it. `checkValidity()` fires the same `invalid` event and expands the Panel too; read `validity.valid` to check silently. If your code expands a Collapsible and validates in the same turn, let Angular render the expansion first, or let validation open it.

## Limitations

`until-found` is a progressive enhancement and falls back to `hidden` without find-in-page.
