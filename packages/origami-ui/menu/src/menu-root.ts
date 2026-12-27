import { Service, inject } from "@angular/core";
import type { DestroyRef, Signal } from "@angular/core";
import { MenuContext } from "./menu-context";

/**
 * @internal Package-private: what a menubar does for the Menus linked to it, which `/menubar`
 * implements. Not an application API.
 */
export abstract class ɵOrigamiMenuBarLink {
  /**
   * Runs inside every user opening of `menu`, before its `open` write: closes the bar's other open
   * menus.
   * @returns False abandons the opening: nothing is written and nothing is requested.
   */
  abstract opening(menu: ɵOrigamiMenuRoot): boolean;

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

  /** The requested `open`, the effective decision, not the menu's participation. */
  readonly open: Signal<boolean> = this.#menu.open;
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
   * Closes the whole tree, innermost first, through the composed Popover's layer, without moving
   * focus.
   */
  closeTree(): void {
    this.#menu.closeTree(() => {});
  }

  /** Links this Menu to `bar` until `destroyRef` ends: its openings and arrows then reach the bar. */
  link(bar: ɵOrigamiMenuBarLink, destroyRef: DestroyRef): void {
    this.#menu.link({ bar, root: this }, destroyRef);
  }
}
