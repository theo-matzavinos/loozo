import { Directive, computed, input } from "@angular/core";
import { injectDeferred } from "@loozo/origami-ui/utils";
import type { OrigamiColor } from "./color";
import { OrigamiColorSwatchOptions } from "./color-swatch-options";
import { colorInput } from "./color-transform";

/**
 * A static colour preview: static `role="img"` (a consumer's static `role` overrides it) and
 * `--og-color`, its colour as `rgb()` text, for the consumer's CSS. While the colour is null,
 * `--og-color` is `initial`, so `var(--og-color, <fallback>)` draws the fallback, also inside a
 * picker whose own `--og-color` would otherwise inherit. It has no owner, policy or commits; the
 * consumer names it after the colour it shows, such as with `aria-label`.
 *
 * @example
 * ```html
 * <span
 *   ogColorSwatch
 *   [color]="accent()"
 *   [attr.aria-label]="'Current colour: ' + (accent()?.toString('rgb') ?? 'none')"
 * ></span>
 * ```
 */
@Directive({
  selector: "[ogColorSwatch]",
  providers: [OrigamiColorSwatchOptions.provideExisting(() => OrigamiColorSwatch)],
  host: {
    role: "img",
    "[style.--og-color]": "colorProperty()",
  },
})
export class OrigamiColorSwatch implements OrigamiColorSwatchOptions {
  /**
   * Own colour, default null: an `OrigamiColor`, text `OrigamiColor.parse` accepts, or null; other
   * text throws a `TypeError` when bound. Replaced Options supply the effective colour instead.
   */
  readonly color = input<OrigamiColor | null, OrigamiColor | string | null>(null, {
    transform: (value: OrigamiColor | string | null) => {
      if (value === null) {
        return null;
      }

      return colorInput("ogColorSwatch", value);
    },
  });

  readonly #options = injectDeferred(OrigamiColorSwatchOptions);

  /** @internal The colour as `rgb()` text, or `initial` while null. */
  protected readonly colorProperty = computed(() => {
    return this.#options().color()?.toString("rgb") ?? "initial";
  });
}
