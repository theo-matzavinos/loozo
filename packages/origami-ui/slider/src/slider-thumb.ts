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
 * The handle of an `ogSlider` or `ogSliderMultiple`, which takes the focus and the keys. It must be
 * inside one, and inside its `ogSliderTrack` so that it can be dragged. An `ogSlider` has one
 * Thumb; a second is an error.
 *
 * ArrowRight and ArrowUp move to the next step, ArrowLeft and ArrowDown to the previous one; on a
 * horizontal slider ArrowLeft and ArrowRight swap in right-to-left text. PageUp and PageDown move
 * about a tenth of the range, at least one step, and Home and End go to the first and last value
 * the steps reach. Keys with Alt, Ctrl, Meta or Shift are ignored.
 *
 * It sets `role="slider"`, `tabindex`, `aria-valuenow`, `aria-valuemin`, `aria-valuemax`,
 * `aria-disabled` and, when vertical, `aria-orientation`. When the number alone doesn't read well,
 * set `aria-valuetext` yourself, such as "40%".
 *
 * In an `ogSlider` inside an `ogField` it is the Field's control: the Field's Labels name it, and
 * the Field sets `aria-describedby`, `aria-invalid` and `aria-readonly`. Otherwise name it with
 * `aria-label` or `aria-labelledby`.
 *
 * In an `ogSliderMultiple` each Thumb has its own `--og-slider-percent` for your CSS to place it,
 * and its minimum and maximum are as far as its neighbours let it move. Until the array has a
 * number for it, it has no role and can't be focused, so use a `<div>` or `<span>`.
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
