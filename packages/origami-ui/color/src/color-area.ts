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
 * Color area root: a 2D plane that edits two channels of a colour at once, saturation on x and
 * brightness (`space="hsb"`) or lightness (`space="hsl"`) on y, from the bottom up. The root is
 * the pointer surface: a press writes both channels under the pointer in one write and a drag
 * follows it, committing once when it ends. Two `ogColorAreaSlider` parts, one per axis, are the
 * keyboard and assistive-technology controls, each its own tab stop on its own axis. Requires an
 * `ogColorAreaThumb`, which the sliders usually sit in, for grabbing the colour's position.
 *
 * Inside an `ogColorPicker` it edits the picker's colour, ignores its own `value` model, is
 * disabled while the picker is, and commits and touches through the picker; binding
 * `[formField]` on it there is unsupported. Standalone it owns its colour. It writes in its own
 * space, converting the colour when it differs, and keeps hue and alpha; a press or key that
 * lands on the colour's rendered position writes nothing, so a null value stays null and a
 * colour keeps its space. While the value is null it shows the null base, `hsb(0 0% 0%)`.
 *
 * The axes are physical in every direction: saturation grows rightward and the keys and pointer
 * agree with the background. Binds `role="group"`, `--og-color-area-x` and `--og-color-area-y`
 * (the position as percentages), `--og-color` (the colour at full opacity, as `rgb()` text) and
 * `--og-color-area-background` (the plane at the colour's hue as two gradient layers), all
 * without layout, so server HTML carries them; and `data-disabled` and `data-dragging`. The
 * consumer sets `touch-action: none` on the surface.
 *
 * Standalone it is an Angular Signal Forms value control: `[formField]` binds its `value` model,
 * writes its `disabled` input and listens to `touch`, which it emits when focus leaves the area;
 * `focusBoundControl()` calls `focus()`. It joins the nearest `ogField` as a group control,
 * named by the Field's Labels; inside a picker the picker is the Field's control instead.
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
