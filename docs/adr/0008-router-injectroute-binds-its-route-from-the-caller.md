# Router injectRoute() binds its route from the caller

`@loozo/angular-router`'s generated `injectRoute()` binds its route copy to the `ActivatedRoute` the caller's injector provides when that record carries the copy's destination, else to the nearest record above it, in the caller's router state (one `pathFromRoot` read), that does. So it works in the route's page, in any page below it, a named-outlet branch below it included, and in components those pages create, a route without a page of its own included, and throws at once elsewhere, naming the route and the caller's nearest generated route. A handle bound above its caller finds its record again from the caller as the router reuses or reattaches records, and builds route-extension members, such as Launch's `remote`, with the caller's injector. Requiring the exact record left a page-less parent's generated `injectRoute()` unusable: Estia's editor, shared by two child pages, type-checked and built, then threw on every load while SSR answered 200 without it.

## Considered options

- **Pass the parent's client or handle down as an input**: no router change, but every host page has to wire the client into every shared component, and the parent's `injectRoute()` stays exported yet unusable.
- **Bind once at creation**: simpler, but a page that a route reuse strategy reattaches under a new parent record keeps showing the old parent's values beside its own new ones.
- **Build members with the bound route's own injector**: Angular exposes no public injector for an `ActivatedRoute`.

## Consequences

The typed ancestor data a page needs still comes from its own handle's merged `data` (A4, Option B): an ancestor's handle reads that ancestor's chain only, so a key a nearer route hides is visible there, and a key neither hides reads the same value through both once a navigation commits. A child route's `.providers()` override is what an ancestor handle's members use from inside it. With a custom reuse strategy, an `attach` listener can briefly read the old parent beside the page's new values, and a failed reattachment can move a stored page's ancestor handle to the record that navigation created (SPEC §7). Calls that threw before now succeed, so the change is marked breaking.

Evidence: plan-4.md, prototype-1/2/3.md and design-review-1/2/3 in the walk-up work evidence (2026-11-28T16-47-10-331Z…aa522484).
