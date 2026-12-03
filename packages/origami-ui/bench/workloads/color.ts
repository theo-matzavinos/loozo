import { Component, signal } from "@angular/core";
import {
  OrigamiColor,
  OrigamiColorPicker,
  OrigamiColorSlider,
  OrigamiColorSliderThumb,
  OrigamiColorSliderTrack,
} from "@loozo/origami-ui/color";

@Component({
  selector: "bench-root, bench-color",
  imports: [
    OrigamiColorPicker,
    OrigamiColorSlider,
    OrigamiColorSliderTrack,
    OrigamiColorSliderThumb,
  ],
  template: `
    <div ogColorPicker [(value)]="color" aria-label="Accent">
      @for (channel of channels; track channel) {
        <div ogColorSlider [channel]="channel">
          <div ogColorSliderTrack>
            <div ogColorSliderThumb [attr.aria-label]="channel"></div>
          </div>
        </div>
      }
    </div>
  `,
})
export class Workload {
  protected readonly channels = ["hue", "saturation", "brightness", "alpha"] as const;
  readonly color = signal<OrigamiColor | null>(OrigamiColor.hsb(210, 70, 40));
}
