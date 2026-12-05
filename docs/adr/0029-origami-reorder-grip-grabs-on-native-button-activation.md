# Origami Reorder Grip picks up and drops on its native button activation

`button[ogReorderGrip]` composes `ogButton`, and a `click` whose `detail` is 0, the activation Enter and Space send and the form a screen reader's virtual activation of a button usually takes, toggles a keyboard grab: picks the item up, and again drops it. ArrowUp, ArrowDown, Home, End, Escape and Tab are `keydown`. A pointer click (`detail` above 0) never toggles, and a held Enter or Space repeats nothing. Each Grip names `ogReorderInstructions` through `aria-describedby`, and a replayed `pointerdown`, `click` or `keydown` is ignored, as the password field Toggle's press is (ADR 0012).

## Considered options

- **`keydown` Space and Enter, with `preventDefault`** (dnd-kit's KeyboardSensor): a reader's virtual activation in browse mode can arrive as a click without a keydown, and a grab bound to keydown would never start from it.
- **The whole item as the drag source:** steals presses from controls in the row and gives the row no single focusable control to describe.
- **`aria-grabbed` and `aria-dropeffect`:** deprecated since ARIA 1.1, with no replacement yet.

## Consequences

Any activation that arrives as a detail-zero click starts a grab, a reader's virtual click included; no screen-reader run qualified it. Readers in browse mode, such as NVDA's and JAWS', keep the arrows, so moving needs focus mode; the instructions say what to press, and `ogReorderMove` buttons are the route that needs neither arrows nor a drag (WCAG 2.5.7). The engine's click after a pointer drag is swallowed by a latch so it doesn't toggle a grab. A key or click before hydration does nothing; the user presses again.

Evidence: prototype-1.md Q2 (`detail` is 0 for Enter and Space in three engines), research-1.md "Arrow-only access", plan-4.md D2 and copilot-2 to copilot-4 in the 11af9183 work evidence; loozo's approval of button activation (D2 A) on 2026-12-04.
