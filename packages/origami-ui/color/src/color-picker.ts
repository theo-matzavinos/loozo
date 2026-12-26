import {
  DestroyRef,
  Directive,
  ElementRef,
  booleanAttribute,
  computed,
  inject,
  input,
  model,
} from "@angular/core";
import { outputFromObservable } from "@angular/core/rxjs-interop";
import type { FormValueControl } from "@angular/forms/signals";
import { ɵOrigamiDescribedBy } from "@loozo/origami-ui/utils";
import type { OrigamiColor } from "./color";
import { ColorDraft } from "./color-draft";
import { NULL_BASE } from "./color-owner";
import { ColorPickerContext } from "./color-picker-context";
import { OrigamiColorPickerOptions } from "./color-picker-options";
import { OrigamiColorPickerState } from "./color-picker-state";

/**
 * Holds one colour, an `OrigamiColor` or null, for the colour parts whose nearest picker it is:
 * `ogColorSlider`, `ogColorArea`, `ogColorField` and `ogColorSwatchGroup`. Every part edits the
 * picker's colour, and the picker is the one form control. A part is disabled while the picker is
 * or while it is itself. It draws nothing: you supply the markup and the CSS.
 *
 * While the value is null the sliders and areas show opaque black, and the first edit that moves
 * one writes a colour. `valueChange` emits on every step of a drag. `valueCommit` emits once per
 * finished edit, so save there.
 *
 * It is an Angular Signal Forms control: put `[formField]` on the picker, not on its parts. The
 * picker emits `touch` when focus leaves it, not when focus moves between its parts. While the
 * bound field is readonly, edits write nothing.
 *
 * It is a `role="group"`. Inside an `ogField` it is the Field's control: the Field's Labels name
 * it, and its Descriptions and Errors describe it. Outside one, name it with `aria-label` or
 * `aria-labelledby`. Each slider and text field inside it also needs its own name.
 *
 * It sets `--og-color`, the colour as `rgb()` text for your CSS, and `data-disabled` while
 * disabled. It has no `name` and no native form value.
 *
 * @example
 * ```html
 * <div ogField>
 *   <span ogFieldLabel>Accent</span>
 *   <div ogColorPicker [formField]="form.accent">
 *     <div ogColorSlider channel="hue">
 *       <div ogColorSliderTrack><div ogColorSliderThumb aria-label="Hue"></div></div>
 *     </div>
 *     <div ogColorSlider channel="alpha">
 *       <div ogColorSliderTrack><div ogColorSliderThumb aria-label="Opacity"></div></div>
 *     </div>
 *   </div>
 * </div>
 * ```
 */
@Directive({
  selector: "[ogColorPicker]",
  exportAs: "ogColorPicker",
  hostDirectives: [ɵOrigamiDescribedBy],
  providers: [
    ColorPickerContext,
    ColorDraft,
    OrigamiColorPickerState,
    OrigamiColorPickerOptions.provideExisting(() => OrigamiColorPicker),
  ],
  host: {
    role: "group",
    "[attr.aria-labelledby]": "ariaLabelledBy()",
    "[attr.data-disabled]": "disabledAttribute()",
    "[style.--og-color]": "colorProperty()",
    "(focusout)": "focusLeft($event)",
  },
})
export class OrigamiColorPicker
  implements OrigamiColorPickerOptions, FormValueControl<OrigamiColor | null>
{
  /**
   * Own colour model, default null; `valueChange` emits every part's user write to this model,
   * each step of a drag included, and `[formField]` binds it. Replaced Options supply the
   * effective value instead and do not fabricate this output.
   */
  readonly value = model<OrigamiColor | null>(null);
  /**
   * Own disabled input, default false with boolean-attribute coercion; `[formField]` writes it
   * from the field's `disabled()` rules. Replaced Options supply effective policy instead.
   */
  readonly disabled = input(false, { transform: booleanAttribute });
  /** This picker's readonly effective observation, shared with its descendants. */
  readonly state = inject(OrigamiColorPickerState);

  readonly #context = inject(ColorPickerContext);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);

  /**
   * Emits when focus leaves the picker; `[formField]` marks its field touched. Angular skips
   * marking a readonly field touched.
   */
  readonly touch = outputFromObservable(this.#context.touches);
  /**
   * Emits the colour, or null, once a part's user edit is finished: for a channel slider, after
   * each key that writes and when a pointer drag that wrote ends, as `ogSlider` commits; never
   * when the picker or a part is destroyed, and never for external writes. The payload is the
   * effective value at that moment, read once for every subscriber, after the write's
   * `valueChange` handlers ran.
   */
  readonly valueCommit = outputFromObservable(this.#context.owner.commits);

  /** @internal The Field's Label IDs inside a Field; otherwise the static value. */
  protected readonly ariaLabelledBy = this.#context.labelledBy;
  /** @internal Present while disabled. */
  protected readonly disabledAttribute = computed(() => {
    if (this.#context.owner.disabled()) {
      return "";
    }

    return null;
  });
  /** @internal The colour, or the null base, as `rgb()` text for the consumer's CSS. */
  protected readonly colorProperty = computed(() => {
    return (this.#context.owner.color() ?? NULL_BASE).toString("rgb");
  });

  /** @internal Joins the nearest Field once Angular has set its inputs. */
  ngOnInit(): void {
    this.#context.registerWithField(this.#destroyRef);
  }

  /**
   * Focuses the first part, in DOM order, that takes focus, such as the first enabled channel
   * slider's Thumb. Does nothing while no part takes focus. Signal Forms' `focusBoundControl()`
   * calls it. A listener that destroys the picker, replaces its Options or parts, writes its state
   * or moves focus while it's still activating or dragging isn't supported.
   * @param options - Passed to the part's `focus()`.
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
