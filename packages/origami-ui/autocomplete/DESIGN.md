# Autocomplete design map

Ownership and read timing. Usage is in the [README](README.md); the contract is SPEC section 50, and the composed Popover's own map is [popover/DESIGN.md](../popover/DESIGN.md). The root composes `ogPopover`, the input `ogPopoverAnchor` and Content `ogPopoverContent`; presentation, layers and dismissal are the Popover's. Items, the active item and its reveal are the package-private listbox core's (`ɵOrigamiListbox` in `/collection`), unchanged.

## Ownership

- Root Options (`value`, `disabled`, `autoHighlight`): the root directive through `OrigamiAutocompleteOptions` (`provideExisting`), or a composer's whole replacement. Read by `AutocompleteContext`, deferred with `injectDeferred`. `value` is the only text; edits and valued choices write it, and so do external writers (a form's `reset("")`).
- The request: `AutocompleteContext`'s private signal, read-only through `OrigamiAutocompleteState.open`. The composed Popover's `OrigamiPopoverOptions` factory hands it the same writable signal as its `open`, so the Popover's own dismissal (an outside press, its layer's Escape) writes it. Nothing outside writes it.
- The input owner (`ɵOrigamiPopoverInputOwner` on the root element): a factory whose `input` is the Context's registered input element, read lazily by the composed Popover with `self`.
- The Popover boundary (`ɵOrigamiPopoverBoundary` on the root element): the root's element as `host`, and the enclosing boundary as `outer`, injected with `skipSelf` at the root's construction. Read by an inner Popover root's parent resolution (`popover.ts`).
- The input, list and item registrations: `AutocompleteContext` holds the input and one list (a second list throws); the items are the listbox core's. Each part registers in `ngOnInit` and is removed on destroy (identity-checked).
- The list scope (`AutocompleteListScope`): provided by Content and the List, injected by items with `skipSelf`, so an item finds the list of its nearest root and fails anywhere else.
- Field membership, label and form state: the input's `ɵOrigamiFieldMembership` and `ɵOrigamiDescribedBy`, with the root's `FORM_FIELD` (self, optional) as the form state. The Context reads `readonly()` from it.
- The opening and choice numbers, the highlight mode (`automatic` or `user`), the row the automatic rule last set, the opening target and whether the list participated: `AutocompleteContext`, browser events and after-render.
- The DOM draft (text typed before hydration) and the composition flag: the input element and `OrigamiAutocompleteInput`.
- Content's `id`, `side`, `align`, `gap`: `OrigamiAutocompleteContentOptions`, handed whole to the composed `OrigamiPopoverContentOptions` factory. The List's `id`: its own input. Item `value`, `disabled`, `id`: `OrigamiAutocompleteItemOptions`.
- Item `chosen`: a per-item `AutocompleteItemChoices` subject, emitted by the Context's choice through the registration, exposed through `OrigamiAutocompleteItemState.chosen`.
- Presentation, participation and readiness of popup Content: the composed Popover's floating piece. An inline List participates while it's registered.
- Filtering, mounting the list, the list's and the items' markup, groups, status messages, styling and motion: the consumer.

## Read timing

- Root Options, from the Context's `computed`s: render at the latest for the input's bindings and State; event time for edits, keys and choices. Deferred; before the root's bindings arrive its own inputs hold their defaults (`""`, false, false).
- The request: render (State, the consumer's `@if`, the composed Popover's effects); event time for keys, Escape and choices.
- Participation: render (the input's `aria-expanded`, the core's highlight); event time for keys and choices. Popup Content's comes from the floating piece; an inline List's is its registration.
- The opening target and the automatic highlight: `afterEveryRender` (read phase), browser only, reading the registered rows in DOM order. The core's `activate()` runs only when the target changes.
- The form state's `readonly()`: render for the input's native `readonly`, event time for choices.
- The DOM draft: the input's `ngOnInit`, browser only. `EventPhase.REPLAY` and `Event.NONE`: each listener, at its event.
- The input's text against `value`: an after-render effect, outside a composition.
- Registrations happen on both platforms; nothing else runs on the server (no effects, listeners or after-render hooks).

## Refresh dependencies

- A list or item registering in a later view or hydrate block marks the input for refresh through signals; the automatic highlight is set after render and renders once more.
- A keyed reorder changes DOM order without changing the registrations, so the automatic highlight depends on `afterEveryRender`, not a signal effect.
- Clearing the highlight when the request ends under popup Content, and when participation is lost, depends on Angular running effects after those signals change.
- Hydration: a list in a dehydrated `@defer` block isn't registered; the input reports no list until it hydrates, and an opening target waits for its rows.
