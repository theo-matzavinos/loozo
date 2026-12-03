import { forwardRef } from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";

/**
 * Which of a Handle's two panels is its primary one, in DOM order, also in right-to-left text:
 * `before` is its previous element sibling, `after` its next.
 */
export type OrigamiSplitterHandlePrimary = "before" | "after";

/** Effective Handle configuration, replaced as a whole rather than merged with unused defaults. */
export abstract class OrigamiSplitterHandleOptions {
  /**
   * The panel whose size the Handle reports as its value, names in `aria-controls`, and collapses
   * or restores with Enter; direct default `before`. Any other value is `before`.
   */
  abstract readonly primary: Signal<OrigamiSplitterHandlePrimary>;
  /**
   * Blocks key and pointer input and removes the Handle's tab stop; default false. External
   * layout writes remain authoritative.
   */
  abstract readonly disabled: Signal<boolean>;

  /**
   * Replaces Handle Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiSplitterHandleOptions> | AbstractType<OrigamiSplitterHandleOptions>,
  ): Provider {
    return { provide: OrigamiSplitterHandleOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all Handle Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply primary and disabled.
   * @returns A local provider; unused directive defaults are not merged into the result.
   */
  static provideFactory(factory: () => OrigamiSplitterHandleOptions): Provider {
    return { provide: OrigamiSplitterHandleOptions, useFactory: factory };
  }
}
