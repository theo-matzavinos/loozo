import {
  DestroyRef,
  Directive,
  ElementRef,
  HostAttributeToken,
  booleanAttribute,
  computed,
  forwardRef,
  inject,
  input,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import { OrigamiDateFieldInput } from "@loozo/origami-ui/date-field";
import { ɵOrigamiFieldMembership } from "@loozo/origami-ui/field";
import {
  OrigamiPopoverAnchor,
  OrigamiPopoverAnchorOptions,
  OrigamiPopoverTrigger,
  OrigamiPopoverTriggerOptions,
} from "@loozo/origami-ui/popover";
import { injectDeferred, injectUniqueId, ɵOrigamiDescribedBy } from "@loozo/origami-ui/utils";
import { DatePickerContext } from "./date-picker-context";

/**
 * Substitutable Trigger identity and disabled policy; it supplies the composed Popover Trigger's
 * and Anchor's Options.
 */
export abstract class OrigamiDatePickerTriggerOptions {
  /** Effective reactive DOM ID. Generated identity is only the direct directive's default. */
  abstract readonly id: Signal<string>;
  /**
   * Disables this Trigger, as the picker's `disabled` does, so it doesn't open; direct default
   * false.
   */
  abstract readonly disabled: Signal<boolean>;
  /**
   * While the Trigger is disabled, by the picker or its own Options, it stays focusable:
   * `aria-disabled="true"` and `data-disabled` without native `disabled`. Opening stays
   * blocked, but the button's own `(click)` listeners still run. Default false.
   */
  abstract readonly focusableWhenDisabled: Signal<boolean>;

  /**
   * Replaces Trigger Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class.
   * @returns A local provider.
   */
  static provideExisting(
    type: () =>
      | Type<OrigamiDatePickerTriggerOptions>
      | AbstractType<OrigamiDatePickerTriggerOptions>,
  ): Provider {
    return { provide: OrigamiDatePickerTriggerOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces the entire Trigger Options configuration.
   * @param factory - Injection-context factory supplying `id`, `disabled` and
   *   `focusableWhenDisabled`.
   * @returns A local provider.
   */
  static provideFactory(factory: () => OrigamiDatePickerTriggerOptions): Provider {
    return { provide: OrigamiDatePickerTriggerOptions, useFactory: factory };
  }
}

/**
 * The button that opens and closes a date picker's Content, which is positioned against it. It must
 * be a `<button>` inside a picker root; without one, or as its second mounted Trigger, it throws.
 * It composes `ogButton`.
 *
 * On its own, it is the control of the `ogField` around it, and you render the chosen date as its
 * text. Its `aria-labelledby` lists the Field's Labels, or outside a Field your static
 * `aria-labelledby`, then the Trigger; without them, its text or `aria-label` names it. The Field
 * sets `aria-describedby`, `aria-invalid`, `aria-required` and `aria-readonly`.
 *
 * Inside an `ogDateFieldInput`, which `ogDatePicker` and `ogDateTimePicker` support, the Input is
 * the Field's control instead and the Trigger gets none of these, so give the Trigger an
 * `aria-label`, such as "Choose date". Where it sits is read once, when it is created.
 *
 * It sets `type="button"`, `id`, `aria-haspopup="dialog"`, `aria-expanded` and, while Content is
 * mounted, `aria-controls`. While it or the picker is disabled it has `data-disabled`,
 * `aria-disabled="true"` and native `disabled`, which `focusableWhenDisabled` leaves out so that it
 * can still be focused.
 *
 * It has no `state`: read the root's.
 */
@Directive({
  selector: "button[ogDatePickerTrigger]",
  exportAs: "ogDatePickerTrigger",
  hostDirectives: [OrigamiPopoverTrigger, OrigamiPopoverAnchor, ɵOrigamiDescribedBy],
  providers: [
    OrigamiDatePickerTriggerOptions.provideExisting(() => OrigamiDatePickerTrigger),
    OrigamiPopoverTriggerOptions.provideFactory(() => inject(OrigamiDatePickerTriggerOptions)),
    OrigamiPopoverAnchorOptions.provideFactory(() => ({
      id: inject(OrigamiDatePickerTriggerOptions).id,
    })),
  ],
  host: {
    "aria-haspopup": "dialog",
    "[attr.aria-labelledby]": "ariaLabelledBy()",
    "[attr.aria-invalid]": "ariaInvalid()",
    "[attr.aria-required]": "ariaRequired()",
    "[attr.aria-readonly]": "ariaReadonly()",
  },
})
export class OrigamiDatePickerTrigger implements OrigamiDatePickerTriggerOptions {
  /** Own ID input, default a generated opaque hosted identity, stable across hydration. */
  readonly id = input(injectUniqueId("date-picker-trigger"));
  /** Own disabled input, default false with boolean-attribute coercion. */
  readonly disabled = input(false, { transform: booleanAttribute });
  /** Own input keeping the disabled Trigger focusable, default false with boolean-attribute coercion. */
  readonly focusableWhenDisabled = input(false, { transform: booleanAttribute });

  readonly #options = injectDeferred(OrigamiDatePickerTriggerOptions);
  readonly #context = inject(DatePickerContext);
  readonly #popoverTrigger = inject(OrigamiPopoverTrigger, { self: true });
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);
  readonly #membership = new ɵOrigamiFieldMembership(() => this.#options().id(), {
    labelable: false,
    formState: () => this.#context.formState(),
  });
  /** The field shape: inside an `ogDateFieldInput`, so not a Field member. */
  readonly #fieldShape = inject(OrigamiDateFieldInput, { optional: true }) !== null;
  /**
   * The template's static `aria-label`, which also names Content without its own name. The
   * template, not the element, like Content's static names.
   */
  readonly #staticLabel = inject(new HostAttributeToken("aria-label"), { optional: true });

  /**
   * @internal The Field's Labels inside a Field, otherwise the static value, then the Trigger
   * itself; absent without either. In the field shape, the static value alone.
   */
  protected readonly ariaLabelledBy = computed(() => {
    const labels = this.#membership.labelledBy();

    if (labels === null || this.#fieldShape) {
      return labels;
    }

    return `${labels} ${this.#options().id()}`;
  });
  /** @internal The Field's shown errors inside a Field; otherwise the static value. */
  protected readonly ariaInvalid = this.#membership.invalid;
  /** @internal The bound field's `required()` inside a Field; otherwise the static value. */
  protected readonly ariaRequired = this.#membership.required;
  /** @internal The bound field's `readonly()` inside a Field; otherwise the static value. */
  protected readonly ariaReadonly = this.#membership.readonly;

  /**
   * @internal Joins the nearest Field, in the button shape, and registers with the picker once
   * Angular has set its inputs.
   */
  ngOnInit(): void {
    if (!this.#fieldShape) {
      this.#membership.register(this.#destroyRef);
    }

    this.#context.registerTrigger(
      {
        element: this.#element,
        fieldShape: this.#fieldShape,
        id: () => this.#options().id(),
        labelledBy: this.#membership.labelledBy,
        label: this.#staticLabel,
        participating: this.#popoverTrigger.ɵparticipating,
      },
      this.#destroyRef,
    );
  }
}
