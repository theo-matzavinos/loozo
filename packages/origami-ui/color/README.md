# Color

Color is an immutable colour value and the parts that edit one. A picker owns one colour for the parts inside it and is one [Angular Signal Forms](https://angular.dev/guide/forms/signals/overview) control, joining a [Field](../field/README.md) as a group; each channel slider edits one channel of that colour on a track, with the [Slider](../slider/README.md)'s keys, pointer, commits and hydration; a colour area edits saturation and brightness or lightness at once on a plane; a text field takes typed colours, committed on blur or Enter; swatches offer preset colours as a radio group; and a preview swatch shows a colour. You draw every surface; Color renders the colour, each channel's gradient and the area's plane into custom properties your CSS paints.

[src/color/accent-picker.ts](../snippets/src/color/accent-picker.ts "playground")

| Directive            | Configuration                                                                                                                                                                                                                             |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ogColorPicker`      | `value: OrigamiColor \| null` model (default `null`), `disabled` (default `false`); outputs `touch` and `valueCommit`; `focus()`                                                                                                          |
| `ogColorSlider`      | `channel` (required), `space` (default `undefined`: the channel's default space), `orientation` (default `'horizontal'`), `valueText` (default `undefined`), `disabled` (default `false`); outside a picker also `value` (default `null`) |
| `ogColorSliderTrack` | none: the slider's pointer surface                                                                                                                                                                                                        |
| `ogColorSliderThumb` | none: the focusable `role="slider"`, with a default `aria-valuetext`                                                                                                                                                                      |
| `ogColorArea`        | `space` (default `'hsb'`; or `'hsl'`), `valueText` (default `undefined`), `disabled` (default `false`); outside a picker also `value` (default `null`); outputs `touch` and `valueCommit`; `focus()`                                      |
| `ogColorAreaSlider`  | `axis` (required: `'x'` or `'y'`): one axis's focusable `role="slider"`, with a default `aria-valuetext`                                                                                                                                  |
| `ogColorAreaThumb`   | none: the colour's position, which a press grabs                                                                                                                                                                                          |
| `ogColorField`       | `format` (default `'hexa'`; or `'hex'`, `'rgb'`, `'hsl'`, `'hsb'`), `disabled` (default `false`); outside a picker also `value` (default `null`); outputs `touch` and `valueCommit`; `focus()`                                            |
| `ogColorFieldInput`  | `id` (default: a generated one): the text `input`                                                                                                                                                                                         |
| `ogColorSwatchGroup` | `disabled` (default `false`); outside a picker also `value` (default `null`); outputs `touch` and `valueCommit`; `focus()`                                                                                                                |
| `ogColorSwatchItem`  | `color` (required: an `OrigamiColor` or text `parse()` accepts), `disabled` (default `false`): one preset `button`                                                                                                                        |
| `ogColorSwatch`      | `color` (default `null`): a static preview                                                                                                                                                                                                |

## The value

`OrigamiColor` is a frozen sRGB colour with alpha, kept in the edit space it was made or last converted in: `rgb`, `hsl` or `hsb`. Create one with `parse()` or a factory and derive others; nothing mutates.

```ts
import { OrigamiColor } from "@loozo/origami-ui/color";

const brand = OrigamiColor.parse("#3366ff"); // OrigamiColor | null; space "rgb"
const muted = OrigamiColor.hsb(220, 30, 60, 0.8); // also rgb(r, g, b, a?) and hsl(h, s, l, a?)

brand!.to("hsb").get("hue"); // 225
brand!.get("lightness"); // throws RangeError: lightness is not an rgb channel
brand!.toString(); // "#3366ffff"; also "hex", "rgb", "hsl" and "hsb"
brand!.equals(OrigamiColor.parse("hsl(225 100% 60%)")); // true: the same 8-bit RGBA
OrigamiColor.range("alpha"); // { min: 0, max: 1, step: 0.01 }
```

- `get()` and `with()` take a channel of the colour's own space or `alpha` and throw for any other: HSL and HSB both have a "saturation", and they differ. Convert first: `color.to("hsl").get("saturation")`.
- HSL and HSB keep hue and saturation where they stop mattering, at grey and black, so a colour dragged to black and back keeps its hue. RGB keeps none: `parse("#000").to("hsb").get("hue")` is 0.
- `parse()` reads hex (3, 4, 6 or 8 digits), `rgb()`, `hsl()` and `hsb()` with their `a` aliases, in modern or legacy comma syntax, and returns null for anything else, including named colours, `none` and `calc()`. Out-of-range numbers clamp.
- `toString()` rounds channels to whole units and alpha to two decimals. Text in hex or `rgb()` loses the hue at grey; save a colour you'll edit again as `hsl` or `hsb` text, or keep the `OrigamiColor`.
- `equals()` compares what the colours render as, so `hsb(0 0% 0%)` equals `hsb(210 70% 0%)`. A picker treats those as different values: moving the hue of black is a real edit.

## A picker in a form

```ts
import { FormField, form, required } from "@angular/forms/signals";
import {
  OrigamiColor,
  OrigamiColorPicker,
  OrigamiColorSlider,
  OrigamiColorSliderThumb,
  OrigamiColorSliderTrack,
} from "@loozo/origami-ui/color";
import { OrigamiField, OrigamiFieldLabel } from "@loozo/origami-ui/field";
```

```html
<div ogField>
  <span ogFieldLabel>Accent</span>
  <div ogColorPicker [formField]="theme.accent" (valueCommit)="save($event)">
    <span class="swatch"></span>
    <div ogColorSlider channel="hue">
      <div ogColorSliderTrack class="track">
        <div ogColorSliderThumb class="thumb" aria-label="Hue"></div>
      </div>
    </div>
    <div ogColorSlider channel="alpha">
      <div ogColorSliderTrack class="track">
        <div ogColorSliderThumb class="thumb" aria-label="Opacity"></div>
      </div>
    </div>
  </div>
</div>
```

```css
.swatch {
  display: block;
  block-size: 2rem;
  background: var(--og-color);
}
.track {
  position: relative;
  block-size: 1rem; /* the pointer surface */
  background: linear-gradient(to right in srgb, var(--og-color-slider-stops));
  touch-action: pan-y;
  forced-color-adjust: none; /* a colour surface keeps its colours in forced colours */
}
.track:dir(rtl) {
  background: linear-gradient(to left in srgb, var(--og-color-slider-stops));
}
.thumb {
  position: absolute;
  inset-block-start: 50%;
  inset-inline-start: var(--og-slider-percent);
  box-sizing: border-box;
  inline-size: 1.25rem;
  block-size: 1.25rem;
  margin-block-start: -0.625rem; /* half the Thumb's size, to centre it */
  margin-inline-start: -0.625rem;
  border: 2px solid #fff;
  border-radius: 50%;
  background: var(--og-color);
}
```

- Parts edit their nearest picker, so a picker inside another owns the parts inside it. A static `role` you write on a picker replaces its `role="group"`.
- The picker is the form control and the Field's group: the Field's Label names it and its Description and Error describe it. Name each Thumb yourself with `aria-label`. Each Thumb carries the form's `aria-invalid` and `aria-readonly`.
- Inside a picker, a slider's own `value`, `[formField]`, `touch` and `valueCommit` don't apply: the picker owns the colour, commits once per finished edit and touches once when focus leaves it, not while focus moves between its sliders. `disabled` on one slider disables only that slider.
- `valueCommit` emits once per finished edit: each key that writes, and the end of a drag that wrote. A key that changes nothing, such as Home at the minimum, commits nothing. Save there instead of on every `valueChange`. External writes and a form reset never commit.
- `focus()` and `focusBoundControl()` focus the first part in document order that takes focus: a channel slider's `ogColorSliderThumb`, an area's x slider (its y slider when there's no x), a text field's Input or a swatch group's tab stop, skipping disabled parts and ones whose Thumb, slider, Input or swatches are hidden or not rendered.
- While the value is null, the sliders and areas show opaque black, `hsb(0 0% 0%)`, and the first edit that moves a channel off it writes a colour; a text field shows empty text, no swatch is checked, and a preview's `--og-color` is `initial`. A hue edit from null writes black with that hue, so only the Thumb moves; bind a non-null initial value for a visible start.
- The two directions of `[formField]` differ in timing. A write to the picker's `value`, a user's edit or yours, reaches the form at once. A write to the form reaches the picker when Signal Forms next updates the binding, at change detection, not as you call `set()`, and only if the form's value differs from the one the binding last gave the picker. So in one task, a form write followed by a user's edit is replaced by that edit, and a `valueChange` handler that sets only the form's value back leaves the picker on the edited colour, since the form now holds what the binding last gave it. From `valueChange`, or a sequence of writes in one task, write the picker's own `value` (or your composer's model); the form follows at once. The same holds for a standalone slider, area, text field or swatch group under `[formField]`.

## Channel sliders

`channel` picks what the slider edits: `red`, `green`, `blue`, `hue`, `saturation`, `lightness`, `brightness` or `alpha`. `space` picks which space's channel, when it's ambiguous: saturation is HSB's unless you set `space="hsl"`. Defaults: `rgb` for red, green and blue, `hsl` for lightness, `hsb` for the rest. A channel the space doesn't have, such as `channel="hue" space="rgb"`, throws when the slider first renders.

- An edit converts the colour only when it must: opacity keeps the colour's space, and hue keeps an HSL or HSB colour's space. Any other channel converts to the slider's space, so mixing HSL lightness with HSB saturation in one picker switches the value's space as you edit.
- Range and steps: red, green and blue 0–255, hue 0–360, the others 0–100, alpha 0–1 by 0.01. Page keys move a tenth of the range. End on hue writes 360, the same colour as 0, with the Thumb at the end.
- `--og-color-slider-stops` lists the track's gradient stops from the channel's minimum to its maximum: a fixed rainbow for hue, transparent to opaque for alpha, otherwise the current colour with the channel at its minimum and at its maximum, and for lightness also at 50%. Paint it with `in srgb` along the track: `to right`, `to left` in right-to-left text and `to top` with `orientation="vertical"`. Under an alpha track, draw a checkerboard so transparency shows.
- The default `aria-valuetext` reads the value in the page's locale (`LOCALE_ID`): `210°`, `50%`, or `128` for red, green and blue. `valueText` replaces it: it receives the colour in the space the slider edits, and `color.get(channel)` is the channel unrounded. The Thumb's own value snaps a conversion's floating error to the nearest stop (hue `210.00000000000003` from `#abc` reads `210`), so the first arrow key moves a full step; a value stored in the slider's space, such as alpha `0.9999999995`, isn't snapped.
- Outside a picker, a slider owns its own colour: bind `[formField]` or `[(value)]` on it, and it joins a Field through its Thumb like a [Slider](../slider/README.md).
- Don't change `channel` or `space` while the user drags.

## A colour area

```html
<div ogColorPicker [formField]="theme.accent" aria-label="Accent colour">
  <div ogColorArea class="area">
    <div ogColorAreaThumb class="dot">
      <span ogColorAreaSlider axis="x" class="saturation" aria-label="Saturation"></span>
      <span ogColorAreaSlider axis="y" class="brightness" aria-label="Brightness"></span>
    </div>
  </div>
  <div ogColorSlider channel="hue">
    <div ogColorSliderTrack class="track">
      <div ogColorSliderThumb class="thumb" aria-label="Hue"></div>
    </div>
  </div>
</div>
```

```css
.area {
  position: relative;
  inline-size: 16rem;
  block-size: 12rem;
  background: var(--og-color-area-background);
  touch-action: none; /* a drag moves the colour, not the page */
  forced-color-adjust: none; /* keeps the plane, and the focus cues drawn on it, in forced colours */
}
.dot {
  position: absolute;
  left: var(--og-color-area-x); /* physical: saturation grows rightward in every direction */
  bottom: var(--og-color-area-y);
  translate: -50% 50%;
  box-sizing: border-box;
  inline-size: 1rem;
  block-size: 1rem;
  border: 2px solid #fff;
  border-radius: 50%;
  background: var(--og-color);
}
.dot > span {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  outline: none; /* the cues below replace it */
}
.dot:has(> :focus-visible) {
  outline: 2px solid #fff;
  outline-offset: 2px;
  box-shadow: 0 0 0 5px #000;
}
/* A guide line along the axis the arrow keys move: horizontal for saturation, vertical for brightness. */
.area::before {
  content: "";
  position: absolute;
  display: none;
  pointer-events: none;
  background: #fff;
  box-shadow: 0 0 0 1px #000;
}
.area:has(> .dot > .saturation:focus-visible)::before {
  display: block;
  inset-inline: 0;
  block-size: 1px;
  bottom: var(--og-color-area-y);
}
.area:has(> .dot > .brightness:focus-visible)::before {
  display: block;
  inset-block: 0;
  inline-size: 1px;
  left: var(--og-color-area-x);
}
```

- The area edits saturation on x and brightness on y; `space="hsl"` puts lightness on y. It keeps hue and alpha, so a picker pairs it with a hue slider and, if you need one, an opacity slider. `--og-color-area-background` paints the plane at the colour's hue, at black and white too, so dragging to black and back keeps the hue.
- The root is the pointer surface. A press moves the colour to the pointer as it goes down and a drag follows it; a press on the Thumb keeps its offset instead of jumping. The press and its drag are one edit: the owner's `valueChange` fires on each write, and its `valueCommit` emits once when the gesture ends, normally at release, and only if the gesture wrote. A press on the colour's own position writes nothing, so a null value stays null and nothing commits. A press replayed from before hydration is the whole edit and commits as it's handled, if it writes. The owner is the picker in the recipe above: listen to the picker's `valueChange` and `valueCommit`, since the area's own outputs stay silent inside a picker.
- The two axis sliders are the keyboard and screen-reader controls, each its own tab stop on its own axis. Name both. Put them on non-interactive elements, such as `span`s, in the Thumb as above, so focus sits where the colour is: a `button` keeps its own tab stop and activation while the area is disabled. Give each axis its own focus cue: the recipe's guide line shows which way the arrows move.
- Standalone, the area owns its colour: bind `[formField]` or `[(value)]` on it, and it joins a Field as one group control named by the Field's Labels, like a picker. Inside a picker, the picker owns the colour, the form binding and the Field.
- `focus()` and `focusBoundControl()` focus the saturation slider, or the y slider when there's no saturation slider.
- Keep the area's root borderless. The pointer maps over its border box, while the plane and the Thumb are laid out in its padding box, so a border moves the pointer off the colour it paints. Draw a frame with `outline` or a wrapper.
- Don't change the area's `space` while the user drags.
- Don't take or release the pointer's capture during a press on the area, or detach the area's view mid-drag. The area can miss that drag's end and stay dragging, its edit uncommitted, until something else ends it: a later move without the button, a disable or readonly change, or its next press, which ends that drag first.

| Key on an axis slider                      | Effect on that slider's axis only |
| ------------------------------------------ | --------------------------------- |
| ArrowRight, ArrowUp / ArrowLeft, ArrowDown | next / previous whole value       |
| PageUp / PageDown                          | ±10, rounded to a whole value     |
| Home / End                                 | 0 / 100                           |

The keys never move between axes: ArrowUp on the saturation slider raises saturation, not brightness. That keeps each slider's announced value the one that changes when a screen reader passes an arrow key through, as NVDA does in focus mode. The axes are physical in right-to-left text too, matching the plane. Not yet qualified with assistive technology: When a browser receives an increment or decrement accessibility action on a horizontal custom slider, it sends an arrow key that swaps in right-to-left: Safari by the browser interface's direction, whatever the page's `dir`, and Chrome by the slider's own text direction (browser source; VoiceOver's delivery of those actions wasn't run). Where that swap applies, increment on the saturation slider lowers saturation. Touch screen readers' adjust gestures haven't been tested either.

## A text field

```html
<div ogField #accentField="ogField">
  <span ogFieldLabel>Accent</span>
  <div ogColorPicker [formField]="theme.accent">
    <!-- … an area and sliders … -->
    <div ogColorField format="hexa">
      <input ogColorFieldInput aria-label="Hex" />
    </div>
  </div>
  @if (accentField.state.errorsShown()) {
  <span ogFieldError>{{ accentError() }}</span>
  }
</div>
```

```ts
protected readonly accentError = computed(() =>
  this.theme.accent().errors().some((error) => error.kind === "colorParse")
    ? "Type a colour such as #3366ff or hsl(225 100% 60%)."
    : "Pick an accent colour.",
);
```

- The Input keeps what the user types until they leave it or press Enter. Then it parses the text: a colour writes once, commits once and shows in `format`, so `3366ff` (bare hex digits read as hex) becomes `#3366ffff`; empty text writes null; anything else stays as typed and writes nothing. Text without alpha keeps the current alpha, and text naming the colour the value already renders writes nothing, keeping its exact channels.
- Unparseable text is a `colorParse` error on the form field bound to the owner, the picker here, so the form is invalid and `submit()` skips its action until the text is fixed or anything writes the colour. The error has no `message`: word it in your Field Error, as `accentError` does. State `invalid` says whether a commit kept unparseable text.
- Leaving the Input or pressing Enter without an edit commits nothing, and so does retyping the text it showed, even where that text rounds the stored colour. Enter commits before the form's submission it also triggers, so a submit handler sees the new colour.
- Any other write, another part's, yours or a form `reset()`, replaces the text and clears the error, also while the user types. A `format` change does too; a `format` bound in a template takes effect when that binding updates at change detection.
- While an input method composes, Enter does nothing and a blur waits for the composition to end. A write from elsewhere then replaces the text when the composition ends, and the waiting blur commits nothing. An Enter already `defaultPrevented` commits nothing either.
- One field per colour: a second `ogColorFieldInput` attached to the same picker or field throws.
- Standalone, the field owns its colour: bind `[formField]` or `[(value)]` on `ogColorField`, and its Input joins a Field as a labelable control, so `<label ogFieldLabel>` names it. Inside a picker, the picker owns the colour, the form binding and the Field, and the Input marks itself `aria-invalid` while its text is unparseable or the picker's Field shows errors. Without a Field or picker, a static `aria-invalid` of yours stays while its text is fine.

## Swatches and a preview

```html
<div ogColorPicker [formField]="theme.accent" aria-label="Accent colour">
  <div ogColorSwatchGroup aria-label="Presets" class="presets">
    @for (preset of presets; track preset.name) {
    <button ogColorSwatchItem [color]="preset.color" [attr.aria-label]="preset.name"></button>
    }
  </div>
</div>
<span
  ogColorSwatch
  [color]="theme.accent().value()"
  [attr.aria-label]="'Current colour: ' + (theme.accent().value()?.toString('rgb') ?? 'none')"
  class="preview"
></span>
```

```css
.presets > button,
.preview {
  box-sizing: border-box;
  inline-size: 1.5rem;
  block-size: 1.5rem;
  border: 1px solid #0003;
  background: var(--og-color, repeating-conic-gradient(#ccc 0 25%, #fff 0 50%) 0 / 8px 8px);
  forced-color-adjust: none;
}
.preview {
  display: inline-block;
}
.presets > [data-checked] {
  border: 3px solid currentColor;
  box-shadow: inset 0 0 0 2px Canvas;
}
.presets > :focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 2px;
}
```

- The group is a [Radio Group](../radio-group/README.md): one tab stop, the arrow keys move and check, Home and End go to the ends. Activating a swatch writes its colour, in the swatch's own space, once and commits once, when that changes the value: see the next point.
- The checked swatch is the one whose colour renders as the value, the same 8-bit RGBA, so a typed `#e11d48` checks the Rose preset. Of several matching swatches, the one the user last activated stays checked, else the first in DOM order. Activating the checked swatch writes nothing, even when its exact channels differ from the value's. Activating another swatch that looks the same moves the check, and writes only if its exact colour differs. Inside a picker the group carries `aria-invalid` while the picker's Field shows errors and `aria-readonly` while the picker's bound field is readonly.
- Name each swatch, such as with `aria-label`; a colour alone isn't a name. Style it from `--og-color` and `data-checked`, and keep the checked mark apart from the focus mark, as the border and outline above do, and visible against a preset of the same colour, as the `Canvas` ring inside the border is: Tab lands on the checked swatch, and the arrow keys check the swatch they focus.
- Standalone, the group owns its colour: bind `[formField]` or `[(value)]`, and it joins a Field as a group control, as a Radio Group does.
- `ogColorSwatch` only shows a colour: `role="img"` and `--og-color`. Name it after the colour it shows, as the `aria-label` above does, since an image with a fixed name reads the same for every colour; an inline element such as a `span` needs a `display` that honours its size. With a null colour `--og-color` is `initial`, so the `var()` fallback above draws "no colour", also inside a picker whose own `--og-color` it would otherwise inherit.

## Composing

A directive that applies `ogColorPicker` through `hostDirectives` and takes `[formField]` has two supported shapes, and either way defines a `focus()` that calls the picker's:

- It exposes the picker's `value`, `valueChange`, `disabled` and `touch`, keeping the default Options.
- It declares its own `value` model and `disabled` input, provides itself with `OrigamiColorPickerOptions.provideExisting()`, and exposes `touch`.

Other replacement Options, such as `provideFactory()` over a separate signal, are for a picker without `[formField]`: under one, the form would write one value while the parts edit another.

A directive that applies `ogColorSlider` must expose its `channel` input, which Angular requires for a composed directive's required input; its own Options' `channel` wins over it. Standalone under `[formField]`, it follows the same two shapes with `OrigamiColorSliderOptions`.

A standalone `ogColorArea`, `ogColorField` or `ogColorSwatchGroup` under `[formField]` follows the same two shapes with `OrigamiColorAreaOptions`, `OrigamiColorFieldOptions` or `OrigamiColorSwatchGroupOptions`. A directive that applies `ogColorAreaSlider` must expose its `axis` input, and its own `OrigamiColorAreaSliderOptions` `axis` wins over it. Likewise a directive that applies `ogColorSwatchItem` must expose its required `color` input, and its own `OrigamiColorSwatchItemOptions` `color` wins over it.

## Server rendering

Server HTML carries the picker's `role="group"`, `--og-color` and Field ARIA, each slider's and area's custom properties and each Thumb's and axis slider's attributes and `aria-valuetext`, so the picker paints before it hydrates. A key, a track press or an area press before hydration is replayed once, and commits once if it writes; a replayed area press doesn't start a drag. The text field's Input renders its text and the swatches their checked state on the server. Text typed into the Input before it hydrates stays; a blur or Enter before hydration commits it once the field hydrates, unless more typing followed it before hydration or the user edits it live first: that text then commits on its own blur or Enter. If the colour's text in the field's format changed before a deferred field hydrated, the Input shows the new text, discarding what was typed against the old one; a change that text doesn't show, such as a fractional channel or alpha in `hex`, keeps what was typed, and its commit replaces that change. Enter before hydration also submits the form natively, which an Angular `(submit)` handler can't stop, and a form that is already live while its field is dormant submits the colour as it was before the typed text. A swatch click before hydration is replayed once and writes and commits if it changes the value. Keep a picker's parts, an area's Thumb and axis sliders, a swatch group's swatches, and a field with its form in one hydrate boundary: a part in a separate `@defer` block that hasn't hydrated yet isn't reachable by `focus()`, and a dormant swatch keeps its server check and tab stop, so two swatches can read checked, or two be tab stops, until it hydrates. A `style-src-attr 'none'` content security policy blocks the custom properties until hydration, as it does the Slider's.

## Unsupported

- `ogColorPicker`, or an `ogColorArea` standalone or inside a picker, on an element with another part that writes `aria-labelledby`, such as a Collapsible Panel, Tabs Panel, Fieldset, Checkbox group or Tree root. Put the picker or area inside it.
- `ogColorPicker` or `ogColorArea` on an element with another part that writes `data-disabled`, such as a Field. Put the picker or area inside the Field.
- `ogColorSlider` with `ogSlider`, `ogSliderMultiple` or another part that writes `data-orientation`, and `ogColorSliderThumb` or `ogColorAreaSlider` with a part that writes `role`, as for the [Slider](../slider/README.md).
- `ogColorArea` with a part that writes `data-dragging`, such as a Slider root or a [Splitter](../splitter/README.md) part.
- `[formField]` on a slider or area inside a picker.
- Any two of `ogColorPicker`, `ogColorSlider` and `ogColorArea` on one element: their `value` and `disabled` inputs collide. Put the slider or area inside the picker, and give a slider and an area their own elements.
- `ogColorField` or `ogColorSwatchGroup` on one element with each other, a picker, a slider or an area, or with a part that writes `data-disabled`, such as a Field; and a swatch group with a part that writes `aria-labelledby` or with another roving root, such as a Radio Group or Toolbar. Put each in its own element.
- `[formField]` on a text field or swatch group inside a picker.
- `ogColorFieldInput` on one element with `ogFieldControl` or another Input that joins a Field itself: both write its `id` and `aria-invalid`.
- `ogColorSwatch` on a swatch item's element, an `ogRadioGroupItem` inside a swatch group, and a Radio Group or Toolbar between a swatch group and its swatches.
- Moving mounted swatches without re-creating them: the first matching swatch follows the earlier order until a swatch is added or removed or the colour changes.
- An area sharing a pointer surface with another one, nested inside it, around it or on its element: another area, or a slider Track such as an `ogColorSlider`'s. A press there reaches both. Give each its own sibling surface; an overlay can still position one over the other.
- A listener that destroys a colour part, replaces its Options or parts, writes its state or moves focus while it's still activating or dragging. A `valueChange` handler may still restore the previous colour through the owner's own `value`, as above.

There are no per-channel number fields, no field that writes as you type and no Escape to revert typed text, no colour names, no hue × saturation area, no wheel or eyedropper, no OKLCH, Lab or HWB, and no native form value or `<input type="color">`.
