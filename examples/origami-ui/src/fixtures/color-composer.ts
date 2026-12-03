import { Directive, booleanAttribute, inject, input, model, signal } from "@angular/core";
import type { WritableSignal } from "@angular/core";
import {
  OrigamiColor,
  OrigamiColorPicker,
  OrigamiColorPickerOptions,
  OrigamiColorSlider,
  OrigamiColorSliderOptions,
} from "@loozo/origami-ui/color";
import type { OrigamiColorChannel } from "@loozo/origami-ui/color";

/** A colour as the fixture prints it: its own space's text, or `null`. */
export function describeColor(color: OrigamiColor | null): string {
  if (color === null) {
    return "null";
  }

  return color.toString(color.space);
}

/**
 * The replacement Options a factory composer reads: settings the consumer owns as ordinary
 * signals, so its exposed `value` and `disabled` inputs are decoys.
 */
export abstract class ReplacementColor {
  abstract readonly value: WritableSignal<OrigamiColor | null>;
  abstract readonly disabled: WritableSignal<boolean>;
}

/**
 * CP10: a picker composed through `hostDirectives` whose Options come from a factory over the
 * consumer's own signals; the exposed `value` and `disabled` are decoys it ignores.
 */
@Directive({
  selector: "[colorFactoryPicker]",
  hostDirectives: [
    {
      directive: OrigamiColorPicker,
      inputs: ["value", "disabled"],
      outputs: ["valueChange", "valueCommit"],
    },
  ],
  providers: [
    OrigamiColorPickerOptions.provideFactory(() => {
      const replacement = inject(ReplacementColor);

      return { value: replacement.value, disabled: replacement.disabled };
    }),
  ],
})
export class ColorFactoryPicker {}

/**
 * CP10: a channel slider whose own record is its existing Options: a hue slider over its own
 * `value` model and `disabled` input, always in HSL. Angular requires the composed root's
 * required `channel` input to be exposed; the Options' own `channel` wins over it.
 */
@Directive({
  selector: "[colorExistingSlider]",
  exportAs: "colorExistingSlider",
  hostDirectives: [
    { directive: OrigamiColorSlider, inputs: ["channel"], outputs: ["valueCommit"] },
  ],
  providers: [OrigamiColorSliderOptions.provideExisting(() => ColorExistingSlider)],
})
export class ColorExistingSlider implements OrigamiColorSliderOptions {
  readonly value = model<OrigamiColor | null>(OrigamiColor.hsl(30, 60, 50));
  readonly disabled = input(false, { transform: booleanAttribute });
  readonly channel = signal<OrigamiColorChannel>("hue");
  readonly space = signal<"hsl">("hsl");
  readonly orientation = signal<"horizontal">("horizontal");
  readonly valueText = signal(undefined);
}

/**
 * CP12: a channel slider whose Options are its own record with a live `disabled` signal, so a
 * script can disable it in the same task that calls its picker's `focus()`.
 */
@Directive({
  selector: "[colorLiveSlider]",
  exportAs: "colorLiveSlider",
  hostDirectives: [{ directive: OrigamiColorSlider, inputs: ["channel"] }],
  providers: [OrigamiColorSliderOptions.provideExisting(() => ColorLiveSlider)],
})
export class ColorLiveSlider implements OrigamiColorSliderOptions {
  readonly value = model<OrigamiColor | null>(null);
  readonly disabled = signal(false);
  readonly channel = signal<OrigamiColorChannel>("hue");
  readonly space = signal(undefined);
  readonly orientation = signal<"horizontal">("horizontal");
  readonly valueText = signal(undefined);
}
