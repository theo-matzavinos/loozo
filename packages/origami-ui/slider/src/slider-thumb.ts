import {
  DestroyRef,
  Directive,
  ElementRef,
  Renderer2,
  computed,
  effect,
  inject,
} from "@angular/core";
import { ɵOrigamiFieldMembership } from "@loozo/origami-ui/field";
import { ɵOrigamiDescribedBy } from "@loozo/origami-ui/utils";
import { SliderContext } from "./slider-context";
import type { SliderPart } from "./slider-context";

/** A managed flag as its ARIA attribute, or the static attribute while unmanaged (null). */
function partAttribute(managed: boolean | null, own: string | null): string | null {
  if (managed === null) {
    return own;
  }

  if (managed) {
    return "true";
  }

  return null;
}

/**
 * The Slider's focusable handle: static `role="slider"` with `aria-valuenow` (the value clamped
 * to the range), `aria-valuemin` and `aria-valuemax` (the effective bounds), the tab stop
 * `tabindex="0"` while enabled and, while disabled, no `tabindex` and `aria-disabled="true"`. It
 * binds `aria-orientation="vertical"` while the slider is vertical and none while horizontal, the
 * ARIA default. The consumer names it and supplies
 * `aria-valuetext` when the number alone doesn't read well, such as `"40%"`.
 *
 * Keys, with Alt, Ctrl, Meta and Shift ignored, as are keys already `defaultPrevented`, keys
 * during IME composition and every key while disabled: ArrowRight and ArrowUp move to the next
 * allowed value above the current one, ArrowLeft and ArrowDown to the one below, so an off-grid
 * value lands on the grid; while horizontal, ArrowLeft and ArrowRight swap when its computed
 * `direction` is `rtl`, and while vertical they don't. PageUp and PageDown move a tenth of the
 * range, rounded to whole steps and at least one; Home and End move to `min` and the last
 * allowed value. Handled keys prevent their default even when they write nothing. A key pressed
 * before the slider hydrates is applied once when it does.
 *
 * It is the control of its nearest `ogField`, governed by the `[formField]` on the Slider root,
 * and registers with the Field and the root once Angular has set its inputs. Inside a Field its
 * `aria-labelledby` names the Field's Labels, replacing a static value, and is absent while there
 * is none; a Label has no `for`, so clicking it does nothing. Its `aria-describedby` names the
 * Field's Descriptions, then its mounted Errors. `aria-invalid="true"` follows the Field's shown
 * errors and `aria-readonly="true"` the bound field; ARIA doesn't support `aria-required` on a
 * slider, so it binds none. Outside a Field, and as a second control the Field ignores, it keeps
 * those attributes' static values. Focus leaving it is the root's `touch`. Requires a nearest
 * Slider root; a second mounted Thumb fails.
 *
 * Under `ogSliderMultiple`, the `i`-th Thumb in DOM order holds the value at index `i`: it binds
 * `role="slider"`, `aria-valuemin` and `aria-valuemax` reaching as far as its neighbours and the
 * gap let it move, and its own `--og-slider-percent`; it never joins a Field itself, and focus
 * leaving it is the root's `touch` only when it leaves the root. While it has no value it binds
 * none of its slider attributes and `--og-slider-percent: 0%`, ignores keys and counts as the
 * Track for a press; its host must then not be natively focusable, such as a `div` or `span`.
 */
@Directive({
  selector: "[ogSliderThumb]",
  hostDirectives: [ɵOrigamiDescribedBy],
  host: {
    role: "slider",
    "[attr.tabindex]": "tabIndex()",
    "[attr.aria-valuenow]": "now()",
    "[attr.aria-valuemin]": "min()",
    "[attr.aria-valuemax]": "max()",
    "[attr.aria-disabled]": "ariaDisabled()",
    "[attr.aria-orientation]": "ariaOrientation()",
    "[attr.aria-labelledby]": "ariaLabelledBy()",
    "[attr.aria-invalid]": "ariaInvalid()",
    "[attr.aria-readonly]": "ariaReadonly()",
    "[style.--og-slider-percent]": "percent()",
    "(keydown)": "keydown($event)",
    "(blur)": "blurred()",
  },
})
export class OrigamiSliderThumb {
  readonly #context = inject(SliderContext);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #part: SliderPart = { element: this.#element };
  readonly #destroyRef = inject(DestroyRef);
  readonly #membership = new ɵOrigamiFieldMembership(() => this.#element.id, {
    labelable: false,
    formState: () => this.#context.formState(),
  });
  readonly #many = this.#context.kind === "many";
  readonly #index = computed(() => this.#context.indexOf(this.#part));
  /** Whether it holds a value; a single value's Thumb always does. */
  readonly #paired = computed(() => this.#index() >= 0);

  /** @internal The value clamped to the range. */
  protected readonly now = computed(() => {
    if (!this.#paired()) {
      return null;
    }

    return this.#context.now(this.#index());
  });
  /** @internal The lowest value it can take. */
  protected readonly min = computed(() => {
    if (!this.#paired()) {
      return null;
    }

    return this.#context.bounds(this.#index())[0];
  });
  /** @internal The highest value it can take. */
  protected readonly max = computed(() => {
    if (!this.#paired()) {
      return null;
    }

    return this.#context.bounds(this.#index())[1];
  });
  /** @internal The tab stop while enabled. */
  protected readonly tabIndex = computed(() => {
    if (!this.#paired() || this.#context.disabled()) {
      return null;
    }

    return "0";
  });
  /** @internal Present while disabled. */
  protected readonly ariaDisabled = computed(() => {
    if (this.#paired() && this.#context.disabled()) {
      return "true";
    }

    return null;
  });
  /** @internal `vertical` while vertical; absent while horizontal, the ARIA default. */
  protected readonly ariaOrientation = computed(() => {
    if (this.#paired() && this.#context.orientation() === "vertical") {
      return "vertical";
    }

    return null;
  });
  /** @internal The Field's Label IDs inside a Field; otherwise the static value. */
  protected readonly ariaLabelledBy = this.#membership.labelledBy;
  /**
   * @internal The composing widget's invalid state; else the Field's shown errors while its root
   * manages it; otherwise the static value.
   */
  protected readonly ariaInvalid = computed(() => {
    const part = this.#context.part;

    if (part !== null) {
      return partAttribute(part.invalid(), this.#membership.invalid());
    }

    const group = this.#context.group;

    if (group === null || !group.managed()) {
      return this.#membership.invalid();
    }

    if (!this.#paired()) {
      return null;
    }

    return group.invalid();
  });
  /**
   * @internal The composing widget's readonly state; else the bound field's `readonly()` while its
   * root manages it; otherwise the static value.
   */
  protected readonly ariaReadonly = computed(() => {
    const part = this.#context.part;

    if (part !== null) {
      return partAttribute(part.readonly(), this.#membership.readonly());
    }

    const group = this.#context.group;

    if (group === null || !group.managed()) {
      return this.#membership.readonly();
    }

    if (!this.#paired()) {
      return null;
    }

    return group.readonly();
  });
  /** @internal Its own position under several values, `0%` without a value; the root's otherwise. */
  protected readonly percent = computed(() => {
    if (!this.#many) {
      return null;
    }

    if (!this.#paired()) {
      return "0%";
    }

    return `${this.#context.percent(this.#index())}%`;
  });

  constructor() {
    // A single value's Thumb keeps its static role. Among several, a Thumb is a slider only while
    // it has a value, so Origami sets and removes the role itself.
    if (this.#many) {
      const renderer = inject(Renderer2);

      effect(() => {
        if (this.#paired()) {
          renderer.setAttribute(this.#element, "role", "slider");
        } else {
          renderer.removeAttribute(this.#element, "role");
        }
      });
    }
  }

  /**
   * @internal Joins the nearest Field, unless its root is the Field's group control or a composing
   * widget is the form control, and registers with the Slider once Angular has set its inputs.
   */
  ngOnInit(): void {
    const isFieldControl = !this.#many && this.#context.part === null;

    if (isFieldControl) {
      this.#membership.register(this.#destroyRef);
    }

    this.#context.registerThumb(this.#part, this.#destroyRef);
  }

  /** @internal The Slider's keys. */
  protected keydown(event: KeyboardEvent): void {
    this.#context.keydown(event, this.#part);
  }

  /** @internal Focus left a single value's Thumb: the root's `touch`. */
  protected blurred(): void {
    if (!this.#many) {
      this.#context.left();
    }
  }
}
