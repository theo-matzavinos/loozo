import { Component, booleanAttribute, input, signal } from "@angular/core";
import { FormField, disabled, form, required } from "@angular/forms/signals";
import {
  OrigamiColor,
  OrigamiColorPicker,
  OrigamiColorSlider,
  OrigamiColorSliderThumb,
  OrigamiColorSliderTrack,
} from "@loozo/origami-ui/color";
import { OrigamiField, OrigamiFieldLabel } from "@loozo/origami-ui/field";

// One picker owns the colour; each slider edits one channel of it. The tracks paint
// --og-color-slider-stops in srgb, and the swatch and thumbs paint --og-color. Each channel's
// name shows above its track and names its Thumb; forced colours keep the swatch and border
// each track.
@Component({
  selector: "app-accent-picker",
  imports: [
    FormField,
    OrigamiColorPicker,
    OrigamiColorSlider,
    OrigamiColorSliderThumb,
    OrigamiColorSliderTrack,
    OrigamiField,
    OrigamiFieldLabel,
  ],
  template: `
    <div ogField class="setting">
      <span ogFieldLabel>Accent</span>
      <div ogColorPicker [formField]="theme.accent" class="picker">
        <span class="swatch"></span>
        @for (part of parts; track part.channel) {
          <div ogColorSlider [channel]="part.channel" class="slider">
            <span class="channel" aria-hidden="true">{{ part.label }}</span>
            <div ogColorSliderTrack class="track" [class.checkered]="part.channel === 'alpha'">
              <div ogColorSliderThumb class="thumb" [attr.aria-label]="part.label"></div>
            </div>
          </div>
        }
      </div>
      <output>{{ model().accent?.toString("hex") }}</output>
    </div>
  `,
  styles: `
    .setting {
      display: grid;
      gap: 0.75rem;
      max-inline-size: 22rem;
    }

    .picker {
      display: grid;
      gap: 0.75rem;
    }

    .picker[data-disabled] {
      opacity: 0.5;
    }

    .slider {
      display: grid;
      gap: 0.25rem;
    }

    .channel {
      font-size: 0.875rem;
    }

    .swatch {
      block-size: 2.5rem;
      border-radius: 0.5rem;
      background: var(--og-color);
    }

    .track {
      --track-direction: to right;
      position: relative;
      block-size: 1rem;
      border-radius: 999px;
      background: linear-gradient(var(--track-direction) in srgb, var(--og-color-slider-stops));
      touch-action: pan-y;
    }

    .track:dir(rtl) {
      --track-direction: to left;
    }

    .track.checkered {
      background:
        linear-gradient(var(--track-direction) in srgb, var(--og-color-slider-stops)),
        repeating-conic-gradient(#999 0 25%, #fff 0 50%) 0 0 / 0.5rem 0.5rem;
    }

    .thumb {
      position: absolute;
      inset-block-start: 50%;
      inset-inline-start: var(--og-slider-percent);
      inline-size: 1.25rem;
      block-size: 1.25rem;
      margin-block-start: -0.625rem;
      margin-inline-start: -0.625rem;
      box-sizing: border-box;
      border: 2px solid #fff;
      border-radius: 50%;
      background: var(--og-color);
      box-shadow: 0 1px 3px rgb(0 0 0 / 0.4);
    }

    .thumb:focus-visible {
      outline: 2px solid #93c5fd;
      outline-offset: 2px;
    }

    @media (forced-colors: active) {
      .swatch {
        forced-color-adjust: none;
        border: 1px solid CanvasText;
      }

      .track {
        border: 1px solid CanvasText;
      }

      .thumb:focus-visible {
        outline-color: Highlight;
      }
    }
  `,
})
export class AccentPicker {
  readonly disabled = input(false, { transform: booleanAttribute });

  protected readonly parts = [
    { channel: "hue", label: "Hue" },
    { channel: "saturation", label: "Saturation" },
    { channel: "brightness", label: "Brightness" },
    { channel: "alpha", label: "Opacity" },
  ] as const;

  protected readonly model = signal({ accent: OrigamiColor.parse("#3366ff")?.to("hsb") ?? null });
  protected readonly theme = form(this.model, (path) => {
    required(path.accent);
    disabled(path.accent, () => this.disabled());
  });
}
