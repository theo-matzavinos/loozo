import { Directive, booleanAttribute, inject, input } from "@angular/core";
import {
  OrigamiMenuState,
  OrigamiMenuTrigger,
  OrigamiMenuTriggerOptions,
} from "@loozo/origami-ui/menu";
import { injectUniqueId } from "@loozo/origami-ui/utils";
import { ɵOrigamiMenubarControl } from "./menubar-control";

/**
 * A Menu Trigger that is one top-level item of the nearest Menubar: static `role="menuitem"`,
 * with the inputs, Options and behavior of `OrigamiMenuTrigger` (`aria-haspopup="menu"`, `id`,
 * `aria-expanded`, `aria-controls`, `type="button"` and the disabled attributes) and the bar's
 * roving `tabindex`. It shares the bar's one tab stop and arrow sequence in DOM order, and, while
 * enabled, keeps the tab stop while focus is in its own menu, its submenus included.
 *
 * The bar's keys win on its axis: ArrowLeft, ArrowRight, Home and End move between the triggers
 * and, while a menu of the bar is open, switch to the destination trigger's menu without an item
 * request; ArrowDown and ArrowUp open the menu on its first or last item. Enter and Space open it
 * on its first item, and on an open menu, as after a hover switch, focus its first item again
 * instead of closing it. A click toggles the menu: an opening focuses the trigger and then its first
 * item once shown, and a click on the trigger of the open menu closes it unless a Popover inside it
 * vetoes dismissal. Tab and Shift+Tab attempt to close every menu of the bar and move on natively.
 * The mouse moving over the trigger while another menu of the bar is open switches to its menu.
 *
 * Its disabled state is the Trigger's own: the Menu's or its own `disabled`. A disabled trigger
 * is natively disabled and skipped by the arrows; APG keeps disabled menubar items focusable, so
 * set `focusableWhenDisabled` for that. Replaced `OrigamiMenuTriggerOptions` on a directive that
 * composes it supply `id`, `disabled` and `focusableWhenDisabled`, read when a key or the pointer
 * reaches the bar. Requires a nearest Menubar and a nearest Menu, which is positioned against it;
 * one Menu has one trigger. Don't also apply `ogMenuTrigger` or another button primitive.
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
 * </div>
 * ```
 */
@Directive({
  selector: "button[ogMenubarTrigger]",
  exportAs: "ogMenubarTrigger",
  // The menubar control comes first, so its keydown takes the bar's keys and prevents their default
  // before the Menu Trigger's keydown, which ignores keys already prevented.
  hostDirectives: [ɵOrigamiMenubarControl, OrigamiMenuTrigger],
  providers: [OrigamiMenuTriggerOptions.provideExisting(() => OrigamiMenubarTrigger)],
  host: { role: "menuitem" },
})
export class OrigamiMenubarTrigger implements OrigamiMenuTriggerOptions {
  /** Own ID input, default a generated opaque hosted identity, stable across hydration. Replaced Options supply the effective ID. */
  readonly id = input(injectUniqueId("menubar-trigger"));
  /** Own disabled input, default false with boolean-attribute coercion; replaced Options supply effective policy instead. */
  readonly disabled = input(false, { transform: booleanAttribute });
  /** Own input keeping the disabled trigger focusable, default false with boolean-attribute coercion; replaced Options supply effective policy instead. */
  readonly focusableWhenDisabled = input(false, { transform: booleanAttribute });
  /** The Menu root's readonly State. */
  readonly state = inject(OrigamiMenuState);
}
