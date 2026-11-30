import { Directive, inject } from "@angular/core";
import type { Signal } from "@angular/core";
import { ɵattachSelectionIndicator } from "@loozo/origami-ui/collection";
import { TabsContext } from "./tabs";
import type { OrigamiTabsOrientation } from "./tabs";

/**
 * A decorative mark for the selected Trigger, such as an underline that slides between tabs: put
 * an empty, noninteractive HTML element (a `span` or `div`) inside the List and style it. Static
 * `aria-hidden="true"`, static `hidden`, and the nearest root's effective `data-orientation`.
 *
 * In the browser it measures the selected Trigger against its parent element after every
 * application render and in the frame after the parent, a Trigger or the window resizes, and
 * writes `--og-indicator-left`, `--og-indicator-top`, `--og-indicator-width` and
 * `--og-indicator-height` (CSS px, from the parent's padding edge, including its scroll offset)
 * and `pointer-events: none` on its own style, then removes `hidden` in the same task. It stays
 * `hidden` while no registered Trigger or several are selected, the selected Trigger isn't
 * rendered, or the parent is inline, `display: contents` or not rendered. Make the parent its
 * containing block (`position: relative`) and the element that scrolls the Triggers. Server HTML
 * carries `hidden` and no variables. Requires a nearest Tabs root; don't co-apply it with another
 * part that owns `hidden`.
 *
 * @example
 * ```html
 * <div ogTabsList aria-label="Views" class="tabs-list">
 *   <button ogTabsTrigger value="output">Output</button>
 *   <button ogTabsTrigger value="source">Source</button>
 *   <span ogTabsIndicator class="tabs-underline"></span>
 * </div>
 * ```
 */
@Directive({
  selector: "[ogTabsIndicator]",
  host: {
    "aria-hidden": "true",
    hidden: "",
    "[attr.data-orientation]": "orientation()",
  },
})
export class OrigamiTabsIndicator {
  readonly #context = inject(TabsContext);

  /** @internal The nearest root's effective `data-orientation`. */
  protected readonly orientation: Signal<OrigamiTabsOrientation> = this.#context.orientation;

  /** Resolves the nearest Tabs root synchronously; an orphan fails Angular DI clearly. */
  constructor() {
    ɵattachSelectionIndicator(this.#context.indicatorItems);
  }
}
