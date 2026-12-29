import type { Provider, Signal } from "@angular/core";
import type { FieldTree } from "@angular/forms/signals";
import { ɵReplaceableOptions } from "@loozo/origami-ui/utils";

/** Effective Fieldset root configuration, replaced as a whole rather than merged with unused defaults. */
export abstract class OrigamiFieldsetOptions extends ɵReplaceableOptions {
  /**
   * The group's own Signal Forms tree, such as `checkout.address`, or undefined. The Fieldset
   * reads its `disabled()`, `touched()` and own `errors()` at render and writes nothing; its
   * members' controls bind the tree's children themselves. Undefined: every State signal is false
   * and `errors` is empty.
   */
  abstract readonly field: Signal<FieldTree<unknown> | undefined>;

  /**
   * Replaces all Fieldset Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply `field`.
   * @returns A local provider; the unused directive's own `field` input is ignored.
   */
  static provideFactory(factory: () => OrigamiFieldsetOptions): Provider {
    return { provide: OrigamiFieldsetOptions, useFactory: factory };
  }
}
