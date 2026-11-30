import {
  DestroyRef,
  Directive,
  ElementRef,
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

/**
 * Effective member configuration. It also drives the composed Checkbox, so replacing only these
 * Options sets the member's checked state (through its value), disabled, focusable state and ID
 * without lower Options. The group reads it only once the member has registered in `ngOnInit`,
 * after Angular set its inputs, so replacement Options may use required inputs.
 */
export abstract class OrigamiCheckboxGroupItemOptions {
  /** The value this member checks in its group; values within one group must be distinct. */
  abstract readonly value: Signal<string>;
  /**
   * Blocks this member's user activation, combined with the root's disabled policy. A Parent
   * never changes a disabled member's value, nor any value a disabled member has.
   */
  abstract readonly disabled: Signal<boolean>;
  /**
   * While the member is disabled, by the root or its own Options, it stays focusable:
   * `aria-disabled="true"` and `data-disabled` without native `disabled`. Activation stays
   * blocked, but the button's own `(click)` listeners still run. Default false.
   */
  abstract readonly focusableWhenDisabled: Signal<boolean>;
  /** The member's ID, which the composed Checkbox binds and a Parent's `aria-controls` names. */
  abstract readonly id: Signal<string>;

  /**
   * Replaces member Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () =>
      | Type<OrigamiCheckboxGroupItemOptions>
      | AbstractType<OrigamiCheckboxGroupItemOptions>,
  ): Provider {
    return { provide: OrigamiCheckboxGroupItemOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all member Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply value, disabled,
   *   focusableWhenDisabled and id.
   * @returns A local provider; unused directive defaults are not merged into the result.
   */
  static provideFactory(factory: () => OrigamiCheckboxGroupItemOptions): Provider {
    return { provide: OrigamiCheckboxGroupItemOptions, useFactory: factory };
  }
}

@Service({ autoProvided: false })
class CheckboxGroupItemContext {
  readonly #root = inject(CheckboxGroupContext);
  readonly #item = injectDeferred(OrigamiCheckboxGroupItemOptions);
  #destroyed = false;

  readonly value = computed(() => this.#item().value());
  readonly disabled = computed(() => this.#root.disabled() || this.#item().disabled());
  readonly focusableWhenDisabled = computed(() => this.#item().focusableWhenDisabled());
  readonly id = computed(() => this.#item().id());
  // Checkbox writes become group requests; a rejected request writes nothing, so checked state never runs ahead of the group.
  readonly checked = linkedSignal(() => this.#root.value().includes(this.#item().value()), {
    set: (checked) => {
      if (!this.#destroyed && !this.disabled()) {
        this.#root.request(this.#item().value(), checked);
      }
    },
  });
  // A member is never mixed; Checkbox writes mixed only to clear it.
  readonly mixed = linkedSignal(() => false, { set: () => {} });

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.#destroyed = true;
    });
  }
}

/**
 * A checkbox in the nearest Checkbox group, composed from Checkbox: Checkbox supplies
 * `role="checkbox"`, always-present `aria-checked`, `data-checked`, Space activation, Enter
 * prevention and `OrigamiCheckboxState` for descendants, and its composed `ogButton`
 * `type="button"`, native `disabled`, `aria-disabled` and `data-disabled`, all driven by the
 * group. It is checked while the group's value holds its value; a click or Space adds or
 * removes that value once, under the group's policy, and a rejected request leaves
 * `aria-checked` unchanged. It is its own tab stop. It is not a form control: it never joins an
 * `ogField`, a Field Label never names it, and `[formField]` on it is an error (bind the group).
 * Give it its own name with a wrapping `<label>`, a `<label for>`, `aria-label` or
 * `aria-labelledby`. Inside a Field, while the group is its control, it carries `aria-invalid`
 * while the Field shows errors and `aria-readonly` while the bound field is readonly; otherwise
 * it keeps its static values. Do not also apply `ogCheckbox` or another button primitive.
 * Requires a nearest Checkbox group; values should be distinct within it.
 * @example
 * ```html
 * <label><button ogCheckboxGroupItem value="olive"></button> Olives</label>
 * ```
 */
@Directive({
  selector: "button[ogCheckboxGroupItem]",
  exportAs: "ogCheckboxGroupItem",
  hostDirectives: [OrigamiCheckbox],
  providers: [
    CheckboxGroupItemContext,
    OrigamiCheckboxGroupItemOptions.provideExisting(() => OrigamiCheckboxGroupItem),
    OrigamiCheckboxOptions.provideFactory(() => {
      const item = inject(CheckboxGroupItemContext);

      return {
        checked: item.checked,
        mixed: item.mixed,
        disabled: item.disabled,
        focusableWhenDisabled: item.focusableWhenDisabled,
        id: item.id,
      };
    }),
    { provide: ɵOrigamiCheckboxPart, useFactory: () => inject(CheckboxGroupContext).partAria },
  ],
})
export class OrigamiCheckboxGroupItem implements OrigamiCheckboxGroupItemOptions {
  /**
   * Own value input, required: there is no generated default, since a generated value could
   * never match a form or stored value. Replaced Options supply the effective value.
   */
  readonly value = input.required<string>();
  /** Own disabled input, default false with boolean-attribute coercion; combined with the root's disabled policy. */
  readonly disabled = input(false, { transform: booleanAttribute });
  /** Own input keeping the disabled member focusable, default false with boolean-attribute coercion; replaced Options supply effective policy instead. */
  readonly focusableWhenDisabled = input(false, { transform: booleanAttribute });
  /** Own ID input, default a generated opaque hosted identity, stable across hydration. Static/bound IDs drive default Options; replacements supply the effective ID. */
  readonly id = input(injectUniqueId("checkbox-group-item"));
  /**
   * This member's readonly observation, from its composed Checkbox: `checked` follows the group's
   * value, `mixed` is always false and `disabled` is the member's effective disabled state, the
   * root's or its own.
   */
  readonly state = inject(OrigamiCheckboxState);

  readonly #context = inject(CheckboxGroupItemContext);
  readonly #root = inject(CheckboxGroupContext);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);

  /** @internal Joins the group once Angular has set its inputs. */
  ngOnInit(): void {
    this.#root.register(
      {
        element: this.#element,
        value: this.#context.value,
        disabled: this.#context.disabled,
        focusableWhenDisabled: this.#context.focusableWhenDisabled,
        id: this.#context.id,
      },
      this.#destroyRef,
    );
  }
}
