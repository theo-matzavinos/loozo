import { Component, signal } from "@angular/core";
import {
  OrigamiColor,
  OrigamiColorArea,
  OrigamiColorAreaSlider,
  OrigamiColorAreaThumb,
  OrigamiColorPicker,
  OrigamiColorSlider,
  OrigamiColorSliderThumb,
  OrigamiColorSliderTrack,
} from "@loozo/origami-ui/color";

@Component({
  selector: "bench-root, bench-color",
  imports: [
    OrigamiColorArea,
    OrigamiColorAreaSlider,
    OrigamiColorAreaThumb,
    OrigamiColorPicker,
    OrigamiColorSlider,
    OrigamiColorSliderTrack,
    OrigamiColorSliderThumb,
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
    </div>
  `,
})
export class Workload {
  protected readonly channels = ["hue", "alpha"] as const;
  readonly color = signal<OrigamiColor | null>(OrigamiColor.hsb(210, 70, 40));
}
