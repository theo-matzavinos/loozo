import { Component, TemplateRef, ViewContainerRef, signal, viewChild } from "@angular/core";
import {
  OrigamiColor,
  type OrigamiColorChannel,
  OrigamiColorPicker,
  OrigamiColorSlider,
  OrigamiColorSliderThumb,
  OrigamiColorSliderTrack,
} from "@loozo/origami-ui/color";
import { ClearOnInit } from "./destroyed-before-registration.js";

// CP12: C5's pattern for the colour Thumb. A consumer hook earlier in an embedded view destroys
// that view before the Thumb's ngOnInit, which Angular still runs. The slider and its picker stay
// outside the destroyed view, and a replacement Thumb then mounts under the same slider. A second
// picker's keyed @for moves its two sliders without recreating them, so document order then differs
// from the order they registered in.

@Component({
  selector: "color-lifetimes",
  imports: [
    ClearOnInit,
    OrigamiColorPicker,
    OrigamiColorSlider,
    OrigamiColorSliderThumb,
    OrigamiColorSliderTrack,
  ],
  template: `
    <section>
      <h2>Thumb destroyed before it registers</h2>
      <button type="button" data-testid="unregistered-thumb-mount" (click)="mount()">
        Mount a Thumb whose view is destroyed during initialization
      </button>
      <button type="button" data-testid="unregistered-thumb-remount" (click)="remount()">
        Mount a replacement Thumb
      </button>
      <div ogColorPicker #picker="ogColorPicker" [(value)]="value">
        <div ogColorSlider channel="hue">
          <div ogColorSliderTrack>
            <ng-template #thumbPart let-outlet let-label="label">
              <i [clearOnInit]="outlet"></i>
              <div
                ogColorSliderThumb
                aria-label="Hue"
                [attr.data-testid]="'unregistered-' + label + '-thumb'"
              ></div>
            </ng-template>
            <ng-container #thumbOutlet />
          </div>
        </div>
        <div ogColorSlider channel="alpha">
          <div ogColorSliderTrack>
            <div
              ogColorSliderThumb
              aria-label="Opacity"
              data-testid="unregistered-alpha-thumb"
            ></div>
          </div>
        </div>
      </div>
      <button type="button" data-testid="unregistered-thumb-focus" (click)="picker.focus()">
        Focus the picker
      </button>
    </section>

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
  readonly value = signal<OrigamiColor | null>(OrigamiColor.hsb(210, 70, 40));
  readonly reorderedValue = signal<OrigamiColor | null>(OrigamiColor.hsb(210, 70, 40));
  readonly order = signal<readonly OrigamiColorChannel[]>(["hue", "alpha"]);
  readonly thumbPart = viewChild.required("thumbPart", { read: TemplateRef });
  readonly thumbOutlet = viewChild.required("thumbOutlet", { read: ViewContainerRef });

  /** The Thumb's view clears its own outlet before the Thumb's `ngOnInit`. */
  mount(): void {
    this.thumbOutlet().createEmbeddedView(this.thumbPart(), {
      $implicit: this.thumbOutlet(),
      label: "gone",
    });
  }

  /** Moves the sliders' views; the keyed `@for` keeps each one, so neither registers again. */
  reverse(): void {
    this.order.update((order) => [...order].reverse());
  }

  /** A replacement under the same slider, which nothing destroys. */
  remount(): void {
    this.thumbOutlet().createEmbeddedView(this.thumbPart(), { $implicit: null, label: "kept" });
  }
}
