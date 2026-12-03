import { Directive, inject } from "@angular/core";
import { OrigamiSliderTrack } from "@loozo/origami-ui/slider";
import { ColorSliderContext } from "./color-slider-context";

/**
 * A Color slider's Track: an `ogSliderTrack`, the area a press and drag move the Thumb along. It
 * binds nothing of its own; the consumer paints it from the root's `--og-color-slider-stops`.
 * Requires a nearest `ogColorSlider`.
 */
@Directive({
  selector: "[ogColorSliderTrack]",
  hostDirectives: [OrigamiSliderTrack],
})
export class OrigamiColorSliderTrack {
  constructor() {
    inject(ColorSliderContext);
  }
}
