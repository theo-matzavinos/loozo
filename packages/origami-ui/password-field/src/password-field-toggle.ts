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
 * Shows or hides its root's password; composes `ogButton`, so it is a native `type="button"`.
 * `aria-pressed` is `"true"` while the password shows and `"false"` otherwise, always `"false"` on
 * the server; `aria-controls` names the registered Input's ID, absent without one; an empty
 * `data-visible` mirrors the root's. Give it a name that stays the same, such as
 * `aria-label="Show password"`: the pressed state says whether it is shown.
 *
 * A live click, Enter or Space reads the root's disabled state and visibility at the event and
 * writes the opposite visibility once; focus stays on the button for Enter and Space. A primary
 * mouse or touch press while the Input has focus keeps focus and the selection in the Input (its
 * `mousedown` is prevented), so typing continues; with the Input unfocused the button takes focus
 * as any button does. Events Angular replays after hydration do nothing: a replayed `mousedown`
 * and click are ignored, so a reveal never lands late, and the user presses again. A press whose
 * `mousedown` hydrates the Toggle's block and whose click arrives after it hydrated is live and
 * acts.
 *
 * Disabled, natively, while the root's `disabled` is true or the Input's bound `[formField]` is
 * disabled (`aria-disabled="true"`, `data-disabled`); readonly doesn't disable it. Without a
 * registered Input there is no field disabled state, so it is enabled unless the root's `disabled`
 * is true, and a press writes the visibility an Input that mounts later renders. It has no inputs, no Options token and no State. Requires a nearest password field
 * root. Keep it out of the Input's `<label>`, and keep the Input and its Toggles in one template,
 * so the server's attributes are kept through hydration.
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
