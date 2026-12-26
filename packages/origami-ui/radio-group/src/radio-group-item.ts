import {
  DestroyRef,
  Directive,
  ElementRef,
  booleanAttribute,
  computed,
  forwardRef,
  inject,
  input,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import { OrigamiButton, OrigamiButtonOptions } from "@loozo/origami-ui/button";
import { ɵOrigamiRovingFocusContext } from "@loozo/origami-ui/collection";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { RadioGroupContext } from "./radio-group";

/**
 * Effective item configuration. Other items read it only once the item has registered with the
 * roving focus in `ngOnInit`, after Angular set its inputs, so replacement Options may use
 * required inputs.
 */
export abstract class OrigamiRadioGroupItemOptions {
  /** The value this item checks in its group. */
  abstract readonly value: Signal<string>;
  /**
   * Blocks this item's user selection, combined with the root's disabled policy; the disabled
   * item leaves the arrow sequence and the tab stop unless `focusableWhenDisabled`.
   */
  abstract readonly disabled: Signal<boolean>;
  /**
   * While the item is disabled, by the root or its own Options, it stays focusable:
   * `aria-disabled="true"` and `data-disabled` without native `disabled`, and it stays in the
   * arrow sequence, where a move focuses it without checking it. Activation stays blocked, but
   * the button's own `(click)` listeners still run. Default false.
   */
  abstract readonly focusableWhenDisabled: Signal<boolean>;

  /**
   * Replaces item Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiRadioGroupItemOptions> | AbstractType<OrigamiRadioGroupItemOptions>,
  ): Provider {
    return { provide: OrigamiRadioGroupItemOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all item Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply value, disabled and
   *   focusableWhenDisabled.
   * @returns A local provider; unused directive defaults are not merged into the result.
   */
  static provideFactory(factory: () => OrigamiRadioGroupItemOptions): Provider {
    return { provide: OrigamiRadioGroupItemOptions, useFactory: factory };
  }
}

/**
 * @internal Package-private shared Radio Group item, composed by `OrigamiRadioGroupItem` and by
 * composers that supply `OrigamiRadioGroupItemOptions` themselves, such as a colour swatch item
 * with a generated value. It carries the item's whole behaviour as `OrigamiRadioGroupItem`
 * documents it: `role="radio"`, `aria-checked`, `data-checked`, the roving tab stop, activation,
 * keys and the composed `ogButton`. Not an application API.
 */
@Directive({
  hostDirectives: [OrigamiButton],
  providers: [
    OrigamiButtonOptions.provideFactory(() => {
      const item = inject(OrigamiRadioGroupItemOptions);
      const context = inject(RadioGroupContext);

      return {
        disabled: computed(() => context.disabled() || item.disabled()),
        focusableWhenDisabled: item.focusableWhenDisabled,
      };
    }),
  ],
  host: {
    role: "radio",
    "[attr.tabindex]": "tabIndex()",
    "[attr.aria-checked]": "checked()",
    "[attr.data-checked]": "checkedAttribute()",
    "(click)": "activate()",
    "(keydown)": "keydown($event)",
    "(focus)": "focused()",
    "(blur)": "blurred()",
  },
})
export class ɵOrigamiRadioGroupItemRoot {
  readonly #options = injectDeferred(OrigamiRadioGroupItemOptions);
  readonly #context = inject(RadioGroupContext);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);
  #destroyed = false;

  /** Combined root and own disabled policy. */
  readonly #effectiveDisabled = computed(
    () => this.#context.disabled() || this.#options().disabled(),
  );
  readonly #focusable = computed(() => this.#options().focusableWhenDisabled());
  /** @internal Checked ARIA observation, always `true` or `false`. */
  protected readonly checked = computed(() => this.#context.value() === this.#options().value());

  readonly #focus = inject(ɵOrigamiRovingFocusContext);

  /** @internal Roving tab stop. */
  protected readonly tabIndex = computed(() => {
    if (this.#focus.tabStop() === this.#element) {
      return "0";
    }

    return "-1";
  });

  /** @internal Checked host marker. */
  protected readonly checkedAttribute = computed(() => {
    if (this.checked()) {
      return "";
    }

    return null;
  });

  /** Resolves the nearest Radio Group root synchronously; an orphan fails Angular DI clearly. */
  constructor() {
    this.#destroyRef.onDestroy(() => {
      this.#destroyed = true;
    });
  }

  /** @internal Registers this item for roving focus and the Indicator once Angular has set its inputs. */
  ngOnInit(): void {
    this.#context.indicatorItems.register(this.#element, this.checked, this.#destroyRef);
    this.#focus.register(
      {
        element: this.#element,
        value: computed(() => this.#options().value()),
        disabled: this.#effectiveDisabled,
        focusable: this.#focusable,
      },
      this.#destroyRef,
    );
  }

  /**
   * @internal Live native activation request, obeying effective disabled Options. Not every
   * engine focuses a clicked button, so activation focuses this item to make it the roving
   * position, also while it is disabled but focusable; that focus never checks. Its focus
   * handlers may remove or disable this item, so the guard runs again once focus returns.
   */
  protected activate(): void {
    if (this.#destroyed || (this.#effectiveDisabled() && !this.#focusable())) {
      return;
    }

    this.#element.focus();

    if (!this.#selectable()) {
      return;
    }

    this.#context.select(this.#options().value());
  }

  /** @internal Arrow/Home/End navigation: all four arrows, or the Toolbar's axis in a Toolbar Radio Group. */
  protected keydown(event: KeyboardEvent): void {
    this.#focus.keydown(this.#element, event);
  }

  /** @internal Focus tracking for the roving tab stop. */
  protected focused(): void {
    this.#focus.focus(this.#element);
  }

  /** @internal Focus tracking for the roving tab stop. */
  protected blurred(): void {
    this.#focus.blur(this.#element);
  }

  /** Live activation guard: mounted and not disabled by the root or its own Options. */
  #selectable(): boolean {
    return !this.#destroyed && !this.#effectiveDisabled();
  }
}

/**
 * One radio button of a radio group, checked while the group's value is its `value`. It must be a
 * `<button>` inside `ogRadioGroup` or `ogToolbarRadioGroup`; without one it throws. Give each item
 * of a group a different value, and its own label.
 *
 * A click, Enter or Space checks it, and a click also focuses it. If it is already checked, nothing
 * is written. ArrowDown and ArrowRight move to the next enabled item and check it, ArrowUp and
 * ArrowLeft to the previous one, wrapping at the ends, and Home and End to the first and last. In
 * right-to-left text the left and right arrows swap. Tabbing in never checks. The tab stop, if any
 * item can take focus, is the focused one, else the checked one if it is enabled, else the first
 * enabled one, else the first disabled one with `focusableWhenDisabled`. In a Toolbar's group the
 * items share the Toolbar's tab stop and arrow keys, which then only move focus.
 *
 * It is disabled while the group or the item is, and a checked one stays checked. The arrow keys
 * then skip it, unless `focusableWhenDisabled` keeps it in their path; it still can't be checked.
 * If the focused item is removed or natively disabled, focus moves to the new tab stop, if there is
 * one and you haven't moved focus elsewhere, without checking it.
 *
 * It sets `type="button"`, `role="radio"`, `tabindex`, `aria-checked`, `data-checked` while checked
 * and, while disabled, `aria-disabled="true"`, `data-disabled` and native `disabled`, which
 * `focusableWhenDisabled` leaves out. It composes `ogButton`, so don't add another button primitive
 * to it.
 */
@Directive({
  selector: "button[ogRadioGroupItem]",
  hostDirectives: [ɵOrigamiRadioGroupItemRoot],
  providers: [OrigamiRadioGroupItemOptions.provideExisting(() => OrigamiRadioGroupItem)],
})
export class OrigamiRadioGroupItem implements OrigamiRadioGroupItemOptions {
  /**
   * Own value input, required: there is no generated default, since a generated value could
   * never match a form or stored value. Replaced Options supply the effective value.
   */
  readonly value = input.required<string>();
  /** Own disabled input, default false with boolean-attribute coercion; combined with the root's disabled policy. */
  readonly disabled = input(false, { transform: booleanAttribute });
  /** Own input keeping the disabled item focusable, default false with boolean-attribute coercion; replaced Options supply effective policy instead. */
  readonly focusableWhenDisabled = input(false, { transform: booleanAttribute });
}
