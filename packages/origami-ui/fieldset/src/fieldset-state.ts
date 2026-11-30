import { Service, inject } from "@angular/core";
import type { Signal } from "@angular/core";
import type { ValidationError } from "@angular/forms/signals";
import { FieldsetContext } from "./fieldset-context";

/**
 * Locally provided readonly facade over the nearest Fieldset: the Signal Forms state of the tree
 * its effective Options name. Every signal is false, and `errors` empty, while the Options name no
 * tree. Nested Fieldsets have independent owners.
 */
@Service({ autoProvided: false })
export class OrigamiFieldsetState {
  readonly #context = inject(FieldsetContext);

  /**
   * The group's `disabled()`: its own `disabled()` rule or an ancestor's. Controls bound to the
   * group's children are disabled by Signal Forms too; other controls inside the fieldset aren't.
   */
  readonly disabled: Signal<boolean> = this.#context.disabled;
  /**
   * The group's effective `touched()`: true while it or any member under it is touched (blur,
   * `submit()`, `markAsTouched()`); false while the group is disabled, readonly or hidden, and
   * true again when that ends while its own or its members' touched flags are still set
   * (`reset()` clears them).
   */
  readonly touched: Signal<boolean> = this.#context.touched;
  /**
   * The group's own errors (`FieldState.errors()`, not its descendants'), from
   * `validate(p.group, …)` or an untargeted `validateTree`, as the base `ValidationError` type;
   * empty without a tree.
   */
  readonly errors: Signal<readonly ValidationError[]> = this.#context.errors;
  /**
   * `errors().length > 0 && touched()`: when to show the group's Errors. The Fieldset's
   * `data-invalid` follows it.
   */
  readonly errorsShown: Signal<boolean> = this.#context.errorsShown;
}
