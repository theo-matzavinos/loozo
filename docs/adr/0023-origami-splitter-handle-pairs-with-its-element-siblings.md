# Origami Splitter's Handle pairs with its element siblings and drops a key replayed while unpaired

An `ogSplitterHandle` resizes the panels that are its previous and next element siblings, when both are panels registered with its own root, and is unpaired otherwise: no values, no `aria-controls`, `tabindex="-1"` and no input. Pairing is re-read whenever the root's registry changes. A key replayed after hydration applies once, from the sizes at replay, on a Handle that is paired by then; on one still unpaired, such as one whose sibling panel's `@defer` block is still dehydrated, it is dropped and never applied later. The unpaired `tabindex="-1"` keeps focus on a Handle that unpairs at split hydration while keeping it out of the Tab order.

## Considered options

- **The nearest registered panels in document order** (`ɵdocumentOrder`): allows wrapper elements, but with A–H1–B–H2–C and B dehydrated, H1 pairs A with C and a key resizes panels that aren't adjacent; sorting also cost 72–80 `compareDocumentPosition` calls per reset in prototype-1.
- **Queueing a replayed key until the Handle pairs:** applies a stale key at an unrelated later time, after other edits, and keeps state for an event the user may have forgotten.
- **No `tabindex` while unpaired:** removing it moved focus already on the Handle to `body` in Chromium and WebKit (prototype-3 Q1).

## Consequences

Panels and Handles must be element siblings in one flex container, which the CSS recipe already needs; a wrapper element between a Handle and its panel unpairs it. A keyed DOM move that keeps the same registrations isn't observed until the next registration change, so reordering isn't supported. Across a split hydrate boundary a Handle loses its tab stop and values until its neighbour hydrates, and an edit meanwhile writes only mounted panels' sizes over the bound layout, never inventing an absent panel's. A whole Splitter in one hydration block keeps the once-only key replay.

Evidence: prototype-2.md (C2 split hydration, C8 Domino sibling traversal) and prototype-3.md (Q1 replayed keys on an unpaired Handle at phases 101 and 0 in three engines, Q2 an edit with a dehydrated panel) in the 68cb9ffb work evidence; loozo's approval of plan-5 (D6 = A, the unpaired `tabindex="-1"` and the dropped replay) on 2026-12-02.
