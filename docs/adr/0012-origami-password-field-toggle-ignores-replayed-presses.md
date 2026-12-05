# The Origami password field's Toggle ignores presses Angular replays after hydration

`ogPasswordFieldToggle` acts only on a live `click`: when Angular replays a click that reached the server-rendered button before it hydrated (`EventPhase.REPLAY` under eager hydration, phase `NONE` from an incremental `@defer` block), the Toggle does nothing, and its `mousedown` focus guard skips replayed events too. Origami's button parts act on such a press once after hydration (SPEC §56), except the File field Clear, which ignores a replayed click so a pick made before hydration survives (SPEC §33). The Toggle is the second exception because its press reveals a password: a replayed reveal can land after a submit or reset that put the field back to hidden, and before bootstrap no Origami listener exists to see that submit or reset. A replayed press is lost and the user presses again; a `mousedown` that itself hydrates the Toggle's block makes the click that follows live, so that press acts.

## Considered options

- **Replay like every other button part:** consistent, but a click held during bootstrap reveals the password after the user already submitted or reset the form, and over a client start that is visible it hides it instead.
- **Replay unless a remask came after the click:** keeps the early press when nothing happened since, by comparing the click's `timeStamp` with the last remask's. Not viable: a remask before bootstrap isn't observable, and coarse event timestamps can tie.

## Consequences

The Toggle never reveals late, out of order or after a `<fieldset>` disabled it meanwhile. Angular makes `preventDefault` throw on a replayed event, so the guard's live-dispatch check also keeps a replayed `mousedown` from raising an error. SPEC §46 (the password field), §17 and §56 record the exception; SPEC §17 keeps the current list of parts that ignore a replayed press, and every other button part keeps Angular's replay. A root that starts visible still applies its Options at hydration (the server always renders hidden), so this rule is about presses, not about every late reveal.

Evidence: plan-4.md, prototype-2.md (#4) and design-review-2/3-codex.md in the work evidence of item 62c982db (2026-11-28T14-13-54-043Z…).
