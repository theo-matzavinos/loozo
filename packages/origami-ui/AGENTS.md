# origami agent instructions

these add to the root `AGENTS.md`, which holds origami's verification rules.

## origami composition

consumers use an origami directive either directly in their template or through `hostDirectives`. two origami directives on one element are supported, except the combinations below. don't design, test or guard for those, nor for a consumer directive whose selector co-matches a primitive's on the same element or the import-order provider precedence that would follow from it.

a combination is two parts applied separately, each together with what it composes. a part's own composition is never one: `ogToolbarToggle` brings its own `ogButton`. a wrapper that adds two conflicting parts is one. put one part inside or around the other instead. a new primitive adds its names to a row; it gets a new row only for a new cause. its readme lists its own unsupported combinations, and its spec section doesn't repeat them.

### both write the same attribute

angular binds both and whichever writes last wins. a part named here can't share an element with any other origami part that writes that attribute. a row says nothing about two writers it doesn't name.

| attribute                                            | parts                                                                                                                                       |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `aria-labelledby`                                    | `ogFieldset`, `ogCheckboxGroup`, `ogSliderMultiple`, `ogColorPicker`, `ogColorArea`, `ogColorSwatchGroup`                                   |
| `data-disabled`                                      | `ogFieldset`, `ogColorPicker`, `ogColorArea`, `ogColorField`, `ogColorSwatchGroup`, `ogSplitterHandle`, `ogReorderList`, `ogReorderItem`    |
| `data-invalid`                                       | `ogFieldset`                                                                                                                                |
| `data-orientation`                                   | `ogSlider`, `ogSliderMultiple`, `ogColorSlider`, `ogSplitter`                                                                               |
| `data-dragging`                                      | `ogColorArea`, `ogSplitter`, `ogSplitterHandle`, `ogReorderList`, `ogReorderItem`                                                           |
| `role`                                               | `ogSliderThumb`, `ogColorSliderThumb`, `ogColorAreaSlider`, `ogSplitterHandle`, `ogCarousel`, `ogReorderStatus`                             |
| `inert`                                              | `ogSplitterPanel`, `ogNavigationMenuPanel`, `ogCarouselSlide`                                                                               |
| `id`                                                 | `ogSplitterPanel`, `ogCarouselViewport`, `ogReorderInstructions`, `ogTabs`, `ogTabsList`, `ogTabsTrigger`, `ogTabsPanel`, `ogTabsIndicator` |
| `tabindex`                                           | `ogCarouselViewport`, `ogSplitterHandle`                                                                                                    |
| `aria-orientation`, `aria-controls`, `aria-disabled` | `ogSplitterHandle`                                                                                                                          |
| `aria-current`                                       | `ogTocLink`                                                                                                                                 |
| `hidden`                                             | `ogTabsIndicator`, `ogToggleGroupIndicator`, `ogRadioGroupIndicator`                                                                        |
| the element's content                                | `ogReorderInstructions`, `ogReorderStatus`, also when the template writes it                                                                |

these pairs clash too, on the attributes they share:

- two input parts that join a field themselves (number field, otp, file field, combobox, query field, password field, autocomplete, colour field), or one of them with `ogFieldControl`.
- an `ogTabsTrigger` with `ogButton` or any part that composes it. both set the button's disabled state.
- an `ogTabs` with a roving root listed below. they can share orientation or selection bindings and compete for keyboard navigation.
- an `ogTabsPanel` with a tree root, an `ogTreeItem` or an `ogTreeGroup`.
- an `ogTreeItem` with an `ogCollapsible` or an `ogField`.
- an `ogSplitterPanel` with an `ogSplitterHandle`.
- an `ogColorSwatch` with an `ogColorSwatchItem`.

### both take the same input

angular binds one attribute or model to both.

- a root on the host of its own primitive's part, when they share an input: `ogStepper` on `ogStepperStep`, `ogAutocomplete` on `ogAutocompleteItem`, `ogTabs` on `ogTabsPanel`, a tree root on `ogTreeItem`, `ogReorderList` on `ogReorderItem`. without a shared input it's supported, such as a nested `ogPopover` on its `ogPopoverContent` or an `ogSplitter` on an `ogSplitterPanel`.
- `ogCarousel` with any part that takes `value`.
- any two of `ogSlider`, `ogSliderMultiple` and `ogColorSlider`; any two of `ogColorPicker`, `ogColorSlider`, `ogColorArea`, `ogColorField` and `ogColorSwatchGroup`; `ogColorArea` with a slider root.

### both need the same shared part or owner

- `ogButton` with a part that composes it, or two such parts: they share one `ogButton`. a control that needs both is a toolbar variant, such as `ogToolbarToggle`.
- two roving roots (`ogToggleGroupSingle`, `ogToggleGroupMultiple`, `ogToolbar`, `ogRadioGroup`, `ogRating`, `ogTreeSingle`, `ogTreeMultiple`, `ogMenubar`, `ogMenuContent`, `ogColorSwatchGroup`): their items would share one arrow sequence and tab stop.
- `ogAutocomplete` with another root that composes `ogPopover` or with `ogContextMenuTrigger`, and `ogAutocompleteContent` with another Popover Content.
- a root that composes Popover (`ogMenu`, `ogHoverCard`, `ogAutocomplete`) with a Trigger, Anchor or Content that finds its owner through the nearest Popover and belongs to another root: it would take the part from its owner. the root goes beside that element, or inside it when it isn't a button, never between the part and its own root. its own parts and owner-named parts (the context-menu area's point anchor, the hover card's element Anchor) are supported.
- `ogTreeGroup` with an `ogCollapsiblePanel` or `ogAccordionPanel`, and an `ogCollapsible` on the group's element or between a tree item and its group.

### nesting

these are unsupported on separate elements too:

- `[formField]` on a slider, area, text field or swatch group inside an `ogColorPicker`, which owns the form binding.
- an `ogColorArea` inside, around or on another pointer surface: another area or a slider Track. a press reaches both.
- an `ogRadioGroupItem` inside an `ogColorSwatchGroup`, and an `ogRadioGroup`, `ogToolbarRadioGroup` or `ogToolbar` between the group and its items.

## origami fringe cases

don't design, fix, test or guard for web-component and shadow-DOM cases (any shadow root, open or closed, slotted content, `delegatesFocus`), nodes from another realm such as an iframe, DOM named-access quirks such as forms or controls named after DOM properties (`<form name="body">`, `<input name="parentNode">`), consumer code that re-enters a primitive mid-event (a focus, blur, click or `openChange` listener that runs while the primitive is still opening, closing or activating and destroys it, replaces its Options or parts, writes its state or moves focus), or a primitive or one of its parts destroyed, removed or remounted mid-flow: during an opening, closing, exit animation, drag or activation, or before its first render. a documented flow that acts after the primitive's result, such as `(select)` opening a Dialog, parts added and removed through `@if` or `@for` while the primitive is at rest, and a destroyed primitive releasing its listeners and observers stay in scope. the package readme's "Limitations" states these limits once, for every primitive. don't repeat them in a primitive's readme, spec section or comments. comments that already state one keep it. add a line there only when that primitive differs, such as a write its listener may still make. answer review findings about them with that limit: don't fix.
