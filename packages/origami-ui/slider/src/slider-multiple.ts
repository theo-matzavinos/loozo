import {
  DestroyRef,
  Directive,
  ElementRef,
  booleanAttribute,
  computed,
  inject,
  input,
  model,
  numberAttribute,
} from "@angular/core";
import { outputFromObservable } from "@angular/core/rxjs-interop";
import type { FormValueControl } from "@angular/forms/signals";
import { ɵOrigamiDescribedBy } from "@loozo/origami-ui/utils";
import { SliderContext } from "./slider-context";
import { SliderModel } from "./slider-model";
import { SliderMultipleModel } from "./slider-multiple-model";
import { OrigamiSliderMultipleOptions } from "./slider-multiple-options";
import { OrigamiSliderMultipleState } from "./slider-multiple-state";
import type { OrigamiSliderOrientation } from "./slider-options";

/**
 * Chooses several numbers on one range, such as a lowest and a highest price. Its value is an
 * array: the first `ogSliderThumb` in the DOM holds the first number, the second the next. Put all
 * of them inside one `ogSliderTrack`.
 *
 * A Thumb stops at its neighbours, at least `minStepsBetweenThumbs` steps away, and never crosses
 * or pushes them. Each user edit writes a new array with one number changed. Values your code sets
 * are never changed, sorted or limited. A Thumb without a number can't be moved until the array has
 * one for it, and a number without a Thumb is kept. A press on the Track moves the nearest Thumb;
 * where Thumbs share a number, the drag's direction chooses one.
 *
 * `valueChange` emits on every step of a drag. `valueCommit` emits the array once per finished
 * edit, so save there.
 *
 * It is an Angular Signal Forms control for an array field: put `[formField]` on the root, which
 * emits `touch` when focus leaves it. The bounds are `minValue` and `maxValue`, which form rules
 * don't set: write rules about the array with `validate()`. Inside an `ogField` the root is the
 * Field's control, as a group. Name each Thumb yourself.
 *
 * It is a `role="group"` and sets `--og-slider-start` and `--og-slider-end`, for your CSS to draw
 * the fill between the lowest and highest Thumbs, or from 0% with only one, `data-orientation` and
 * `data-dragging`. It has no `data-disabled`: style disabled Thumbs by `aria-disabled`.
 *
 * @example
 * ```html
 * <div ogSliderMultiple [(value)]="price" maxValue="500" step="5" minStepsBetweenThumbs="2">
 *   <div ogSliderTrack class="track">
 *     <div ogSliderThumb class="thumb" aria-label="Minimum price"></div>
 *     <div ogSliderThumb class="thumb" aria-label="Maximum price"></div>
 *   </div>
 * </div>
 * ```
 */
@Directive({
  selector: "[ogSliderMultiple]",
  exportAs: "ogSliderMultiple",
  hostDirectives: [ɵOrigamiDescribedBy],
  providers: [
    OrigamiSliderMultipleOptions.provideExisting(() => OrigamiSliderMultiple),
    SliderMultipleModel,
    { provide: SliderModel, useExisting: SliderMultipleModel },
    SliderContext,
    OrigamiSliderMultipleState,
  ],
  host: {
    role: "group",
    "[attr.data-orientation]": "effectiveOrientation()",
    "[attr.data-dragging]": "draggingAttribute()",
    "[attr.aria-labelledby]": "ariaLabelledBy()",
    "[style.--og-slider-start]": "fillStart()",
    "[style.--og-slider-end]": "fillEnd()",
    "(focusout)": "focusLeft($event)",
  },
})
export class OrigamiSliderMultiple
  implements OrigamiSliderMultipleOptions, FormValueControl<readonly number[]>
{
  /**
   * Own readonly-array model, default `[]`; `valueChange` emits user key and pointer writes to
   * this model, each a fresh array, and `[formField]` binds it. Replaced Options supply the
   * effective value instead and do not fabricate this output.
   */
  readonly value = model<readonly number[]>([]);
  /**
   * Own lowest value, default 0, with number-attribute coercion (`minValue="20"`). Replaced
   * Options supply the effective bound instead.
   */
  readonly minValue = input(0, { transform: numberAttribute });
  /**
   * Own highest value, default 100, with number-attribute coercion (`maxValue="500"`). Replaced
   * Options supply the effective bound instead.
   */
  readonly maxValue = input(100, { transform: numberAttribute });
  /**
   * Own step, default 1, counted from `minValue`, with number-attribute coercion (`step="5"`).
   * Replaced Options supply the effective step instead.
   */
  readonly step = input(1, { transform: numberAttribute });
  /**
   * Own least distance between neighbouring Thumbs in whole steps, default 0, with
   * number-attribute coercion (`minStepsBetweenThumbs="2"`). Replaced Options supply it instead.
   */
  readonly minStepsBetweenThumbs = input(0, { transform: numberAttribute });
  /**
   * Own disabled input, default false with boolean-attribute coercion; `[formField]` writes it
   * from the field's `disabled()` rules. Replaced Options supply effective policy instead.
   */
  readonly disabled = input(false, { transform: booleanAttribute });
  /**
   * Own orientation, default `horizontal`: `vertical` puts `minValue` at the Track's bottom edge.
   * Replaced Options supply the effective orientation instead.
   */
  readonly orientation = input<OrigamiSliderOrientation>("horizontal");
  /** This root's readonly effective observation, shared with its descendants. */
  readonly state = inject(OrigamiSliderMultipleState);

  readonly #context = inject(SliderContext);
  readonly #model = inject(SliderMultipleModel);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);

  /** Emits when focus leaves the root, not between its Thumbs; `[formField]` marks its field touched. */
  readonly touch = outputFromObservable(this.#context.touches);
  /**
   * Emits the array once a user edit is finished, under the same rules as `ogSlider`'s
   * `valueCommit`: after each key that writes, after a Track press replayed before hydration that
   * writes, and when a pointer drag that wrote ends; never when the slider or a part is
   * destroyed, and never for external writes. The payload is the effective array at that moment,
   * the one State `value()` returns, read once for every subscriber.
   */
  readonly valueCommit = outputFromObservable(this.#model.commits);

  /** @internal The effective orientation, always present. */
  protected readonly effectiveOrientation = this.#context.orientation;
  /** @internal Present while a pointer drag is live. */
  protected readonly draggingAttribute = computed(() => {
    if (this.#context.dragging()) {
      return "";
    }

    return null;
  });
  /** @internal The Field's Label IDs inside a Field; otherwise the static value. */
  protected readonly ariaLabelledBy = this.#model.group.labelledBy;
  /** The positions of the Thumbs that have a value. */
  readonly #pairedPercents = computed(() =>
    this.#context.percents().slice(0, this.#context.pairedCount()),
  );
  /** @internal The least Thumb position, 0% with fewer than two Thumbs. */
  protected readonly fillStart = computed(() => {
    const percents = this.#pairedPercents();

    if (percents.length < 2) {
      return "0%";
    }

    return `${Math.min(...percents)}%`;
  });
  /** @internal The greatest Thumb position, 0% without a Thumb. */
  protected readonly fillEnd = computed(() => {
    const percents = this.#pairedPercents();

    if (percents.length === 0) {
      return "0%";
    }

    return `${Math.max(...percents)}%`;
  });

  /** @internal Joins the nearest Field once Angular has set its inputs. */
  ngOnInit(): void {
    this.#model.group.register(this.#destroyRef);
  }

  /**
   * Focuses the first Thumb in DOM order that has a value and takes focus; a Thumb that is, or
   * contains, the focused element keeps it, and any focus change during an attempt ends it. Does nothing while disabled, before a Thumb has registered, in its
   * `ngOnInit`, and after destruction. Signal Forms' `focusBoundControl()` calls it.
   * @param options - Passed to the Thumb's native `focus()`.
   */
  focus(options?: FocusOptions): void {
    this.#context.focus(options);
  }

  /** @internal Touch notification for Signal Forms, only when focus leaves the root's element. */
  protected focusLeft(event: FocusEvent): void {
    const next = event.relatedTarget;

    if (next instanceof Node && this.#element.contains(next)) {
      return;
    }

    this.#context.left();
  }
}
