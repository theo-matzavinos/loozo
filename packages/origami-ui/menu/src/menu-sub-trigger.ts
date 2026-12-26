import {
  DestroyRef,
  Directive,
  ElementRef,
  booleanAttribute,
  computed,
  effect,
  forwardRef,
  inject,
  input,
  signal,
  untracked,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import { OrigamiButtonOptions } from "@loozo/origami-ui/button";
import {
  OrigamiPopoverAnchor,
  OrigamiPopoverAnchorOptions,
  OrigamiPopoverTrigger,
  OrigamiPopoverTriggerOptions,
} from "@loozo/origami-ui/popover";
import { injectDeferred, injectUniqueId } from "@loozo/origami-ui/utils";
import { OrigamiMenuState } from "./menu";
import { rtl } from "./menu-content-context";
import { MenuContext } from "./menu-context";
import type { MenuIntent } from "./menu-context";
import { MenuItemContext } from "./menu-item-context";

/**
 * Substitutable sub-trigger identity, disabled policy and typeahead text. Other parts read it only
 * once the sub-trigger has registered in `ngOnInit`, after Angular set its inputs.
 */
export abstract class OrigamiMenuSubTriggerOptions {
  /** Effective reactive DOM ID, which also names the submenu (its Content's `aria-labelledby`). */
  abstract readonly id: Signal<string>;
  /**
   * Blocks opening the submenu, combined with the Sub's disabled; default false. The sub-trigger
   * stays focusable and is still reached by arrows and typeahead: `aria-disabled="true"` and
   * `data-disabled`, never native `disabled`. Becoming true closes an open submenu.
   */
  abstract readonly disabled: Signal<boolean>;
  /**
   * Typeahead text in the enclosing menu; default null, where typeahead reads the sub-trigger's
   * text, whitespace collapsed, when a key is pressed.
   */
  abstract readonly label: Signal<string | null>;

  /**
   * Replaces sub-trigger Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiMenuSubTriggerOptions> | AbstractType<OrigamiMenuSubTriggerOptions>,
  ): Provider {
    return { provide: OrigamiMenuSubTriggerOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all sub-trigger Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply `id`, `disabled` and `label`.
   * @returns A local provider; unused directive defaults are not merged into the result.
   */
  static provideFactory(factory: () => OrigamiMenuSubTriggerOptions): Provider {
    return { provide: OrigamiMenuSubTriggerOptions, useFactory: factory };
  }
}

/**
 * The item that opens an `ogMenuSub`. It must be a `<button>` inside an `ogMenuSub` that is itself
 * inside a menu's Content; elsewhere, or as a second mounted sub-trigger, it throws. The submenu is
 * positioned against it and named by it.
 *
 * It sets `type="button"`, `role="menuitem"`, `aria-haspopup="menu"`, `tabindex="-1"`, `id`,
 * `aria-expanded` and, while the submenu's Content is mounted, `aria-controls`.
 *
 * ArrowRight (ArrowLeft in right-to-left text), Enter and Space open the submenu on its first item;
 * your `(click)` listeners don't run for these keys. A click, or the mouse resting on it for 100
 * ms, opens the submenu without moving focus into it. Another click keeps it open; another touch
 * tap closes it. In every other way it is an ordinary item of the menu around it: while a typeahead
 * search runs, Space joins the search instead.
 *
 * It has no `(select)`: opening a submenu isn't an activation. While it or the Sub is disabled it
 * stays focusable, with `aria-disabled="true"` and `data-disabled` but not native `disabled`, and
 * opens nothing; your `(click)` listeners still run. Don't put another button primitive on the same
 * button.
 *
 * @example
 * ```html
 * <button ogMenuSubTrigger>Move to</button>
 * ```
 */
@Directive({
  selector: "button[ogMenuSubTrigger]",
  exportAs: "ogMenuSubTrigger",
  hostDirectives: [OrigamiPopoverTrigger, OrigamiPopoverAnchor],
  providers: [
    OrigamiMenuSubTriggerOptions.provideExisting(() => OrigamiMenuSubTrigger),
    MenuItemContext,
    // The composed Popover Trigger only opens: it is blocked while the submenu is requested open,
    // so only the sub-trigger's own touch tap closes it.
    OrigamiPopoverTriggerOptions.provideFactory(() => {
      const options = inject(OrigamiMenuSubTriggerOptions);
      const context = inject(MenuContext);

      return {
        id: options.id,
        disabled: computed(() => options.disabled() || context.open()),
        focusableWhenDisabled: computed(() => true),
      };
    }),
    OrigamiPopoverAnchorOptions.provideFactory(() => ({
      id: inject(OrigamiMenuSubTriggerOptions).id,
    })),
    // Its Button is disabled only by the Sub's and its own disabled, not by that block.
    OrigamiButtonOptions.provideFactory(() => {
      const options = inject(OrigamiMenuSubTriggerOptions);
      const context = inject(MenuContext);

      return {
        disabled: computed(() => context.disabled() || options.disabled()),
        focusableWhenDisabled: computed(() => true),
      };
    }),
  ],
  host: {
    role: "menuitem",
    tabindex: "-1",
    "aria-haspopup": "menu",
    "(keydown)": "keydown($event)",
    "(keyup)": "keyup($event)",
    "(focus)": "focused($event)",
    "(blur)": "blurred()",
    "(pointermove)": "hovered($event)",
    "(pointerout)": "departed($event)",
    "(pointerdown)": "pressed($event)",
    "(pointerup)": "released($event)",
    "(click)": "clicked($event)",
  },
})
export class OrigamiMenuSubTrigger implements OrigamiMenuSubTriggerOptions {
  /** Own ID input, default a generated opaque hosted identity, stable across hydration. Replaced Options supply the effective ID. */
  readonly id = input(injectUniqueId("menu-sub-trigger"));
  /** Own disabled input, default false with boolean-attribute coercion; replaced Options supply effective policy instead. */
  readonly disabled = input(false, { transform: booleanAttribute });
  /** Own label input, default null: typeahead then reads the sub-trigger's text. */
  readonly label = input<string | null>(null);
  /** Its Sub's readonly Menu State. */
  readonly state = inject(OrigamiMenuState);

  readonly #options = injectDeferred(OrigamiMenuSubTriggerOptions);
  readonly #context = inject(MenuContext);
  readonly #item = inject(MenuItemContext);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);
  #destroyed = false;
  /**
   * The last touch press on this sub-trigger, until the next press, click or blur: its Sub's open
   * decision when it began, and whether its `pointerup` came.
   */
  #touch: { readonly pointerId: number; readonly intent: MenuIntent; released: boolean } | null =
    null;
  /** The Space press this sub-trigger handled and is still held on it: its keyup must not click. */
  #space = false;

  /** Sub or own disabled policy, the opening guard. */
  readonly #effectiveDisabled = computed(
    () => this.#context.disabled() || this.#options().disabled(),
  );

  constructor() {
    this.#destroyRef.onDestroy(() => {
      this.#destroyed = true;
    });

    // Disabling this sub-trigger closes an open submenu; the Sub closes it for its own disabled.
    let wasDisabled: boolean | null = null;

    effect(() => {
      const disabled = this.#options().disabled();

      if (wasDisabled === false && disabled) {
        untracked(() => this.#context.close());
      }

      wasDisabled = disabled;
    });

    // A close ends the handled press's guard too.
    effect(() => {
      if (!this.#context.open()) {
        this.#space = false;
      }
    });
  }

  /** @internal Registers with its Sub as its trigger and with the enclosing menu as an item. */
  ngOnInit(): void {
    this.#context.registerOpener(
      { element: signal(this.#element), id: computed(() => this.#options().id()) },
      this.#destroyRef,
    );
    this.#item.register(
      {
        disabled: this.#effectiveDisabled,
        label: computed(() => this.#options().label()),
        sub: this.#context,
      },
      this.#destroyRef,
    );
  }

  /** @internal The opening keys. Handled keys prevent their default, which keeps Enter and Space from clicking the button. */
  protected keydown(event: KeyboardEvent): void {
    // Every Space press decides for itself.
    if (event.key === " ") {
      this.#space = false;
    }

    if (
      this.#destroyed ||
      event.defaultPrevented ||
      event.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      this.#effectiveDisabled()
    ) {
      return;
    }

    const key = event.key;

    // A presented submenu is a Popover layer, which takes Escape; one opened in this frame isn't
    // yet, so the sub-trigger closes it and consumes the key, which the enclosing menu then keeps.
    if (key === "Escape") {
      if (this.#context.open() && !this.#context.participating()) {
        event.preventDefault();
        this.#context.close();
      }

      return;
    }

    let forward = "ArrowRight";

    if (rtl(this.#element)) {
      forward = "ArrowLeft";
    }

    // Space joins its menu's running search instead, which Content handles.
    if (
      (key !== forward && key !== "Enter" && key !== " ") ||
      (key === " " && this.#item.searching(event.timeStamp))
    ) {
      return;
    }

    event.preventDefault();
    this.#context.keyed();
    this.#context.enter("first");

    if (key === " ") {
      this.#space = true;
    }
  }

  /** @internal A handled Space would click the button on keyup in some engines. */
  protected keyup(event: KeyboardEvent): void {
    if (event.key === " " && this.#space) {
      this.#space = false;
      event.preventDefault();
    }
  }

  /** @internal Every press decides for itself: only a primary touch press can close the submenu. */
  protected pressed(event: PointerEvent): void {
    this.#touch = null;

    if (event.pointerType === "touch" && event.isPrimary && event.button === 0) {
      this.#touch = {
        pointerId: event.pointerId,
        intent: untracked(this.#context.intent),
        released: false,
      };
    }
  }

  /** @internal */
  protected released(event: PointerEvent): void {
    if (this.#touch?.pointerId === event.pointerId) {
      this.#touch.released = true;
    }
  }

  /**
   * @internal The click after a touch press released on the sub-trigger closes the submenu while
   * the open decision in force when the press began still holds. The composed Popover Trigger's own
   * click listener has already run, blocked while the submenu is open, so a tap that opens it, or
   * reopens it after a close during the press, is a new decision and closes nothing. Every
   * click ends the press; one with no pointer press behind it (`detail` 0: a script's or a key's)
   * closes nothing. WebKit reports a tap's click as a mouse one, so the press's `pointerType`
   * decides, not the click's.
   */
  protected clicked(event: MouseEvent): void {
    const touch = this.#touch;

    this.#touch = null;

    if (
      event.detail > 0 &&
      touch !== null &&
      touch.released &&
      touch.intent.open &&
      untracked(this.#context.intent) === touch.intent &&
      !this.#destroyed &&
      !this.#effectiveDisabled()
    ) {
      this.#context.close();
    }
  }

  /** @internal */
  protected focused(event: FocusEvent): void {
    this.#item.focused(event.relatedTarget);
  }

  /**
   * @internal A handled Space released after focus left, such as on the item it focused, ends
   * there, and so does a touch press whose click hasn't come.
   */
  protected blurred(): void {
    this.#space = false;
    this.#touch = null;
    this.#item.blurred();
  }

  /** @internal */
  protected hovered(event: PointerEvent): void {
    this.#item.hovered(event);
  }

  /** @internal */
  protected departed(event: PointerEvent): void {
    this.#item.departed(event);
  }
}
