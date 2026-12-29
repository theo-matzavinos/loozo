import type { Provider, Signal } from "@angular/core";
import { ɵReplaceableOptions } from "@loozo/origami-ui/utils";

/** Effective Sort Header configuration, replaced as a whole rather than merged with unused defaults. */
export abstract class OrigamiSortHeaderOptions extends ɵReplaceableOptions {
  /**
   * This column's key, required on the directive. The header is marked while it equals the
   * effective sort's `column`; keep keys unique within a table.
   */
  abstract readonly column: Signal<string>;

  /**
   * Replaces all Sort Header Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply `column`. Its signal is first
   *   read by the first evaluation that needs the key: a header State read in the `<th>`'s content
   *   (such as a link's `state.next()`), or the header's host bindings while the root has a sort,
   *   whichever comes first, or else a press. Each runs after Angular has set the composer's own
   *   inputs in that update pass, so the signal may read a required input of the composer; it
   *   must hold its value by then.
   * @returns A local provider; unused directive defaults are not merged into the result.
   */
  static provideFactory(factory: () => OrigamiSortHeaderOptions): Provider {
    return { provide: OrigamiSortHeaderOptions, useFactory: factory };
  }
}
