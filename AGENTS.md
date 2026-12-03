# agent instructions

## breaking changes

origami-ui and fold-ui publish `0.0.x` versions and Launch `0.x` versions since 0.1.0; none of them owes compatibility before 1.0. the router and Launch each follow semantic versioning from their own 1.0.0: each one's `SPEC.md` "Stability" section is its public contract.

- change any public API, contract or behavior when it improves the design, the router's and Launch's after their 1.0 included. don't seek approval or flag a change as risky merely because it breaks. the design itself still needs loozo's approval before implementation, like any interface change.
- don't add deprecations, compatibility shims, aliases, fallbacks for old shapes or migration notes, in the router and Launch after their 1.0 too. update every in-repo caller, example, doc and spec in the same change.
- changes don't bump versions; Publish picks the bump. a break in a `0.0.x` package ships in its next `0.0.x`, a break in Launch on `0.x` in its next minor, and a break in the router or Launch from its 1.0.0 in its next major. mark every break with `!`. Publish refuses a bump below what the commit subjects since the last release need: from 1.0, `!` needs a major and `feat` a minor; on `0.x`, `!` needs a minor. a subject counts toward each package it touches, except one whose scope names another package: `fix(angular-launch)!:` doesn't count toward the router, even when it edits the router's docs or bench. scope a change to the package whose behavior it changes, or split it.
- Launch pins the router exactly, so a pin move sets a floor on Launch's next release: while Launch is on `0.x`, a router minor or major makes it a minor; from Launch 1.0.0, a router minor makes it at least a minor, and a router major or a move of its `@tanstack/angular-query` peer range to a new major makes it a major. Publish enforces these floors.

## origami composition

consumers use an origami directive either directly in their template or through `hostDirectives`. don't design, test or guard for a consumer directive whose selector co-matches a primitive's on the same element, or for the import-order provider precedence that would follow from it.

two origami directives co-applied to one element in a template stay in scope, except `ogButton` next to a button primitive (a directive that composes `ogButton`), or two button primitives: that's unsupported: angular shares one `ogButton` between them and only one part's options reach it. a control that needs two of them is a toolbar variant, such as `ogToolbarToggle` or `ogToolbarPopoverTrigger`. don't design, test or guard for co-applied button primitives. the same goes for `ogTocLink` next to another part that binds `aria-current`, such as `ogPaginationLink`: one attribute can't carry both marks, so the pair is unsupported. so is a selection Indicator (`ogTabsIndicator`, `ogToggleGroupIndicator`, `ogRadioGroupIndicator`) next to another Indicator or any part that binds `hidden`, such as a Tabs or Collapsible Panel, directly or through `hostDirectives`: one element has one `hidden` and one set of `--og-indicator-*` variables. so are two origami input parts that join a field themselves (the number field, otp, file field, combobox, query field, password field and autocomplete inputs), or one of them with `ogFieldControl`, on one element: both write the element's `id` and `aria-invalid`, and for otp and password its `type`. so are two roving roots, the directives that provide a roving focus on their own element (`ogTabs`, `ogToggleGroupSingle`, `ogToggleGroupMultiple`, `ogToolbar`, `ogRadioGroup`, `ogRating`, `ogTreeSingle`, `ogTreeMultiple`, `ogMenubar` and `ogMenuContent`), co-applied to one element: the element has one `role` and one roving registry, so their items share one arrow sequence and tab stop. don't design, test or guard for co-applied roving roots. the same goes for a tree root co-applied with an `ogTabsPanel`: their `value`, `role` and tab stop collide, and for an `ogTreeItem` co-applied with an `ogTabsPanel`, whose `value`, `role` and `data-selected` collide; nest one inside the other.

a nested root on the host of a part of the same primitive whose inputs share a name with the root's, such as `ogStepper` on an `ogStepperStep` (`value`, `disabled`), `ogAutocomplete` on an `ogAutocompleteItem` (`value`, `disabled`), `ogTabs` on an `ogTabsPanel` (`value`) or a tree root (`ogTreeSingle`, `ogTreeMultiple`) on an `ogTreeItem` (`value`), is also unsupported: angular binds one attribute to both. a nested flow goes inside the part's element. a pair without colliding inputs, such as a nested `ogPopover` on its own `ogPopoverContent`'s host, stays in scope. don't design, test or guard for it; the primitive's readme or spec says so in one line.

an `ogFieldset` co-applied with another origami part that writes `aria-labelledby`, `data-disabled` or `data-invalid` on the same element, such as an `ogStepperStep`, an `ogCollapsible`, an `ogField` or a tree root, is also unsupported: each binds the attribute and whichever writes last wins. the fieldset goes inside the part's element. don't design, test or guard for it; fieldset's readme and spec say so in one line.

an `ogCheckboxGroup` co-applied with another origami part that writes `aria-labelledby` on the same element, such as an `ogCollapsiblePanel`, an `ogTabsPanel` or a tree root, is also unsupported: both bind the group's name and whichever writes last wins. the group goes inside the part's element. don't design, test or guard for it; checkbox group's readme and spec say so in one line.

a slider root (`ogSlider`, `ogSliderMultiple` or `ogColorSlider`, which composes `ogSlider`) co-applied with another origami part that writes `data-orientation` on the same element, such as an `ogTabs` root, an `ogTabsTrigger`, `ogTabsPanel` or `ogTabsIndicator`, a ToggleGroup root or `ogToggleGroupIndicator`, an `ogToolbar` or an `ogScrollAreaScrollbar`, is also unsupported: both bind the attribute and whichever writes last wins. the slider goes inside the part's element. don't design, test or guard for it; slider's readme and spec say so in one line.

a slider Thumb (`ogSliderThumb` under either root, or `ogColorSliderThumb`) co-applied with another origami part that writes `role` on the same element, such as an `ogTooltipContent` or an `ogTabsTrigger`, is also unsupported: both write the role and whichever writes last wins. the Thumb goes inside the part's element. don't design, test or guard for it; slider's readme and spec say so in one line.

an `ogSliderMultiple` co-applied with another origami part that writes `aria-labelledby` on the same element, such as an `ogCollapsiblePanel`, an `ogTabsPanel` or an `ogFieldset`, is also unsupported: both bind the group's name and whichever writes last wins. so are `ogSlider` and `ogSliderMultiple` on one element, and `ogColorSlider` with either. the slider goes inside the part's element. don't design, test or guard for them; slider's readme and spec say so in one line each.

an `ogColorPicker` co-applied with another origami part that writes `aria-labelledby` on the same element, such as an `ogCollapsiblePanel`, an `ogTabsPanel`, an `ogFieldset`, an `ogCheckboxGroup` or a tree root, is also unsupported: both bind the group's name and whichever writes last wins. so is `[formField]` on an `ogColorSlider` inside an `ogColorPicker`: the picker owns the colour and its form binding. so are `ogColorPicker` and `ogColorSlider` on one element, whose `value` and `disabled` inputs collide; the slider goes inside the picker. the picker goes inside the part's element. don't design, test or guard for them; color's readme and spec say so in one line each.

splitter parts co-applied with another origami part that writes the same host attribute are also unsupported: a splitter root (`ogSplitter`) or `ogSplitterHandle` with a slider root (`ogSlider`, `ogSliderMultiple` or `ogColorSlider`, which composes `ogSlider`), or an `ogSplitter` with an `ogSplitterHandle`, which both write `data-dragging`; a splitter root with another `data-orientation` writer, such as an `ogTabs` root, an `ogTabsPanel`, a ToggleGroup root or an `ogToolbar`; an `ogSplitterPanel` with another part that writes `id` or `inert`, or with an `ogSplitterHandle`; and an `ogSplitterHandle` with another part that writes `role`, `tabindex`, `aria-orientation`, `aria-controls`, `aria-disabled` or `data-disabled`, such as a slider Thumb or a button part. whichever writes last wins. the splitter goes inside the part's element, or the part inside a panel. an `ogSplitter` on an `ogSplitterPanel`'s element is a supported nested root. don't design, test or guard for it; splitter's readme and spec say so in one line.

a root that composes Popover (`ogMenu`, `ogHoverCard`, `ogAutocomplete`) co-applied with a Popover part that finds its owner through the nearest Popover (a Trigger, Anchor or Content, directly or through a composing part such as `ogMenuContent`) and belongs to another root is also unsupported: the root takes the part from its owner. the root goes inside or around that part's element. owner-named parts (the context-menu area's point anchor, the hover card's element Anchor) and the root's own parts stay in scope. don't design, test or guard for it; popover's spec section 10 and the hover card's readme and spec say so in one line.

an `ogAutocomplete` co-applied with another root that composes `ogPopover` (`ogPopover`, `ogCombobox`, `ogComboboxMultiple`, `ogQueryField`, `ogMenu`, `ogHoverCard`) or with `ogContextMenuTrigger`, and an `ogAutocompleteContent` co-applied with another Popover Content composer, are also unsupported: angular merges the shared `ogPopover` host directive, so both would drive one Popover, and the context-menu area and the autocomplete root provide the element's one Popover boundary. put one inside or around the other. don't design, test or guard for it; autocomplete's readme and spec say so in one line.

an `ogTreeGroup` co-applied with an `ogCollapsiblePanel` or an `ogAccordionPanel` is also unsupported: angular installs one collapsible panel there, registered with the nearest collapsible (the tree item's), so the other owner gets no panel. so is an `ogCollapsible` (or a composer of it) on the `ogTreeGroup`'s host or on any element between a tree item and its group: it owns the group's panel and hides children the tree still counts as visible. so is an `ogTreeGroup` co-applied with an `ogTabsPanel`, whose `hidden`, `id` and `role` bindings conflict with the group's. nest one inside the other. don't design, test or guard for it; tree's readme and spec say so in one line.

an `ogNavigationMenuPanel` co-applied with another origami part that writes `inert` on the same element, a Popover-family Content such as `ogPopoverContent`, `ogTooltipContent` or `ogHoverCardContent`, directly or through a composing part such as `ogMenuContent`, is also unsupported: both write the element's `inert` and whichever writes last wins. the panel goes around that part's element. don't design, test or guard for it; the navigation menu's readme and spec say so in one line.

## origami fringe cases

don't design, fix, test or guard for web-component and shadow-DOM edge cases (closed shadow roots, slotted content in a shadow-root host, `delegatesFocus`), nodes from another realm such as an iframe, or DOM named-access quirks such as forms or controls named after DOM properties (`<form name="body">`, `<input name="parentNode">`). document a fringe case in one line where its readme or spec section owns the behavior instead. disposition review findings about them the same way: document, don't fix.

## origami verification

the commit and release gates run in CI, not on loozo's machine. match the run to the moment:

- while iterating, in fix rounds and for mutation checks: `pnpm test` plus the changed primitive's cases, selected by their `acceptance/CASES.md` letter across every spec (`pnpm run test:focus -g '\bN\d+\b'` for tooltip). add the letters of every primitive that composes it: popover's floating, layer and intent pieces add tooltip, presence adds collapsible, accordion, popover and tooltip, the roving core adds tabs, toggle group, toolbar and radio group, `ogButton` adds every button part, and `/utils` adds everything. run them in the other two engines too when focus, pointer or geometry behavior changed (`ORIGAMI_MATRIX_TARGET=development-eager ORIGAMI_BROWSER=<engine> pnpm run acceptance:test -g …`), and under `development-incremental` when hydration behavior changed.
- at sign-off, after the reviews are clean: push the slice's pull request. its `origami-commit-gate` check runs `test:commit`; the slice is signed off when it and `checks` pass. never run `test:commit` or `test:full` locally.
- before a release: the Release gate workflow runs `test:full`'s steps, split across parallel jobs, on every push to `main`, and Publish refuses an Origami release unless it passed on the commit being released.

local browser and AOT build steps take a machine-wide lock (`packages/origami-ui/tests/acceptance/gate-lock.sh`), so a run started while another holds it waits instead of contending; never bypass it. don't overlap two runs in one checkout: they share its scratch consumer and evidence.

the Screen reader workflow records what NVDA and VoiceOver are asked to say during Toast's scenarios. dispatch it when an assistive-technology question needs evidence; it's optional, never a gate, and runs only in CI: local screen-reader runs are unsupported.

## pull requests

each signed-off slice ships as its own pull request into `main`; a slice that depends on an unmerged one stacks on its branch and is rebased onto `main` once that one merges. commits on the branch keep their attribution trailers. the pull request title becomes `main`'s commit subject, so it's a conventional commit subject. merge only when loozo says so, and only with `gh pr merge <number> --squash --subject "<title> (#<number>)" --body ""`, which keeps `Co-Authored-By` trailers off `main`.

## macroscope

`.macroscope/correctness/` restates the breaking-change, Origami composition and fringe-case rules above for Macroscope's review, which doesn't read this file. update it in the same change when those rules change.

## readmes

each readme documents only its own scope:

- `README.md` (repo root): the monorepo as a whole.
- `packages/angular-router/README.md` and `packages/angular-launch/README.md`: their library.
- `packages/origami-ui/README.md`: origami as a whole.
- `packages/origami-ui/<primitive>/README.md`: that primitive.

put content in the readme that owns it and link to it from a parent readme instead of repeating it.

`packages/origami-ui/<primitive>/DESIGN.md` holds that primitive's design map, as `packages/origami-ui/SPEC.md` "Adding a primitive" describes: ownership and read timing only. Usage belongs in the readme and the contract in the spec. Update the map in the same change whenever ownership or read timing changes.
