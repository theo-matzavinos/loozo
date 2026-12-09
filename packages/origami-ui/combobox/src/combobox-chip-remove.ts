import { Directive, computed, inject } from "@angular/core";
import { OrigamiButton, OrigamiButtonOptions } from "@loozo/origami-ui/button";
import { ComboboxChipContext, replayed } from "./combobox-chip";

/**
 * The pointer control of an `ogComboboxChip` that removes its chip's value; composes `ogButton`,
 * so it is a native `type="button"`. It has a static `tabindex="-1"`, as the chip is the keyboard
 * path, and its `mousedown` is prevented, so a press doesn't move focus. Name it yourself, such as
 * `aria-label="Remove Greece"`: the library can't compose a name from the chip's text.
 *
 * A live click removes the chip's value. Focus then goes to the input, while it is enabled, only
 * when it was on the input or inside the removed chip before the click; otherwise it stays where
 * it is. It emits no `touch`. While the list is open, a press on it is an outside press of the
 * composed Popover: the list closes without a choice and the typed search reverts to the committed
 * text, and the value is still removed. Events Angular replays after hydration do nothing; a press
 * whose `mousedown` hydrates its block and whose click arrives after that is live and removes.
 *
 * Natively disabled while the root is disabled or its bound field is readonly. It has no inputs,
 * no Options token and no State. It belongs to its nearest ancestor `ogComboboxChip`: put it inside
 * its chip. On a chip's own element it resolves an ancestor chip, or fails through Angular DI
 * without one: unsupported.
 *
 * A listener that destroys the root, replaces its Options or parts, writes its state or moves
 * focus while it's still opening, closing or activating isn't supported.
 */
@Directive({
  selector: "button[ogComboboxChipRemove]",
  exportAs: "ogComboboxChipRemove",
  hostDirectives: [OrigamiButton],
  providers: [
    OrigamiButtonOptions.provideFactory(() => ({
      disabled: inject(ComboboxChipContext, { skipSelf: true }).context.removalDisabled,
      focusableWhenDisabled: computed(() => false),
    })),
  ],
  host: {
    tabindex: "-1",
    "(mousedown)": "pressStart($event)",
    "(click)": "activate($event)",
  },
})
export class OrigamiComboboxChipRemove {
  // The nearest ancestor chip's, never its own element's: Remove goes inside its chip.
  readonly #entry = inject(ComboboxChipContext, { skipSelf: true });

  /** @internal Keeps focus where it is; a replayed event can't be prevented. */
  protected pressStart(event: MouseEvent): void {
    if (!replayed(event)) {
      event.preventDefault();
    }
  }

  /** @internal Removes the chip's value on a live click. */
  protected activate(event: MouseEvent): void {
    if (replayed(event)) {
      return;
    }

    this.#entry.context.removeChip(this.#entry.registration, "button");
  }
}
