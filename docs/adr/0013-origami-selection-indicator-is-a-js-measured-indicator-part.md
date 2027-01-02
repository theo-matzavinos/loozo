# Origami's selection indicator is a JavaScript-measured Indicator part, not CSS anchor positioning or variables on the group root

ToggleGroup and RadioGroup mark their selected item for a sliding underline or pill through a part of their own, `ogToggleGroupIndicator` and `ogRadioGroupIndicator`: an empty element the consumer styles, on which Origami writes the selected item's box as `--og-indicator-left`, `--og-indicator-top`, `--og-indicator-width` and `--og-indicator-height` relative to the Indicator's parent, plus `pointer-events: none`, and owns `hidden`. It measures after every application render and in the frame after a ResizeObserver or window resize, so a `dir` flip, an orientation switch or a keyed reorder that resizes nothing still moves it. Owning `hidden` lets Origami write the variables and reveal the element in one task, so a geometry transition never animates the first appearance in from a corner.

## Tabs

Tabs retains the optional Indicator part. Zag now owns its geometry, observation and transitions, so Tabs has no Origami measurement registry. Mount the Indicator with the List and use CSS for visibility. Angular checks the List direction after render because switching direction can move every Trigger without resizing any of them. Inserting or reordering Triggers without resizing an observed box can still leave the mark behind. Keeping Zag's lifecycle avoids maintaining a second observer implementation.

## Considered options

- **CSS anchor positioning, documented only**: every engine in the gate supports `anchor-name`, `anchor-scope` and `anchor()`, and the first paint is right before hydration. Firefox 155 snapped instead of animating on every variant tried and placed the indicator 203 px off its item in a right-to-left scroller, so the one behavior consumers want from an indicator, sliding, would differ by engine.
- **Variables on the List or group root, no new part**: no new directives, but the root's inline style would be shared between Origami and the consumer, and nothing could hide the consumer's `::after` or element until the first measurement, so a transitioned indicator would slide in from the origin at hydration unless every consumer added a "measured" rule; Zag fixed exactly that bug with a hidden gate.
- **Re-measuring on tracked signals and ResizeObserver only**: misses a live `dir` change on an ancestor, a same-size orientation switch and a keyed reorder, which resize nothing.

## Consequences

Each of the two entry points gains one public directive with no inputs, Options or State; the registry (`ɵOrigamiSelectionItems`) and measurer (`ɵattachSelectionIndicator`) are package-private in `/collection`, and each group's typed Context owns its registry. Every application render costs one geometry read per Indicator; groups without an Indicator measure nothing. The server renders the Indicator hidden, so a flash-free first paint is the consumer's CSS on the selected item while the Indicator is hidden. A change made outside Angular that resizes nothing, with no render and no window resize, stays stale until the next one. An Indicator co-applied with another Indicator or with a part that binds `hidden` is unsupported.

Evidence: prototype-1.md #2 (Firefox snapping), #5 (geometry by engine and the RTL scroller offset), #6 (unchanged-size direction change missed without a render trigger) and #7 (first appearance in place), geometry-probe-2.md, cost-probe-1.md and plan-4.md in the 4bcadc28 work evidence; loozo's approval of plan-4 on 2026-11-29.
