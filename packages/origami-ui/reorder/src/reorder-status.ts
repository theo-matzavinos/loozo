import { Directive, computed, inject } from "@angular/core";
import { ReorderContext } from "./reorder-context";

/**
 * The live region of the nearest Reorder list: static `role="status"`, its text the latest message,
 * set on a grab, a candidate slot, a drop and a cancel. Empty on the server and until the first
 * message; the last message wins, and the same text twice in a row leaves the region's text
 * unchanged, so a screen reader may not repeat it. A successful move announces `dropped` only once
 * the moved item renders at its new position, one render after the write. Hide it visually, not
 * with `hidden` or `display: none`. Outside a Reorder list it stays empty.
 * @example
 * ```html
 * <div ogReorderStatus class="sr-only"></div>
 * ```
 */
@Directive({
  selector: "[ogReorderStatus]",
  exportAs: "ogReorderStatus",
  host: {
    role: "status",
    "[textContent]": "text()",
  },
})
export class OrigamiReorderStatus {
  readonly #root = inject(ReorderContext, { optional: true });

  /** @internal */
  protected readonly text = computed(() => this.#root?.status() ?? "");
}
