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
 * Color picker root: owns one colour, or null, for the colour parts inside it, such as
 * `ogColorSlider`s, and is their one form control. Every part edits the picker's colour live, in
 * the part's own edit space; a part inside a picker ignores its own `value` model, and binding
 * `[formField]` on it is unsupported. A part's effective disabled is the picker's or its own.
 * While the value is null, parts render opaque black, `hsb(0 0% 0%)`; the first user edit that
 * moves a coordinate writes the first colour. User edits are dropped while disabled, while the
 * `[formField]` on the picker is readonly and when they would store the same colour, the same
 * space and channels as the current one. A nested picker owns the parts inside it.
 *
 * Static `role="group"` (a consumer's static `role` overrides it). Binds the `--og-color`
 * custom property, the colour as `rgb()` text (the null base's while null), for the consumer's
 * CSS, and an empty `data-disabled` marker while disabled.
 *
 * It is an Angular Signal Forms value control: `[formField]` binds its `value` model, writes its
 * `disabled` input and listens to `touch`, which it emits when focus leaves the picker, not while
 * focus moves between its parts; `focusBoundControl()` calls `focus()`. It joins its nearest
 * `ogField` as a group control, without `ogFieldControl`: inside a Field its `aria-labelledby`
 * names the Field's Labels, replacing a static value, and is absent while there is none, and its
 * `aria-describedby` names the Field's Descriptions, then its mounted Errors. Its parts carry
 * `aria-invalid` while the Field shows errors and `aria-readonly` while the bound field is
 * readonly; the root binds neither. It registers once Angular has set its inputs. Outside a
 * Field, and as a second control the Field ignores, it keeps a static `aria-labelledby`, and a
 * static `aria-describedby` while no other describer on the element names an ID. It has no
 * `name` or native form value.
 *
 * `valueCommit` emits once per finished edit of any part, for callers that save on change.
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
