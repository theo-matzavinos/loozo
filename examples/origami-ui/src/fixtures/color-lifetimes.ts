import { Component, signal } from "@angular/core";
import {
  OrigamiColor,
  type OrigamiColorChannel,
  OrigamiColorPicker,
  OrigamiColorSlider,
  OrigamiColorSliderThumb,
  OrigamiColorSliderTrack,
} from "@loozo/origami-ui/color";

// CP12: a picker's keyed @for moves its two sliders without recreating them, so document order then
// differs from the order they registered in.

@Component({
  selector: "color-lifetimes",
  imports: [
    OrigamiColorPicker,
    OrigamiColorSlider,
    OrigamiColorSliderThumb,
    OrigamiColorSliderTrack,
  ],
  template: `
    <section>
      <h2>Sliders reordered after they register</h2>
      <button type="button" data-testid="reordered-reverse" (click)="reverse()">
        Reverse the sliders
      </button>
      <div ogColorPicker #reordered="ogColorPicker" [(value)]="reorderedValue">
        @for (channel of order(); track channel) {
          <div ogColorSlider [channel]="channel">
            <div ogColorSliderTrack>
              <div
                ogColorSliderThumb
                [attr.aria-label]="channel"
                [attr.data-testid]="'reordered-' + channel + '-thumb'"
              ></div>
            </div>
          </div>
        }
      </div>
      <button type="button" data-testid="reordered-focus" (click)="reordered.focus()">
        Focus the reordered picker
      </button>
    </section>
  `,
})
export class ColorLifetimes {
  readonly reorderedValue = signal<OrigamiColor | null>(OrigamiColor.hsb(210, 70, 40));
  readonly order = signal<readonly OrigamiColorChannel[]>(["hue", "alpha"]);

  /** Moves the sliders' views; the keyed `@for` keeps each one, so neither registers again. */
  reverse(): void {
    this.order.update((order) => [...order].reverse());
  }
}
