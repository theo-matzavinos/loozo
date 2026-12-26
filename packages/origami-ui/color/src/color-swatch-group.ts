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
 * Preset colours to choose from, as a radio group of `ogColorSwatchItem` buttons. Activating a
 * swatch writes its colour, unless the value is already exactly that. Name each swatch, such as
 * with `aria-label`.
 *
 * The checked swatch is the one that looks the same as the value, compared as 8-bit red, green,
 * blue and alpha, so a colour typed elsewhere checks its preset. If several match, the one the user
 * last activated is checked, else the first. Activating the checked swatch writes nothing and
 * doesn't uncheck it. A null value, or one that no swatch matches, checks nothing.
 *
 * The group is one tab stop. The arrow keys, Home and End move between swatches and check the one
 * they reach; while the bound field is readonly they only move focus.
 *
 * Inside an `ogColorPicker` it edits the picker's colour, and its own `value`, `touch` and
 * `valueCommit` aren't used. Don't bind `[formField]` on it there. Outside a picker it holds its
 * own colour and is an Angular Signal Forms control: put `[formField]` on it, and it emits `touch`
 * when focus leaves the group. Inside an `ogField` it is then the Field's control: the Field's
 * Labels name it, and the Field sets its `aria-describedby`, `aria-invalid`, `aria-required` and
 * `aria-readonly`. Otherwise name it with `aria-label` or `aria-labelledby`; inside a picker it
 * still sets `aria-invalid` and `aria-readonly` from the picker's Field and bound field.
 *
 * It sets `role="radiogroup"` and, while disabled, `data-disabled`. Don't put a Radio Group or a
 * Toolbar between it and its swatches.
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
