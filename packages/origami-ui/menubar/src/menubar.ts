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
 * A horizontal bar of menu buttons that works like a desktop application's menu bar, the APG
 * [menubar](https://www.w3.org/WAI/ARIA/apg/patterns/menubar/) pattern. Each item is an `ogMenu`
 * whose Trigger is an `ogMenubarTrigger`; nothing else goes directly in the bar. It has no inputs,
 * Options or State.
 *
 * It sets `role="menubar"`, which your own static `role` overrides. You supply its name, with
 * `aria-label` or `aria-labelledby`, each trigger's text, and styling.
 *
 * The bar has one tab stop, or none when every trigger is natively disabled. ArrowLeft and
 * ArrowRight, following the reading direction, and Home and End move between the triggers and wrap,
 * skipping disabled ones that aren't focusable. Tab closes every menu of the bar and moves on; give
 * a tabbable element you put in a menu `tabindex="-1"`, or it can take that Tab.
 *
 * Once a menu is open, those keys on a trigger, the mouse moving over another enabled trigger, and
 * the sideways arrows in a menu can switch menus; an arrow that opens or closes a submenu still
 * does that instead. A disabled trigger that is focusable only closes the open menu. Touch and pen
 * switch by tapping. When a user opens a menu, the bar first closes its other open ones, and their
 * animations overlap. The bar doesn't close other menus when your code sets a Menu's `open`.
 *
 * A listener that destroys a menu, replaces its Options or parts, writes its state or moves focus
 * while it is still opening, closing or activating isn't supported.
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
