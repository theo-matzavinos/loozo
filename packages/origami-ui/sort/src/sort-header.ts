import { Directive, inject, input } from "@angular/core";
import { SortHeaderContext } from "./sort-header-context";
import { OrigamiSortHeaderOptions } from "./sort-header-options";
import { OrigamiSortHeaderState } from "./sort-header-state";

/**
 * A sortable column header. `aria-sort` and `data-sort` are `ascending` or `descending` while its
 * `column` is the effective sort's column, and absent otherwise; nothing else is bound, so
 * `scope`, the name and the content are the consumer's. Put a `button[ogSortButton]` inside it to
 * sort in place, or a consumer link built from `state.next()` when the route owns the sort.
 *
 * Marking is key matching: a header whose `column` changes is marked only if its new key is the
 * sort's column. Two headers with the same key are both marked. Requires a nearest Sort root.
 */
@Directive({
  selector: "th[ogSortHeader]",
  exportAs: "ogSortHeader",
  providers: [
    OrigamiSortHeaderOptions.provideExisting(() => OrigamiSortHeader),
    SortHeaderContext,
    OrigamiSortHeaderState,
  ],
  host: {
    "[attr.aria-sort]": "direction()",
    "[attr.data-sort]": "direction()",
  },
})
export class OrigamiSortHeader implements OrigamiSortHeaderOptions {
  /**
   * Own column key, required. Replaced Options supply the effective key instead; a composer still
   * exposes and binds this input, because Angular rejects an unexposed required host-directive
   * input (alias it, such as `inputs: ["column: sortColumn"]`, when the name clashes).
   */
  readonly column = input.required<string>();
  /**
   * This header's readonly observation. Evaluate its signals in a binding inside the `<th>`, a
   * lazy `computed`, `ngOnInit` or later: a read that reaches the key before Angular has set
   * `column` throws NG0950 (`next()` always reads it, `direction()` once the root has a sort).
   */
  readonly state = inject(OrigamiSortHeaderState);

  /** @internal The mark. */
  protected readonly direction = inject(SortHeaderContext).direction;
}
