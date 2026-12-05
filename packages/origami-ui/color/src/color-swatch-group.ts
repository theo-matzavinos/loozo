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
import {
  ɵOrigamiRovingFocusContext,
  ɵOrigamiRovingFocusOptions,
} from "@loozo/origami-ui/collection";
import { ɵOrigamiFieldMembership } from "@loozo/origami-ui/field";
import { OrigamiRadioGroupOptions, ɵOrigamiRadioGroupRoot } from "@loozo/origami-ui/radio-group";
import { ɵOrigamiDescribedBy } from "@loozo/origami-ui/utils";
import type { OrigamiColor } from "./color";
import { ColorSwatchGroupContext } from "./color-swatch-group-context";
import { OrigamiColorSwatchGroupOptions } from "./color-swatch-group-options";
import { OrigamiColorSwatchGroupState } from "./color-swatch-group-state";

/**
 * Color swatch group root: preset colours as a Radio Group of `ogColorSwatchItem`s. Activating a
 * swatch writes its colour, in the swatch's own space, once and commits once; the swatch whose
 * colour renders as the value (the same 8-bit RGBA) is checked: the one the user last activated
 * while it still does, else the first in DOM order. Nothing is checked while the value is null or
 * no swatch matches; the tab stop is then the first enabled swatch. Activating the checked swatch
 * writes nothing, also when its stored channels differ from the value's; activating another
 * swatch whose colour is the identical stored state moves the check without a write, while one
 * that only renders the same writes its own colour and commits once.
 *
 * Keyboard and selection are Radio Group's: one tab stop, all four arrow keys move along DOM order
 * and check the swatch they focus, Home and End go to the ends, and there is no unchecking.
 * Static `role="radiogroup"`, `data-disabled` while disabled. Requires its own swatches: a Radio
 * Group or a Toolbar between the group and its swatches is unsupported.
 *
 * Inside an `ogColorPicker` it edits the picker's colour, ignores its own `value` model, is
 * disabled while the picker is, and commits and touches through the picker; binding
 * `[formField]` on it there is unsupported. There it carries `aria-invalid` while the picker's
 * Field shows errors and `aria-readonly` while the picker's bound field is readonly. Standalone
 * it owns its colour.
 *
 * Standalone it is an Angular Signal Forms value control: `[formField]` binds its `value` model,
 * writes its `disabled` input and listens to `touch`, which it emits when focus leaves the group;
 * `focusBoundControl()` calls `focus()`. It joins the nearest `ogField` as a group control, as
 * `ogRadioGroup` does: `aria-labelledby` names the Field's Labels, `aria-describedby` its
 * Descriptions and mounted Errors, and `aria-invalid`, `aria-required` and `aria-readonly` follow
 * the Field.
 *
 * @example
 * ```html
 * <div ogColorSwatchGroup [(value)]="accent" aria-label="Presets">
 *   <button ogColorSwatchItem color="#e11d48" aria-label="Rose"></button>
 *   <button ogColorSwatchItem color="#2563eb" aria-label="Blue"></button>
 * </div>
 * ```
 */
@Directive({
  selector: "[ogColorSwatchGroup]",
  exportAs: "ogColorSwatchGroup",
  hostDirectives: [ɵOrigamiRadioGroupRoot, ɵOrigamiDescribedBy],
  providers: [
    OrigamiColorSwatchGroupOptions.provideExisting(() => OrigamiColorSwatchGroup),
    ColorSwatchGroupContext,
    OrigamiColorSwatchGroupState,
    OrigamiRadioGroupOptions.provideFactory(() => {
      const context = inject(ColorSwatchGroupContext);

      return { value: context.projection, disabled: context.disabled };
    }),
    ɵOrigamiRovingFocusContext,
    ɵOrigamiRovingFocusOptions.provideFactory(() => {
      const context = inject(ColorSwatchGroupContext);

      return {
        orientation: computed<"both">(() => "both"),
        preferred: computed(() => {
          const value = context.projection();

          if (value === null) {
            return [];
          }

          return [value];
        }),
        rovingTabIndex: true,
      };
    }),
  ],
  host: {
    "[attr.aria-labelledby]": "ariaLabelledBy()",
    "[attr.aria-invalid]": "ariaInvalid()",
    "[attr.aria-required]": "ariaRequired()",
    "[attr.aria-readonly]": "ariaReadonly()",
    "(focusout)": "focusLeft($event)",
  },
})
export class OrigamiColorSwatchGroup
  implements OrigamiColorSwatchGroupOptions, FormValueControl<OrigamiColor | null>
{
  /**
   * Own colour model, default null; standalone, `valueChange` emits each swatch activation's
   * write to this model and `[formField]` binds it. Ignored inside a picker. Replaced Options
   * supply the effective value instead and do not fabricate this output.
   */
  readonly value = model<OrigamiColor | null>(null);
  /**
   * Own disabled input, default false with boolean-attribute coercion; standalone,
   * `[formField]` writes it from the field's `disabled()` rules. Replaced Options supply
   * effective policy instead.
   */
  readonly disabled = input(false, { transform: booleanAttribute });
  /** This group's readonly effective observation, shared with its descendants. */
  readonly state = inject(OrigamiColorSwatchGroupState);

  readonly #context = inject(ColorSwatchGroupContext);
  readonly #focus = inject(ɵOrigamiRovingFocusContext, { self: true });
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);
  readonly #membership = new ɵOrigamiFieldMembership(() => this.#element.id, {
    labelable: false,
  });

  /**
   * Standalone, emits when focus leaves the group, not while it moves between swatches;
   * `[formField]` marks its field touched. On engines where a click doesn't focus a button,
   * clicking from one swatch to another moves focus to nothing first, so it emits. Silent inside
   * a picker, whose `touch` emits instead.
   */
  readonly touch = outputFromObservable(this.#context.touches);
  /**
   * Standalone, emits the colour once a swatch activation wrote it; never for an activation that
   * writes nothing, on destruction or for external writes. Silent inside a picker, whose
   * `valueCommit` emits instead.
   */
  readonly valueCommit = outputFromObservable(this.#context.commits);

  /** @internal The Field's Label IDs inside a Field; otherwise the static value. */
  protected readonly ariaLabelledBy = this.#membership.labelledBy;
  /** @internal The bound field's `required()` inside a Field; otherwise the static value. */
  protected readonly ariaRequired = this.#membership.required;
  /** @internal Standalone the Field's shown errors; inside a picker the picker's policy. */
  protected readonly ariaInvalid = computed(() => {
    const policy = this.#context.picker?.sliderPart.invalid() ?? null;

    if (policy === null) {
      return this.#membership.invalid();
    }

    return policy ? "true" : null;
  });
  /** @internal Standalone the bound field's `readonly()`; inside a picker the picker's policy. */
  protected readonly ariaReadonly = computed(() => {
    const policy = this.#context.picker?.sliderPart.readonly() ?? null;

    if (policy === null) {
      return this.#membership.readonly();
    }

    return policy ? "true" : null;
  });

  /** @internal Joins the nearest picker, or standalone the nearest Field, once inputs are set. */
  ngOnInit(): void {
    if (this.#destroyRef.destroyed) {
      return;
    }

    if (this.#context.picker === null) {
      this.#membership.register(this.#destroyRef);

      return;
    }

    this.#context.register(this.#focus.tabStop, (options) => this.focus(options));
  }

  /**
   * Focuses the swatch holding the group's tab stop: the focused swatch, else the checked one,
   * else the first enabled one. Does nothing while disabled or no swatch can take focus. Signal
   * Forms' `focusBoundControl()` calls it.
   * @param options - Passed to the swatch's native `focus()`.
   */
  focus(options?: FocusOptions): void {
    if (this.#destroyRef.destroyed || this.#context.disabled()) {
      return;
    }

    this.#focus.tabStop()?.focus(options);
  }

  /** @internal Touch for Signal Forms, only when focus leaves a standalone group's element. */
  protected focusLeft(event: FocusEvent): void {
    this.#context.left(event);
  }
}
