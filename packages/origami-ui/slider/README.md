# Slider

Slider picks one number on a horizontal or vertical range by dragging a thumb or with the keyboard, such as a zoom level or a percentage; `ogSliderMultiple` picks several on one range, such as a price range. It's an [Angular Signal Forms](https://angular.dev/guide/forms/signals/overview) control, whose `min()` and `max()` rules become its bounds, and its Thumb joins a [Field](../field/README.md) on its own.

[src/slider/zoom-setting.ts](../snippets/src/slider/zoom-setting.ts "both")

| Directive          | Configuration                                                                                                                                                                                                                                                                                       |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ogSlider`         | `value: number` model (default `0`), `min` (default `undefined`, which means `0`), `max` (default `undefined`, which means `100`), `step` (default `1`), `disabled` (default `false`), `orientation` (default `horizontal`); `valueCommit` output                                                   |
| `ogSliderMultiple` | `value: readonly number[]` model (default `[]`), `minValue` (default `0`), `maxValue` (default `100`), `step` (default `1`), `minStepsBetweenThumbs` (default `0`), `disabled` (default `false`), `orientation` (default `horizontal`); `valueCommit` output; see [Several thumbs](#several-thumbs) |
| `ogSliderTrack`    | none; the pointer surface                                                                                                                                                                                                                                                                           |
| `ogSliderThumb`    | none; the focusable `role="slider"`, inside the Track                                                                                                                                                                                                                                               |

Without a form, bind the value yourself:

```html
<div ogSlider [(value)]="zoom" min="20" max="180" step="10">
  <div ogSliderTrack class="track">
    <div class="range"></div>
    <div ogSliderThumb class="thumb" aria-label="Zoom"></div>
  </div>
</div>
```

## Values

- The allowed values are `min`, `min + step`, `min + 2·step` and so on, up to `max`. `max` itself is allowed only when it lies on that grid: from 20 to 185 by 10, the last allowed value is 180. Results are rounded to the decimal places of `step` and `min`, so 0.1 steps give 0.3, not 0.30000000000000004.
- The value is yours. Only a key or the pointer writes it, and only with an allowed value. The slider never normalizes or writes back a value you set: an off-grid value such as 7.3 stays 7.3 until the user moves it, and the next key lands on the grid (8 or 7). A value outside the range, or `NaN`, stays as it is and only renders clamped: `aria-valuenow` and `--og-slider-percent` use the nearest bound, and `NaN` renders as `min`.
- A user write equal to the current value writes nothing and emits no `valueChange`. While disabled, while the bound field is `readonly()`, and under an invalid configuration, user writes are dropped; your own writes still apply.
- An invalid configuration, a non-finite `min`, `max` or `step`, `min ≥ max` or `step ≤ 0`, isn't validated: the slider renders at 0% and ignores every user write.

## Keyboard

| Key                   | Action                                                                                               |
| --------------------- | ---------------------------------------------------------------------------------------------------- |
| ArrowRight / ArrowUp  | the next allowed value above the current one; ArrowRight goes down in horizontal right-to-left text  |
| ArrowLeft / ArrowDown | the previous allowed value below the current one; ArrowLeft goes up in horizontal right-to-left text |
| PageUp / PageDown     | a tenth of the range, rounded to whole steps and at least one step: 0–100 by 1 moves 10              |
| Home / End            | `min` / the last allowed value                                                                       |

Keys act from the rendered value: from 150 on a 0–100 slider, ArrowLeft writes 99. On a vertical slider ArrowRight moves up and ArrowLeft down, also in right-to-left text. Handled keys prevent their default, such as scrolling the page, even when they write nothing: at a bound, while readonly or under an invalid configuration. Keys with Alt, Ctrl, Meta or Shift, keys already `defaultPrevented` and keys during IME composition are ignored; there's no larger Shift step. Direction comes from the Thumb's computed `direction` when the key is pressed, and only a horizontal slider reads it; ArrowUp and ArrowDown ignore it. Each key that writes emits `valueCommit` too; holding a key commits each step.

## Pointer

- A primary press on the Track focuses the Thumb and starts a drag: on the Track it moves the value to the pointer at once, on the Thumb it keeps the distance between the pointer and the value's position, so grabbing the Thumb off-center doesn't make it jump. Other mouse buttons are ignored, and so is a press from another pointer, such as a touch tap, while a drag's pointer is still down.
- While the button is held, every move writes the allowed value nearest to the pointer, measured over the Track's border box and clamped at the ends, also when the pointer leaves the Track: the Track captures it. In right-to-left text, from the Track's computed `direction` at the press, positions run from its right edge. A vertical slider measures from the Track's bottom edge up, whatever the direction.
- The drag ends when the button is released, the browser cancels the pointer or the Track loses its capture, at the next pointer event or change detection after the slider becomes disabled or readonly, and when the slider, its Track or its Thumb is removed. A drag that ended never writes again.
- While readonly a press only focuses the Thumb; while disabled it does nothing.
- The press prevents its default, so it neither selects text nor moves focus elsewhere.
- The end of a drag that wrote emits `valueCommit` ([Saving on commit](#saving-on-commit)).

Put the Thumb inside the Track: a Thumb outside it can't be grabbed and is keyboard-only. Origami doesn't measure the Thumb.

## Saving on commit

`valueChange` fires on every step of a drag (with replaced Options, the Options' `value` signal changes instead). If you save on change, to a server for example, listen to `valueCommit` instead: it fires once per finished edit.

```html
<div ogSlider [(value)]="volume" (valueCommit)="save($event)">
  <div ogSliderTrack class="track">
    <div ogSliderThumb class="thumb" aria-label="Volume"></div>
  </div>
</div>
```

- Each key that changes the value commits, right after its `valueChange`, so holding an arrow key commits every step; debounce your save if it's expensive.
- A drag commits once when it ends: on release, when the browser cancels the pointer or the Track loses its capture, and when the slider becomes disabled, readonly or invalidly configured (such as `step` 0 or `max` equal to `min`) mid-drag: at the drag's next pointer event, its release included, or the next change detection, whichever comes first. A Track click commits at its release. A drag that returns to where it started still commits.
- No commit when a key or a drag doesn't change the value (with replaced Options, see SPEC section 29), when the slider, its Track or its Thumb is removed mid-drag, or for your own writes.
- The payload is the value the slider holds when the edit ends, as `state.value()` reads it. A value you wrote during the drag is committed as it is, also one out of range or `NaN`, which the Thumb renders clamped; validate or clamp it before saving if that matters.
- If your `[(value)]` setter or `valueChange` handler changes the value it's given, clamping or rounding it, the payload is still the slider's value; save your own instead, `(valueCommit)="save(volume)"`, and prefer `min`, `max`, `step` or `[formField]` rules for bounds.

## Styling

Origami binds no styles. The root has one custom property, `--og-slider-percent`, the clamped value's position from `0%` to `100%`, and empty `data-disabled` and `data-dragging` markers. Position the Thumb and fill a range with logical properties, so the same CSS works in right-to-left text:

```css
.track {
  position: relative;
  block-size: 1.5rem;
  touch-action: pan-y;
}
.range {
  position: absolute;
  inset-inline-start: 0;
  inline-size: var(--og-slider-percent);
}
.thumb {
  position: absolute;
  inline-size: 1rem;
  inset-inline-start: var(--og-slider-percent);
  margin-inline-start: -0.5rem; /* half the Thumb's width, so its center is on the value */
}
[ogSlider][data-dragging] .thumb,
[ogSlider][data-dragging] .range {
  transition: none;
}
```

Center the Thumb with `margin-inline-start: -<half its width>`, which flips with the text direction. `translate: -50%` doesn't: in right-to-left text it shifts the Thumb a whole width away from the value. At the ends half the Thumb overhangs the Track; inset the Track yourself if you don't want that.

`touch-action: pan-y` on the Track lets a horizontal touch drag the slider while a vertical one still scrolls the page; the browser then cancels the slider's pointer, which ends the drag. Without it, the browser takes horizontal touch gestures for panning.

The percentage depends only on the value, so server HTML already carries it and the Thumb renders in place before the page hydrates.

## Vertical

`orientation="vertical"` puts `min` at the bottom of the Track. ArrowUp and ArrowRight move up, ArrowDown and ArrowLeft down, and right-to-left text changes nothing. A press measures from the Track's bottom edge. Changing the orientation during a drag ends the drag, as becoming disabled does: what it wrote is committed and later moves write nothing. The Thumb gets `aria-orientation="vertical"`, and the root `data-orientation="vertical"`. Give the Track a height and lay the fill and the Thumb out along the block axis:

```html
<div ogSlider class="slider" [(value)]="level" orientation="vertical">
  <div ogSliderTrack class="track">
    <div class="range"></div>
    <div ogSliderThumb class="thumb" aria-label="Level"></div>
  </div>
</div>
```

```css
.slider[data-orientation="vertical"] > .track {
  position: relative;
  inline-size: 1.5rem;
  block-size: 12rem;
  touch-action: pan-x;
}
.slider[data-orientation="vertical"] > .track > .range {
  position: absolute;
  inset-block-end: 0;
  inline-size: 100%;
  block-size: var(--og-slider-percent);
}
.slider[data-orientation="vertical"] > .track > .thumb {
  position: absolute;
  inline-size: 1rem;
  block-size: 1rem;
  inset-inline-start: 0.25rem; /* fixed across the Track */
  inset-block-end: var(--og-slider-percent);
  margin-inline-start: 0;
  margin-block-end: -0.5rem; /* half the Thumb's height */
}
```

The selectors start at the slider root, so a horizontal slider inside another vertical part, such as a vertical Tabs Panel, keeps its own layout. `touch-action: pan-x` lets a vertical touch drag the slider while a sideways one still scrolls. A sideways swipe that starts on the bare Track, not on the Thumb, first moves the value to the press point, and the browser's cancel then commits it, as a vertical swipe from the Track does on a horizontal slider. The axis is physical: a vertical writing mode doesn't turn it.

Don't put a slider root on the same element as another part that writes `data-orientation` (a Tabs root, Trigger, Panel or Indicator, a ToggleGroup root or Indicator, a Toolbar or a ScrollArea Scrollbar): both write the attribute and whichever writes last wins. Put the slider inside that element instead.

## Several thumbs

`ogSliderMultiple` holds an array, one value per Thumb: the first `ogSliderThumb` in DOM order holds the value at index 0, the next index 1, and so on. Each Thumb stops at its neighbours, `minStepsBetweenThumbs` whole steps away (0 lets them meet), and never crosses or pushes them; its `aria-valuemin` and `aria-valuemax` reach as far as it can move. Keys and drags move one Thumb at a time and write a fresh array with that one value changed; Home and End move to the nearest a Thumb can go, which also repairs values that arrived crossed. The gap and the bounds are compared exactly, as decimals, so `0.1` steps don't drift.

```ts
readonly model = signal({ price: [100, 350] });
readonly form = form(this.model, (path) => {
  minLength(path.price, 2);
  maxLength(path.price, 2);
  validate(path.price, ({ value }) => {
    const [low, high] = value();

    if (low === undefined || high === undefined || high - low >= 10) {
      return undefined;
    }

    return { kind: "priceRange", message: "Keep $10 between them." };
  });
});
```

```html
<div ogField>
  <span ogFieldLabel>Price</span>
  <div
    ogSliderMultiple
    #price="ogSliderMultiple"
    [formField]="form.price"
    maxValue="500"
    step="5"
    minStepsBetweenThumbs="2"
  >
    <div ogSliderTrack class="track">
      <div class="fill"></div>
      @for (label of ["Minimum price", "Maximum price"]; track $index) {
      <div
        ogSliderThumb
        class="thumb"
        [attr.aria-label]="label"
        [attr.aria-valuetext]="price.state.value()[$index] === undefined ? null : '$' + price.state.value()[$index]"
      ></div>
      }
    </div>
  </div>
</div>
```

```css
.fill {
  position: absolute;
  inset-block: 0;
  inset-inline-start: var(--og-slider-start);
  inset-inline-end: calc(100% - var(--og-slider-end));
}

.thumb {
  position: absolute;
  inset-inline-start: var(--og-slider-percent);
  margin-inline-start: -0.5rem;
}

.thumb:focus-visible {
  z-index: 1;
}

/* A Thumb without a value. */
.thumb:not([role]) {
  visibility: hidden;
}
```

Each Thumb gets its own `--og-slider-percent`; the root gets `--og-slider-start` and `--og-slider-end`, the outermost Thumbs' positions, for the fill; with fewer than two Thumbs that have a value, `--og-slider-start` is `0%`. Vertical works as for `ogSlider`, with the same CSS turned to the block axis.

- **The bounds are `minValue` and `maxValue`**, not `min` and `max`: Signal Forms reserves those names on a `[formField]` host and types its `min()` and `max()` rules to number fields, so bind the bounds yourself. Put the array's own rules, such as order or a least distance, in a `validate()` rule: a user write keeps its own value in range and clear of its neighbours, but external values are kept as they are.
- **A press on the Track** moves the Thumb nearest to the pointer, the higher one on an exact tie. A press on two or more Thumbs that share a value, or on the Track where such a stack's Thumb can't move, waits: the first move picks the stack's Thumb that can move that way and focuses it. A single Thumb that can't move doesn't wait; it just doesn't move. Style `:focus-visible` with a `z-index` so the focused Thumb is on top.
- **Thumbs without a value**, such as two Thumbs over `[]` while a form loads, are inert: no slider role, tab stop or value, at 0%. A press on one counts as a press on the Track. They become sliders when the array grows. Use a `div` or `span`, not a natively focusable element, so they leave the tab order. Values without a Thumb are kept and still bound their neighbours.
- **Field:** the root, not a Thumb, is the Field's control, as a group: `role="group"`, which a static `role` of yours replaces, named by the Field's Labels and described by its Descriptions and Errors. Each Thumb gets `aria-invalid` and `aria-readonly`; name each Thumb yourself, such as "Minimum price". `touch` fires when focus leaves the root, not between Thumbs, and `focusBoundControl()` focuses the first Thumb with a value that takes focus, or leaves focus where it is when that Thumb already has it or contains it.
- **Commit:** `valueCommit` emits the whole array once per finished edit, as for `ogSlider`.
- Don't reorder mounted Thumbs: a Thumb keeps its index until a Thumb is added or removed.

To wrap it through `hostDirectives`, either expose `value`, `valueChange`, `disabled` and `touch`, and whichever of `minValue`, `maxValue`, `step`, `minStepsBetweenThumbs`, `orientation` and `valueCommit` your users need, or make your directive its own record: give it a `value` model, a `disabled` input and every other Options member, provide it with `OrigamiSliderMultipleOptions.provideExisting(() => YourDirective)`, and expose only the root's `touch` and `valueCommit`. In both, define `focus(options?: FocusOptions)` that calls the injected `OrigamiSliderMultiple`'s.

Don't put a Thumb on an element with another part that writes `role`, such as an `ogTooltipContent` or an `ogTabsTrigger`: both write the role and whichever writes last wins. Put the Thumb inside that element instead. Don't put `ogSlider` and `ogSliderMultiple` on one element, or `ogSliderMultiple` on an element with another part that writes `aria-labelledby`, such as a Collapsible Panel, a Tabs Panel or a Fieldset: both write the group's name and whichever writes last wins. Put the slider inside that element instead. A slider root inside another slider's Track is unsupported too.

## Forms and Fields

- **Signal Forms:** put `[formField]` on the root. It binds the `value` model, writes `disabled` from the field's `disabled()` rules and `min` and `max` from its `min()` and `max()` rules, so the rules bound keys and the pointer, and marks the field touched when focus leaves the Thumb. While the field is `readonly()`, keys are still handled and a press still focuses the Thumb, but nothing is written. `focusBoundControl()` calls the root's `focus()`, which focuses the Thumb.
- Don't bind `[min]` or `[max]` next to a `min()` or `max()` rule: both write the same input, and whichever writes last wins.
- **Field:** inside an `ogField`, give the slider a Label on any element, such as `<span ogFieldLabel>`. A label can't name the Thumb with `for`, so the Thumb's `aria-labelledby` names every Label of its Field instead, replacing a static one; clicking the Label does nothing. Don't add `ogFieldControl`. The Thumb's `aria-describedby` names the Field's Descriptions and Errors, `aria-invalid` follows the Field's shown errors and `aria-readonly` the field's `readonly()`. ARIA doesn't support `aria-required` on a slider, so the Thumb never has one; a `required()` rule still validates and the Field shows its error.
- **Standalone:** without a Field, use `[(value)]` and name the Thumb yourself with `aria-label` or `aria-labelledby`.
- **`aria-valuetext`** is yours: bind it on the Thumb when the number alone doesn't read well, such as `[attr.aria-valuetext]="zoom.state.value() + '%'"`.

There's no hidden native input, `name` or native form submission.

To wrap the slider in your own component through `hostDirectives`, expose `value`, `valueChange`, `min`, `max`, `disabled` and `touch`, so `[formField]` on your component finds them, and `valueCommit` if your users save on commit (`[formField]` doesn't need it), and give your component a `focus(options?: FocusOptions)` method that calls the injected `OrigamiSlider`'s `focus(options)`: Signal Forms calls `focus()` on your component, not on the slider.

## Replacing Options

The root's Options carry `value`, `min`, `max`, `step`, `disabled` and `orientation`. Replace them as a whole, for example from a settings store:

```ts
@Directive({
  selector: "[storeSlider]",
  hostDirectives: [OrigamiSlider],
  providers: [
    OrigamiSliderOptions.provideFactory(() => {
      const store = inject(SettingsStore);

      return {
        value: store.zoom,
        min: computed(() => 20),
        max: computed(() => 180),
        step: computed(() => 10),
        disabled: store.locked,
        orientation: computed(() => "horizontal"),
      };
    }),
  ],
})
export class StoreSlider {}
```

A root replacement owns the value, so `[formField]` doesn't bind it. See [How the primitives fit together](../README.md#how-the-primitives-fit-together).

## State and attributes

`OrigamiSliderMultipleState` has `value()`, the array as it is, `percents()`, each value's position, and the same `disabled()`, `orientation()`, `dragging()` and `valueCommit`.

`OrigamiSliderState` has `value()`, the effective value as it is, `percent()`, the clamped position from 0 to 100, `disabled()`, `orientation()`, `dragging()` and `valueCommit`, an Observable of the same commits as the output, which completes when the slider is destroyed. The root exposes it as `state`, and descendants can inject it. The Track and the Thumb have no State.

| Element                        | Attributes                                                                                                                                                                                                                                                                                                            |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Root                           | `--og-slider-percent` inline, `data-orientation`, empty `data-disabled` while disabled and `data-dragging` while a drag is live; no role, so add `role="group"` yourself if you want one                                                                                                                              |
| Track                          | none                                                                                                                                                                                                                                                                                                                  |
| Thumb                          | `role="slider"`; `aria-valuenow` (the clamped value), `aria-valuemin`, `aria-valuemax`; `tabindex="0"` while enabled; `aria-disabled="true"` and no `tabindex` while disabled; `aria-orientation="vertical"` while vertical; inside a Field `aria-labelledby`, `aria-describedby`, `aria-invalid` and `aria-readonly` |
| `ogSliderMultiple` root        | `role="group"`, `data-orientation`, `--og-slider-start` and `--og-slider-end` inline, empty `data-dragging` while a drag is live; inside a Field `aria-labelledby` and `aria-describedby`; no `data-disabled` (style disabled Thumbs by `aria-disabled`)                                                              |
| Thumb under `ogSliderMultiple` | with a value: `role="slider"`, its own `--og-slider-percent`, `aria-valuenow`, `aria-valuemin` and `aria-valuemax` as far as it can move, `tabindex`, `aria-disabled` and `aria-orientation` as above, and inside a Field `aria-invalid` and `aria-readonly`; without one, only `--og-slider-percent: 0%`             |

A horizontal Thumb has no `aria-orientation`: horizontal is the slider default.

One Track per slider, and one Thumb per `ogSlider`; a second one fails with an error that Angular reports through the application's `ErrorHandler`.

## Server rendering and hydration

Server HTML carries `--og-slider-percent`, `data-orientation`, `data-disabled` and the Thumb's role, orientation, tab stop, value attributes and, inside a Field, its associations; hydration keeps the elements and those attributes. Nothing reads layout before a pointer event.

Input before the slider hydrates is replayed once when it does. A key moves the value once and commits as a live key does; its default, such as scrolling, already happened. A press on the Track moves the value to the press point once (a press on the Thumb moves nothing) and, when that write is made, commits at once as a finished edit, since its release is ignored; it also focuses the Thumb, but no drag continues: movement before hydration isn't replayed, and holding the button across hydration doesn't drag. Press again to drag.

Under `ogSliderMultiple` server HTML pairs each Thumb with its value in DOM order, also a Thumb in a child component. Replay works the same way; a press on a Thumb, or one that would wait on Thumbs sharing a value, writes nothing. Keep every Thumb in the root's hydrate boundary: a Thumb deferred on its own shifts the later Thumbs' values until it hydrates.

## Not included

No swap or push between Thumbs, per-Thumb `disabled`, or `min()` and `max()` rules on `ogSliderMultiple`. No inverted axis or vertical writing mode. No Shift or large-step option, marks or ticks, value formatter or output part, range or indicator part (use `--og-slider-percent`), a commit reason or a commit on blur, edge alignment that keeps the Thumb inside the Track, `focusableWhenDisabled`, `readonly` input or hidden native input.

A listener that destroys the slider, replaces its Options or parts, writes its state or moves focus while it's still opening, closing, activating or dragging isn't supported.
