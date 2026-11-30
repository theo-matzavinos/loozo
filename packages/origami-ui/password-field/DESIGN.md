# Password field design map

Ownership and read timing. Usage is in the [README](README.md); the contract is SPEC section 46.

## Ownership

- Root Options (`visible`, `disabled`): the root directive through `OrigamiPasswordFieldOptions` (`provideExisting`), or a composer's whole replacement. Read by `PasswordFieldContext`, deferred with `injectDeferred`.
- Visibility: the Options' writable `visible`. Writers: a live Toggle click (one write), the Context's remask (one write per submit, reset or `pagehide` reaching it), the consumer's binding. Readers: the Context, so State, the Input's `type` effect and the root's and every Toggle's host bindings; on the server the Context reports false.
- The Input registration (element, effective ID, a reader of its bound field's `disabled()`): the Input, registered in its `ngOnInit`, removed on destroy (identity-checked). Read by the Context: `aria-controls`, effective disabled, the press guard, the remask's form owner.
- The remask listeners and the private remask counter: the Context; the listeners are installed with an accepted registration and removed with it, and that removal first writes the outgoing Input's `type` to `password` (its node can outlive its view during a leave animation).
- The Input's `type`: a static host attribute `password` from creation, a constant host binding `password` (the server's value, written once on both platforms), then the Input's `afterRenderEffect` in the browser, which reads visibility, the Context's remask counter and the registration, and writes `text` only while this Input is the registered one (a rejected second Input stays `password`); the remask's synchronous `password` write and counter increment precede its visibility write, which the effect follows.
- The Input's `id` (its element's static `id` at construction, else generated), Field `for`, `aria-describedby`, `aria-invalid`: the Input and its `ɵOrigamiFieldMembership`.
- The value, `required`, `readonly`, native `disabled`: the element or its `[formField]`; Origami never reads or writes them.
- The Toggle's `type` and disabled attributes: its composed `ogButton`, from Options the Toggle supplies whole (effective disabled, `focusableWhenDisabled` fixed false).
- Names, icons, `autocomplete`, manager attributes, styling: the consumer.

## Read timing

- Root Options, from the Context's `computed`s: render at the latest, both platforms. Deferred; no required input; before its bindings arrive the root's own inputs hold their defaults (false, false). A replacement's signals must hold their values by the first evaluation.
- The Input registration, from a Toggle's update host bindings: render, both platforms. A view's init hooks drain before its update host bindings, so a Toggle before or after the Input in one view reads it registered. A Toggle in a parent view of an Input declared in a child component's view reads it absent first (no `aria-controls`, enabled), then Angular re-checks that view later in the same tick because the registration signal changed; a PW case proves the server HTML carries the converged pass.
- The bound field's `disabled()` through the registration: render, read after the Input registered, so after Angular set `[formField]`.
- Event-time reads: a Toggle's `mousedown` reads the event phase, the effective disabled state and whether the registered Input is `document.activeElement`; its `click` reads the event phase, the effective disabled state and visibility, and writes once. The remask listeners read the registered Input's current `form` at the event.

## Refresh dependencies

- First render: every bound fact is computed from Options and the registration in the first change detection; the server renders hidden; the browser's first after-render pass writes `type`.
- A Toggle whose view is checked before the Input registers depends on Angular re-checking it in the same tick when the registration signal changes.
- The Input's `type` depends on Angular running its `afterRenderEffect` after a render in which visibility, the remask count or the registration changed; it runs after every such render and writes the current value.
- A Toggle in a parent view of a child-view Input depends on the same-tick re-check; on hydration its first pass removes and restores `aria-controls` and its disabled attributes within one task, so before paint (PW12 reads them at every microtask checkpoint).
- Hydration: a part in a dehydrated `@defer` block keeps the server's attributes until it hydrates; a dormant Input has no registration, so no remask covers it. Only events Angular replays are ignored: a press whose `mousedown` hydrates the Toggle's block and whose `click` arrives after the block hydrated is a live click and acts.
