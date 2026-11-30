import {
  DestroyRef,
  Directive,
  Service,
  booleanAttribute,
  computed,
  forwardRef,
  inject,
  input,
  linkedSignal,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import {
  OrigamiCheckbox,
  OrigamiCheckboxOptions,
  OrigamiCheckboxState,
  ɵOrigamiCheckboxPart,
} from "@loozo/origami-ui/checkbox";
import { injectDeferred, injectUniqueId } from "@loozo/origami-ui/utils";
import { CheckboxGroupContext } from "./checkbox-group-context";

/** Effective Parent configuration; its checked and mixed state are derived from the group. */
export abstract class OrigamiCheckboxGroupParentOptions {
  /** Blocks the Parent's user activation, combined with the root's disabled policy; default false. */
  abstract readonly disabled: Signal<boolean>;
  /**
   * While the Parent is disabled, by the root, its own Options or having no changeable member, it
   * stays focusable: `aria-disabled="true"` and `data-disabled` without native `disabled`.
   * Activation stays blocked. Default false.
   */
  abstract readonly focusableWhenDisabled: Signal<boolean>;
  /** The Parent's ID, which the composed Checkbox binds. */
  abstract readonly id: Signal<string>;

  /**
   * Replaces Parent Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () =>
      | Type<OrigamiCheckboxGroupParentOptions>
      | AbstractType<OrigamiCheckboxGroupParentOptions>,
  ): Provider {
    return { provide: OrigamiCheckboxGroupParentOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all Parent Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply disabled,
   *   focusableWhenDisabled and id.
   * @returns A local provider; unused directive defaults are not merged into the result.
   */
  static provideFactory(factory: () => OrigamiCheckboxGroupParentOptions): Provider {
    return { provide: OrigamiCheckboxGroupParentOptions, useFactory: factory };
  }
}

@Service({ autoProvided: false })
class CheckboxGroupParentContext {
  readonly #root = inject(CheckboxGroupContext);
  readonly #parent = injectDeferred(OrigamiCheckboxGroupParentOptions);
  #destroyed = false;

  /** What the Parent summarizes: the changeable members, or every member while none is. */
  readonly #shown = computed(() => {
    const changeable = this.#root.changeable();

    if (changeable.length > 0) {
      return changeable;
    }

    return this.#root.members();
  });
  readonly #count = computed(() => {
    const value = this.#root.value();
    let count = 0;

    for (const member of this.#shown()) {
      if (value.includes(member.value())) {
        count++;
      }
    }

    return count;
  });
  readonly #all = computed(
    () => this.#shown().length > 0 && this.#count() === this.#shown().length,
  );

  readonly disabled = computed(
    () =>
      this.#root.disabled() || this.#parent().disabled() || this.#root.changeable().length === 0,
  );
  readonly focusableWhenDisabled = computed(() => this.#parent().focusableWhenDisabled());
  readonly id = computed(() => this.#parent().id());
  // Checkbox's activation writes checked once (after a no-op mixed write from mixed); it becomes one bulk request.
  readonly checked = linkedSignal(() => this.#all(), {
    set: (checked) => {
      if (!this.#destroyed && !this.disabled()) {
        this.#root.setAll(checked);
      }
    },
  });
  // Mixed is derived from the members; Checkbox's write that clears it is ignored.
  readonly mixed = linkedSignal(() => this.#count() > 0 && !this.#all(), { set: () => {} });
  /** Every registered member's ID, in registration order; absent while there is none. */
  readonly controls = computed(() => {
    const ids: string[] = [];

    for (const member of this.#root.members()) {
      ids.push(member.id());
    }

    if (ids.length === 0) {
      return null;
    }

    return ids.join(" ");
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.#destroyed = true;
    });
  }
}

/**
 * A select-all checkbox in the nearest Checkbox group, composed from Checkbox. It summarizes the
 * group's changeable members, those whose value no disabled member has: checked while all of
 * them are checked, `aria-checked="mixed"` with `data-mixed` while some are, unchecked while none
 * is. A click or Space checks every changeable member from mixed or unchecked, appending their
 * missing values in DOM order, and clears them from checked, in one write; disabled members'
 * values and values no member has stay. So its state always says what the next click does; with
 * an unchecked disabled member it shows checked once every other member is, so label it "All
 * available …". It is disabled while the root or its own Options are, or while no member is
 * changeable; only in that last case does it summarize every member, so a disabled group with
 * some choices made shows mixed. `aria-controls` names every member's ID, replacing
 * a static value. Inside a Field it carries `aria-invalid` and `aria-readonly` as members do. It
 * is not a form control and has no `checked` or `mixed` model: `[formField]` on it is an error.
 * Keep it in the same hydrate boundary as the members: one still dehydrated in a separate
 * `@defer` block isn't counted yet. There is no remembered partial selection. Requires a nearest
 * Checkbox group; any number may sit in one group.
 * @example
 * ```html
 * <label><button ogCheckboxGroupParent></button> All available toppings</label>
 * ```
 */
@Directive({
  selector: "button[ogCheckboxGroupParent]",
  exportAs: "ogCheckboxGroupParent",
  hostDirectives: [OrigamiCheckbox],
  providers: [
    CheckboxGroupParentContext,
    OrigamiCheckboxGroupParentOptions.provideExisting(() => OrigamiCheckboxGroupParent),
    OrigamiCheckboxOptions.provideFactory(() => {
      const parent = inject(CheckboxGroupParentContext);

      return {
        checked: parent.checked,
        mixed: parent.mixed,
        disabled: parent.disabled,
        focusableWhenDisabled: parent.focusableWhenDisabled,
        id: parent.id,
      };
    }),
    { provide: ɵOrigamiCheckboxPart, useFactory: () => inject(CheckboxGroupContext).partAria },
  ],
  host: {
    "[attr.aria-controls]": "ariaControls()",
  },
})
export class OrigamiCheckboxGroupParent implements OrigamiCheckboxGroupParentOptions {
  /** Own disabled input, default false with boolean-attribute coercion; combined with the root's disabled policy. */
  readonly disabled = input(false, { transform: booleanAttribute });
  /** Own input keeping the disabled Parent focusable, default false with boolean-attribute coercion; replaced Options supply effective policy instead. */
  readonly focusableWhenDisabled = input(false, { transform: booleanAttribute });
  /** Own ID input, default a generated opaque hosted identity, stable across hydration. Static/bound IDs drive default Options; replacements supply the effective ID. */
  readonly id = input(injectUniqueId("checkbox-group-parent"));
  /**
   * This Parent's readonly observation, from its composed Checkbox: `checked`, `mixed` and
   * `disabled` as derived from the group.
   */
  readonly state = inject(OrigamiCheckboxState);

  readonly #context = inject(CheckboxGroupParentContext);

  /** @internal Every member's ID. */
  protected readonly ariaControls = this.#context.controls;
}
