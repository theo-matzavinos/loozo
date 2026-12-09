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
 * A native `type="button"` with `role="radio"` and always-present `aria-checked`. Click, Enter or Space focuses an enabled item and checks its value once; checking the checked item writes nothing and
 * there is no unchecking. Arrow keys move focus among enabled items in DOM order, wrapping at the
 * ends: ArrowDown and ArrowRight to the next, ArrowUp and ArrowLeft to the previous, with
 * ArrowLeft and ArrowRight swapped in right-to-left text; Home and End move to the first and last.
 * The enabled item a move focuses is checked; other focus never checks. One item is the tab stop (`tabindex="0"`): the
 * focused one, else the first enabled checked one, else the first enabled one. In a Toolbar Radio Group the item belongs
 * to the Toolbar's roving focus instead: it shares the Toolbar's tab stop and arrow order along
 * its orientation, is never preferred, and moves never check.
 * Root or own disabled state makes the composed `ogButton` set native `disabled`, `aria-disabled`
 * and `data-disabled`, and removes the item from navigation; with `focusableWhenDisabled` it has
 * no native `disabled`, stays in the arrow sequence and keeps focus, is the tab stop only when
 * focused or when no item is enabled, and is never checked by a click or move. A disabled checked
 * item stays `aria-checked="true"`. If a focused item is removed or natively disabled while focus
 * has not moved elsewhere, focus moves to the new tab stop without checking. Requires a nearest Radio Group root; values should be distinct within it.
 * A listener that destroys it, replaces its Options or parts, writes its state or moves focus
 * while it's still opening, closing, activating or dragging isn't supported (repository rule).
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
