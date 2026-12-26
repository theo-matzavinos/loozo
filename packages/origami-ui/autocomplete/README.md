# Autocomplete

An Autocomplete is a text input with a list of suggestions or actions under it. Its value is whatever is typed: picking a suggestion fills the text in, and nothing ever reverts what you typed. The list is a popup, a [Popover](../popover/README.md) shown in the browser's top layer, or an inline list in the page, such as a command palette's in a Dialog. To choose one value from a fixed set of options, use [Combobox](../combobox/README.md) instead.

[src/autocomplete/fruit-search.ts](../snippets/src/autocomplete/fruit-search.ts "playground")

| Part                    | Configuration                                                                                                 |
| ----------------------- | ------------------------------------------------------------------------------------------------------------- |
| `ogAutocomplete`        | `value` model (default `""`), `disabled` (default `false`), `autoHighlight` (default `false`)                 |
| `ogAutocompleteInput`   | `id` (default generated); a native `<input>`                                                                  |
| `ogAutocompleteContent` | the popup list: `id` (default generated), `side` (`"block-end"`), `align` (`"start"`), `gap` (`0`, in CSS px) |
| `ogAutocompleteList`    | the inline list: `id` (default generated)                                                                     |
| `ogAutocompleteItem`    | `value` (default `null`), `disabled` (default `false`), `id` (default generated), `chosen` output             |

Put the input and one list, Content or List, inside the root, and the items inside the list. The root emits `submitted` with the text when Enter is pressed with nothing highlighted.

## You filter, and you mount the list

The Autocomplete doesn't filter: typing writes `value`, and you render only the items that match it. A row hidden with CSS or `[hidden]` is still an item that can be highlighted and chosen, so leave it out of the template instead.

To refuse an edit, such as a digit in a letters-only field, write the previous text back from `valueChange`: the input shows it again, but the caret moves to the end and, in some browsers, Undo loses the edit. To keep both, cancel the edit in a `beforeinput` listener where it's cancelable.

Typing non-empty text asks for a list: `state.open()` turns true. It turns false after emptying the input, a choice, Enter, Escape, Tab, focus moving to another element, a click outside a popup, or disabling. Mount the list by it, or keep the list mounted:

```html
<div ogAutocomplete #ac="ogAutocomplete" [(value)]="text">
  <input ogAutocompleteInput aria-label="Search fruit" />
  @if (ac.state.open()) {
  <div ogAutocompleteContent>
    @for (fruit of matches(); track fruit) {
    <div ogAutocompleteItem [value]="fruit">{{ fruit }}</div>
    }
  </div>
  }
</div>
```

`state.open()` is the request for a list, not whether one shows (unlike Combobox's): a list behind `@if` can't show before it mounts. The input's `aria-expanded` tells whether a list is actually shown. There's no `open` input, so you can't open or close it from code. An inline List shows whenever it's mounted, so to show one on another condition, mount it on that condition, such as `@if (ac.state.open() || recent().length)`. Popup Content shows only while the request stands, however it's mounted.

- An `@if`-gated popup is removed at once when the request ends, so it has no exit animation. Keep Content mounted, as in the playground at the top, to run one.
- An empty popup still shows. Render a "No results" row, or gate the list on your results too: `@if (ac.state.open() && matches().length)`.
- An always-mounted inline List always shows: that's a command palette's list.

## Choosing

An item is chosen by Enter while it's highlighted, or by a click.

- An item with a `value` writes it as the text, then the request ends, then its `chosen` emits. `chosen` runs last, so its listener reads the new text, and the input already shows it: calling `form.requestSubmit()` from `chosen` submits the chosen text. A `valueChange` that rewrites a parent signal bound one-way by `[value]` reaches the input only on a later render, after `chosen`; to submit a normalized text, put it in the item's `value`.
- An item without a `value` keeps the text: it's an action, such as a command, that runs from `chosen`.
- A disabled item is skipped by the arrows and the pointer and can't be chosen.

Don't make an item a link: it would navigate natively on a click and again from your `chosen`. Navigate from `chosen` instead. While new results load, clear or disable the stale rows: a rendered row can be chosen.

## Keyboard

Focus stays in the input; the arrows and the pointer move a highlight through the items, which the input names with `aria-activedescendant`. A press on a text field inside a list, such as a nested Autocomplete's input, still focuses that field; the input then blurs and its request ends, so keep such a field in a list that stays shown, or beside it.

| Key                | What it does                                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------------- |
| ArrowDown, ArrowUp | Ask for a list and highlight its first or last enabled item; then move through the items, without wrapping    |
| Alt+ArrowDown      | Ask for a list without highlighting anything                                                                  |
| Alt+ArrowUp        | End the request                                                                                               |
| PageDown, PageUp   | Move ten items while a list shows                                                                             |
| Enter              | Choose the highlighted item; with none, end the request, emit `submitted` and let the browser submit the form |
| Escape             | Close the popup; otherwise end the request and let Escape go on, so it also closes an enclosing Dialog        |
| Tab                | End the request and move on                                                                                   |

An opening arrow on a list that isn't mounted yet highlights its row once the list renders, a frame later. Home, End, Left, Right and Space edit the text as in any input, and Shift with an arrow or page key keeps the browser's default. Keys with Ctrl or Meta, keys already `defaultPrevented` and keys during IME composition are ignored; Alt counts only with ArrowDown and ArrowUp. During a composition nothing can be chosen, and a `value` you write waits until it ends, when text the user commits can replace it. A held Enter doesn't repeat.

Focus falling to nothing, as when the user switches to another window or a script calls the input's `blur()`, keeps the request.

## Highlighting the first item

With `autoHighlight`, the first enabled item is highlighted while a list shows, so Enter chooses it: what a command palette wants. Each edit starts over from the first item, and so do new results, a reorder or an insertion ahead. Once the arrows or the pointer move the highlight, it stays on that item while it's there and enabled. On a search box, `autoHighlight` makes Enter fill in a suggestion instead of submitting what you typed, so it's off by default.

[src/autocomplete/command-suggestions.ts](../snippets/src/autocomplete/command-suggestions.ts "both")

## Command palette

A palette is an always-shown inline List in a Dialog. Clear the query when the Dialog opens and mount the Autocomplete while the Dialog's Content is open, so each opening starts from an empty query and the first command, however the last one closed:

[src/autocomplete/command-palette.ts](../snippets/src/autocomplete/command-palette.ts "both")

- One Escape closes the palette's Dialog: an inline List has no layer of its own. To make Escape close only the list, use popup Content, which takes the key.
- Group rows with `role="group"` and a `role="presentation"` heading named by `aria-labelledby`; a `role="separator"` isn't allowed in a listbox.
- Announce "No commands found" and result counts yourself, with a `role="status"` element.
- An inline List that stays mounted keeps its highlight, also when you reset `value` from code. Mounting the Autocomplete with the Dialog, as above, starts each opening fresh.

## Forms

The text is the value, so a native form submits it under the input's `name`, before and after hydration, with no Angular submit handler:

```html
<form action="/search" role="search">
  <div ogAutocomplete #ac="ogAutocomplete" [formField]="form.q">
    <input ogAutocompleteInput name="q" required aria-label="Search docs" />
    @if (ac.state.open()) {
    <div ogAutocompleteContent>
      @for (s of suggestions(); track s) {
      <div ogAutocompleteItem [value]="s">{{ s }}</div>
      }
    </div>
    }
  </div>
  <button type="submit">Search</button>
</form>
```

- `[formField]` on the root binds the text, writes `disabled` and marks the field touched when focus leaves the input; `focusBoundControl()` focuses the input. `reset("")` clears the text; a plain `reset()` keeps it.
- A native `<button type="reset">` resets the input's text without an `input` event, so `value` keeps the old text and `submitted` would emit it, as with Signal Forms' own native inputs. Reset from your own button instead: `form.q().reset("")`, or write the value you bind.
- While the field is readonly, the input is readonly: the arrows still show and highlight suggestions, but Enter on a highlighted one is prevented and writes nothing, and a click writes nothing. Enter with nothing highlighted still emits `submitted` and submits.
- The browser validates a native submission with native constraints, such as `required` on the input, not with your Signal Forms rules.
- An Enter pressed before hydration submits the form natively. With an Angular `(submit)` listener on the form, or `[formRoot]`, Angular replays that submission to your listener after hydration, where `preventDefault()` throws; a plain `action` avoids that.
- Inside a `<fieldset disabled>`, bind the same condition to the root's `disabled`: the items aren't form controls.
- In an `ogField`, a `<label ogFieldLabel>` names the input, and the Field's description and errors describe it.

A component can be the root through `hostDirectives`: expose `value`, `valueChange`, `disabled` and `touch` (and `submitted` if you want it), and define a `focus()` that calls the Autocomplete's, so `[formField]` on your component binds it.

## Inside other primitives

- Popup Content inside a Dialog or Popover nests under it: Escape and a click inside the enclosing Dialog or Popover close only the popup.
- A Popover authored inside the root but outside its popup Content, such as a filter Popover beside a palette's input, nests under whatever encloses the Autocomplete, so it opens and closes on its own. A Popover inside popup Content nests under the popup.
- An Autocomplete inside a context-menu area works as elsewhere, and the area's menu still opens.
- Don't apply `ogAutocomplete` to the same element as another Popover-based root (such as `ogPopover`, `ogCombobox`, `ogQueryField`, `ogMenu` or `ogHoverCard`), a context-menu area or another Popover's Trigger, Anchor or Content, and don't apply `ogAutocompleteContent` to another Popover's Content: both would drive one Popover. Give each root its own element, and don't place the Autocomplete root between another Popover's root and its Trigger, Anchor or Content.
- Don't put `ogAutocomplete` on an item's element: both have `value` and `disabled`.
- Don't put a Popover-based root between the Autocomplete root and its input or popup Content: they'd belong to that Popover.

## Replacing Options

`OrigamiAutocompleteOptions`, `OrigamiAutocompleteInputOptions`, `OrigamiAutocompleteContentOptions` and `OrigamiAutocompleteItemOptions` can be replaced with `provideExisting` or `provideFactory`, as for every Origami primitive; a replacement supplies every field. A replaced root supplies a writable `value`; with `[formField]`, supply the same signal it binds and pass the directive's own `disabled` input through.

## Positioning

Popup placement is Popover Content's, measured against the input: logical `side` and `align`, flipping and shifting to stay in view, `data-side`, `--og-anchor-width` and `--og-available-height`. See [Popover](../popover/README.md#positioning).

## State and attributes

- On the root (`#ac="ogAutocomplete"`): `state.value()`, `state.open()` (the request), `state.disabled()` and `state.submitted`.
- On an item (`#item="ogAutocompleteItem"`): `state.active()` and `state.disabled()`. Items carry `data-active` while highlighted and `data-disabled` while disabled, with `aria-selected` and `aria-disabled`.
- Content's `state` is Popover Content's, and it carries Popover Content's attributes: `popover="manual"`, `inert` while not shown, `data-side` and Presence's `data-present`, `data-entering` and `data-leaving`.
- A list takes the input's name: a Field Label's or the input's `aria-labelledby`, which win over the list's own `aria-labelledby`, else the input's `aria-label` unless the list has its own `aria-label` or `aria-labelledby`.

## Server rendering and hydration

The server renders the input as a combobox with its `id`, and an always-mounted inline List with its rows, expanded and controlled; a list mounted by the request isn't rendered, as nothing asked for it yet. Hydration keeps every ID. Text typed before hydration becomes the value without opening a list, and the Autocomplete ignores keys, clicks, presses and blur from before hydration, also when Angular replays them: a click on a row that hadn't hydrated does nothing, so click again. With the input and the list in separate hydrate blocks, the popup shows once both have hydrated. A choice from a list that hydrated before its input doesn't show in the input until it hydrates; if you typed into the input meanwhile, your text replaces the choice, as it's what the input showed.

## Not included

No inline completion of the text, built-in or fuzzy filtering, opening or closing from code, opening on focus or click, virtualization, a Trigger button, Group, Separator, Empty, Loading or Status parts, wrapping or Home/End navigation through the list, link items, keyboard shortcuts, a selected-value record, a hidden input, or a payload on `chosen`.
