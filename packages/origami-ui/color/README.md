# Color

Color is an immutable colour value and the parts that edit one. A picker owns one colour for the parts inside it and is one [Angular Signal Forms](https://angular.dev/guide/forms/signals/overview) control, joining a [Field](../field/README.md) as a group; each channel slider edits one channel of that colour on a track, with the [Slider](../slider/README.md)'s keys, pointer, commits and hydration. You draw every surface; Color renders the colour and each channel's gradient into custom properties your CSS paints.

[src/color/accent-picker.ts](../snippets/src/color/accent-picker.ts "playground")

| Directive            | Configuration                                                                                                                                                                                                                             |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ogColorPicker`      | `value: OrigamiColor \| null` model (default `null`), `disabled` (default `false`); outputs `touch` and `valueCommit`; `focus()`                                                                                                          |
| `ogColorSlider`      | `channel` (required), `space` (default `undefined`: the channel's default space), `orientation` (default `'horizontal'`), `valueText` (default `undefined`), `disabled` (default `false`); outside a picker also `value` (default `null`) |
| `ogColorSliderTrack` | none: the slider's pointer surface                                                                                                                                                                                                        |
| `ogColorSliderThumb` | none: the focusable `role="slider"`, with a default `aria-valuetext`                                                                                                                                                                      |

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

- The picker is the form control and the Field's group: the Field's Label names it and its Description and Error describe it. Name each Thumb yourself with `aria-label`. Each Thumb carries the form's `aria-invalid` and `aria-readonly`.
- Inside a picker, a slider's own `value`, `[formField]`, `touch` and `valueCommit` don't apply: the picker owns the colour, commits once per finished edit and touches once when focus leaves it, not while focus moves between its sliders. `disabled` on one slider disables only that slider.
- `valueCommit` emits once per finished edit: each key that writes, and the end of a drag that wrote. A key that changes nothing, such as Home at the minimum, commits nothing. Save there instead of on every `valueChange`. External writes and a form reset never commit.
- `focus()` and `focusBoundControl()` focus the first slider whose `ogColorSliderThumb` takes focus, in document order, skipping disabled ones and ones whose Thumb is hidden or not rendered.
- While the value is null, the parts show opaque black, `hsb(0 0% 0%)`, and the first edit that moves a channel off it writes a colour. A hue edit from null writes black with that hue, so only the Thumb moves; bind a non-null initial value for a visible start.

## Channel sliders

`channel` picks what the slider edits: `red`, `green`, `blue`, `hue`, `saturation`, `lightness`, `brightness` or `alpha`. `space` picks which space's channel, when it's ambiguous: saturation is HSB's unless you set `space="hsl"`. Defaults: `rgb` for red, green and blue, `hsl` for lightness, `hsb` for the rest. A channel the space doesn't have, such as `channel="hue" space="rgb"`, throws when the slider first renders.

- An edit converts the colour only when it must: opacity keeps the colour's space, and hue keeps an HSL or HSB colour's space. Any other channel converts to the slider's space, so mixing HSL lightness with HSB saturation in one picker switches the value's space as you edit.
- Range and steps: red, green and blue 0–255, hue 0–360, the others 0–100, alpha 0–1 by 0.01. Page keys move a tenth of the range. End on hue writes 360, the same colour as 0, with the Thumb at the end.
- `--og-color-slider-stops` lists the track's gradient stops from the channel's minimum to its maximum: a fixed rainbow for hue, transparent to opaque for alpha, otherwise the current colour at both ends. Paint it with `in srgb` along the track: `to right`, `to left` in right-to-left text and `to top` with `orientation="vertical"`. Under an alpha track, draw a checkerboard so transparency shows.
- The default `aria-valuetext` reads the value in the page's locale (`LOCALE_ID`): `210°`, `50%`, or `128` for red, green and blue. `valueText` replaces it: it receives the colour in the space the slider edits, and `color.get(channel)` is the channel unrounded. The Thumb's own value snaps a conversion's floating error to the nearest stop (hue `210.00000000000003` from `#abc` reads `210`), so the first arrow key moves a full step; a value stored in the slider's space, such as alpha `0.9999999995`, isn't snapped.
- Outside a picker, a slider owns its own colour: bind `[formField]` or `[(value)]` on it, and it joins a Field through its Thumb like a [Slider](../slider/README.md).
- Don't change `channel` or `space` while the user drags.

## Composing

A directive that applies `ogColorPicker` through `hostDirectives` and takes `[formField]` has two supported shapes, and either way defines a `focus()` that calls the picker's:

- It exposes the picker's `value`, `valueChange`, `disabled` and `touch`, keeping the default Options.
- It declares its own `value` model and `disabled` input, provides itself with `OrigamiColorPickerOptions.provideExisting()`, and exposes `touch`.

Other replacement Options, such as `provideFactory()` over a separate signal, are for a picker without `[formField]`: under one, the form would write one value while the parts edit another.

A directive that applies `ogColorSlider` must expose its `channel` input, which Angular requires for a composed directive's required input; its own Options' `channel` wins over it. Standalone under `[formField]`, it follows the same two shapes with `OrigamiColorSliderOptions`.

## Server rendering

Server HTML carries the picker's `role="group"`, `--og-color` and Field ARIA, each slider's custom properties and each Thumb's slider attributes and `aria-valuetext`, so the picker paints before it hydrates. A key or a track press before hydration is replayed once, and commits once if it writes. Keep a picker's sliders in its hydrate boundary: a slider in a separate `@defer` block that hasn't hydrated yet isn't reachable by `focus()`. A `style-src-attr 'none'` content security policy blocks the custom properties until hydration, as it does the Slider's.

## Unsupported

- `ogColorPicker` on an element with another part that writes `aria-labelledby`, such as a Collapsible Panel, Tabs Panel, Fieldset, Checkbox group or Tree root. Put the picker inside it.
- `ogColorSlider` with `ogSlider`, `ogSliderMultiple` or another part that writes `data-orientation`, and `ogColorSliderThumb` with a part that writes `role`, as for the [Slider](../slider/README.md).
- `[formField]` on a slider inside a picker.
- `ogColorPicker` and `ogColorSlider` on one element: their `value` and `disabled` inputs collide. Put the slider inside the picker.

There is no colour area, text field or swatch list yet, no wheel or eyedropper, no OKLCH, Lab or HWB, and no native form value or `<input type="color">`.
