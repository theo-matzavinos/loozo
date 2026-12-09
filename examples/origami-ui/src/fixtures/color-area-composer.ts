import { Directive, inject, signal } from "@angular/core";
import type { WritableSignal } from "@angular/core";
import type { OrigamiColorChannel } from "@loozo/origami-ui/color";
import {
  OrigamiColor,
  OrigamiColorArea,
  OrigamiColorAreaOptions,
  OrigamiColorAreaSlider,
  OrigamiColorAreaSliderOptions,
} from "@loozo/origami-ui/color";

/**
 * The replacement Options a factory area reads: settings the consumer owns as ordinary signals,
 * so its exposed `value` and `disabled` inputs are decoys.
 */
export abstract class ReplacementArea {
  abstract readonly areaValue: WritableSignal<OrigamiColor | null>;
  abstract readonly areaDisabled: WritableSignal<boolean>;
}

/**
 * CP28: an area composed through `hostDirectives` whose Options come from a factory over the
 * consumer's own signals, always in HSL, with a value text naming the channel, its value and the
 * colour's space; the exposed `value` and `disabled` are decoys.
 */
@Directive({
  selector: "[colorFactoryArea]",
  hostDirectives: [
    {
      directive: OrigamiColorArea,
      inputs: ["value", "disabled"],
      outputs: ["valueCommit"],
    },
  ],
  providers: [
    OrigamiColorAreaOptions.provideFactory(() => {
      const replacement = inject(ReplacementArea);

      return {
        value: replacement.areaValue,
        disabled: replacement.areaDisabled,
        space: signal<"hsl">("hsl"),
        valueText: signal((color: OrigamiColor, channel: OrigamiColorChannel) => {
          return `${channel} ${Math.round(color.get(channel))} in ${color.space}`;
        }),
      };
    }),
  ],
})
export class ColorFactoryArea {}

/**
 * An axis slider whose own record is its existing Options: always the y axis. Angular requires
 * the composed slider's required `axis` input to be exposed; the Options' own `axis` wins over it.
 */
@Directive({
  selector: "[colorExistingAxis]",
  hostDirectives: [{ directive: OrigamiColorAreaSlider, inputs: ["axis"] }],
  providers: [OrigamiColorAreaSliderOptions.provideExisting(() => ColorExistingAxis)],
})
export class ColorExistingAxis implements OrigamiColorAreaSliderOptions {
  readonly axis = signal<"y">("y");
}
