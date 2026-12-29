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

  /** Replaces these Options with the object `factory` returns; it may call `inject()`. */
  static provideFactory(factory: () => OrigamiFieldsetOptions): Provider {
    return { provide: OrigamiFieldsetOptions, useFactory: factory };
  }
}
