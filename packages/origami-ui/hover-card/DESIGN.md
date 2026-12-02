# Hover card design map

Ownership and read timing. Usage is in the [README](README.md); the contract is SPEC section 48, and the composed Popover's own map is [popover/DESIGN.md](../popover/DESIGN.md). The root composes `ogPopover`, the Trigger the package-private element Anchor and Content `ogPopoverContent`; presentation, dismissal and restore eligibility are the composed Popover's and aren't repeated here.

## Ownership

- Root Options (`open`, `disabled`, `openDelay`, `closeDelay`): the root directive through `OrigamiHoverCardOptions` (`provideExisting`), or a composer's whole replacement. Read by `HoverCardContext`, deferred with `injectDeferred`.
- Requested `open`: the effective Option's signal, the only one. The composed Popover's `OrigamiPopoverOptions` factory hands it the same signal, so Escape and outside dismissal write it; the intent writes it through `HoverCardContext.request()`, the application through the model or its replacement. Popover's `disabled` is fixed false and `dismissible` true.
- The decision: the composed `PopoverContext`'s `intent` object, a new one for every write of `open`, read through the root element's own `ɵOrigamiLayer` (`self`).
- The Trigger and Content slots (one each, a second registration throws): `HoverCardContext`, set by each part's registration in `ngOnInit`, cleared on destroy (identity-checked). Read by the intent (blocked check, corridor rectangles, part snapshot) and, for the Trigger, by the input owner.
- The input owner (`ɵOrigamiPopoverInputOwner` on the root element): `HoverCardContext.inputOwner`, whose `input` is the Trigger slot and whose `restore` is the intent's. The composed Popover reads it lazily with `self`, so the Trigger stands in the Popover Trigger's place and Escape or a script close restores through the intent.
- The Anchor: the Trigger's composed `ɵOrigamiPopoverElementAnchor`, registered with the Popover on the root's element, which the Trigger names through `ɵOrigamiPopoverAnchorOwner` (the Context's `host`); never the nearest Popover.
- Content's `id`, `side`, `align`, `gap`: `OrigamiHoverCardContentOptions`, handed whole to the composed `OrigamiPopoverContentOptions` factory.
- Hover, keyboard focus, Content hover and focus, the pointer-focus latch, the restore flag, the pending open, the close timer, the corridor, the press, the recorded reveal and the card's own decision: `HoverCardIntent`, one per root, constructed in the Context's injection context. Corridor and press listeners live on the layer's `document` (capture phase) and `window` (`blur`) only while their hold lasts. Both name their pointer by type and ID, so an emulated touch reusing the mouse's ID is another pointer. When a mouse or pen press ends with a point (`pointerup`, a buttonless `pointermove`, `drop`), the intent hit-tests that point with `elementFromPoint` (event time) and drops a Trigger or Content hover hold whose part isn't there; it never sets one. A hold dropped there is tracked (`#reconcile`, tied to the card's own open decision): until a real `pointerenter` or `pointerleave` of that part, a capture-phase document `pointermove` of that pointer hit-tests again and restores or ends the hold; it is detached with the corridor and the press (cleanup effect, new own open, part removal, destroy). While tracked, a `pointerleave` of the part from a point still over it is stale and ignored; a `pointerleave` for a hold already ended returns at once and arms no corridor.
- Content's capture-phase `pointerdown` listener and its after-render focus reconcile: Content, browser only.
- Presentation, participation, readiness and the reveal epoch: the composed Popover's floating piece.
- Content's role and name, the link's `id` and attributes, styling and motion: the consumer.

## Read timing

- Root Options, from the Context's `computed`s and the intent: render at the latest for `open` and `disabled` (State, Presence, Popover), event and timer time for the delays. Deferred; before the root's bindings arrive its own inputs hold their defaults (false, false, 600, 300).
- The delays: `openDelay` read and validated once, when an open is scheduled (an event); `closeDelay` validated then too and read again when a close is scheduled (an event, a timer, a document listener or the after-render reconcile). An expiring pending open reads neither; its settle can schedule a close (no hold left), which reads `closeDelay` on that stack.
- The decision: event and timer time, and in two browser-only effects (reveal loss, transient cleanup), which read it untracked except the cleanup effect, which tracks it.
- The Trigger slot and its `:disabled` match: event and timer time. The part snapshot: around the opening write.
- Readiness and the reveal epoch: the reveal-loss effect tracks `ready()` and reads `epoch()` untracked, so a reveal lost and regained between two effect runs still counts as lost.
- `:focus-visible`, the Trigger's root node's `activeElement`, `relatedTarget`: Trigger and Content focus events. The deep active element: after every render while Content claims focus.
- Trigger and Content `getBoundingClientRect()` and `presentation.ready()`: at a leave, to arm the corridor.
- Content's `ngOnInit` registration and the Trigger's: both platforms; nothing else runs on the server (no effects, listeners or after-render hooks).

## Refresh dependencies

- The composed Popover reacts to `open` through its own effects and render hooks; the intent calls the floating piece's `synchronize()` after each write so participation is current within the same event, after an open's settle, so an error the synchronization throws leaves the open recorded. Only the latest open settles: an open a listener started inside another's write supersedes it (a generation count). Every open ends by synchronizing the final decision, also after a newer open or its settle's own close synchronized, since a listener can write after them; a repeat of the same decision does nothing in the floating piece. A different synchronization error after a settle error goes to `ErrorHandler` and the settle error is rethrown, also when that handler throws; a repeat of the error the settle already threw, such as invalid Options its own close read, isn't reported again.
- The reveal-loss and cleanup effects depend on Angular running effects after the signals they track change; a close and a new opening edge in one task are told apart by the recorded decision, not by effect order.
- Removing a part closes the card's own open from a microtask after the part's destroy hook, so a part torn down with its root (Angular destroys embedded views first) writes nothing once the root's destroy has run.
- Content's focus reconcile depends on Angular running after-render hooks after the render that removed the focused descendant.
- Hydration: a part in a dehydrated `@defer` block isn't registered; a Trigger registered without Content can request the open and Content presents once it registers.
