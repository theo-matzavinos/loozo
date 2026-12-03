import { forwardRef } from "@angular/core";
import type { AbstractType, Provider, Signal, Type, WritableSignal } from "@angular/core";

/** Effective root configuration, replaced as a whole rather than merged with unused defaults. */
export abstract class OrigamiAutocompleteOptions {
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

  /**
   * Replaces Autocomplete Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiAutocompleteOptions> | AbstractType<OrigamiAutocompleteOptions>,
  ): Provider {
    return { provide: OrigamiAutocompleteOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all Autocomplete Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply value, disabled and
   *   autoHighlight.
   * @returns A local provider. Ordinary writable signals do not emit an unused directive model's
   *   output.
   */
  static provideFactory(factory: () => OrigamiAutocompleteOptions): Provider {
    return { provide: OrigamiAutocompleteOptions, useFactory: factory };
  }
}
