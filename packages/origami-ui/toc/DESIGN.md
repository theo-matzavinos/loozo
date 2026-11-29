# Table of contents design map

Ownership and read timing. Usage is in the [README](README.md); the contract is SPEC section 42.

## Ownership

| Fact                                                  | Owner                                                                                                  | Readers                                                              |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| Registrations (one per link: its effective `heading`) | the root's `TocContext`, written by each link's `ngOnInit` and removed by identity on its `DestroyRef` | the Context's measurement                                            |
| A link's heading ID                                   | the link through `OrigamiTocLinkOptions` (`provideExisting`), or a composer's whole replacement        | its registration and its own mark, through the same deferred Options |
| The current heading                                   | the Context's private writable signal; only a measurement writes it                                    | State (`asReadonly()`); every link's host bindings                   |
| Headings, their IDs, `hidden`, `scroll-margin-top`    | the consumer                                                                                           | the measurement, by `getElementById`; Origami never writes them      |
| `scroll-padding-top`, scroll position, layout         | the consumer's CSS and the browser                                                                     | the measurement                                                      |
| Link destinations (`href`, `routerLink`, `fragment`)  | the consumer and the router                                                                            | the browser; Origami adds no listener to a link and never reads them |

## Read timing

| Read                                       | Reader                                              | Phase                                  | Platform | If the owner isn't initialized                                                                                                                                               |
| ------------------------------------------ | --------------------------------------------------- | -------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Root Context (`current`)                   | a link's host bindings                              | render                                 | both     | `current` is null until the first browser measurement, so a link renders unmarked, never wrong. The Context exists from the root's construction, since State injects it.     |
| The link's own effective `heading`         | the link's host bindings                            | render                                 | both     | Required input: set in the link's view's update pass before its host bindings run; a replacement must hold its value by the first change detection.                          |
| The link's effective `heading` signal      | the link's `ngOnInit`, registering it               | after the link's inputs are set        | both     | Only the signal is captured; its value is read at each measurement. A link whose view is destroyed before `ngOnInit` registers nothing (`DestroyRef.destroyed`).             |
| Registrations and each effective `heading` | the measurement in `afterRenderEffect`'s read phase | after render                           | browser  | Tracked: a registration added, removed or retargeted measures again after the render that changed it. A link in a dormant `@defer` block isn't registered until it hydrates. |
| Registrations and each effective `heading` | the measurement from a listener or observer         | event (scroll, resize, ResizeObserver) | browser  | Read at the event; listeners start after the root's first browser render (`afterNextRender`) and end on the root's `DestroyRef`.                                             |
| Headings, insets, scroll metrics           | the measurement                                     | after render; event                    | browser  | A missing or unrendered heading isn't a candidate; it counts from the next measurement after it exists and is rendered.                                                      |
| State                                      | consumers                                           | any                                    | both     | Reads no input, so any phase is safe; null on the server.                                                                                                                    |

## Refresh dependencies

- None on the server: nothing is measured, so server HTML has no mark and needs no second pass.
- A measurement's write to `current` notifies every link's host binding through its reactive read, so their views refresh in the next change detection, which zoneless Angular schedules for a write from a native listener.
- A registration or heading change refreshes nothing by itself: the `afterRenderEffect` that tracks them measures after that render, and its write refreshes the links again. One frame can show the previous mark on a link Angular reused for the same ID.
- A layout change that resizes neither the border box of `<html>` or `<body>` nor the window and scrolls nothing is seen only at the next trigger.
