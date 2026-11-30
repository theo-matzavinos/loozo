import { Service, inject } from "@angular/core";
import type { Signal } from "@angular/core";
import { SortContext } from "./sort-context";
import type { OrigamiSortDescriptor } from "./sort-math";

/**
 * Locally provided readonly facade for the nearest Sort root; nested roots have independent
 * owners.
 *
 * Inject it anywhere, but evaluate its signals late: in a template or host binding inside or after
 * the root, a composer's template, a lazy `computed`, `ngOnInit` or later. Before the root's
 * bindings arrive its own inputs still hold their defaults, and a composer's replacement Options
 * may read a required input of its own, which throws NG0950 until Angular has set it.
 */
@Service({ autoProvided: false })
export class OrigamiSortState {
  readonly #context = inject(SortContext);

  /**
   * The effective sort: the root's `sort` when it is a descriptor (a `column` string and an
   * `"ascending"` or `"descending"` direction), else null. The headers mark it.
   */
  readonly sort: Signal<OrigamiSortDescriptor | null> = this.#context.sort;
  /** Whether the root's Sort Buttons are disabled. */
  readonly disabled: Signal<boolean> = this.#context.disabled;
}
