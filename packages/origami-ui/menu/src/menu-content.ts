import {
  DestroyRef,
  Directive,
  ElementRef,
  afterRenderEffect,
  computed,
  forwardRef,
  inject,
  input,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import {
  ɵOrigamiRovingFocusContext,
  ɵOrigamiRovingFocusOptions,
} from "@loozo/origami-ui/collection";
import {
  OrigamiPopoverContent,
  OrigamiPopoverContentOptions,
  OrigamiPopoverContentState,
  ɵOrigamiFloating,
} from "@loozo/origami-ui/popover";
import type { OrigamiPopoverAlign, OrigamiPopoverSide } from "@loozo/origami-ui/popover";
import { injectUniqueId, ɵOrigamiPresentationScope } from "@loozo/origami-ui/utils";
import { MenuContentContext } from "./menu-content-context";
import { MenuContext } from "./menu-context";

/**
 * @internal Every mounted Menu Content host: a context-menu area leaves a gesture from inside one
 * authored within it to that menu.
 */
export const menuContentHosts = new WeakSet<EventTarget>();

/**
 * Whole Content configuration, the composed Popover Content's fields: every field is required,
 * and defaults on an unused directive never repair an incomplete replacement.
 */
export abstract class OrigamiMenuContentOptions {
  /** Effective reactive DOM ID; the Trigger's `aria-controls` names it while Content is mounted. */
  abstract readonly id: Signal<string>;
  /** Logical main side against the Trigger, direct default `block-end`, `inline-end` inside an `ogMenuSub`. */
  abstract readonly side: Signal<OrigamiPopoverSide>;
  /** Logical cross alignment, direct default `start`. */
  abstract readonly align: Signal<OrigamiPopoverAlign>;
  /**
   * Main-side separation in CSS pixels, direct default 0. Must be finite and nonnegative;
   * reading an invalid effective value throws `RangeError`.
   */
  abstract readonly gap: Signal<number>;

  /**
   * Replaces every Content Option with an existing compatible provider.
   * @param type - Supplier of a compatible concrete or abstract provider class whose instances
   *   supply all four signals; forward references are supported.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiMenuContentOptions> | AbstractType<OrigamiMenuContentOptions>,
  ): Provider {
    return { provide: OrigamiMenuContentOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces every Content Option.
   * @param factory - Runs in injection context; supply `id`, `side`, `align` and a finite
   *   nonnegative `gap`.
   * @returns A local provider.
   */
  static provideFactory(factory: () => OrigamiMenuContentOptions): Provider {
    return { provide: OrigamiMenuContentOptions, useFactory: factory };
  }
}

/** The direct `side` default: below the Trigger, or beside the sub-trigger inside a Sub. */
function defaultSide(): OrigamiPopoverSide {
  if (inject(MenuContext).parent !== null) {
    return "inline-end";
  }

  return "block-end";
}

/**
 * The menu itself. It composes Popover Content, so it stays where you author it, is shown in the
 * browser's top layer and is positioned next to the Trigger, or at the point where a context menu
 * was invoked. It belongs to the nearest `ogMenu` or `ogMenuSub`; without one, or as a second
 * mounted Content, it throws.
 *
 * It sets `role="menu"`, `tabindex="-1"`, `aria-labelledby` (its mounted Trigger) and everything
 * Popover Content sets: `id`, `popover="manual"`, `inert` while it isn't shown and during its exit
 * animation, `data-side`, `--og-anchor-width`, `--og-available-height` and Presence's attributes.
 *
 * Its items take real focus, so style their `:focus` as the highlight. The arrows wrap, Home and
 * End go to the ends, typing finds an item by its `label` or text, and the mouse focuses the item
 * it moves over; disabled items are included. Escape asks the topmost layer, usually this menu, to
 * close; when this menu closes that way, focus returns to its opener. Tab closes the menu and moves
 * on from the opener's place in the page.
 *
 * Inside an `ogMenuSub` it is the submenu, beside its sub-trigger: `side` defaults to `inline-end`.
 * When an inline `side` has no room on either side, it is placed on the block axis instead, which
 * is below or above in horizontal writing. Escape and the arrow pointing back close only the
 * submenu; Tab closes the whole tree.
 *
 * You supply its size, overflow and styling. Scope a custom `display` to `:popover-open`, use `gap`
 * instead of margins, and render heavy children while `state.open()` is true, which lasts through
 * the exit animation.
 *
 * Shadow DOM, nodes from another realm such as an iframe, and DOM named-access quirks aren't
 * supported.
 */
@Directive({
  selector: "[ogMenuContent]",
  exportAs: "ogMenuContent",
  hostDirectives: [OrigamiPopoverContent],
  providers: [
    OrigamiMenuContentOptions.provideExisting(() => OrigamiMenuContent),
    OrigamiPopoverContentOptions.provideFactory(() => inject(OrigamiMenuContentOptions)),
    ɵOrigamiRovingFocusContext,
    ɵOrigamiRovingFocusOptions.provideFactory(() => ({
      orientation: computed(() => "vertical" as const),
      preferred: computed(() => []),
      // Menu items keep their static tabindex="-1": the menu adds no Tab stop.
      rovingTabIndex: false,
    })),
    MenuContentContext,
  ],
  host: {
    role: "menu",
    tabindex: "-1",
    "[attr.aria-labelledby]": "labelledBy()",
    "(keydown)": "keydown($event)",
    "(keyup)": "keyup($event)",
    "(focusout)": "left($event)",
    "(pointerdown)": "pressed()",
  },
})
export class OrigamiMenuContent implements OrigamiMenuContentOptions {
  /** Own ID input, default a generated opaque hosted identity. Replaced Options supply every effective field. */
  readonly id = input(injectUniqueId("menu-content"));
  /** Own logical side input, default `block-end`, or `inline-end` inside an `ogMenuSub`. */
  readonly side = input<OrigamiPopoverSide>(defaultSide());
  /** Own logical cross alignment input, default `start`. */
  readonly align = input<OrigamiPopoverAlign>("start");
  /** Own main separation input in CSS pixels, default 0; finite and nonnegative. */
  readonly gap = input(0);
  /** Readonly Presence retention of the composed Popover Content, for gating children through an exit. */
  readonly state = inject(OrigamiPopoverContentState);

  readonly #menu = inject(MenuContext);
  readonly #context = inject(MenuContentContext);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);
  readonly #floating: ɵOrigamiFloating;

  /** @internal The registered Trigger's ID. */
  protected readonly labelledBy = this.#menu.triggerId;

  constructor() {
    const presentation = inject(ɵOrigamiPresentationScope, { self: true });

    if (!(presentation instanceof ɵOrigamiFloating)) {
      throw new Error("Menu Content requires the Popover Content it composes.");
    }

    this.#floating = presentation;

    // A submenu with an inline side opens below or above its sub-trigger when neither side fits.
    if (this.#menu.parent !== null) {
      presentation.useBlockFallback();
    }

    this.#context.attach(this.#element);

    // After the reveal, so the item is shown when it takes focus; again as items register.
    afterRenderEffect(() => {
      const entry = this.#menu.entry();

      if (entry !== null && this.#floating.ready() && this.#floating.participating()) {
        this.#context.fulfil(entry);
      }
    });
  }

  /** @internal Registers Content's participation once Angular has set its inputs. */
  ngOnInit(): void {
    this.#menu.registerContent(
      { element: this.#element, participating: this.#floating.participating },
      this.#destroyRef,
    );
    menuContentHosts.add(this.#element);
    this.#destroyRef.onDestroy(() => menuContentHosts.delete(this.#element));
  }

  /** @internal Keys from an item or Content. */
  protected keydown(event: KeyboardEvent): void {
    this.#context.keydown(event);
  }

  /** @internal */
  protected keyup(event: KeyboardEvent): void {
    this.#context.keyup(event);
  }

  /** @internal Focus leaving the menu ends a search's held Space. */
  protected left(event: FocusEvent): void {
    this.#context.left(event);
  }

  /** @internal A press is pointer input: hover may move focus again, and a resting mouse's wait ends. */
  protected pressed(): void {
    this.#menu.pointed();
    this.#context.pressed();
  }
}
