import { Directive, computed, inject, untracked } from "@angular/core";
import { EventPhase } from "@angular/core/primitives/event-dispatch";
import { OrigamiButton, OrigamiButtonOptions } from "@loozo/origami-ui/button";
import { FileFieldContext } from "./file-field-context";

/**
 * Whether Angular is replaying a click that reached the server-rendered Clear before it hydrated:
 * eager hydration's replay marks it `EventPhase.REPLAY`; incremental hydration's calls the
 * listeners with the browser's event after its dispatch has ended, in phase `NONE`.
 */
function replayed(event: Event): boolean {
  return event.eventPhase === EventPhase.REPLAY || event.eventPhase === Event.NONE;
}

/**
 * A button that empties an `ogFileField` and moves focus to its Input. It must be a `<button>`
 * inside the root and outside any `<label>`; without a root it throws. It composes `ogButton`, so
 * don't add `ogButton` or another button primitive to it.
 *
 * Render it only while a file is chosen, and give it a name, such as `aria-label="Remove the
 * invoice"`. The user can then choose the same file again. If something else empties the field
 * while the Clear has focus and you remove it, move focus with the root's `focus()`.
 *
 * Activating it empties the field without marking it touched. After a pick or a drop the field is
 * already touched, so a required error shows at once. Before hydration a click does nothing.
 *
 * It sets `type="button"` and, while the field is disabled, native `disabled`,
 * `aria-disabled="true"` and `data-disabled`.
 *
 * @example
 * ```html
 * <div ogFileField [formField]="billing.invoice" #picker="ogFileField">
 *   <label ogFileFieldDropZone class="zone">
 *     Choose a file <input ogFileFieldInput class="sr-only" />
 *   </label>
 *   @if (picker.state.value(); as file) {
 *     <p>{{ file.name }}</p>
 *     <button ogFileFieldClear aria-label="Remove the invoice">×</button>
 *   }
 * </div>
 * ```
 */
@Directive({
  selector: "button[ogFileFieldClear]",
  hostDirectives: [OrigamiButton],
  providers: [
    OrigamiButtonOptions.provideFactory(() => {
      const context = inject(FileFieldContext);

      return { disabled: context.disabled, focusableWhenDisabled: computed(() => false) };
    }),
  ],
  host: { "(click)": "clicked($event)" },
})
export class OrigamiFileFieldClear {
  readonly #context = inject(FileFieldContext);

  /**
   * @internal A genuine activation of an enabled field empties it without touching and focuses
   * the Input; a replayed click reports one made before hydration.
   */
  protected clicked(event: Event): void {
    if (replayed(event) || untracked(this.#context.disabled)) {
      return;
    }

    this.#context.select(null, { touch: false });
    this.#context.focus();
  }
}
