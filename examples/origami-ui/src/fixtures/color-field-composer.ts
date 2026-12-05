import { Directive, computed, inject, signal } from "@angular/core";
import type { WritableSignal } from "@angular/core";
import {
  OrigamiColor,
  OrigamiColorField,
  OrigamiColorFieldInput,
  OrigamiColorFieldInputOptions,
  OrigamiColorFieldOptions,
  OrigamiColorSwatchGroup,
  OrigamiColorSwatchGroupOptions,
  OrigamiColorSwatchItem,
  OrigamiColorSwatchItemOptions,
} from "@loozo/origami-ui/color";
import type { OrigamiColorFormat } from "@loozo/origami-ui/color";

/**
 * The replacement Options the composer field and swatch group read: settings the consumer owns as
 * ordinary signals, so their exposed `value` and `disabled` inputs are decoys.
 */
export abstract class ReplacementFieldColor {
  abstract readonly value: WritableSignal<OrigamiColor | null>;
  abstract readonly disabled: WritableSignal<boolean>;
  abstract readonly format: WritableSignal<OrigamiColorFormat>;
  abstract readonly swatchValue: WritableSignal<OrigamiColor | null>;
  abstract readonly swatchDisabled: WritableSignal<boolean>;
}

/** CP46: a colour field composed through `hostDirectives` whose Options come from a factory. */
@Directive({
  selector: "[colorFactoryField]",
  hostDirectives: [
    {
      directive: OrigamiColorField,
      inputs: ["value", "disabled"],
      outputs: ["valueChange", "valueCommit"],
    },
  ],
  providers: [
    OrigamiColorFieldOptions.provideFactory(() => {
      const replacement = inject(ReplacementFieldColor);

      return {
        value: replacement.value,
        disabled: replacement.disabled,
        format: replacement.format,
      };
    }),
  ],
})
export class ColorFactoryField {}

/** CP46: an Input whose replacement Options give it a fixed ID, which the Field's Label names. */
@Directive({
  selector: "input[colorRenamedInput]",
  hostDirectives: [OrigamiColorFieldInput],
  providers: [
    OrigamiColorFieldInputOptions.provideFactory(() => ({ id: computed(() => "composer-input") })),
  ],
})
export class ColorRenamedInput {}

/** CP57: a swatch group composed through `hostDirectives` whose Options come from a factory. */
@Directive({
  selector: "[colorFactorySwatches]",
  hostDirectives: [
    {
      directive: OrigamiColorSwatchGroup,
      inputs: ["value", "disabled"],
      outputs: ["valueChange", "valueCommit"],
    },
  ],
  providers: [
    OrigamiColorSwatchGroupOptions.provideFactory(() => {
      const replacement = inject(ReplacementFieldColor);

      return { value: replacement.swatchValue, disabled: replacement.swatchDisabled };
    }),
  ],
})
export class ColorFactorySwatches {}

/**
 * CP57: a swatch whose replacement Options fix its colour at `hsl(225 100% 60%)`; Angular
 * requires the composed item's required `color` input to be exposed, and it is a decoy.
 */
@Directive({
  selector: "button[colorFixedSwatch]",
  hostDirectives: [{ directive: OrigamiColorSwatchItem, inputs: ["color"] }],
  providers: [
    OrigamiColorSwatchItemOptions.provideFactory(() => ({
      color: computed(() => OrigamiColor.hsl(225, 100, 60)),
      disabled: signal(false),
    })),
  ],
})
export class ColorFixedSwatch {}
