import { DOCUMENT, Directive, computed, inject, signal } from "@angular/core";
import { EventPhase } from "@angular/core/primitives/event-dispatch";
import { OrigamiButton, OrigamiButtonOptions } from "@loozo/origami-ui/button";
import { PasswordFieldContext } from "./password-field-context";

/**
 * Whether Angular is replaying an event that reached the server-rendered Toggle before it
 * hydrated: eager hydration's replay marks it `EventPhase.REPLAY`; incremental hydration's calls
 * the listeners with the browser's event after its dispatch has ended, when its phase is `NONE`.
 */
function replayed(event: Event): boolean {
  return event.eventPhase === EventPhase.REPLAY || event.eventPhase === Event.NONE;
}

/**
 * A button that shows or hides the password of its `ogPasswordField`. It must be a `<button>`
 * inside one; without one it throws. It composes `ogButton`.
 *
 * Give it a name that stays the same, such as `aria-label="Show password"`, since `aria-pressed`
 * says whether the password is shown. Keep it outside the Input's `<label>`.
 *
 * A click, Enter or Space changes it. A mouse or touch press while the user is typing keeps focus
 * and the caret in the Input. A click before hydration does nothing.
 *
 * It sets `type="button"`, `aria-pressed`, `aria-controls` while the Input is mounted and
 * `data-visible` while the password is shown. While the root or the Input's bound field is disabled
 * it has native `disabled`, `aria-disabled="true"` and `data-disabled`. A readonly field doesn't
 * disable it, so a readonly password can still be shown and copied.
 *
 * It has no inputs and no `state`: read the root's.
 */
@Directive({
  selector: "button[ogPasswordFieldToggle]",
  hostDirectives: [OrigamiButton],
  providers: [
    OrigamiButtonOptions.provideFactory(() => {
      const context = inject(PasswordFieldContext);

      return {
        disabled: context.disabled,
        focusableWhenDisabled: signal(false).asReadonly(),
      };
    }),
  ],
  host: {
    "[attr.aria-pressed]": "pressed()",
    "[attr.aria-controls]": "inputId()",
    "[attr.data-visible]": "visibleAttribute()",
    "(mousedown)": "pressStart($event)",
    "(click)": "activate($event)",
  },
})
export class OrigamiPasswordFieldToggle {
  readonly #context = inject(PasswordFieldContext);
  readonly #document = inject(DOCUMENT);

  /** @internal `"true"` while the password shows, else `"false"`. */
  protected readonly pressed = computed(() => String(this.#context.visible()));
  /** @internal The registered Input's ID. */
  protected readonly inputId = computed(() => this.#context.input()?.id ?? null);
  /** @internal Visible marker, absent on the server. */
  protected readonly visibleAttribute = computed(() => {
    if (this.#context.visible()) {
      return "";
    }

    return null;
  });

  /**
   * @internal Keeps focus and the selection in the focused Input for a live primary press while
   * enabled; otherwise the browser moves focus as usual. A replayed event can't be prevented.
   */
  protected pressStart(event: MouseEvent): void {
    if (replayed(event)) {
      return;
    }

    const isPrimary = event.button === 0;
    const input = this.#context.input();
    const typing = input !== null && this.#document.activeElement === input.element;

    if (isPrimary && typing && !this.#context.disabled()) {
      event.preventDefault();
    }
  }

  /** @internal Flips the visibility on a live activation, read at the event. */
  protected activate(event: MouseEvent): void {
    if (replayed(event)) {
      return;
    }

    this.#context.toggle();
  }
}
