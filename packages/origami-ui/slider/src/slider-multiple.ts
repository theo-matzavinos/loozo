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
 * Slider root with several thumbs: an array of values on one horizontal or vertical range, the
 * `i`-th `ogSliderThumb` in DOM order holding the value at index `i`, all inside one
 * `ogSliderTrack`. Allowed values are `minValue + k·step` up to `maxValue`, as for `ogSlider`.
 * A Thumb stops at its neighbours, at least `minStepsBetweenThumbs` steps away, compared exactly
 * as decimals, and never crosses or pushes them; its `aria-valuemin` and `aria-valuemax` reach as
 * far as it can move. Only user input writes, one value at a time in a fresh array that keeps the
 * length and every other value; external values are never normalized, and a Thumb whose
 * neighbours leave it no room writes nothing until they change. A Thumb without a value is inert;
 * a value without a Thumb is kept and still bounds its neighbours.
 *
 * A press on the Track moves the Thumb nearest to the pointer; on Thumbs stacked at one value, a
 * press waits for the first move and picks the one that can move that way. Static
 * `role="group"` (a consumer's static `role` overrides it), `data-orientation`, an empty
 * `data-dragging` while a drag is live, and the fill's `--og-slider-start` and `--og-slider-end`:
 * the least and greatest Thumb positions, the start 0% with fewer than two Thumbs. It binds no
 * `data-disabled`; style disabled Thumbs by their `aria-disabled`.
 *
 * It is an Angular Signal Forms value control for a `number[]` or `readonly number[]` field:
 * `[formField]` binds its `value` model, writes its `disabled` input and listens to `touch`,
 * which it emits when focus leaves the root, not while it moves between Thumbs;
 * `focusBoundControl()` calls `focus()`. The bounds are `minValue` and `maxValue`, not `min()`
 * and `max()` rules, which Signal Forms types to number fields. It joins its nearest `ogField` as
 * a group: its `aria-labelledby` names the Field's Labels and its `aria-describedby` the
 * Descriptions, then the mounted Errors, while each Thumb with a value binds `aria-invalid` and
 * `aria-readonly`; no Thumb binds `aria-required`. Outside a Field, and as a second control the
 * Field ignores, every part keeps its static values. It has no `name` or native form value.
 *
 * With its own model, `valueChange` emits every user write, each step of a drag included;
 * `valueCommit` emits the array once per finished edit.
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
