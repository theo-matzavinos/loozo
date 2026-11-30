import {
  DestroyRef,
  Directive,
  InjectionToken,
  Service,
  booleanAttribute,
  computed,
  forwardRef,
  inject,
  input,
  model,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type, WritableSignal } from "@angular/core";
import { outputFromObservable } from "@angular/core/rxjs-interop";
import type { FormCheckboxControl } from "@angular/forms/signals";
import { OrigamiButton, OrigamiButtonOptions } from "@loozo/origami-ui/button";
import { ɵOrigamiFieldMembership } from "@loozo/origami-ui/field";
import { injectDeferred, injectUniqueId, ɵOrigamiDescribedBy } from "@loozo/origami-ui/utils";
import { Subject } from "rxjs";

/** Effective Checkbox configuration, replaced as a whole rather than merged with unused defaults. */
export abstract class OrigamiCheckboxOptions {
  /**
   * Writable checked intent, the underlying value also while mixed; the direct directive model
   * defaults to false. A changed binding value or direct write applies as is.
   */
  abstract readonly checked: WritableSignal<boolean>;
  /**
   * Writable mixed presentation; the direct directive model defaults to false. Only user
   * activation clears it. A changed binding value or direct write applies as is.
   */
  abstract readonly mixed: WritableSignal<boolean>;
  /** Blocks user activation, not external writes; default false. */
  abstract readonly disabled: Signal<boolean>;
  /**
   * While the Checkbox is disabled, it stays focusable: `aria-disabled="true"` and
   * `data-disabled` without native `disabled`. Activation stays blocked, but the button's own
   * `(click)` listeners still run. Default false.
   */
  abstract readonly focusableWhenDisabled: Signal<boolean>;
  /** Effective DOM ID; an `ogFieldLabel` of its Field names it with `for`. */
  abstract readonly id: Signal<string>;

  /**
   * Replaces Checkbox Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiCheckboxOptions> | AbstractType<OrigamiCheckboxOptions>,
  ): Provider {
    return { provide: OrigamiCheckboxOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all Checkbox Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply `checked`, `mixed`,
   *   `disabled`, `focusableWhenDisabled` and `id`.
   * @returns A local provider. Ordinary writable signals do not emit an unused directive model's
   *   output, and `[formField]` binds the model of the directive it finds, not the replacement.
   */
  static provideFactory(factory: () => OrigamiCheckboxOptions): Provider {
    return { provide: OrigamiCheckboxOptions, useFactory: factory };
  }
}

/**
 * @internal Package-private: provided on a Checkbox's element by an Origami widget that composes
 * the Checkbox as one of its parts, such as a Checkbox group Item or Parent. That Checkbox is not
 * a form control: it never joins a Field and adds nothing to the element's description. The
 * widget manages its `aria-invalid` and `aria-readonly`: `true` binds `"true"`, `false` removes
 * the attribute, and `null` keeps the element's own static value. Not an application authoring
 * API.
 */
export const ɵOrigamiCheckboxPart = new InjectionToken<{
  /** Whether the widget's Field shows errors, or null while the widget's form ARIA isn't managed. */
  readonly invalid: Signal<boolean | null>;
  /** Whether the widget's bound field is readonly, or null while its form ARIA isn't managed. */
  readonly readonly: Signal<boolean | null>;
}>("ɵOrigamiCheckboxPart");

/** A managed flag as its attribute, or the static attribute while unmanaged. */
function partAttribute(managed: boolean | null, own: string | null): string | null {
  if (managed === null) {
    return own;
  }

  if (managed) {
    return "true";
  }

  return null;
}

@Service({ autoProvided: false })
class CheckboxContext {
  readonly #options = injectDeferred(OrigamiCheckboxOptions);
  readonly #part = inject(ɵOrigamiCheckboxPart, { self: true, optional: true });
  readonly #membership = new ɵOrigamiFieldMembership(() => this.#options().id(), {
    labelable: true,
  });
  readonly #touches = new Subject<void>();
  #destroyed = false;

  readonly checked = computed(() => this.#options().checked());
  readonly mixed = computed(() => this.#options().mixed());
  readonly disabled = computed(() => this.#options().disabled());
  readonly focusableWhenDisabled = computed(() => this.#options().focusableWhenDisabled());
  readonly id = computed(() => this.#options().id());
  // A part never registers, so its membership yields the element's static attributes.
  readonly invalid = computed(() => {
    const own = this.#membership.invalid();

    if (this.#part === null) {
      return own;
    }

    return partAttribute(this.#part.invalid(), own);
  });
  readonly required = this.#membership.required;
  readonly readonly = computed(() => {
    const own = this.#membership.readonly();

    if (this.#part === null) {
      return own;
    }

    return partAttribute(this.#part.readonly(), own);
  });
  /** Emits synchronously when the Checkbox loses focus. */
  readonly touches = this.#touches.asObservable();

  readonly checkedAria = computed(() => {
    if (this.mixed()) {
      return "mixed";
    }

    if (this.checked()) {
      return "true";
    }

    return "false";
  });
  readonly checkedAttribute = computed(() => {
    if (this.checked() && !this.mixed()) {
      return "";
    }

    return null;
  });
  readonly mixedAttribute = computed(() => {
    if (this.mixed()) {
      return "";
    }

    return null;
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.#destroyed = true;
    });
  }

  /** Joins the nearest Field, unless a composing widget owns the form ARIA. */
  register(destroyRef: DestroyRef): void {
    if (this.#part === null) {
      this.#membership.register(destroyRef);
    }
  }

  /**
   * A user activation: dropped while disabled or while the bound field is readonly. From mixed it
   * writes mixed false, then checked true; otherwise it flips checked.
   */
  toggle(): void {
    const formReadonly = this.#membership.formState()?.readonly() ?? false;

    if (this.#destroyed || this.disabled() || formReadonly) {
      return;
    }

    const options = this.#options();

    if (options.mixed()) {
      options.mixed.set(false);
      options.checked.set(true);

      return;
    }

    options.checked.set(!options.checked());
  }

  blurred(): void {
    this.#touches.next();
  }
}

/** Locally provided readonly facade for its Checkbox; each Checkbox element has an independent owner. */
@Service({ autoProvided: false })
export class OrigamiCheckboxState {
  readonly #context = inject(CheckboxContext);

  /**
   * Effective underlying checked state, also while mixed. No writable mutation alias is exposed.
   */
  readonly checked: Signal<boolean> = this.#context.checked;
  /** Effective mixed presentation; it wins over `checked` in the host attributes. */
  readonly mixed: Signal<boolean> = this.#context.mixed;
  /** Effective disabled policy. External Options/model writes remain authoritative while disabled. */
  readonly disabled: Signal<boolean> = this.#context.disabled;
}

/**
 * A checkbox on a native button with an optional mixed state for select-all: `role="checkbox"`
 * and always-present `aria-checked`, `"mixed"` while mixed, else `"true"` or `"false"`. Empty
 * `data-mixed` marks mixed and empty `data-checked` marks checked and not mixed, so the two are
 * never present together. A click or Space, through native button activation, flips the
 * effective checked state exactly once; from mixed it writes `mixed` false, then `checked` true.
 * Enter does nothing, as the ARIA checkbox pattern says. The Checkbox never writes `mixed` true;
 * its owner does. User activation is dropped while disabled and while the
 * `[formField]` on the same element is readonly; external Options and model writes remain
 * authoritative. The composed `ogButton` binds `type="button"`, native `disabled` (absent while
 * `focusableWhenDisabled`), `aria-disabled` and `data-disabled`. It binds its effective `id`.
 *
 * It is an Angular Signal Forms checkbox control: `[formField]` binds its `checked` model, writes
 * its `disabled` input and listens to `touch`, which it emits on blur. It joins its nearest
 * `ogField` on its own, without `ogFieldControl`: the Field's Labels name it with `for`, which
 * also gives its accessible name and lets a label click toggle it. Inside a Field its
 * `aria-describedby` names the Field's Descriptions, then its mounted Errors, merged with the IDs
 * of a co-applied `ogTooltipTrigger` in the order they initialize, and a static value is kept
 * only while nothing names an ID; it owns `aria-invalid` while the Field shows errors, and
 * `aria-required` and `aria-readonly` while the bound field is required or readonly. Outside a
 * Field it binds only its `id` and keeps those static ARIA attributes. It registers once Angular
 * has set its inputs. `[formField]` binds `checked` only: `mixed` isn't form state. There is no
 * hidden `<input>`, form submission or parent–child coordination. Don't apply
 * another button primitive to the same button.
 * @example
 * ```html
 * <div ogField>
 *   <button ogCheckbox [formField]="form.terms"></button>
 *   <label ogFieldLabel>Accept the terms</label>
 * </div>
 * ```
 */
@Directive({
  selector: "button[ogCheckbox]",
  exportAs: "ogCheckbox",
  hostDirectives: [OrigamiButton, ɵOrigamiDescribedBy],
  providers: [
    CheckboxContext,
    OrigamiCheckboxState,
    OrigamiCheckboxOptions.provideExisting(() => OrigamiCheckbox),
    OrigamiButtonOptions.provideFactory(() => {
      const checkbox = inject(CheckboxContext);

      return {
        disabled: checkbox.disabled,
        focusableWhenDisabled: checkbox.focusableWhenDisabled,
      };
    }),
  ],
  host: {
    role: "checkbox",
    "[id]": "effectiveId()",
    "[attr.aria-checked]": "checkedAria()",
    "[attr.data-checked]": "checkedAttribute()",
    "[attr.data-mixed]": "mixedAttribute()",
    "[attr.aria-invalid]": "ariaInvalid()",
    "[attr.aria-required]": "ariaRequired()",
    "[attr.aria-readonly]": "ariaReadonly()",
    "(click)": "activate()",
    "(keydown)": "keydown($event)",
    "(blur)": "blurred()",
  },
})
export class OrigamiCheckbox implements OrigamiCheckboxOptions, FormCheckboxControl {
  /**
   * Own checked model, default false; `checkedChange` emits writes to this model, and
   * `[formField]` binds it. Replaced Options supply effective checked state instead and do not
   * fabricate this output.
   */
  readonly checked = model(false);
  /**
   * Own mixed model, default false; `mixedChange` emits writes to this model, and `[formField]`
   * doesn't bind it. Replaced Options supply effective mixed state instead and do not fabricate
   * this output. Like `checked`, it keeps an activation's write until its binding's value changes.
   */
  readonly mixed = model(false);
  /**
   * Own disabled input, default false with boolean-attribute coercion; `[formField]` writes it
   * from the field's `disabled()` rules. Replaced Options supply effective policy instead.
   */
  readonly disabled = input(false, { transform: booleanAttribute });
  /** Own input keeping the disabled Checkbox focusable, default false with boolean-attribute coercion; replaced Options supply effective policy instead. */
  readonly focusableWhenDisabled = input(false, { transform: booleanAttribute });
  /** Own ID input, default opaque hydration-stable generated identity. Static/bound IDs drive default Options; replacements supply effective ID instead. */
  readonly id = input(injectUniqueId("checkbox"));
  /** This Checkbox's readonly effective Options observation. */
  readonly state = inject(OrigamiCheckboxState);

  readonly #context = inject(CheckboxContext);
  readonly #destroyRef = inject(DestroyRef);

  /** Emits when the Checkbox loses focus; `[formField]` marks its field touched. */
  readonly touch = outputFromObservable(this.#context.touches);

  /** @internal Readonly effective host identity. */
  protected readonly effectiveId = this.#context.id;
  /** @internal Effective checked ARIA observation: `mixed`, `true` or `false`. */
  protected readonly checkedAria = this.#context.checkedAria;
  /** @internal Readonly checked host marker, absent while mixed. */
  protected readonly checkedAttribute = this.#context.checkedAttribute;
  /** @internal Readonly mixed host marker. */
  protected readonly mixedAttribute = this.#context.mixedAttribute;
  /** @internal Errors-shown state. */
  protected readonly ariaInvalid = this.#context.invalid;
  /** @internal The bound field's required state. */
  protected readonly ariaRequired = this.#context.required;
  /** @internal The bound field's readonly state. */
  protected readonly ariaReadonly = this.#context.readonly;

  /** @internal Joins the nearest Field once Angular has set its inputs. */
  ngOnInit(): void {
    this.#context.register(this.#destroyRef);
  }

  /** @internal Live native activation request, obeying effective disabled Options and form readonly. */
  protected activate(): void {
    this.#context.toggle();
  }

  /** @internal Enter doesn't check a checkbox (ARIA checkbox pattern); Space does, natively. */
  protected keydown(event: KeyboardEvent): void {
    if (event.key === "Enter") {
      event.preventDefault();
    }
  }

  /** @internal Touch notification for Signal Forms. */
  protected blurred(): void {
    this.#context.blurred();
  }
}
