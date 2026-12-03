import { Component, signal } from "@angular/core";
import {
  OrigamiColor,
  OrigamiColorSlider,
  OrigamiColorSliderThumb,
  OrigamiColorSliderTrack,
} from "@loozo/origami-ui/color";

// SSR-only consumer rendered by tests/acceptance/ssr-checks.mjs (CP13, CP19); never imported by
// browser routes. `saturation` is a standalone HSL saturation slider over `hsl(120 50% 25%)`;
// `wrong` is a hue slider in `rgb`, which must fail through ErrorHandler on the server.

@Component({
  selector: "server-color-app",
  imports: [OrigamiColorSlider, OrigamiColorSliderThumb, OrigamiColorSliderTrack],
  template: `
    <div
      ogColorSlider
      channel="saturation"
      space="hsl"
      [(value)]="color"
      data-testid="server-saturation"
    >
      <div ogColorSliderTrack>
        <div ogColorSliderThumb aria-label="Saturation" data-testid="server-saturation-thumb"></div>
      </div>
    </div>
    <div ogColorSlider channel="hue" space="rgb" data-testid="server-wrong">
      <div ogColorSliderTrack>
        <div ogColorSliderThumb aria-label="Hue"></div>
      </div>
    </div>
  `,
})
export class ServerColorConsumer {
  readonly color = signal<OrigamiColor | null>(OrigamiColor.hsl(120, 50, 25));
}
