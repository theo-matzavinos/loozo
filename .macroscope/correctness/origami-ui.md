These instructions restate the Origami rules in `AGENTS.md` at the repository root and apply to `packages/origami-ui/`. They're scoped here in prose, not with an `include`, because an `include` would bring that package's ignored tests back into review.

## Out-of-scope composition

Consumers use an Origami directive either directly in their template or through `hostDirectives`. Do not report:

- a consumer directive whose selector co-matches a primitive's on the same element, or the import-order provider precedence that would follow from it
- two button primitives co-applied to one element, or `ogButton` co-applied next to a button primitive (a directive that composes `ogButton`); Angular shares one `ogButton` between them, and this is unsupported by design
- a nested root on the host of a part of the same primitive whose inputs share a name with the root's, such as `ogStepper` on an `ogStepperStep` (`value`, `disabled`), `ogTabs` on an `ogTabsPanel` (`value`) or a tree root (`ogTreeSingle`, `ogTreeMultiple`) on an `ogTreeItem` (`value`); Angular binds one attribute to both, and a nested flow goes inside the part's element instead. A pair without colliding inputs, such as a nested `ogPopover` on its own `ogPopoverContent`'s host, is in scope
- `ogTocLink` co-applied with another part that binds `aria-current`, such as `ogPaginationLink`; one attribute can't carry both marks, and this is unsupported by design
- an `ogFieldset` co-applied with another Origami part that writes `aria-labelledby`, `data-disabled` or `data-invalid` on the same element, such as an `ogStepperStep`, an `ogCollapsible`, an `ogField` or a tree root; each binds the attribute and whichever writes last wins, so the fieldset goes inside the part's element instead
- an `ogCheckboxGroup` co-applied with another Origami part that writes `aria-labelledby` on the same element, such as an `ogCollapsiblePanel`, an `ogTabsPanel` or a tree root; both bind the group's name and whichever writes last wins, so the group goes inside the part's element instead
- two Origami input parts that join a Field themselves (the number field, OTP, file field, Combobox, query field and password field Inputs), or one of them with `ogFieldControl`, co-applied to one element; both write the element's `id` and `aria-invalid`, and for OTP and password its `type`, and this is unsupported by design
- a selection Indicator (`ogTabsIndicator`, `ogToggleGroupIndicator`, `ogRadioGroupIndicator`) co-applied with another Indicator or with any part that binds `hidden`, such as a Tabs or Collapsible Panel, directly or through `hostDirectives`; one element has one `hidden` and one set of `--og-indicator-*` variables, and this is unsupported by design
- a slider root (`ogSlider`) co-applied with another Origami part that writes `data-orientation` on the same element, such as an `ogTabs` root, an `ogTabsTrigger`, `ogTabsPanel` or `ogTabsIndicator`, a ToggleGroup root or `ogToggleGroupIndicator`, an `ogToolbar` or an `ogScrollAreaScrollbar`; both bind the attribute and whichever writes last wins, so the slider goes inside the part's element instead
- two roving roots, the directives that provide a roving focus on their own element (`ogTabs`, `ogToggleGroupSingle`, `ogToggleGroupMultiple`, `ogToolbar`, `ogRadioGroup`, `ogRating`, `ogTreeSingle`, `ogTreeMultiple`, `ogMenubar` and `ogMenuContent`), co-applied to one element; the element has one `role` and one roving registry, so their items share one arrow sequence and tab stop, and this is unsupported by design
- a root that composes Popover (`ogMenu`, `ogHoverCard`) co-applied with a Popover part that finds its owner through the nearest Popover (a Trigger, Anchor or Content, directly or through a composing part such as `ogMenuContent`) and belongs to another root; the root takes the part from its owner, and this is unsupported by design. Owner-named parts (the context-menu area's point anchor, the Hover card's element Anchor) and the root's own parts stay in scope
- a tree root (`ogTreeSingle`, `ogTreeMultiple`) co-applied with an `ogTabsPanel`; their `value`, `role` and tab stop collide, and this is unsupported by design
- an `ogTreeItem` co-applied with an `ogTabsPanel`; their `value`, `role` and `data-selected` collide, so one goes inside the other instead, and this is unsupported by design
- an `ogTreeGroup` co-applied with an `ogCollapsiblePanel` or an `ogAccordionPanel`, which share one Collapsible Panel registered with the tree item, so the other owner gets no Panel, or with an `ogTabsPanel`, whose `hidden`, `id` and `role` bindings conflict with the Group's; one goes inside the other instead, and this is unsupported by design
- an `ogCollapsible` (or a composer of it) on an `ogTreeGroup`'s host or on any element between a tree item and its Group; it owns the Group's Panel and hides children the Tree still counts as visible, and this is unsupported by design

Other Origami directives co-applied to one element are in scope.

## Out-of-scope environments

Do not report web-component or shadow-DOM edge cases (closed shadow roots, slotted content in a shadow-root host, `delegatesFocus`), nodes from another realm such as an iframe, or DOM named-access quirks such as forms or controls named after DOM properties (`<form name="body">`, `<input name="parentNode">`).
