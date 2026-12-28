import type { Provider, Signal, WritableSignal } from "@angular/core";
import { ɵReplaceableOptions } from "@loozo/origami-ui/utils";

/** Effective root configuration, replaced as a whole rather than merged with unused defaults. */
export abstract class OrigamiAutocompleteOptions extends ɵReplaceableOptions {
  /**
   * Writable text of the input, the only text there is; the direct directive model defaults to
   * `""`. Typing writes it, and so does choosing an item with a value. Nothing reverts it. External
   * writes, such as a form `reset("")`, remain authoritative and show in the input.
   */
  abstract readonly value: WritableSignal<string>;
  /**
   * Natively disables the input and blocks choosing; default false. Disabling ends the request to
   * show a list. External writes remain authoritative.
   */
  abstract readonly disabled: Signal<boolean>;
  /**
   * Keeps the first enabled item highlighted while a list participates, so Enter chooses it;
   * default false. A row a key or the pointer highlighted stays highlighted.
   */
  abstract readonly autoHighlight: Signal<boolean>;

  /** Replaces these Options with the object `factory` returns; it may call `inject()`. */
  static provideFactory(factory: () => OrigamiAutocompleteOptions): Provider {
    return { provide: OrigamiAutocompleteOptions, useFactory: factory };
  }
}
