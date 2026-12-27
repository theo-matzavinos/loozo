import { DestroyRef, Directive, ElementRef, computed, inject, input, signal } from "@angular/core";
import type { Signal } from "@angular/core";
import { OrigamiButton, OrigamiButtonOptions } from "@loozo/origami-ui/button";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { ReorderContext } from "./reorder-context";
import { ReorderItemContext } from "./reorder-item";
import { moveTarget } from "./reorder-math";
import { OrigamiReorderMoveOptions } from "./reorder-move-options";
import { replayed } from "./replayed";
import type { OrigamiReorderDirection } from "./reorder-move-options";

/**
 * The slot a Move button would take its item to now, or null: the item isn't registered, can't
 * move, or is already at that edge.
 */
function injectSlot(): Signal<number | null> {
  const root = inject(ReorderContext);
  const item = inject(ReorderItemContext);
  const options = injectDeferred(OrigamiReorderMoveOptions);

  return computed(() => {
    const record = item.record();

    if (record === null || !root.canMove(record)) {
      return null;
    }

    const mounted = root.mounted();

    return moveTarget(mounted.indexOf(record), mounted.length, options().direction());
  });
}

/**
 * Moves its item one slot up or down, or to the first or last slot, among the items that take
 * part: the single-pointer and screen-reader path. It composes `ogButton`, so it's a native
 * `type="button"`. It's disabled but focusable (`aria-disabled="true"`, `data-disabled`, no native
 * `disabled`) while there's nowhere to go: at that edge, while the item or the list is disabled,
 * while the list's `[formField]` is readonly, or while the item's value isn't in the list's value.
 * So a "Move up" that just moved its item to the top keeps focus and reads as disabled. A click,
 * Enter or Space writes the list's value once; focus stays on the button, also after Angular moves
 * the row, and Status announces where the row settled: the drop, or the cancel when it's back at
 * its start. A click Angular replays after hydration is ignored. The consumer supplies its
 * accessible name, such as `aria-label="Move Billing up"`. Requires a nearest Reorder item.
 * @example
 * ```html
 * <button ogReorderMove="up" aria-label="Move Billing up">↑</button>
 * ```
 */
@Directive({
  selector: "button[ogReorderMove]",
  exportAs: "ogReorderMove",
  hostDirectives: [OrigamiButton],
  providers: [
    OrigamiReorderMoveOptions.provideExisting(() => OrigamiReorderMove),
    OrigamiButtonOptions.provideFactory(() => {
      const slot = injectSlot();

      return {
        disabled: computed(() => slot() === null),
        focusableWhenDisabled: signal(true).asReadonly(),
      };
    }),
  ],
  host: { "(click)": "clicked($event)" },
})
export class OrigamiReorderMove implements OrigamiReorderMoveOptions {
  /** Own direction input, required, set through the selector: `ogReorderMove="up"`. */
  readonly direction = input.required<OrigamiReorderDirection>({ alias: "ogReorderMove" });

  readonly #root = inject(ReorderContext);
  readonly #item = inject(ReorderItemContext);
  readonly #slot = injectSlot();
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  #destroyed = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.#destroyed = true;
    });
  }

  /**
   * @internal Not every engine focuses a clicked button, so a click focuses this button first;
   * the control that loses focus may commit a value that disables this item, so the slot is read
   * again before the write.
   */
  protected clicked(event: MouseEvent): void {
    if (replayed(event) || this.#destroyed || this.#slot() === null) {
      return;
    }

    if (this.#element.ownerDocument.activeElement !== this.#element) {
      this.#element.focus();
    }

    const record = this.#item.record();
    const slot = this.#slot();

    if (record === null || slot === null) {
      return;
    }

    this.#root.commit(record, slot, this.#element);
  }
}
