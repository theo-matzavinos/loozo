import {
  DestroyRef,
  Directive,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  numberAttribute,
} from "@angular/core";
import { ScrollAreaContext } from "./scroll-area-context";
import { OrigamiScrollAreaOptions } from "./scroll-area-options";
import { OrigamiScrollAreaState } from "./scroll-area-state";

/**
 * A native scroller with scrollbars you draw yourself. It needs an `ogScrollAreaViewport`, the
 * scroller, and an `ogScrollAreaScrollbar` with an `ogScrollAreaThumb` inside it for each axis that
 * scrolls. Scrolling stays the browser's. Origami hides the native scrollbars, sizes and places the
 * thumbs and decides when the bars show. You write the styles, which lay the bars over the
 * Viewport's edge, and give the Viewport its size and name.
 *
 * The bars of the axes that overflow show while the pointer is over the root, during a drag and on
 * each scroll, and for `hideDelay` milliseconds after the last of those. A size change reaches the
 * thumbs in the next animation frame. An ancestor may be translated or scaled, but not rotated,
 * skewed or flipped.
 *
 * It sets `data-overflow-x` and `data-overflow-y` while the content overflows on that axis: use
 * them to stop one bar short of the other. It has no role.
 *
 * Before hydration the area scrolls natively and shows no bars; they can show once the browser has
 * measured it, without moving the content. Keep all its parts in one hydration block: an axis whose
 * Scrollbar isn't hydrated yet is `overflow: hidden`.
 *
 * @example
 * ```html
 * <div ogScrollArea class="scroll-area">
 *   <div ogScrollAreaViewport class="viewport" role="region" aria-label="Addresses">
 *     <div ogScrollAreaContent><table>…</table></div>
 *   </div>
 *   <div ogScrollAreaScrollbar orientation="vertical" class="scrollbar">
 *     <div ogScrollAreaThumb class="thumb"></div>
 *   </div>
 *   <div ogScrollAreaScrollbar orientation="horizontal" class="scrollbar">
 *     <div ogScrollAreaThumb class="thumb"></div>
 *   </div>
 * </div>
 * ```
 */
@Directive({
  selector: "[ogScrollArea]",
  exportAs: "ogScrollArea",
  providers: [
    OrigamiScrollAreaOptions.provideExisting(() => OrigamiScrollArea),
    ScrollAreaContext,
    OrigamiScrollAreaState,
  ],
  host: {
    "[attr.data-overflow-x]": "overflowXAttribute()",
    "[attr.data-overflow-y]": "overflowYAttribute()",
  },
})
export class OrigamiScrollArea implements OrigamiScrollAreaOptions {
  /**
   * Own hide delay in ms, default 600, with number-attribute coercion (`hideDelay="300"`): how long
   * the Scrollbars stay visible after the pointer leaves, a drag ends or scrolling stops. It should
   * be finite and nonnegative. Replaced Options supply the effective delay instead.
   */
  readonly hideDelay = input(600, { transform: numberAttribute });
  /** This root's readonly overflow and visibility, shared with its descendants. */
  readonly state = inject(OrigamiScrollAreaState);

  readonly #context = inject(ScrollAreaContext);

  /** @internal Present while the Viewport overflows horizontally. */
  protected readonly overflowXAttribute = computed(() => {
    if (this.#context.overflowX()) {
      return "";
    }

    return null;
  });
  /** @internal Present while the Viewport overflows vertically. */
  protected readonly overflowYAttribute = computed(() => {
    if (this.#context.overflowY()) {
      return "";
    }

    return null;
  });

  constructor() {
    const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroyRef = inject(DestroyRef);

    afterNextRender(() => {
      const entered = (): void => {
        this.#context.entered();
      };
      const left = (): void => {
        this.#context.left();
      };

      element.addEventListener("pointerenter", entered);
      element.addEventListener("pointerleave", left);
      destroyRef.onDestroy(() => {
        element.removeEventListener("pointerenter", entered);
        element.removeEventListener("pointerleave", left);
      });
      this.#context.rootRendered(element);
    });
  }
}
