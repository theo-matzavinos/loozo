import { Service, inject } from "@angular/core";
import type { Signal } from "@angular/core";
import { PasswordFieldContext } from "./password-field-context";

/**
 * Locally provided readonly facade for the nearest password field root; nested roots have
 * independent owners.
 *
 * Inject it anywhere, but evaluate its signals late: in a template or host binding inside or after
 * the root, a composer's template, a lazy `computed`, `ngOnInit` or later. Before the root's
 * bindings arrive its own inputs still hold their defaults.
 */
@Service({ autoProvided: false })
export class OrigamiPasswordFieldState {
  readonly #context = inject(PasswordFieldContext);

  /**
   * Whether the Input shows its text: false on the server, whatever the Options say, so a branch
   * on it renders the hidden case there; the effective `visible` in the browser.
   */
  readonly visible: Signal<boolean> = this.#context.visible;
  /** Whether the Toggles are disabled: the root's `disabled`, or the Input's bound field's. */
  readonly disabled: Signal<boolean> = this.#context.disabled;
}
