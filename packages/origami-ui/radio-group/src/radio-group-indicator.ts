import { Directive, inject } from "@angular/core";
import { ɵattachSelectionIndicator } from "@loozo/origami-ui/collection";
import { RadioGroupContext } from "./radio-group";

/**
 * A decorative mark for the checked item, such as a pill that slides between segments: put an
 * empty, noninteractive HTML element (a `span` or `div`) inside the Radio Group root, or a Toolbar
 * Radio Group, and style it. Static `aria-hidden="true"` and static `hidden`.
 *
 * In the browser it measures the checked item against its parent element after every application
 * render and in the frame after the parent, an item or the window resizes, and writes
 * `--og-indicator-left`, `--og-indicator-top`, `--og-indicator-width` and `--og-indicator-height`
 * (CSS px, from the parent's padding edge, including its scroll offset) and `pointer-events: none`
 * on its own style, then removes `hidden` in the same task. It stays `hidden` while no registered
 * item or several are checked, the checked item isn't rendered, or the parent is inline,
 * `display: contents` or not rendered. Make the parent its containing block
 * (`position: relative`) and the element that scrolls the items. Server HTML carries `hidden` and
 * no variables. Requires a nearest Radio Group root; don't co-apply it with another part that
 * owns `hidden`.
 *
 * @example
 * ```html
 * <div ogRadioGroup [(value)]="speed" aria-label="Shipping speed" class="segments">
 *   <button ogRadioGroupItem value="standard">Standard</button>
 *   <button ogRadioGroupItem value="express">Express</button>
 *   <span ogRadioGroupIndicator class="segments-pill"></span>
 * </div>
 * ```
 */
@Directive({
  selector: "[ogRadioGroupIndicator]",
  host: {
    "aria-hidden": "true",
    hidden: "",
  },
})
export class OrigamiRadioGroupIndicator {
  /** Resolves the nearest Radio Group root synchronously; an orphan fails Angular DI clearly. */
  constructor() {
    ɵattachSelectionIndicator(inject(RadioGroupContext).indicatorItems);
  }
}
