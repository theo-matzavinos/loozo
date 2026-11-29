import { DestroyRef, Directive, ElementRef, computed, inject, untracked } from "@angular/core";
import { OrigamiButtonOptions } from "@loozo/origami-ui/button";
import { ɵOrigamiRovingFocusContext } from "@loozo/origami-ui/collection";
import { ɵOrigamiMenuRoot } from "@loozo/origami-ui/menu";
import { OrigamiPopoverTrigger } from "@loozo/origami-ui/popover";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { contentFocusValue } from "./menubar";
import { MenubarContext } from "./menubar-context";
import type { MenubarRegistration } from "./menubar-context";

/**
 * @internal Package-private menubar control behavior, composed by `ogMenubarTrigger` before the
 * Menu Trigger, so its listeners run first. It registers its button with the nearest Menubar's
 * roving focus and with the bar in `ngOnInit`, with the disabled state and disabled focusability
 * of the `OrigamiButtonOptions` on its own element and its Menu, which it links to the bar. It binds
 * the roving `tabindex`, the bar's keys, click focus and the mouse's hover switch. Exported only
 * because Angular's partial compilation needs a host directive importable. Requires a nearest
 * Menubar and a nearest Menu. Not an application API.
 */
@Directive({
  host: {
    "[attr.tabindex]": "tabIndex()",
    "(click)": "clicked()",
    "(keydown)": "keydown($event)",
    "(focus)": "focused()",
    "(blur)": "blurred()",
    "(pointermove)": "pointermove($event)",
    "(pointerleave)": "pointerleave($event)",
  },
})
export class ɵOrigamiMenubarControl {
  readonly #bar = inject(MenubarContext);
  readonly #focus = inject(ɵOrigamiRovingFocusContext);
  readonly #button = injectDeferred(OrigamiButtonOptions);
  readonly #popover = inject(OrigamiPopoverTrigger, { self: true });
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);
  #destroyed = false;

  readonly #control: MenubarRegistration = {
    element: this.#element,
    disabled: computed(() => this.#button().disabled()),
    focusable: computed(() => this.#button().focusableWhenDisabled()),
    menu: inject(ɵOrigamiMenuRoot),
  };

  /** @internal Roving tab stop. */
  protected readonly tabIndex = computed(() => {
    if (this.#focus.tabStop() === this.#element) {
      return "0";
    }

    return "-1";
  });

  constructor() {
    this.#destroyRef.onDestroy(() => {
      this.#destroyed = true;
    });
  }

  /** @internal Registers with the roving focus and the bar once Angular has set the inputs. */
  ngOnInit(): void {
    const popover = this.#popover;

    // A trigger has no value of its own. It registers the bar's preferred value only while focus
    // is inside its own menu, so it is the tab stop while no trigger has focus.
    this.#focus.register(
      {
        element: this.#element,
        value: computed(() => {
          if (popover.ɵcontentHasFocus()) {
            return contentFocusValue;
          }

          return "";
        }),
        disabled: this.#control.disabled,
        focusable: this.#control.focusable,
      },
      this.#destroyRef,
    );
    this.#bar.register(this.#control, this.#destroyRef);
  }

  /**
   * @internal Not every engine focuses a clicked button, so a click focuses this trigger to make it
   * the roving position, also while it is disabled but focusable. A click on an enabled trigger
   * whose menu is closed opens it instead, and that opening focuses the trigger itself.
   */
  protected clicked(): void {
    const disabled = this.#control.disabled();

    if (this.#destroyed || (disabled && !this.#control.focusable())) {
      return;
    }

    if (!disabled && !untracked(this.#control.menu.open)) {
      return;
    }

    this.#element.focus();
  }

  /**
   * @internal Tab and Shift+Tab close the bar's open menus and continue natively; arrows, Home and
   * End move between the triggers, switching menus while one is open.
   */
  protected keydown(event: KeyboardEvent): void {
    if (event.key === "Tab") {
      const isIgnored =
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey;

      if (!isIgnored) {
        this.#bar.tabbed();
      }

      return;
    }

    // While a menu of the bar is open, the bar takes the roving keys itself, so a switch captures the
    // open menus before any focus move; otherwise the roving focus moves as in any Toolbar.
    if (this.#bar.keydown(this.#control, event)) {
      return;
    }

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

  /** @internal The mouse moving over the trigger: switches while another menu is open. */
  protected pointermove(event: PointerEvent): void {
    if (!this.#destroyed) {
      this.#bar.hovered(this.#control, event);
    }
  }

  /** @internal The mouse leaving the trigger. */
  protected pointerleave(event: PointerEvent): void {
    this.#bar.departed(event);
  }
}
