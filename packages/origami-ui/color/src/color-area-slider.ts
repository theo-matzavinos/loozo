import { DestroyRef, Directive, ElementRef, inject, input, signal } from "@angular/core";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { ColorAreaContext } from "./color-area-context";
import type { ColorAreaAxis } from "./color-area-context";
import { OrigamiColorAreaSliderOptions } from "./color-area-slider-options";

/** A managed flag as its ARIA attribute, or the static attribute while unmanaged (null). */
function formAttribute(managed: boolean | null, own: string | null): string | null {
  if (managed === null) {
    return own;
  }

  if (managed) {
    return "true";
  }

  return null;
}

/**
 * A Color area's axis slider: the focusable `role="slider"` for one axis, `x` (saturation) or
 * `y` (brightness or lightness), each its own tab stop. Every arrow key edits its own axis only:
 * ArrowRight and ArrowUp raise it, ArrowLeft and ArrowDown lower it, in every text direction;
 * PageUp and PageDown move a tenth of the range, Home and End to 0 and 100. Each key that writes
 * commits once.
 *
 * Binds `aria-valuenow` (0–100), `aria-valuemin`, `aria-valuemax`, `aria-valuetext` (the area's
 * `valueText` function's text, or the channel as a percentage such as `35%`),
 * `aria-orientation="vertical"` on y, `tabindex="0"` while enabled, `aria-disabled` while
 * disabled, and `aria-readonly` and `aria-invalid` from the picker's form, or a standalone
 * area's, each replacing the slider's static value while managed. The consumer names it, such as
 * `aria-label="Saturation"`. Its `axis` is read once when it registers and fixed from then on.
 * Requires a nearest `ogColorArea`.
 */
@Directive({
  selector: "[ogColorAreaSlider]",
  providers: [OrigamiColorAreaSliderOptions.provideExisting(() => OrigamiColorAreaSlider)],
  host: {
    role: "slider",
    "aria-valuemin": "0",
    "aria-valuemax": "100",
    "[attr.tabindex]": "tabIndex()",
    "[attr.aria-valuenow]": "valueNow()",
    "[attr.aria-valuetext]": "valueText()",
    "[attr.aria-orientation]": "ariaOrientation()",
    "[attr.aria-disabled]": "ariaDisabled()",
    "[attr.aria-readonly]": "ariaReadonly()",
    "[attr.aria-invalid]": "ariaInvalid()",
    "(keydown)": "keydown($event)",
  },
})
export class OrigamiColorAreaSlider implements OrigamiColorAreaSliderOptions {
  /** The axis it edits; required. Changing it after the slider registers is unsupported. */
  readonly axis = input.required<"x" | "y">();

  readonly #context = inject(ColorAreaContext);
  readonly #options = injectDeferred(OrigamiColorAreaSliderOptions);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);
  /** The axis it registered under; before registration, the Options' axis as first rendered. */
  readonly #registered = signal<ColorAreaAxis | null>(null);
  readonly #staticReadonly = this.#element.getAttribute("aria-readonly");
  readonly #staticInvalid = this.#element.getAttribute("aria-invalid");

  /** @internal Registers under its axis, read now and fixed, unless its view is destroyed. */
  ngOnInit(): void {
    if (this.#destroyRef.destroyed) {
      return;
    }

    const axis = this.#options().axis();

    // Published only once the area accepts it, so a rejected duplicate never handles keys.
    this.#context.registerAxis(axis, this.#element, this.#destroyRef);
    this.#registered.set(axis);
  }

  /** @internal */
  protected tabIndex(): 0 | null {
    if (this.#context.disabled()) {
      return null;
    }

    return 0;
  }

  /** @internal */
  protected valueNow(): number {
    return this.#context.coordinate(this.#currentAxis());
  }

  /** @internal */
  protected valueText(): string {
    return this.#context.valueText(this.#currentAxis());
  }

  /** @internal Vertical on y; absent, the ARIA default, on x. */
  protected ariaOrientation(): "vertical" | null {
    if (this.#currentAxis() === "y") {
      return "vertical";
    }

    return null;
  }

  /** @internal */
  protected ariaDisabled(): "true" | null {
    if (this.#context.disabled()) {
      return "true";
    }

    return null;
  }

  /** @internal */
  protected ariaReadonly(): string | null {
    return formAttribute(this.#context.readonly(), this.#staticReadonly);
  }

  /** @internal */
  protected ariaInvalid(): string | null {
    return formAttribute(this.#context.invalid(), this.#staticInvalid);
  }

  /** @internal */
  protected keydown(event: KeyboardEvent): void {
    const axis = this.#registered();

    // Before it registers, such as while Angular claims an incremental view, a key passes through.
    if (axis === null) {
      return;
    }

    this.#context.keydown(event, axis);
  }

  #currentAxis(): ColorAreaAxis {
    return this.#registered() ?? this.#options().axis();
  }
}
