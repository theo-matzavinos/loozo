import { forwardRef } from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";

/** Effective Sort Header configuration, replaced as a whole rather than merged with unused defaults. */
export abstract class OrigamiSortHeaderOptions {
  /**
   * This column's key, required on the directive. The header is marked while it equals the
   * effective sort's `column`; keep keys unique within a table.
   */
  abstract readonly column: Signal<string>;

  /**
   * Replaces Sort Header Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiSortHeaderOptions> | AbstractType<OrigamiSortHeaderOptions>,
  ): Provider {
    return { provide: OrigamiSortHeaderOptions, useExisting: forwardRef(type) };
  }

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
