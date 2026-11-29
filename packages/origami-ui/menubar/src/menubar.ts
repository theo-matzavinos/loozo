import { Directive, computed, signal } from "@angular/core";
import {
  ɵOrigamiRovingFocusContext,
  ɵOrigamiRovingFocusOptions,
} from "@loozo/origami-ui/collection";
import { MenubarContext } from "./menubar-context";

/**
 * The roving value a trigger registers while focus is inside its own menu, and the bar's only
 * preferred value, so that trigger keeps the tab stop while no trigger has focus.
 */
export const contentFocusValue = "ɵorigami-menubar-content-focus";

/**
 * A horizontal bar of menu buttons with one tab stop, the APG
 * [menubar](https://www.w3.org/WAI/ARIA/apg/patterns/menubar/) pattern: static `role="menubar"`
 * (a consumer's static `role` overrides it), no inputs, Options or State. Each top-level item is
 * an `ogMenubarTrigger`, the Trigger of an `ogMenu` inside the bar.
 *
 * One trigger is the tab stop (`tabindex="0"`): the focused one, else an enabled one while focus
 * is in its menu, submenus included, else the first enabled one, else the first focusable disabled
 * one; none while every trigger is natively disabled. ArrowLeft and ArrowRight (reading-direction
 * aware), Home and End move focus between the triggers in DOM order, wrapping, skipping disabled
 * triggers that aren't focusable. Every user opening of one of its menus, by a click, a key, an
 * arrow or the mouse, first closes the bar's other open menus, so after a successful user opening
 * with no listener writing `open` its menu is the only one open. While a menu is open:
 *
 * - ArrowLeft, ArrowRight, Home and End on a trigger switch to the destination trigger's menu,
 *   opened without focusing an item; a focusable disabled destination takes focus and only closes
 *   the open menus. No other key moves between triggers; the opening keys (ArrowDown, ArrowUp,
 *   Enter, Space) open the focused trigger's own menu, which switches as any user opening does.
 * - In the menu, the forward arrow (ArrowRight, ArrowLeft in right to left) on Content itself or on
 *   an item that isn't a sub-trigger, at any depth, and the back arrow in the top-level menu open
 *   the neighbouring menu on its first item, wrapping; a submenu's back arrow still closes only that
 *   submenu.
 * - The mouse moving over another enabled trigger switches to its menu at once, focusing the
 *   trigger, without an item request; touch and pen switch by tapping.
 * - Enter and Space on a trigger whose menu is open focus its first item, as ArrowDown does.
 * - Tab and Shift+Tab on a trigger or in a menu attempt to close every menu of the bar and move on
 *   from the trigger's place in the page; a close listener that reopens its menu keeps it open,
 *   and a tabbable element authored inside a menu's Content can take that Tab (give it
 *   `tabindex="-1"`).
 *
 * An `openChange` listener of a closing menu decides the outcome: one that moves focus elsewhere
 * cancels the switch, leaving the menus not yet closed open, and one that keeps or reopens its menu
 * refuses it. A click on the trigger of the open menu closes it, unless a Popover inside it vetoes
 * dismissal, as on `ogMenuTrigger`; a switch closes it regardless. `open` writes on a Menu's model
 * or replaced Options are authoritative: the bar closes other menus only for a user's opening or a
 * Tab, and any open menu can still close on its own, as on an outside press. The
 * consumer supplies the bar's accessible name with `aria-label` or `aria-labelledby`, each
 * trigger's text, and styling; an exit animation of the old menu and the entrance of the new one
 * overlap.
 *
 * @example
 * ```html
 * <div ogMenubar aria-label="Editor">
 *   <div ogMenu>
 *     <button ogMenubarTrigger>File</button>
 *     <div ogMenuContent>
 *       <button ogMenuItem (select)="create()">New</button>
 *     </div>
 *   </div>
 *   <div ogMenu>
 *     <button ogMenubarTrigger>Edit</button>
 *     <div ogMenuContent>
 *       <button ogMenuItem (select)="undo()">Undo</button>
 *     </div>
 *   </div>
 * </div>
 * ```
 */
@Directive({
  selector: "[ogMenubar]",
  exportAs: "ogMenubar",
  providers: [
    MenubarContext,
    ɵOrigamiRovingFocusContext,
    ɵOrigamiRovingFocusOptions.provideFactory(() => ({
      orientation: signal("horizontal" as const).asReadonly(),
      preferred: computed<readonly string[]>(() => [contentFocusValue]),
      rovingTabIndex: true,
    })),
  ],
  host: { role: "menubar" },
})
export class OrigamiMenubar {}
