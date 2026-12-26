These instructions restate the Origami rules in `packages/origami-ui/AGENTS.md` and apply to `packages/origami-ui/`. They're scoped here in prose, not with an `include`, because an `include` would bring that package's ignored tests back into review.

## Out-of-scope composition

Consumers use an Origami directive either directly in their template or through `hostDirectives`. Two Origami directives on one element are in scope, except the combinations below. Do not report those, nor a consumer directive whose selector co-matches a primitive's on the same element or the import-order provider precedence that would follow from it.

A combination is two parts applied separately, each together with what it composes. A part's own composition is never one: `ogToolbarToggle` brings its own `ogButton`. A wrapper that adds two conflicting parts is one. One part goes inside or around the other instead.

### Both write the same attribute

Angular binds both and whichever writes last wins. A part named here can't share an element with any other Origami part that writes that attribute. A row says nothing about two writers it doesn't name, such as a Tabs Panel and a Collapsible Panel, which both write `hidden` and stay in scope.

| attribute                                            | parts                                                                                                                                    |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `aria-labelledby`                                    | `ogFieldset`, `ogCheckboxGroup`, `ogSliderMultiple`, `ogColorPicker`, `ogColorArea`, `ogColorSwatchGroup`                                |
| `data-disabled`                                      | `ogFieldset`, `ogColorPicker`, `ogColorArea`, `ogColorField`, `ogColorSwatchGroup`, `ogSplitterHandle`, `ogReorderList`, `ogReorderItem` |
| `data-invalid`                                       | `ogFieldset`                                                                                                                             |
| `data-orientation`                                   | `ogSlider`, `ogSliderMultiple`, `ogColorSlider`, `ogSplitter`                                                                            |
| `data-dragging`                                      | `ogColorArea`, `ogSplitter`, `ogSplitterHandle`, `ogReorderList`, `ogReorderItem`                                                        |
| `role`                                               | `ogSliderThumb`, `ogColorSliderThumb`, `ogColorAreaSlider`, `ogSplitterHandle`, `ogCarousel`, `ogReorderStatus`                          |
| `inert`                                              | `ogSplitterPanel`, `ogNavigationMenuPanel`, `ogCarouselSlide`                                                                            |
| `id`                                                 | `ogSplitterPanel`, `ogCarouselViewport`, `ogReorderInstructions`                                                                         |
| `tabindex`                                           | `ogCarouselViewport`, `ogSplitterHandle`                                                                                                 |
| `aria-orientation`, `aria-controls`, `aria-disabled` | `ogSplitterHandle`                                                                                                                       |
| `aria-current`                                       | `ogTocLink`                                                                                                                              |
| `hidden`                                             | `ogTabsIndicator`, `ogToggleGroupIndicator`, `ogRadioGroupIndicator`, which also share the `--og-indicator-*` variables                  |
| the element's content                                | `ogReorderInstructions`, `ogReorderStatus`, also when the template writes it                                                             |

These pairs clash too, on the attributes they share:

- Two input parts that join a field themselves (number field, otp, file field, combobox, query field, password field, autocomplete, colour field), or one of them with `ogFieldControl`.
- An `ogTabsPanel` with a tree root, an `ogTreeItem` or an `ogTreeGroup`.
- An `ogTreeItem` with an `ogCollapsible` or an `ogField`.
- An `ogSplitterPanel` with an `ogSplitterHandle`.
- An `ogColorSwatch` with an `ogColorSwatchItem`.

### Both take the same input

Angular binds one attribute or model to both.

- A root on the host of its own primitive's part, when they share an input: `ogStepper` on `ogStepperStep`, `ogAutocomplete` on `ogAutocompleteItem`, `ogTabs` on `ogTabsPanel`, a tree root on `ogTreeItem`, `ogReorderList` on `ogReorderItem`. Without a shared input it's supported, such as a nested `ogPopover` on its `ogPopoverContent` or an `ogSplitter` on an `ogSplitterPanel`.
- `ogCarousel` with any part that takes `value`.
- Any two of `ogSlider`, `ogSliderMultiple` and `ogColorSlider`; any two of `ogColorPicker`, `ogColorSlider`, `ogColorArea`, `ogColorField` and `ogColorSwatchGroup`; `ogColorArea` with a slider root.

### Both need the same shared part or owner

- `ogButton` with a part that composes it, or two such parts: they share one `ogButton`. A control that needs both is a toolbar variant, such as `ogToolbarToggle`.
- Two roving roots (`ogTabs`, `ogToggleGroupSingle`, `ogToggleGroupMultiple`, `ogToolbar`, `ogRadioGroup`, `ogRating`, `ogTreeSingle`, `ogTreeMultiple`, `ogMenubar`, `ogMenuContent`, `ogColorSwatchGroup`): their items would share one arrow sequence and tab stop.
- `ogAutocomplete` with another root that composes `ogPopover` or with `ogContextMenuTrigger`, and `ogAutocompleteContent` with another Popover Content.
- A root that composes Popover (`ogMenu`, `ogHoverCard`, `ogAutocomplete`) with a Trigger, Anchor or Content that finds its owner through the nearest Popover and belongs to another root: it would take the part from its owner. The root goes beside that element, or inside it when it isn't a button, never between the part and its own root. Its own parts and owner-named parts (the context-menu area's point anchor, the hover card's element Anchor) are supported.
- `ogTreeGroup` with an `ogCollapsiblePanel` or `ogAccordionPanel`, and an `ogCollapsible` on the group's element or between a tree item and its group.

### Nesting

These are unsupported on separate elements too:

- `[formField]` on a slider, area, text field or swatch group inside an `ogColorPicker`, which owns the form binding.
- An `ogColorArea` inside, around or on another pointer surface: another area or a slider Track. A press reaches both.
- An `ogRadioGroupItem` inside an `ogColorSwatchGroup`, and an `ogRadioGroup`, `ogToolbarRadioGroup` or `ogToolbar` between the group and its items.

## Out-of-scope environments

Do not report web-component or shadow-DOM cases (any shadow root, open or closed, slotted content, `delegatesFocus`), nodes from another realm such as an iframe, DOM named-access quirks such as forms or controls named after DOM properties (`<form name="body">`, `<input name="parentNode">`), consumer code that re-enters a primitive mid-event (a focus, blur, click or `openChange` listener that runs while the primitive is still opening, closing or activating and destroys it, replaces its Options or parts, writes its state or moves focus), or a primitive or one of its parts destroyed, removed or remounted mid-flow: during an opening, closing, exit animation, drag or activation, or before its first render. A documented flow that acts after the primitive's result, such as `(select)` opening a Dialog, parts added and removed through `@if` or `@for` while the primitive is at rest, and a destroyed primitive releasing its listeners and observers stay in scope.
