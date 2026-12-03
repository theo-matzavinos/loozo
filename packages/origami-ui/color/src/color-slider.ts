import {
  DestroyRef,
  Directive,
  ElementRef,
  booleanAttribute,
  inject,
  input,
  model,
} from "@angular/core";
import { outputFromObservable, outputToObservable } from "@angular/core/rxjs-interop";
import type { FormValueControl } from "@angular/forms/signals";
import { OrigamiSlider, OrigamiSliderOptions, ɵOrigamiSliderPart } from "@loozo/origami-ui/slider";
import type { OrigamiSliderOrientation } from "@loozo/origami-ui/slider";
import { NEVER } from "rxjs";
import type { OrigamiColor, OrigamiColorChannel, OrigamiColorSpace } from "./color";
import { ColorPickerContext } from "./color-picker-context";
import { ColorSliderContext } from "./color-slider-context";
import { OrigamiColorSliderOptions } from "./color-slider-options";
import type { OrigamiColorValueText } from "./color-slider-options";
import { OrigamiColorSliderState } from "./color-slider-state";

/**
 * Color slider root: one channel of a colour on an `ogSlider`, which it composes, so keys, Page
 * distances, pointer dragging, right-to-left and vertical behaviour, commits and hydration
 * replay are the Slider's (SPEC section 29). The range and step are the channel's: hue 0–360,
 * red, green and blue 0–255, saturation, lightness and brightness 0–100, each by 1, and alpha
 * 0–1 by 0.01. Requires an `ogColorSliderTrack` around an `ogColorSliderThumb`.
 *
 * Inside an `ogColorPicker` it edits the picker's colour, ignores its own `value` model, is
 * disabled while the picker is, and commits and touches through the picker; binding
 * `[formField]` on it there is unsupported. Standalone it owns its colour. It writes alpha in
 * the colour's own space, hue in the colour's space when that's HSL or HSB, and every other
 * channel in its own `space`, converting the colour when it differs; so an opacity edit never
 * converts, and an HSB hue slider keeps an HSL colour HSL. While the value is null it shows the
 * null base, `hsb(0 0% 0%)`, and its first edit that moves the channel writes the first colour.
 *
 * Binds the `--og-color` custom property (the colour as `rgb()` text) and
 * `--og-color-slider-stops`, the gradient stops along the channel for the consumer's
 * `linear-gradient(to right in srgb, var(--og-color-slider-stops))`: a fixed rainbow for hue,
 * transparent to opaque for alpha, otherwise the colour with the channel at its minimum and
 * maximum (and its midpoint for lightness). Both need no layout, so server HTML carries them.
 * The Slider mirrors keys and the pointer in right-to-left text; the gradient's direction is the
 * consumer's CSS, such as `to left` under `:dir(rtl)` and `to top` while vertical. `ogSlider`
 * also binds `--og-slider-percent`, `data-orientation`, `data-disabled` and `data-dragging`.
 *
 * Standalone it is an Angular Signal Forms value control: `[formField]` binds its `value` model,
 * writes its `disabled` input and listens to `touch`, which it emits when focus leaves the
 * Thumb; `focusBoundControl()` calls `focus()`. Its Thumb joins the nearest `ogField`, as an
 * `ogSlider` Thumb does; inside a picker the picker is the Field's control instead.
 *
 * @example
 * ```html
 * <div ogColorSlider channel="hue" [(value)]="accent">
 *   <div ogColorSliderTrack class="track">
 *     <div ogColorSliderThumb class="thumb" aria-label="Hue"></div>
 *   </div>
 * </div>
 * ```
 */
@Directive({
  selector: "[ogColorSlider]",
  exportAs: "ogColorSlider",
  hostDirectives: [OrigamiSlider],
  providers: [
    OrigamiColorSliderOptions.provideExisting(() => OrigamiColorSlider),
    ColorSliderContext,
    OrigamiColorSliderState,
    OrigamiSliderOptions.provideFactory(() => inject(ColorSliderContext).sliderOptions),
    {
      provide: ɵOrigamiSliderPart,
      useFactory: () => inject(ColorPickerContext, { optional: true })?.sliderPart ?? null,
    },
  ],
  host: {
    "[style.--og-color]": "colorProperty()",
    "[style.--og-color-slider-stops]": "stopsProperty()",
  },
})
export class OrigamiColorSlider
  implements OrigamiColorSliderOptions, FormValueControl<OrigamiColor | null>
{
  /**
   * Own colour model, default null; standalone, `valueChange` emits user key and pointer writes
   * to this model, and `[formField]` binds it. Ignored inside a picker. Replaced Options supply
   * the effective value instead and do not fabricate this output.
   */
  readonly value = model<OrigamiColor | null>(null);
  /**
   * Own disabled input, default false with boolean-attribute coercion; standalone,
   * `[formField]` writes it from the field's `disabled()` rules. Replaced Options supply
   * effective policy instead.
   */
  readonly disabled = input(false, { transform: booleanAttribute });
  /** The channel it edits; required. */
  readonly channel = input.required<OrigamiColorChannel>();
  /**
   * Own edit space, default `undefined`: `rgb` for red, green and blue, `hsl` for lightness and
   * `hsb` otherwise. A channel outside it throws when the slider first renders. Replaced Options
   * supply the effective space instead.
   */
  readonly space = input<OrigamiColorSpace | undefined>(undefined);
  /** Own orientation, default `horizontal`, as `ogSlider`'s. */
  readonly orientation = input<OrigamiSliderOrientation>("horizontal");
  /**
   * Own value text function, default `undefined`: the Thumb's `aria-valuetext` is then the
   * channel's value in the page's locale (`LOCALE_ID`), hue in degrees (`210°`), saturation,
   * lightness, brightness and alpha as percentages (`50%`) and red, green and blue as whole
   * numbers. A function replaces it; it receives the colour in the space the slider edits, and
   * `color.get(channel)` is the channel unrounded, the Thumb's value except where the Thumb snaps a
   * converted value within floating error of a stop to that stop.
   */
  readonly valueText = input<OrigamiColorValueText | undefined>(undefined);
  /** This slider's readonly effective observation, shared with its descendants. */
  readonly state = inject(OrigamiColorSliderState);

  readonly #context = inject(ColorSliderContext);
  readonly #slider = inject(OrigamiSlider);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);

  /**
   * Standalone, emits when focus leaves the Thumb; `[formField]` marks its field touched. Silent
   * inside a picker, whose `touch` emits when focus leaves the picker.
   */
  readonly touch = outputFromObservable(this.#ownTouches());
  /**
   * Standalone, emits the colour once a user edit is finished, as `ogSlider` commits: after each
   * key that writes, after a Track press replayed before hydration that writes, and when a
   * pointer drag that wrote ends; never on destruction or for external writes. A `valueChange`
   * handler that restores the previous colour still gets one commit carrying it. Silent inside a
   * picker, whose `valueCommit` emits instead.
   */
  readonly valueCommit = outputFromObservable(this.#context.commits);

  /** @internal The colour as `rgb()` text. */
  protected readonly colorProperty = this.#context.colorText;
  /** @internal The gradient stops along the channel. */
  protected readonly stopsProperty = this.#context.stops;

  constructor() {
    this.#slider.valueCommit.subscribe(() => {
      this.#context.owner.commit();
    });
  }

  /** @internal Registers with the nearest picker for its `focus()`. */
  ngOnInit(): void {
    this.#context.picker?.register(
      {
        element: this.#element,
        disabled: this.#context.disabled,
        thumb: this.#context.thumb,
        focus: (options) => this.focus(options),
      },
      this.#destroyRef,
    );
  }

  /**
   * Focuses the Thumb once it has registered; does nothing before and while disabled. Signal
   * Forms' `focusBoundControl()` calls it.
   * @param options - Passed to the Thumb's native `focus()`.
   */
  focus(options?: FocusOptions): void {
    this.#slider.focus(options);
  }

  /** The composed Slider's touches when standalone; nothing inside a picker. */
  #ownTouches() {
    if (this.#context.picker !== null) {
      return NEVER;
    }

    return outputToObservable(this.#slider.touch);
  }
}
