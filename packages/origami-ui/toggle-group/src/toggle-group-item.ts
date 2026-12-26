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
import { ɵOrigamiRovingFocusContext } from "@loozo/origami-ui/collection";
import {
  OrigamiToggle,
  OrigamiToggleOptions,
  OrigamiToggleState,
  ɵOrigamiToggleNotFormControl,
} from "@loozo/origami-ui/toggle";
import { injectDeferred, injectUniqueId } from "@loozo/origami-ui/utils";
import { ToggleGroupContext } from "./toggle-group";

/**
 * Effective item configuration. It also drives the composed Toggle, so replacing only these
 * Options sets the item's checked (pressed), disabled, focusable state and ID without lower Options.
 * Other items read it only once the item has registered with the roving focus in `ngOnInit`,
 * after Angular set its inputs, so replacement Options may use required inputs.
 */
export abstract class OrigamiToggleGroupItemOptions {
  /** The value this item presses in its group. */
  abstract readonly value: Signal<string>;
  /**
   * Blocks this item's user activation, combined with the root's disabled policy; the disabled
   * item leaves the arrow sequence and the tab stop unless `focusableWhenDisabled`.
   */
  abstract readonly disabled: Signal<boolean>;
  /**
   * While the item is disabled, by the root or its own Options, it stays focusable:
   * `aria-disabled="true"` and `data-disabled` without native `disabled`, and it stays in the
   * arrow sequence. Activation stays blocked, but the button's own `(click)` listeners still run.
   * Default false.
   */
  abstract readonly focusableWhenDisabled: Signal<boolean>;
  /** The item's ID, which the composed Toggle binds as the button's host `id`. */
  abstract readonly id: Signal<string>;

  /**
   * Replaces item Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiToggleGroupItemOptions> | AbstractType<OrigamiToggleGroupItemOptions>,
  ): Provider {
    return { provide: OrigamiToggleGroupItemOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all item Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply value, disabled,
   *   focusableWhenDisabled and id.
   * @returns A local provider; unused directive defaults are not merged into the result.
   */
  static provideFactory(factory: () => OrigamiToggleGroupItemOptions): Provider {
    return { provide: OrigamiToggleGroupItemOptions, useFactory: factory };
  }
}

@Service({ autoProvided: false })
class ToggleGroupItemContext {
  readonly #root = inject(ToggleGroupContext);
  readonly #item = injectDeferred(OrigamiToggleGroupItemOptions);
  #destroyed = false;

  readonly value = computed(() => this.#item().value());
  readonly disabled = computed(() => this.#root.disabled() || this.#item().disabled());
  readonly focusableWhenDisabled = computed(() => this.#item().focusableWhenDisabled());
  // Toggle writes become group requests; a rejected request writes nothing, so checked state never runs ahead of the group.
  readonly checked = linkedSignal(() => this.#root.selected(this.#item().value()), {
    set: (checked) => {
      if (!this.#destroyed && !this.disabled()) {
        this.#root.request(this.#item().value(), checked);
      }
    },
  });
  readonly id = computed(() => this.#item().id());

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.#destroyed = true;
    });
  }
}

/**
 * One button of a toggle group, pressed while the group's value holds its `value`. It must be a
 * `<button>` inside `ogToggleGroupSingle`, `ogToggleGroupMultiple` or one of the Toolbar's toggle
 * groups; without one it throws. Give each item of a group a different value, and a name that stays
 * the same in both states.
 *
 * A click, Enter or Space presses it, or releases it where the group allows that, and a click also
 * focuses it. Arrow keys along the group's orientation, Home and End move focus between the enabled
 * items, wrapping at the ends, and never press. In right-to-left text the left and right arrows
 * swap. The tab stop, if any item can take focus, is the focused one, else the first enabled
 * pressed one, else the first enabled one, else the first disabled one with
 * `focusableWhenDisabled`. In a Toolbar's group the items share the Toolbar's tab stop and arrow
 * keys instead.
 *
 * It is disabled while the group or the item is. The arrow keys then skip it, unless
 * `focusableWhenDisabled` keeps it in their path; it still can't be pressed. If the focused item is
 * removed or natively disabled, focus moves to the new tab stop, if there is one and you haven't
 * moved focus elsewhere.
 *
 * It sets `type="button"`, `id`, `tabindex`, `aria-pressed`, `data-pressed` while pressed and,
 * while disabled, `aria-disabled="true"`, `data-disabled` and native `disabled`, which
 * `focusableWhenDisabled` leaves out.
 *
 * It composes `ogToggle`, so don't add that or another button primitive to it. It isn't a form
 * control and doesn't join an `ogField`.
 */
@Directive({
  selector: "button[ogToggleGroupItem]",
  exportAs: "ogToggleGroupItem",
  hostDirectives: [OrigamiToggle],
  providers: [
    ToggleGroupItemContext,
    OrigamiToggleGroupItemOptions.provideExisting(() => OrigamiToggleGroupItem),
    OrigamiToggleOptions.provideFactory(() => {
      const item = inject(ToggleGroupItemContext);

      return {
        checked: item.checked,
        disabled: item.disabled,
        focusableWhenDisabled: item.focusableWhenDisabled,
        id: item.id,
      };
    }),
    { provide: ɵOrigamiToggleNotFormControl, useValue: true },
  ],
  host: {
    "[attr.tabindex]": "tabIndex()",
    "(click)": "clicked()",
    "(keydown)": "keydown($event)",
    "(focus)": "focused()",
    "(blur)": "blurred()",
  },
})
export class OrigamiToggleGroupItem implements OrigamiToggleGroupItemOptions {
  /**
   * Own value input, required: there is no generated default, since a generated value could
   * never match a form or stored value. Replaced Options supply the effective value.
   */
  readonly value = input.required<string>();
  /** Own disabled input, default false with boolean-attribute coercion; combined with the root's disabled policy. */
  readonly disabled = input(false, { transform: booleanAttribute });
  /** Own input keeping the disabled item focusable, default false with boolean-attribute coercion; replaced Options supply effective policy instead. */
  readonly focusableWhenDisabled = input(false, { transform: booleanAttribute });
  /** Own ID input, default a generated opaque hosted identity, stable across hydration. Static/bound IDs drive default Options; replacements supply the effective ID. */
  readonly id = input(injectUniqueId("toggle-group-item"));
  /**
   * This item's readonly observation, from its composed Toggle: `checked` follows the group's
   * value, and `disabled` is the item's effective disabled state, the root's or its own.
   */
  readonly state = inject(OrigamiToggleState);

  readonly #context = inject(ToggleGroupItemContext);
  readonly #group = inject(ToggleGroupContext);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);
  #destroyed = false;

  readonly #focus = inject(ɵOrigamiRovingFocusContext);

  /** @internal Roving tab stop. */
  protected readonly tabIndex = computed(() => {
    if (this.#focus.tabStop() === this.#element) {
      return "0";
    }

    return "-1";
  });

  /** Resolves the nearest Toggle Group root synchronously; an orphan fails Angular DI clearly. */
  constructor() {
    this.#destroyRef.onDestroy(() => {
      this.#destroyed = true;
    });
  }

  /** @internal Registers this item for roving focus and the Indicator once Angular has set its inputs. */
  ngOnInit(): void {
    this.#group.indicatorItems.register(this.#element, this.#context.checked, this.#destroyRef);
    this.#focus.register(
      {
        element: this.#element,
        value: this.#context.value,
        disabled: this.#context.disabled,
        focusable: this.#context.focusableWhenDisabled,
      },
      this.#destroyRef,
    );
  }

  /**
   * @internal Not every engine focuses a clicked button, so a click focuses this item to make it
   * the roving position, also while it is disabled but focusable. Toggle's click listener has
   * already requested the press; its output listeners may have removed or disabled this item, so
   * the guard reads live state.
   */
  protected clicked(): void {
    if (this.#destroyed || (this.#context.disabled() && !this.#context.focusableWhenDisabled())) {
      return;
    }

    this.#element.focus();
  }

  /** @internal Arrow/Home/End navigation along the effective orientation. */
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
}
