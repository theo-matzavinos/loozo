import { DestroyRef, Directive, booleanAttribute, inject, input, model } from "@angular/core";
import { outputFromObservable } from "@angular/core/rxjs-interop";
import type { FormValueControl } from "@angular/forms/signals";
import { ɵOrigamiDescribedBy } from "@loozo/origami-ui/utils";
import type { OrigamiColor } from "./color";
import { ColorAreaContext } from "./color-area-context";
import { OrigamiColorAreaOptions } from "./color-area-options";
import { OrigamiColorAreaState } from "./color-area-state";
import type { OrigamiColorValueText } from "./color-slider-options";

/**
 * A plane that edits two channels of a colour at once: saturation from left to right, and
 * brightness, or lightness with `space="hsl"`, from bottom to top. It needs an `ogColorAreaThumb`,
 * and two `ogColorAreaSlider`s, one per axis, which are its keyboard and screen reader controls:
 * put them inside the Thumb, so focus shows where the colour is. An edit stores the colour in the
 * area's `space` and keeps its hue and alpha, so pair it with a hue slider.
 *
 * A press on the plane moves the colour to the pointer, a press on the Thumb grabs it where it is,
 * and a drag follows. `valueCommit` emits once when the drag ends, if it wrote. A press on the
 * colour's own position writes nothing. While the value is null it shows opaque black.
 *
 * Inside an `ogColorPicker` it edits the picker's colour, and its own `value`, `touch` and
 * `valueCommit` aren't used. Don't bind `[formField]` on it there. Outside a picker it holds its
 * own colour and is an Angular Signal Forms control: put `[formField]` on it, and it emits `touch`
 * when focus leaves the area. Inside an `ogField` it is then the Field's control, as a group.
 *
 * It is a `role="group"` and sets `--og-color-area-background`, the plane to paint,
 * `--og-color-area-x` and `--og-color-area-y`, the colour's position as percentages from the left
 * and the bottom, `--og-color`, the colour at full opacity, `data-disabled` and `data-dragging`.
 * The axes don't flip in right-to-left text, so place the Thumb with `left` and `bottom`. Set
 * `touch-action: none` on the area, and give it no border, which would shift the pointer from the
 * colour under it.
 *
 * @example
 * ```html
 * <div ogColorArea [(value)]="accent" class="area">
 *   <div ogColorAreaThumb class="dot">
 *     <span ogColorAreaSlider axis="x" aria-label="Saturation"></span>
 *     <span ogColorAreaSlider axis="y" aria-label="Brightness"></span>
 *   </div>
 * </div>
 * ```
 */
@Directive({
  selector: "[ogColorArea]",
  exportAs: "ogColorArea",
  hostDirectives: [ɵOrigamiDescribedBy],
  providers: [
    OrigamiColorAreaOptions.provideExisting(() => OrigamiColorArea),
    ColorAreaContext,
    OrigamiColorAreaState,
  ],
  host: {
    role: "group",
    "[attr.aria-labelledby]": "labelledBy()",
    "[attr.data-disabled]": "disabledAttribute()",
    "[attr.data-dragging]": "draggingAttribute()",
    "[style.--og-color-area-x]": "xProperty()",
    "[style.--og-color-area-y]": "yProperty()",
    "[style.--og-color]": "colorProperty()",
    "[style.--og-color-area-background]": "backgroundProperty()",
    "(pointerdown)": "pressed($event)",
    "(focusout)": "focusLeft($event)",
  },
})
export class OrigamiColorArea
  implements OrigamiColorAreaOptions, FormValueControl<OrigamiColor | null>
{
  /**
   * Own colour model, default null; standalone, `valueChange` emits user key and pointer writes
   * to this model, each step of a drag included, and `[formField]` binds it. Ignored inside a
   * picker. Replaced Options supply the effective value instead and do not fabricate this output.
   */
  readonly value = model<OrigamiColor | null>(null);
  /**
   * Own disabled input, default false with boolean-attribute coercion; standalone,
   * `[formField]` writes it from the field's `disabled()` rules. Replaced Options supply
   * effective policy instead.
   */
  readonly disabled = input(false, { transform: booleanAttribute });
  /** Own plane, default `hsb` (saturation × brightness); `hsl` is saturation × lightness. */
  readonly space = input<"hsb" | "hsl">("hsb");
  /**
   * Own value text function, default `undefined`: each axis slider's `aria-valuetext` is then its
   * channel as a percentage in the page's locale (`LOCALE_ID`), such as `35%`. A function
   * replaces it; it receives the colour in the area's space and the axis's channel.
   */
  readonly valueText = input<OrigamiColorValueText | undefined>(undefined);
  /** This area's readonly effective observation, shared with its descendants. */
  readonly state = inject(OrigamiColorAreaState);

  readonly #context = inject(ColorAreaContext);
  readonly #destroyRef = inject(DestroyRef);

  /**
   * Standalone, emits when focus leaves the area, not while it moves between its axis sliders;
   * `[formField]` marks its field touched. Silent inside a picker, whose `touch` emits instead.
   */
  readonly touch = outputFromObservable(this.#context.touches);
  /**
   * Standalone, emits the colour once a user edit is finished: after each key that writes, after
   * a press replayed before hydration that writes, and when a pointer drag that wrote ends; never
   * on destruction or for external writes. A `valueChange` handler that restores the previous
   * colour still gets one commit carrying it. Silent inside a picker, whose `valueCommit` emits
   * instead.
   */
  readonly valueCommit = outputFromObservable(this.#context.commits);

  /** @internal The Field's Label IDs inside a Field; otherwise the static value. */
  protected readonly labelledBy = this.#context.labelledBy;
  /** @internal The colour at full opacity. */
  protected readonly colorProperty = this.#context.colorText;
  /** @internal The plane's gradient layers. */
  protected readonly backgroundProperty = this.#context.background;

  /** @internal Joins the nearest picker, or standalone the nearest Field, once inputs are set. */
  ngOnInit(): void {
    if (this.#destroyRef.destroyed) {
      return;
    }

    this.#context.register((options) => this.focus(options));
  }

  /**
   * Focuses the x slider, or the y slider while there's no x slider; does nothing while disabled
   * and before a slider registers. Signal Forms' `focusBoundControl()` calls it.
   * @param options - Passed to the slider's native `focus()`.
   */
  focus(options?: FocusOptions): void {
    this.#context.focus(options);
  }

  /** @internal Present while disabled. */
  protected disabledAttribute(): "" | null {
    if (this.#context.disabled()) {
      return "";
    }

    return null;
  }

  /** @internal Present while a drag is live. */
  protected draggingAttribute(): "" | null {
    if (this.#context.dragging()) {
      return "";
    }

    return null;
  }

  /** @internal The saturation position. */
  protected xProperty(): string {
    return `${this.#context.x()}%`;
  }

  /** @internal The brightness or lightness position. */
  protected yProperty(): string {
    return `${this.#context.y()}%`;
  }

  /** @internal */
  protected pressed(event: PointerEvent): void {
    this.#context.press(event);
  }

  /** @internal Touch for Signal Forms, only when focus leaves a standalone area's element. */
  protected focusLeft(event: FocusEvent): void {
    this.#context.left(event);
  }
}
