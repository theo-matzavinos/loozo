import { Service, computed } from "@angular/core";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { effectiveSort, effectiveStart, nextSort } from "./sort-math";
import type { OrigamiSortDescriptor } from "./sort-math";
import { OrigamiSortOptions } from "./sort-options";

/**
 * @internal The Sort root's private owner: the effective sort, the disabled state, what activating
 * a column writes, and the one write to `sort`. It reads no layout, DOM or registration.
 */
@Service({ autoProvided: false })
export class SortContext {
  readonly #options = injectDeferred(OrigamiSortOptions);

  /** The effective sort: the Options' value when it is a descriptor, else null. */
  readonly sort = computed(() => effectiveSort(this.#options().sort()));
  /** Whether the root's Sort Buttons are disabled. */
  readonly disabled = computed(() => this.#options().disabled());

  /** What activating `column` writes, from the current effective sort, `start` and `clearable`. */
  next(column: string): OrigamiSortDescriptor | null {
    const options = this.#options();

    return nextSort(this.sort(), column, effectiveStart(options.start()), options.clearable());
  }

  /**
   * Activates `column`, read at the call: nothing while the effective `disabled` is true;
   * otherwise one assignment of the next sort to the effective writable `sort`.
   */
  activate(column: string): void {
    if (this.disabled()) {
      return;
    }

    this.#options().sort.set(this.next(column));
  }
}
