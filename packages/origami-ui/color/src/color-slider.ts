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
 * Edits one channel of a colour, such as hue or opacity, by dragging a thumb or with the keyboard.
 * It needs an `ogColorSliderTrack` with an `ogColorSliderThumb` inside it, and it composes
 * `ogSlider`, whose keys, dragging and vertical and right-to-left behaviour it has. The channel
 * sets the range and the step: hue 0 to 360, red, green and blue 0 to 255 and the others 0 to 100,
 * all by 1, and alpha 0 to 1 by 0.01.
 *
 * Inside an `ogColorPicker` it edits the picker's colour, and its own `value`, `touch` and
 * `valueCommit` aren't used. Don't bind `[formField]` on it there. Outside a picker it holds its
 * own colour and is an Angular Signal Forms control: put `[formField]` on it, and it emits `touch`
 * when focus leaves the Thumb. Inside an `ogField` its Thumb is then the Field's control.
 *
 * An edit converts the colour to the slider's `space` only when it must: alpha never does, and hue
 * keeps an HSL or HSB colour's space. While the value is null it shows opaque black, and the first
 * edit that moves the channel writes a colour.
 *
 * It sets `--og-color`, the colour as `rgb()` text, and `--og-color-slider-stops`, the gradient
 * along the channel. Paint the Track with `linear-gradient(to right in srgb,
 * var(--og-color-slider-stops))`, with `to left` in right-to-left text and `to top` when vertical.
 * It also has `ogSlider`'s `--og-slider-percent`, `data-orientation`, `data-disabled` and
 * `data-dragging`.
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
