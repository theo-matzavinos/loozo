import {
  Directive,
  booleanAttribute,
  computed,
  inject,
  input,
  model,
  numberAttribute,
} from "@angular/core";
import { outputFromObservable } from "@angular/core/rxjs-interop";
import type { FormValueControl } from "@angular/forms/signals";
import { SliderContext } from "./slider-context";
import { OrigamiSliderOptions } from "./slider-options";
import type { OrigamiSliderOrientation } from "./slider-options";
import { SliderModel } from "./slider-model";
import { OrigamiSliderState } from "./slider-state";
import { SliderValueModel } from "./slider-value-model";

/**
 * `numberAttribute` for a bound, except that `undefined` and `null` leave it unset: Signal Forms
 * writes `undefined` once a `min()` or `max()` rule stops applying.
 */
function boundAttribute(value: unknown): number | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }

  return numberAttribute(value);
}

/**
 * Chooses one number on a horizontal or vertical range by dragging a thumb or with the keyboard. It
 * needs an `ogSliderTrack` with an `ogSliderThumb` inside it. For several numbers on one range use
 * `ogSliderMultiple`.
 *
 * The user can choose `min`, `min + step` and so on up to `max`; `max` itself only when a step
 * lands on it. A value your code sets is never changed: one off the steps is kept, and one outside
 * the range is only shown clamped. An invalid range or step isn't reported, and the user then can't
 * change the value.
 *
 * `valueChange` emits on every step of a drag. `valueCommit` emits once per finished edit, so save
 * there.
 *
 * It is an Angular Signal Forms control: put `[formField]` on the root, which emits `touch` when
 * focus leaves the Thumb. The field's `min()` and `max()` rules become the bounds, so don't bind
 * `[min]` or `[max]` next to them. While the field is readonly the user can't change the value.
 * Inside an `ogField` the Thumb is the Field's control.
 *
 * It sets `--og-slider-percent`, the value's position from 0% to 100%, for your CSS to place the
 * Thumb and draw the fill, `data-orientation`, `data-disabled` and `data-dragging`. It has no role:
 * add `role="group"` if you want one. Set `touch-action` on the Track, such as `pan-y` for a
 * horizontal slider, so that touch can drag it. It has no `name` and no native form value.
 *
 * @example
 * ```html
 * <div ogSlider [(value)]="zoom" min="20" max="180" step="10">
 *   <div ogSliderTrack class="track">
 *     <div ogSliderThumb class="thumb" aria-label="Zoom"></div>
 *   </div>
 * </div>
 * ```
 */
@Directive({
  selector: "[ogSlider]",
  exportAs: "ogSlider",
  providers: [
    OrigamiSliderOptions.provideExisting(() => OrigamiSlider),
    SliderValueModel,
    { provide: SliderModel, useExisting: SliderValueModel },
    SliderContext,
    OrigamiSliderState,
  ],
  host: {
    "[style.--og-slider-percent]": "percentProperty()",
    "[attr.data-orientation]": "effectiveOrientation()",
    "[attr.data-disabled]": "disabledAttribute()",
    "[attr.data-dragging]": "draggingAttribute()",
  },
})
export class OrigamiSlider implements OrigamiSliderOptions, FormValueControl<number> {
  /**
   * Own value model, default 0; `valueChange` emits user key and pointer writes to this model,
   * and `[formField]` binds it. Replaced Options supply the effective value instead and do not
   * fabricate this output.
   */
  readonly value = model(0);
  /**
   * Own lowest value, default `undefined`, which means 0, with number-attribute coercion
   * (`min="20"`) that keeps `undefined` and `null` unset; `[formField]` writes it from the field's
   * `min()` rules. Replaced Options supply the effective bound instead.
   */
  readonly min = input(undefined, { transform: boundAttribute });
  /**
   * Own highest value, default `undefined`, which means 100, with number-attribute coercion
   * (`max="180"`) that keeps `undefined` and `null` unset; `[formField]` writes it from the
   * field's `max()` rules. Replaced Options supply the effective bound instead.
   */
  readonly max = input(undefined, { transform: boundAttribute });
  /**
   * Own step, default 1, counted from `min`, with number-attribute coercion (`step="10"`).
   * Replaced Options supply the effective step instead.
   */
  readonly step = input(1, { transform: numberAttribute });
  /**
   * Own disabled input, default false with boolean-attribute coercion; `[formField]` writes it
   * from the field's `disabled()` rules. Replaced Options supply effective policy instead.
   */
  readonly disabled = input(false, { transform: booleanAttribute });
  /**
   * Own orientation, default `horizontal`: `vertical` puts `min` at the Track's bottom edge.
   * Replaced Options supply the effective orientation instead.
   */
  readonly orientation = input<OrigamiSliderOrientation>("horizontal");
  /** This root's readonly effective observation, shared with its descendants. */
  readonly state = inject(OrigamiSliderState);

  readonly #context = inject(SliderContext);
  readonly #model = inject(SliderValueModel);

  /** Emits when focus leaves the Thumb; `[formField]` marks its field touched. */
  readonly touch = outputFromObservable(this.#context.touches);
  /**
   * Emits the value once a user edit is finished: after each key that writes, after a Track press
   * replayed before hydration that writes, and when a pointer drag that wrote ends (release,
   * browser cancel, lost capture, or the slider becoming disabled, readonly or invalidly
   * configured); never when the slider or a part is destroyed, and never for external writes. A
   * key or drag writes only when its value differs from the current one; replaced Options whose
   * `value` signal ignores such a write still commit the unchanged value once. The payload is the
   * effective value at that moment, as State `value()` reads it: not clamped, so an out-of-range or
   * `NaN` value written from outside during a drag is committed as it is. It's emitted after the
   * write's `valueChange` handlers ran, without waiting for parent bindings, so a `[(value)]`
   * setter or `valueChange` handler that normalizes the value is reflected only once that value has
   * reached the slider; such a caller saves its own value.
   */
  readonly valueCommit = outputFromObservable(this.#model.commits);

  /** @internal The clamped value's position, a percentage the consumer's CSS reads. */
  protected readonly percentProperty = computed(() => `${this.#context.percent(0)}%`);
  /** @internal The effective orientation, always present. */
  protected readonly effectiveOrientation = this.#context.orientation;
  /** @internal Present while disabled. */
  protected readonly disabledAttribute = computed(() => {
    if (this.#context.disabled()) {
      return "";
    }

    return null;
  });
  /** @internal Present while a pointer drag is live. */
  protected readonly draggingAttribute = computed(() => {
    if (this.#context.dragging()) {
      return "";
    }

    return null;
  });

  /**
   * Focuses the Thumb once it has registered, in its `ngOnInit`; does nothing before and while
   * disabled. Signal Forms' `focusBoundControl()` calls it.
   * @param options - Passed to the Thumb's native `focus()`.
   */
  focus(options?: FocusOptions): void {
    this.#context.focus(options);
  }
}
