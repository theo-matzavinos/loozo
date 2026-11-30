import { Directive, inject } from "@angular/core";
import type { Signal } from "@angular/core";
import { ɵattachSelectionIndicator } from "@loozo/origami-ui/collection";
import { ToggleGroupContext } from "./toggle-group";
import type { OrigamiToggleGroupOrientation } from "./toggle-group";

/**
 * A decorative mark for the pressed item, such as a pill that slides between segments: put an
 * empty, noninteractive HTML element (a `span` or `div`) inside the Toggle Group root, or a
 * Toolbar Toggle Group, and style it. Static `aria-hidden="true"`, static `hidden`, and the root's
 * effective `data-orientation` (a Toolbar Toggle Group's is the Toolbar's).
 *
 * In the browser it measures the pressed item against its parent element after every application
 * render and in the frame after the parent, an item or the window resizes, and writes
 * `--og-indicator-left`, `--og-indicator-top`, `--og-indicator-width` and `--og-indicator-height`
 * (CSS px, from the parent's padding edge, including its scroll offset) and `pointer-events: none`
 * on its own style, then removes `hidden` in the same task. It is shown only while exactly one
 * registered item is pressed, so a Multiple group shows it for a single pressed item and hides it
 * for none or several. It also stays `hidden` while the pressed item isn't rendered or the parent
 * is inline, `display: contents` or not rendered. Make the parent its containing block
 * (`position: relative`) and the element that scrolls the items. Server HTML carries `hidden` and
 * no variables. Requires a nearest Toggle Group root; don't co-apply it with another part that
 * owns `hidden`.
 *
 * @example
 * ```html
 * <div ogToggleGroupSingle [(value)]="alignment" aria-label="Text alignment" class="segments">
 *   <button ogToggleGroupItem value="start">Start</button>
 *   <button ogToggleGroupItem value="center">Center</button>
 *   <span ogToggleGroupIndicator class="segments-pill"></span>
 * </div>
 * ```
 */
@Directive({
  selector: "[ogToggleGroupIndicator]",
  host: {
    "aria-hidden": "true",
    hidden: "",
    "[attr.data-orientation]": "orientation()",
  },
})
export class OrigamiToggleGroupIndicator {
  readonly #context = inject(ToggleGroupContext);

  /** @internal The root's effective `data-orientation`. */
  protected readonly orientation: Signal<OrigamiToggleGroupOrientation> = this.#context.orientation;

  /** Resolves the nearest Toggle Group root synchronously; an orphan fails Angular DI clearly. */
  constructor() {
    ɵattachSelectionIndicator(this.#context.indicatorItems);
  }
}
