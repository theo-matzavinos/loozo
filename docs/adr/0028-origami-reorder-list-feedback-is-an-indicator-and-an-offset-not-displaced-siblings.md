# Origami Reorder list's feedback is an insertion indicator and an offset, not displaced siblings or a clone

During a pointer drag, the dragged item carries `data-dragging` and `--og-reorder-offset`, its distance from its layout position in pixels, which the consumer applies as `translate`; the item the drop would land beside carries `data-drop="before"` or `"after"`; nothing else moves and no clone renders. The slot is measured from live geometry each frame: the number of other mounted items whose midpoint is above the pointer. Announcements come from an authored `ogReorderStatus` live region whose text the root's `messages` formatters produce, and the keyboard instructions from an authored `ogReorderInstructions` that every Grip names.

## Considered options

- **Shifting the siblings to open a gap** (dnd-kit's sortable strategies, Angular CDK's drop list): writes transforms on elements the consumer owns and needs a strategy per layout.
- **A drag preview clone** (Angular CDK's default preview): duplicates the row's DOM (CDK strips the IDs from the copy), loses its component state and the styles of its context, and is a second copy of the row in the page.
- **Announcing through State only:** every consumer would build its own live region and timing.
- **A live region appended to `<body>`** (Atlassian's Pragmatic drag and drop live-region package): outside the consumer's markup, Dialog's inert background and SSR.

## Consequences

The library writes no inline transform, so the consumer must translate the item by exactly the offset, with no transition and no scaled ancestor, because the drag measures the item's layout as its box less the offset; while dragged the item sets its own `overflow-anchor: none`, so scroll anchoring doesn't follow the translation. Root and items write no role, so a list, a table body or any block works. Instructions and Status are visible-hidden parts the consumer places, and the English defaults are replaced whole to translate.

Evidence: research-1.md §4–5, research-2.md inference 2, copilot-1.md F6, prototype-1 (table rows and rows of different heights in three engines) and the step 6 Firefox anchoring run in the 11af9183 work evidence; loozo's approval of the indicator and offset (A) and the Status part on 2026-12-04.
