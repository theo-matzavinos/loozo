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
   * Replaces these Options with the object `factory` returns; it may call `inject()`. `column` is
   * first read when the key is needed: by a header State read in the `<th>`'s content, such as a
   * link's `state.next()`, by the header's host bindings while the root has a sort, or by a press.
   * Each runs after Angular has set the composer's inputs, so the signal may read a required input
   * of the composer; it must hold its value by then.
   */
  static provideFactory(factory: () => OrigamiSortHeaderOptions): Provider {
    return { provide: OrigamiSortHeaderOptions, useFactory: factory };
  }
}
