import { Directive, inject } from "@angular/core";
import { NavigationMenuContext } from "./navigation-menu";

/**
 * A link that closes its Navigation menu when followed: an unmodified primary click, which Enter
 * on a link also is, closes the open panel on the next task, after the click's own listeners (a
 * router link navigates first), unless something else changed the root's `value` meanwhile.
 * Ctrl, Meta, Shift and Alt clicks, which open the destination elsewhere, leave it open; a
 * navigation the click's listeners cancel still closes it. Focus that falls from the closing
 * panel goes back to its Trigger. It binds nothing: `aria-current="page"` is the consumer's, such
 * as Angular's `routerLinkActive` with `ariaCurrentWhenActive="page"`. Requires a nearest
 * Navigation menu root; a plain `<a>` without it never closes the menu.
 */
@Directive({
  selector: "a[ogNavigationMenuLink]",
  host: {
    "(click)": "activate($event)",
  },
})
export class OrigamiNavigationMenuLink {
  readonly #root = inject(NavigationMenuContext);

  /** @internal An unmodified primary click closes the menu. */
  protected activate(event: MouseEvent): void {
    const modified = event.ctrlKey || event.metaKey || event.shiftKey || event.altKey;

    if (event.button === 0 && !modified) {
      this.#root.linkActivated();
    }
  }
}
