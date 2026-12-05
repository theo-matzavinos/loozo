import { Component, signal } from "@angular/core";
import {
  OrigamiColor,
  OrigamiColorArea,
  OrigamiColorAreaSlider,
  OrigamiColorAreaThumb,
  OrigamiColorField,
  OrigamiColorFieldInput,
  OrigamiColorPicker,
  OrigamiColorSlider,
  OrigamiColorSliderThumb,
  OrigamiColorSliderTrack,
  OrigamiColorSwatch,
  OrigamiColorSwatchGroup,
  OrigamiColorSwatchItem,
} from "@loozo/origami-ui/color";

@Component({
  selector: "bench-root, bench-color",
  imports: [
    OrigamiColorArea,
    OrigamiColorAreaSlider,
    OrigamiColorAreaThumb,
    OrigamiColorField,
    OrigamiColorFieldInput,
    OrigamiColorPicker,
    OrigamiColorSlider,
    OrigamiColorSliderTrack,
    OrigamiColorSliderThumb,
    OrigamiColorSwatch,
    OrigamiColorSwatchGroup,
    OrigamiColorSwatchItem,
  ],
  template: `
    <div ogColorPicker [(value)]="color" aria-label="Accent">
      <div ogColorArea>
        <div ogColorAreaThumb>
          <span ogColorAreaSlider axis="x" aria-label="Saturation"></span>
          <span ogColorAreaSlider axis="y" aria-label="Brightness"></span>
        </div>
      </div>
      @for (channel of channels; track channel) {
        <div ogColorSlider [channel]="channel">
          <div ogColorSliderTrack>
            <div ogColorSliderThumb [attr.aria-label]="channel"></div>
          </div>
        </div>
      }
      <div ogColorField>
        <input ogColorFieldInput aria-label="Hex" />
      </div>
      <div ogColorSwatchGroup aria-label="Presets">
        @for (preset of presets; track preset.name) {
          <button ogColorSwatchItem [color]="preset.color" [attr.aria-label]="preset.name"></button>
        }
      </div>
    </div>
    <span ogColorSwatch [color]="color()" aria-label="Current colour"></span>
  `,
})
export class Workload {
  protected readonly channels = ["hue", "alpha"] as const;
  protected readonly presets = [
    { name: "Rose", color: "#e11d48" },
    { name: "Blue", color: "#2563eb" },
  ];
  readonly color = signal<OrigamiColor | null>(OrigamiColor.hsb(210, 70, 40));
}
