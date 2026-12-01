# Rating

Rating is a star rating input: a radio group with one radio per selectable step, such as five whole stars or ten half stars. Clicking a step or moving to it with the arrow keys checks it, every step up to the shown value is filled, and a mouse hovering a step previews the fill up to it. It's an [Angular Signal Forms](https://angular.dev/guide/forms/signals/overview) control, and it joins a [Field](../field/README.md) on its own. To show a score the user can't change, such as an average, use a [Meter](#display-only-scores) instead.

[src/rating/stay-review.ts](../snippets/src/rating/stay-review.ts "playground")

| Directive      | Configuration                                                                                                      |
| -------------- | ------------------------------------------------------------------------------------------------------------------ |
| `ogRating`     | `value: number \| null` model (default `null`), `disabled` and `clearable` (both default `false`)                  |
| `ogRatingItem` | `value: number` (required; a string such as `value="3"` is converted with `numberAttribute`); must be a `<button>` |

Give each item a `value`: finite, distinct within one Rating and ascending in DOM order. None of it is checked: a string that isn't a number becomes `NaN`, which never checks or fills, and items out of order make the arrow keys walk backwards while the fill stays numeric.

- Clicking an unchecked step, or pressing Enter or Space on it, checks it once. On the checked step they do nothing, unless the root is `clearable`: then they clear the value to `null`. Items are `type="button"`, so nothing submits a form.
- Every item whose value is at or below the shown value carries `data-filled`. The shown value is the preview while there is one, else the value.
- The value is yours. Rating never writes it without user action and never normalizes it: `null` checks and fills nothing, and a value no step has, such as `3.7`, checks nothing and fills the steps at or below it.
- `disabled` is the root's only: it disables every step natively and removes the tab stop. While disabled, clicks and keys can't change the value; your own writes still apply.
- There's no orientation and no generated markup: lay the stars out with your own CSS and name each step yourself, such as with `aria-label="3 stars"`.

## Hover preview

While a mouse or pen hovers a step, the steps up to it fill, the root carries `data-previewing` and State's `preview()` is the step's value. The preview never changes the value, `aria-checked` or the tab stop. Style it apart from the value, as the snippet does:

```css
[ogRating][data-previewing] [ogRatingItem][data-filled] {
  opacity: 0.7;
}
```

- The preview is the last step the pointer entered while it's inside the root, so in a gap between stars it keeps that step.
- It ends when the pointer leaves the root, when a key is pressed on a step or a step takes focus, on a click, and when its step is removed. After a key or a click, it returns only when the pointer enters another step.
- It's hidden while the Rating is disabled or its field is `readonly()`. If the pointer is still inside the root when editing returns, the last step it entered previews again.
- Touch never previews.

## Half stars

Half values are two steps per star: one radio for each half, in ascending DOM order. Make each star 48 px wide, so each half is a 24 px button, and let each half clip its own half of one full-size glyph. Use an SVG or another fixed-size glyph: text glyphs such as ★ paint at different sizes in different browsers. Logical insets put the start half on the right in right-to-left text, so the same CSS works in both directions:

```css
.star {
  position: relative;
  inline-size: 48px;
  block-size: 44px;
}
.half {
  position: absolute;
  inset-block: 0;
  inline-size: 50%;
  overflow: hidden;
}
.start,
.start .fill {
  inset-inline-start: 0;
}
.end,
.end .fill {
  inset-inline-end: 0;
}
.fill {
  position: absolute;
  inline-size: 48px;
  visibility: hidden;
}
.half[data-filled] .fill {
  visibility: visible;
}
```

A screen reader announces each half as its own radio, such as "2.5 stars, radio, 5 of 10", and keyboard users press an arrow key once per half.

## Forms and Fields

- **Signal Forms:** put `[formField]` on the root. It binds the `value` model, writes `disabled` from the field's `disabled()` rules, and marks the field touched when focus leaves the Rating, not while it moves between steps. On engines where a click doesn't focus a button (macOS Safari; macOS Firefox by default), clicking from one step to another also marks it touched. `required()` is invalid on `null`, including after a clearable clear. While the field is `readonly()`, clicks and keys don't change the value and there's no preview, but focus still moves. `focusBoundControl()` calls the root's `focus()`, which focuses the step holding the tab stop, and nothing while disabled, without steps, or while that stop is a foreign control. A `clearable` Rating writes `null`, so bind it to a `number | null` field: Angular's template check accepts a `number`-only field, which is safe only with clearing off.
- **Field:** inside an `ogField`, give the Rating a Label on any element, such as `<span ogFieldLabel>`. A label can't name a group with `for`, so the root's `aria-labelledby` names every Label of its Field instead, replacing a static one. Don't add `ogFieldControl`. Its `aria-describedby` names the Field's Descriptions and Errors, and `aria-invalid`, `aria-required` and `aria-readonly` follow the Field. See [Field](../field/README.md).
- **Standalone:** without a Field, use `[(value)]` and name the Rating yourself. It keeps your static `aria-labelledby`, `aria-describedby`, `aria-required` and the like.

```html
<div ogField>
  <span ogFieldLabel>How was your stay?</span>
  <div ogRating [formField]="review.stars">
    @for (n of [1, 2, 3, 4, 5]; track n) {
    <button ogRatingItem [value]="n" [attr.aria-label]="n + ' stars'" class="star"></button>
    }
  </div>
  <p ogFieldError>Pick a rating.</p>
</div>
```

To wrap the Rating in your own component through `hostDirectives`, expose `value`, `valueChange`, `disabled` and `touch`, so `[formField]` on your component finds them, and give your component a `focus(options?: FocusOptions)` method that calls the injected `OrigamiRating`'s `focus(options)`; without it, `focusBoundControl()` focuses nothing.

## Keyboard

| Key                    | Action                                                                                         |
| ---------------------- | ---------------------------------------------------------------------------------------------- |
| ArrowDown / ArrowRight | move to the next step and check it; ArrowRight moves to the previous one in right-to-left text |
| ArrowUp / ArrowLeft    | move to the previous step and check it; ArrowLeft moves to the next one in right-to-left text  |
| Home / End             | move to the first / last step and check it                                                     |
| Enter / Space          | check the focused step, or with `clearable` clear it if it's checked                           |

Arrow keys stop at the first and last step: an outward arrow there does nothing. A move never clears, even with `clearable`: Home on a checked first step, or End on a checked last one, writes nothing. There are no number keys, Page Up or Page Down, and no key that clears. Arrows, Home and End with Alt, Ctrl, Meta or Shift, already `defaultPrevented` or during IME composition are ignored. Enter and Space stay native button activation: browsers turn Shift+Enter and Shift+Space into the same click. Direction comes from the step's computed `direction` when the key is pressed.

Only one step is in the Tab order (`tabindex="0"`): the focused one while focus is in the Rating, otherwise the checked step, otherwise the first; a `NaN` value checks nothing, so the first step holds it. Tabbing in never checks anything, so from no value Tab focuses the first step, ArrowLeft does nothing, Space checks it and ArrowRight checks the second.

## Replacing Options

The root and the item each have their own Options. `OrigamiRatingOptions` has `value`, `disabled` and `clearable`; `OrigamiRatingItemOptions` has `value`. Other items and the root read an item's Options only after Angular has set its inputs, so replacement Options can use required inputs. The item's own `value` input is required, so a directive composing it through `hostDirectives` exposes it.

A root replacement owns the value, so `[formField]` doesn't bind it: a component that replaces the root Options and takes `[formField]` declares its own `value` model and owns `disabled` too. See [How the primitives fit together](../README.md#how-the-primitives-fit-together).

## State and attributes

`OrigamiRatingState` has `value()`, `preview()` and `disabled()`. `value()` is the effective value from the root Options, including `null` and values no step has; `preview()` is the previewed step's value or `null`, always `null` on the server and on the first client render, so reading it anywhere in a template is safe. The root exposes it as `state`, and descendants can inject it. Items have no State; style them with `data-checked` and `data-filled`.

| Element | Attributes                                                                                                                                                                                                                  |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Root    | `role="radiogroup"`, `data-previewing` while a preview shows; in a Field, `aria-labelledby`, `aria-describedby`, `aria-invalid`, `aria-required` and `aria-readonly` as listed above. No `data-disabled`                    |
| Item    | `type="button"`, `role="radio"`, `aria-checked` (`"true"` or `"false"`), `tabindex`, `data-checked` while checked, `data-filled` while filled; when disabled, native `disabled`, `aria-disabled="true"` and `data-disabled` |

## Display-only scores

Rating is an input. To show a score the user can't change, such as a 4.3-star average, use [`ogMeter`](../meter/README.md) with `[max]="5"` and a `valueText` such as "4.3 out of 5 stars", which becomes its `aria-valuetext`, and draw the stars from its `--og-meter-percent` variable: an outline row with a filled row on top, clipped to that width.

```html
<div
  ogMeter
  [value]="average()"
  [max]="5"
  [valueText]="average() + ' out of 5 stars'"
  aria-label="Average rating"
  class="score"
>
  <span class="outline" aria-hidden="true">★★★★★</span>
  <span class="fill" aria-hidden="true">★★★★★</span>
</div>
```

```css
.score {
  position: relative;
  inline-size: max-content;
}
.fill {
  position: absolute;
  inset-block: 0;
  inset-inline-start: 0;
  inline-size: var(--og-meter-percent);
  overflow: hidden;
}
```

## Accessibility

- You supply the Rating's accessible name with a Field Label, `aria-label` or `aria-labelledby`, and each step's name. There are no default labels. A static `role` you write on the root replaces `radiogroup`.
- Steps are `<button role="radio">`, not native `<input type="radio">`, and Rating sets no `aria-roledescription`. A disabled checked step stays `aria-checked="true"`.
- A Rating inside a non-step descendant of another Rating is independent of it: its keys and focus don't end the outer preview. Steps can sit inside another widget's element, such as an `ogToolbar` or an `ogRadioGroup`, and still belong to their Rating: one tab stop, its arrow keys and its `focus()`. A roving part of another widget whose nearest roving provider is the Rating, such as a Toolbar control placed inside a Rating that itself sits in that Toolbar, joins the Rating's arrow sequence, and Rating ignores it for the value and for `focus()`: a move onto it writes nothing, and an outward arrow can move onto it. One whose own widget lies between it and the Rating, such as a control of a Toolbar inside the Rating, stays in that widget.
- Unsupported, not guarded: `ogRating` on an `ogRatingItem`'s own element, whose `value` inputs collide; `ogFieldset` or `ogCheckboxGroup` on the root's element, which collide on `aria-labelledby`; another roving root, such as `ogToolbar`, on the root's element, which shares one `role` and one roving registry; and `ogButton` or another button part on a step.

## Server rendering and hydration

Rating's `role`s, `aria-checked`, `data-checked`, `data-filled` from the value, disabled attributes and single `tabindex="0"`, the first step whose value equals the value else the first step, and in a Field its `aria-labelledby`, `aria-describedby` and form ARIA, are in the server HTML, and hydration doesn't change their settled values. There's no preview on the server.

- A click before hydration is replayed as a live click once the Rating hydrates: it focuses the step and checks it, or clears it when clearable and checked, once per click, in the order they were made; a queued click on a step that is natively disabled by then, such as inside a `<fieldset>` disabled meanwhile, does nothing. Eager hydration replays once the application is stable, so a live click made after the Rating attached but before that can be overwritten by an older replayed click, and focus moves back to its step. RadioGroup and Checkbox group behave the same.
- A key pressed before hydration does nothing: Rating ignores a replayed keydown. Enter and Space also make a native click, which is replayed as a click.
- A hover before hydration leaves no preview, and a focus before hydration that the user has since moved elsewhere doesn't take the tab stop.
- Keep every step inside the root's hydrate boundary. A step still dehydrated in a separate `@defer` block isn't registered: it keeps its server `tabindex`, `aria-checked` and `data-filled`, so the hydrated steps can show a second tab stop, or a second checked radio after a pick, until that block hydrates.

What holds for every primitive is in [Server rendering and hydration](../README.md#server-rendering-and-hydration).

## Not included

No `name`, hidden `<input>`, native form submission or reset; no `readonly` input (use the field's `readonly()`); no per-step `disabled`; no slider mode, `allowHalf`, `step` or `count` inputs; no fractional fill.
