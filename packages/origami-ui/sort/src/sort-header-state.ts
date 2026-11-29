import { Service, inject } from "@angular/core";
import type { Signal } from "@angular/core";
import { SortHeaderContext } from "./sort-header-context";
import type { OrigamiSortDescriptor, OrigamiSortDirection } from "./sort-math";

/**
 * Locally provided readonly facade for the nearest Sort Header.
 *
 * Evaluate its signals in a binding inside the `<th>` (such as a link's `[queryParams]`), a lazy
 * `computed`, `ngOnInit` or later. They read the header's required `column` when the computation
 * reaches it, and an unset `column` throws NG0950: `next()` always reads it, and `direction()`
 * reads it once the root has an effective sort (with no sort it returns null without reading it).
 */
@Service({ autoProvided: false })
export class OrigamiSortHeaderState {
  readonly #context = inject(SortHeaderContext);

  /** This column's direction while it is the effective sort's column; else null. */
  readonly direction: Signal<OrigamiSortDirection | null> = this.#context.direction;
  /**
   * What activating this column writes: the sort a Sort Button would assign, or a link's
   * destination. It follows the root's `start` and `clearable` and is never equal to the current
   * sort; null for the clear step.
   */
  readonly next: Signal<OrigamiSortDescriptor | null> = this.#context.next;
}
