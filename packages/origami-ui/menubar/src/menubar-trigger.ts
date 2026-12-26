import { Directive, booleanAttribute, inject, input } from "@angular/core";
import {
  OrigamiMenuState,
  OrigamiMenuTrigger,
  OrigamiMenuTriggerOptions,
} from "@loozo/origami-ui/menu";
import { injectUniqueId } from "@loozo/origami-ui/utils";
import { ɵOrigamiMenubarControl } from "./menubar-control";

/**
 * The button of one menu in a Menubar. It must be a `<button>` in an `ogMenu` inside the
 * `ogMenubar`, and takes the place of `ogMenuTrigger`: it has the same inputs, Options and `state`,
 * and a second one in the same Menu throws.
 *
 * It sets `role="menuitem"`, the bar's one `tabindex="0"` or `-1`, and what `ogMenuTrigger` sets:
 * `type="button"`, `id`, `aria-haspopup="menu"`, `aria-expanded`, `aria-controls` and the disabled
 * attributes.
 *
 * ArrowLeft, ArrowRight, Home and End move between the bar's triggers and, while a menu is open,
 * switch to the destination's menu. ArrowDown, Enter and Space open the menu on its first item and
 * ArrowUp on its last, or focus that item when the menu is already open: unlike on `ogMenuTrigger`,
 * Enter and Space never close it. A click opens the menu, or closes it unless a non-dismissible
 * Popover inside it is requested open. While another menu of the bar is open, moving the mouse over
 * an enabled trigger switches to its menu.
 *
 * It is disabled while its own or its Menu's `disabled` is true, and the arrows then skip it. With
 * `focusableWhenDisabled`, as in the APG menubar pattern, they reach it, which closes an open menu
 * and opens nothing. Don't put `ogMenuTrigger` or another button primitive on the same button.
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
