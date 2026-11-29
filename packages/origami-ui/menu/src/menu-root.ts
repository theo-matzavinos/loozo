import { DOCUMENT, Service, inject } from "@angular/core";
import type { DestroyRef, Signal } from "@angular/core";
import { ɵdeepActiveElement, ɵflatTreeContains } from "@loozo/origami-ui/utils";
import { MenuContext } from "./menu-context";

/**
 * @internal Package-private: what a menubar does for the Menus linked to it, which `/menubar`
 * implements. Not an application API.
 */
export abstract class ɵOrigamiMenuBarLink {
  /**
   * Runs inside every user opening of `menu`, after Menu's focus watch for that opening started and
   * before its `open` write: closes the bar's other open menus. `live` reports whether the opening
   * still stands: not cancelled by a focus move elsewhere, its menu not destroyed, its open
   * decision unchanged since the opening began.
   * @returns False abandons the opening: nothing is written and nothing is requested.
   */
  abstract opening(menu: ɵOrigamiMenuRoot, live: () => boolean): boolean;

  /**
   * An arrow in `menu`'s tree that Menu doesn't use: forward on an item that isn't a sub-trigger,
   * or on Content, at any depth, and back in the top-level menu.
   */
  abstract step(menu: ɵOrigamiMenuRoot, direction: "next" | "previous"): void;

  /**
   * Tab or Shift+Tab left `menu`'s tree, which has focused its Trigger and closed: closes the bar's
   * other open menus without moving focus, so the key's native move continues from that Trigger.
   */
  abstract exited(menu: ɵOrigamiMenuRoot): void;
}

/**
 * @internal Package-private handle on one root Menu, provided by `ogMenu` (not by `ogMenuSub`) for
 * `/menubar`. It runs Menu's own operations: the opening transaction and its request, and the tree
 * close through the composed Popover's layer. Not an application API.
 */
@Service({ autoProvided: false })
export class ɵOrigamiMenuRoot {
  readonly #menu = inject(MenuContext);
  readonly #document = inject(DOCUMENT);

  /** The requested `open`, the effective decision, not the menu's participation. */
  readonly open: Signal<boolean> = this.#menu.open;
  /** The open decision in force, as an opaque identity: a new object for every write that changes `open`. */
  readonly decision: Signal<object> = this.#menu.intent;

  /** Whether the registered Trigger has focus now: the focused element itself, inside open shadow roots too. */
  triggerFocused(): boolean {
    const trigger = this.#menu.triggerElement();

    return trigger !== null && ɵdeepActiveElement(this.#document) === trigger;
  }

  /**
   * Whether this menu holds focus now: the focused element itself is the registered Trigger or
   * inside the registered Content in the flat tree, the places an opening's focus watch keeps.
   */
  focusHeld(): boolean {
    const focused = ɵdeepActiveElement(this.#document);

    if (focused === null) {
      return false;
    }

    if (focused === this.#menu.triggerElement()) {
      return true;
    }

    const content = this.#menu.contentElement();

    return content !== null && ɵflatTreeContains(content, focused);
  }

  /**
   * A user's opening, the same transaction as the Trigger's keys: `edge` requests that item, null
   * requests none, so focus stays on the Trigger. `input` first sets the menu's modality, as a key on
   * the Trigger (`keyboard`) or a real pointer move (`pointer`) does, which hover in the menu reads.
   * On an open menu it runs again and re-requests `edge`, as ArrowDown on an open Trigger does.
   */
  enter(edge: "first" | "last" | null, input: "keyboard" | "pointer"): void {
    if (input === "keyboard") {
      this.#menu.keyed();
    } else {
      this.#menu.pointed();
    }

    this.#menu.enter(edge);
  }

  /**
   * Runs `focus`, then closes the whole tree, innermost first, through the composed Popover's layer,
   * as an activation does; it stops where a listener changed the tree, or before a write once
   * `proceed` returns false, as when a switch was cancelled inside the tree.
   */
  closeTree(focus: () => void, proceed?: () => boolean): void {
    this.#menu.closeTree(focus, proceed);
  }

  /** Links this Menu to `bar` until `destroyRef` ends: its openings and arrows then reach the bar. */
  link(bar: ɵOrigamiMenuBarLink, destroyRef: DestroyRef): void {
    this.#menu.link({ bar, root: this }, destroyRef);
  }
}
