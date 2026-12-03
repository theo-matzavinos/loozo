# Origami Splitter's root owns one layout record keyed by panel, rendered through a custom property

`ogSplitter` owns one `layout: Readonly<Record<string, number>>` model in percent, keyed by each panel's `value`, else its `id`. Every user edit is one `set` of the effective layout (the record's own entries overlaid with every mounted panel's size), and a finished edit emits `layoutCommit` with that layout, once per key that wrote and once per drag that wrote, as Slider's `valueCommit` does. A panel's size is its own finite entry, else its required `defaultSize`, read from the nearest root above its own element, so the server renders a saved layout in any hydration block and an `ogSplitter` on a panel's element nests. Sizes reach CSS only as the unitless `--og-splitter-size` on each panel; the consumer writes `flex`. The record is never normalized or pruned, so entries for unmounted panels survive a save. It's a new `/splitter` entry point.

## Considered options

- **A `size` model per panel:** natural for one panel, but a resize writes two models, so the first `sizeChange` handler sees half a resize and a reset written there is overwritten by the second write; replacement Options can make the two disagree.
- **A layout array in DOM order** (Zag, Spartan): conditional panels shift every index, so a saved layout lands on the wrong panel.
- **Inline `flex` on each panel** (Zag, React Resizable Panels): works with no CSS, but an inline style beats consumer classes and departs from SPEC section 2's consumer-owned styling.
- **A commit with no payload:** an unbound root's layout would be reachable only through State.
- **Normalizing sizes to 100:** a write the consumer didn't make, which would also drop the entries of unmounted panels.

## Consequences

Persistence is one JSON value and `layout.set({})` resets to defaults, but a panel that is saved needs an authored `value`: a generated `id` names one rendered instance. Every panel states a `defaultSize`, also when a saved layout supplies it, and a composer through `hostDirectives` must expose it. The first edit records every mounted panel's effective size, so a later change to a `defaultSize` shows only after its entry is cleared. A consumer that replaces the layout inside `layoutChange` finds its replacement in the commit only once it has reached the root, so it saves its own value, as with Slider. A panel without the CSS recipe doesn't resize, and chrome on the panel element itself stops it shrinking to its size. Duplicate keys share one entry, unchecked.

Evidence: research-1.md, prototype-1.md (SSR boxes before and after eager and incremental hydration in three engines) and prototype-2.md (C1 saved layout on the server, C5 commit payload and the handler reset) in the 68cb9ffb work evidence; loozo's approval of plan-5 (D1 = B, D2 = A, D3 = A, D4 = A) and the `layoutCommit` State name on 2026-12-02.
