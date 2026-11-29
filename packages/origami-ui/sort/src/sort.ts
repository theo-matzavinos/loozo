import { Directive, booleanAttribute, inject, input, model } from "@angular/core";
import { SortContext } from "./sort-context";
import type { OrigamiSortDescriptor, OrigamiSortDirection } from "./sort-math";
import { OrigamiSortOptions } from "./sort-options";
import { OrigamiSortState } from "./sort-state";

/**
 * Sort root: owns a table's active sort, one column and its direction or none, and the cycle a
 * header's control follows. Each sortable `th[ogSortHeader]` names its column and gets
 * `aria-sort` while it is the active one; a `button[ogSortButton]` inside it writes the next sort
 * when pressed. A route-owned sort uses the consumer's links instead, built from the header
 * State's `next`. Nothing is validated, thrown or logged.
 *
 * It binds nothing on its host. The consumer owns the `<table>`, its caption, every header's
 * name, icons, any status text and `aria-busy`; Origami renders no text and no live region, and
 * most screen readers don't announce an `aria-sort` change while focus stays on the button, so
 * render your own polite status for the applied sort (README, "Announcing the sort").
 *
 * @example
 * ```html
 * <table ogSort [(sort)]="sort">
 *   <caption>Applications</caption>
 *   <thead>
 *     <tr>
 *       <th ogSortHeader column="name" scope="col"><button ogSortButton>Name</button></th>
 *       <th ogSortHeader column="submitted" scope="col"><button ogSortButton>Submitted</button></th>
 *     </tr>
 *   </thead>
 * </table>
 * ```
 */
@Directive({
  selector: "[ogSort]",
  exportAs: "ogSort",
  providers: [OrigamiSortOptions.provideExisting(() => OrigamiSort), SortContext, OrigamiSortState],
})
export class OrigamiSort implements OrigamiSortOptions {
  /**
   * Own active sort model, default null (no sort). A Sort Button's activation assigns its header's
   * next sort once, and `sortChange` emits it once, synchronously after the value is set. A new
   * value through the incoming `[sort]` or `[(sort)]` binding emits nothing; calling `.set()` on
   * this model yourself emits, as with any Angular model. Bind it two-way to a writable signal
   * (`[(sort)]`) when the table owns its sort; when the route owns it, bind `[sort]` from the route
   * and render links. Replaced Options supply the effective writable sort instead, and a button's
   * write to a replacement's plain signal emits nothing from this unused model.
   */
  readonly sort = model<OrigamiSortDescriptor | null>(null);
  /**
   * Own first direction, default `"ascending"`: the direction an inactive column starts at.
   * Replaced Options supply the effective one instead.
   */
  readonly start = input<OrigamiSortDirection>("ascending");
  /**
   * Own clear step, default false: with it, pressing the active column in the direction opposite
   * to `start` writes null instead of going back to `start`. Replaced Options supply it instead.
   */
  readonly clearable = input(false, { transform: booleanAttribute });
  /**
   * Own disabled state, default false: disables every Sort Button of this root, which stays
   * focusable and writes nothing when pressed; headers keep their marks and links aren't
   * affected. Replaced Options supply it instead.
   */
  readonly disabled = input(false, { transform: booleanAttribute });
  /**
   * This root's readonly observation, shared with its descendants. Evaluate its signals in a
   * template or host binding inside or after the root, a composer's template, a lazy `computed`,
   * `ngOnInit` or later, never in a constructor or field initializer.
   */
  readonly state = inject(OrigamiSortState);
}
