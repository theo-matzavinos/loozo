import { DOCUMENT, PLATFORM_ID, Service, computed, inject, signal, untracked } from "@angular/core";
import type { DestroyRef } from "@angular/core";
import { isPlatformBrowser } from "@angular/common";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { OrigamiPasswordFieldOptions } from "./password-field-options";

/** The mounted Input, registered from its `ngOnInit`. */
export interface PasswordFieldInputRegistration {
  readonly element: HTMLInputElement;
  /** Its effective DOM ID, which every Toggle's `aria-controls` names. */
  readonly id: string;
  /** Whether the `[formField]` bound on the Input is disabled; false without one. */
  readonly disabled: () => boolean;
}

/**
 * @internal A password field root's private owner: the effective visibility and disabled state,
 * the one Input registration, the remask listeners and counter, and the Toggle's write. On the
 * server visibility is false everywhere and no listener is installed.
 */
@Service({ autoProvided: false })
export class PasswordFieldContext {
  readonly #options = injectDeferred(OrigamiPasswordFieldOptions);
  readonly #document = inject(DOCUMENT);
  readonly #browser = isPlatformBrowser(inject(PLATFORM_ID));
  readonly #input = signal<PasswordFieldInputRegistration | null>(null);
  /**
   * The number of remasks. The Input's `type` effect reads it, so a remask whose visibility write
   * is undone in the same task (true → false → true, unchanged for a `computed`) still re-runs the
   * effect, which then writes the restored value after the remask's synchronous `password`.
   */
  readonly #remasks = signal(0);

  /** The effective visibility: false on the server, the Options' `visible` in the browser. */
  readonly visible = computed(() => this.#browser && this.#options().visible());
  /** Disables every Toggle: the root's `disabled`, or the registered Input's bound field's. */
  readonly disabled = computed(() => {
    if (this.#options().disabled()) {
      return true;
    }

    return this.#input()?.disabled() ?? false;
  });
  /** The mounted Input, or null. */
  readonly input = this.#input.asReadonly();
  /** The remask count, read by the Input's `type` effect. */
  readonly remasks = this.#remasks.asReadonly();

  /**
   * Registers the Input from its `ngOnInit`, unless its view is already destroyed; a second fails.
   * In the browser, an accepted registration listens, until the same registration is removed, for
   * a `submit` or `reset` whose target is the Input's current form (document, capture phase) and
   * for `pagehide` (window), each of which remasks.
   */
  registerInput(input: PasswordFieldInputRegistration, destroyRef: DestroyRef): void {
    if (destroyRef.destroyed) {
      return;
    }

    if (untracked(this.#input) !== null) {
      throw new Error("A password field supports only one mounted Input.");
    }

    this.#input.set(input);

    const window = this.#document.defaultView;
    const listening = this.#browser && window !== null;
    const formEvent = (event: Event): void => {
      const isOwnForm = input.element.form !== null && event.target === input.element.form;

      if (isOwnForm) {
        this.#remask(input);
      }
    };
    const pageHidden = (): void => {
      this.#remask(input);
    };

    if (listening) {
      this.#document.addEventListener("submit", formEvent, true);
      this.#document.addEventListener("reset", formEvent, true);
      window.addEventListener("pagehide", pageHidden);
    }

    destroyRef.onDestroy(() => {
      if (untracked(this.#input) !== input) {
        return;
      }

      // The node may stay connected after its view is destroyed, during a leave animation: it is
      // masked now, since no effect or remask reaches it any more.
      input.element.type = "password";

      if (listening) {
        this.#document.removeEventListener("submit", formEvent, true);
        this.#document.removeEventListener("reset", formEvent, true);
        window.removeEventListener("pagehide", pageHidden);
      }

      this.#input.set(null);
    });
  }

  /**
   * A live Toggle press, read at the event: nothing while the effective `disabled` is true;
   * otherwise one write of the opposite of the effective visibility.
   */
  toggle(): void {
    if (this.disabled()) {
      return;
    }

    this.#options().visible.set(!this.visible());
  }

  /**
   * Hides the password at once: the Input's `type` becomes `password` before any later listener
   * of the event runs, the counter moves, then `visible` is written false, which the `type`
   * effect follows after the next render.
   */
  #remask(input: PasswordFieldInputRegistration): void {
    input.element.type = "password";
    this.#remasks.update((count) => count + 1);
    this.#options().visible.set(false);
  }
}
