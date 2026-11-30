import { ElementRef, computed, inject } from "@angular/core";
import type { DestroyRef } from "@angular/core";
import { FORM_FIELD } from "@angular/forms/signals";
import type { FieldState } from "@angular/forms/signals";
import { ɵOrigamiDescribedBy } from "@loozo/origami-ui/utils";
import { FieldContext } from "./field";
import type { FieldControlRegistration } from "./field";

/**
 * The ARIA attributes the element has before any binding runs. Angular writes an element's static
 * attributes, from its template and from every matched directive's `host`, before it creates the
 * element's directives, so the element itself holds them here; `HostAttributeToken` would see only
 * the template's, missing those of a directive that composes the control through `hostDirectives`.
 */
function staticAttributes(): {
  readonly labelledBy: string | null;
  readonly invalid: string | null;
  readonly required: string | null;
  readonly readonly: string | null;
} {
  const element = inject<ElementRef<Element>>(ElementRef).nativeElement;

  return {
    labelledBy: element.getAttribute("aria-labelledby"),
    invalid: element.getAttribute("aria-invalid"),
    required: element.getAttribute("aria-required"),
    readonly: element.getAttribute("aria-readonly"),
  };
}

function flag(value: boolean): "true" | null {
  if (value) {
    return "true";
  }

  return null;
}

/**
 * @internal Package-private: one form control's membership in its nearest Field, shared by every
 * Origami form control. Not an application authoring API.
 *
 * Construct it in the control's injection context, with the control's effective ID; call
 * `register` from the control's `ngOnInit`. The control composes `ɵOrigamiDescribedBy` through
 * `hostDirectives` and binds no `aria-describedby` itself: `register` adds the Field's
 * Descriptions, then its mounted Errors, to the element's shared description while the control
 * is the Field's control, and nothing otherwise. It reads the `[formField]` on the control's own
 * element (`FORM_FIELD`, self, optional) lazily, so its readers run after Angular has set that
 * binding; a control whose `[formField]` sits on another element, such as a Select Trigger under
 * its root, passes a `formState` reader instead. Outside a Field, and for a second control the
 * Field ignored, each attribute is the control's own static one, so a standalone control keeps
 * what the consumer wrote.
 */
export class ɵOrigamiFieldMembership {
  readonly #field = inject(FieldContext, { optional: true });
  readonly #binding = inject(FORM_FIELD, { self: true, optional: true });
  readonly #formState: () => FieldState<unknown> | null;
  readonly #registration: FieldControlRegistration;
  readonly #member = computed(() => this.#field?.control() === this.#registration);
  readonly #static = staticAttributes();
  readonly #describedBy = inject(ɵOrigamiDescribedBy, { self: true });

  /**
   * Whether the control is its nearest Field's registered control, so the Field manages its form
   * ARIA; false outside a Field, before registration and for a second control the Field ignored.
   * A group control reads it to manage the form ARIA of the checkboxes it composes.
   */
  readonly managed = computed(() => this.#member() && this.#field !== null);

  /**
   * `aria-labelledby`: the Field's Label IDs, in registration order, absent while there is none;
   * for a group control, which a `<label for>` can't name. It replaces a static value.
   */
  readonly labelledBy = computed(() => {
    if (!this.#member() || this.#field === null) {
      return this.#static.labelledBy;
    }

    const ids = this.#field.labelledBy();

    if (ids.length === 0) {
      return null;
    }

    return ids.join(" ");
  });
  /** `aria-invalid`: `"true"` while the Field shows its errors. */
  readonly invalid = computed(() => {
    if (!this.#member() || this.#field === null) {
      return this.#static.invalid;
    }

    return flag(this.#field.errorsShown());
  });
  /** `aria-required`: `"true"` while the bound field is required; for a control with no native `required`. */
  readonly required = computed(() => {
    if (!this.#member() || this.#field === null) {
      return this.#static.required;
    }

    return flag(this.#field.required());
  });
  /** `aria-readonly`: `"true"` while the bound field is readonly; for a control with no native `readonly`. */
  readonly readonly = computed(() => {
    if (!this.#member()) {
      return this.#static.readonly;
    }

    return flag(this.formState()?.readonly() ?? false);
  });

  /**
   * @param id - The control's effective DOM ID, read only after its `ngOnInit` and only while
   *   `labelable`.
   * @param options - `labelable`: whether a `<label for>` can name the control; false for a group,
   *   which binds `labelledBy` instead. `formState`: reads the Signal Forms state that governs the
   *   control, or null without one, only once the control has registered; omitted, it is the
   *   `[formField]` on the control's own element.
   */
  constructor(
    id: () => string,
    {
      labelable,
      formState,
    }: {
      readonly labelable: boolean;
      readonly formState?: () => FieldState<unknown> | null;
    },
  ) {
    this.#formState = formState ?? (() => this.#binding?.state() ?? null);
    this.#registration = { id, labelable, formState: () => this.formState() };
  }

  /**
   * The Signal Forms state that governs the control: the `formState` reader's, else the one
   * bound on the control's element; null without `[formField]`.
   */
  formState(): FieldState<unknown> | null {
    return this.#formState();
  }

  /**
   * Registers the control with its nearest Field, if any, and the Field's Descriptions, then its
   * mounted Errors, as the element's description while it is the Field's control; call from the
   * control's `ngOnInit`.
   */
  register(destroyRef: DestroyRef): void {
    this.#field?.registerControl(this.#registration, destroyRef);
    this.#describedBy.register(() => {
      if (!this.#member() || this.#field === null) {
        return [];
      }

      return this.#field.describedBy();
    }, destroyRef);
  }
}
