# Carousel design map

Ownership and read timing. Usage is in the [README](README.md); the contract is SPEC section 54. Previous, Next, the picker items and the rotation control compose `ogButton`; its attributes and activation guard aren't repeated here.

## Ownership

- Root Options (`value`, `loop`, `rotationInterval`, `roleDescription`, `slideRoleDescription`): the root directive through `OrigamiCarouselOptions` (`provideExisting`), or a composer's whole replacement. Read by `CarouselContext`, deferred with `injectDeferred`.
- `value` (requested): the effective Option's signal. The Context writes it once per user-caused change through `#publish()`: a command (Previous, Next, a picker item), a rotation tick, or a user settle on another slide. It never corrects a value naming no slide.
- The target: the Context's `#owned` signal from the first browser render on, seeded from the computed selection (the requested slide among the slides registered so far, else the first), which is also the target before that render and on the server. Changed only by a command, an application write naming a registered slide, a late registration of a remembered value, a user settle, a finish that settles the nearest slide, and a removal fallback.
- The settled slide: the Context's `#settled` signal, written by `#complete()` and by the first browser render, and cleared by a removal fallback when the settled slide is the one removed. `#blocked` (every slide inert) is true while a command's move scrolls.
- The live move (`{ generation, owner, target, phase, inputPending, userInput, resent, writes, sampling, sampledFrom }`; `writes` counts the move's scroll writes so a stillness check sampled before the latest gives up, `sampling` marks the write whose stillness check, a command's first write's, a resize re-aim's or the re-send's, is pending): the Context's `#move` signal; at most one, replaced by a newer one (generation + 1). Instant alignments and corrections open none. `#generation` also advances on a removal fallback and on destroy, which cancels every queued render callback, frame and timer that holds an older one.
- Parked focus: `#parked`, the generation whose effects moved focus from the outgoing slide to the viewport.
- The remembered unknown request: `#unknown`, cleared by any command.
- Slide registrations: the Context's `#registered` signal, added by each slide's `ngOnInit` and removed by its `DestroyRef`; `slides` sorts them by `ɵdocumentOrder` when membership changes. Each record holds the element and the slide's deferred Options.
- The viewport element and its ID signal: `registerViewport()` from the viewport's `ngOnInit` (a second viewport throws), cleared on its destroy (identity-checked). The viewport's passive `scroll`, `wheel` and `touchmove` listeners are added there with `addEventListener`, outside change detection; `pointerdown`, `keydown` and `scrollend` are host listeners.
- The root element: `registerRoot()` from the root's constructor, read for `:hover` and keyboard focus at the first browser render.
- Rotation: `#intent` (seeded once at the first browser render), the registered rotation controls' count (each added in its `ngOnInit`, removed by its `DestroyRef`), `#hovered` and `#ignoreHover`, the timer and its generation `#timerGeneration`, all the Context's. `available` and `rotating` are computed.
- The slides' `inert`: a host binding from `interactive()`, mirrored to the DOM at once by `#syncInert()` wherever focus order depends on it, so both always agree.
- `ResizeObserver` on the viewport, created at the first browser render; its notification reads in the next animation frame. Unless a removal fallback is pending, a `scrollend` compares `clientWidth` with the last read first, since WebKit ends a scroll for a layout change (`display: none`) before the observer's frame. What each width change does to a move is SPEC section 54, Resize.
- Names, layout, gap, motion (`scroll-behavior`), the rotation control's label and placement: the consumer.

## Read timing

- Root Options: `value`, `loop` and the role descriptions at render (State, host bindings, the steps' disabled state); `value` and `rotationInterval` in the two `afterRenderEffect`s (application writes, registry changes and rotation); everything in events, render callbacks, frames and timers.
- Slide Options: `value` at render (the computed selection, the picker items' `slideFor`) and in events.
- Geometry (rule G: rects, the viewport's rendered width over its used border-box width (computed `width`, plus padding and borders under `content-box`) for an ancestor's scale, computed direction, borders, `scroll-padding-inline-start`, `scrollLeft`, `scrollWidth`, `clientWidth`): only in the first browser render, `scrollend`, the command's render callback, the removal's render callback, animation frames and the resize frame. Never at render, never on the server.
- `document.activeElement`: in the command's render callback (park), `#complete()` (handoff) and the first browser render (keyboard focus). `:focus-visible` in `focusin`. `matchMedia('(prefers-reduced-motion: reduce)')` and `:hover` once, at the first browser render.
- `document.hidden`: in `visibilitychange`, when a timer is scheduled and when it fires.
- Server: slides, viewport, controls and the root register on both platforms; no listener, effect, observer, frame, timer or focus work runs on the server. Server HTML renders the computed selection as the target (its slide interactive and `scroll-initial-target: nearest`), and `rotating` as `available`.

## Refresh dependencies

- A command writes the model at once; its focus, inert and scroll effects wait for the next render. When the model then no longer holds what the carousel last wrote or saw, they reconcile it first themselves, since Angular may skip the reconciliation effect as clean.
- Application writes and registry changes are read in one `afterRenderEffect`, so a write and a removal in one turn reconcile together.
- A write the model's own equality rejects bumps `#rejected`, which wakes that effect.
- What moves, completions, stale ends and registry changes then do is SPEC section 54.
- Hydration: the first browser render is the viewport's `afterNextRender`, which runs before Angular replays held events, so a replayed Next steps from the adopted slide. Root, viewport and slides must hydrate in one block; a control in a sibling block that hydrates first replays into an empty registry. A replayed rotation press is told apart by its event phase (`EventPhase.REPLAY` under eager hydration, `Event.NONE` under incremental hydration) and only ever stops.
