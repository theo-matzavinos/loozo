import { isPlatformBrowser } from "@angular/common";
import { Component, PLATFORM_ID, inject, signal } from "@angular/core";
import {
  OrigamiColor,
  OrigamiColorPicker,
  OrigamiColorSlider,
  OrigamiColorSliderThumb,
  OrigamiColorSliderTrack,
  OrigamiColorSwatchGroup,
  OrigamiColorSwatchItem,
} from "@loozo/origami-ui/color";
import { describeColor } from "./color-composer.js";
import { ColorFieldSplitPart } from "./color-field-split-part.js";

// CP50 and CP60's split boundaries. `split` is a picker over `hsb(210 70% 40%)` whose field sits in
// its own `@defer (on immediate; hydrate on interaction)` block, from its own chunk
// (color-field-split-part.ts), so under incremental hydration the field stays dormant until the
// user edits it while the picker is live. `split-swatches` is a swatch group over
// `hsb(0 100% 100%)` whose Pure red swatch sits first, in its own `@defer (on immediate; hydrate
// when hydrateItems())` block, and whose Red `rgb(255 0 0)` swatch is live. Without incremental
// hydration the server renders each block's placeholder and the browser renders the blocks at
// once. In the browser, `window.colorFieldSplitFixture` is this fixture.

@Component({
  selector: "acceptance-color-field-split-fixture",
  host: { "[attr.data-client-rendered]": "clientRendered" },
  imports: [
    ColorFieldSplitPart,
    OrigamiColorPicker,
    OrigamiColorSlider,
    OrigamiColorSliderThumb,
    OrigamiColorSliderTrack,
    OrigamiColorSwatchGroup,
    OrigamiColorSwatchItem,
  ],
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach split colour behavior
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>

    <div
      ogColorPicker
      [(value)]="value"
      data-testid="split"
      (valueCommit)="commits.set([...commits(), describe($event)])"
    >
      <div ogColorSlider channel="hue">
        <div ogColorSliderTrack>
          <div ogColorSliderThumb aria-label="Split hue" data-testid="split-hue"></div>
        </div>
      </div>
      @defer (on immediate; hydrate on interaction) {
        <acceptance-color-field-split-part />
      } @placeholder {
        <p>Deferred split field</p>
      }
    </div>
    <button type="button" data-testid="split-write" (click)="value.set(blue)">
      Write the picker blue
    </button>
    <output data-testid="split-value">{{ describe(value()) }}</output>
    <output data-testid="split-commits">{{ commits().join(" ") }}</output>

    <div
      ogColorSwatchGroup
      [(value)]="swatchValue"
      aria-label="Split presets"
      data-testid="split-swatches"
      (valueChange)="swatchChanges.set([...swatchChanges(), describe($event)])"
      (valueCommit)="swatchCommits.set([...swatchCommits(), describe($event)])"
    >
      @defer (on immediate; hydrate when hydrateItems()) {
        <button
          ogColorSwatchItem
          [color]="red"
          aria-label="Pure red"
          data-testid="split-pure"
          [attr.data-client-rendered]="clientRendered"
        ></button>
      } @placeholder {
        <span>Deferred Pure red</span>
      }
      <button
        ogColorSwatchItem
        color="rgb(255 0 0)"
        aria-label="Red"
        data-testid="split-red"
      ></button>
    </div>
    <output data-testid="split-swatches-value">{{ describe(swatchValue()) }}</output>
    <output data-testid="split-swatches-changes">{{ swatchChanges().join(" ") }}</output>
    <output data-testid="split-swatches-commits">{{ swatchCommits().join(" ") }}</output>
  `,
})
export class ColorFieldSplitFixture {
  readonly clientRendered = isPlatformBrowser(inject(PLATFORM_ID)) || null;
  readonly attached = signal(false);
  protected readonly describe = describeColor;
  protected readonly red = OrigamiColor.hsb(0, 100, 100);
  protected readonly blue = OrigamiColor.rgb(51, 102, 255);
  readonly value = signal<OrigamiColor | null>(OrigamiColor.hsb(210, 70, 40));
  readonly commits = signal<readonly string[]>([]);
  readonly swatchValue = signal<OrigamiColor | null>(OrigamiColor.hsb(0, 100, 100));
  readonly swatchChanges = signal<readonly string[]>([]);
  readonly swatchCommits = signal<readonly string[]>([]);
  /** Hydrates Pure red's block under incremental hydration. */
  readonly hydrateItems = signal(false);

  constructor() {
    if (this.clientRendered) {
      (
        window as unknown as { colorFieldSplitFixture: ColorFieldSplitFixture }
      ).colorFieldSplitFixture = this;
    }
  }
}
