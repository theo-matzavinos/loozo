import { Service, computed, inject } from "@angular/core";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { SortContext } from "./sort-context";
import type { OrigamiSortDescriptor, OrigamiSortDirection } from "./sort-math";
import { OrigamiSortHeaderOptions } from "./sort-header-options";

/**
 * @internal A Sort Header's private owner: its column, from its deferred Options, and the root's
 * Context it was created under. A Sort Button reads only this, so its mark, disabled state, guard
 * and write all come from one root.
 */
@Service({ autoProvided: false })
export class SortHeaderContext {
  readonly #options = injectDeferred(OrigamiSortHeaderOptions);

  /** The root's Context this header resolved. */
  readonly root = inject(SortContext);
  /** This column's direction while it is the effective sort's column; else null. */
  readonly direction = computed<OrigamiSortDirection | null>(() => {
    const sort = this.root.sort();

    if (sort === null || sort.column !== this.#options().column()) {
      return null;
    }

    return sort.direction;
  });
  /** What activating this column writes. */
  readonly next = computed<OrigamiSortDescriptor | null>(() =>
    this.root.next(this.#options().column()),
  );

  /** Activates this column on its root, reading the root and the column at the call. */
  activate(): void {
    this.root.activate(this.#options().column());
  }
}
