import { DestroyRef, Directive, ElementRef, InjectionToken, inject } from "@angular/core";
import { ComboboxContext } from "./combobox-context";

/**
 * @internal The Context of the root a Chips registered with, which its chips register with: a
 * chip belongs to its nearest Chips, not to a nearer root.
 */
export const ComboboxChipsOwner = new InjectionToken<ComboboxContext>("ComboboxChipsOwner");

/**
 * The container of an `ogComboboxMultiple`'s chips: a static `role="toolbar"`, the same in server
 * and client HTML, which you name with `aria-label`. Put the `ogComboboxChip`s in it, rendered from
 * the root's `state.value()` keyed by value, and the input after them, inside it too; the keys
 * also work with the input outside it.
 *
 * The input and every element inside Chips are one control for focus: focus moving between them
 * isn't the root's `touch`, while focus leaving them for another element or for nothing is. Its
 * computed `direction`, read at each key, decides which arrow points toward the chips: ArrowLeft,
 * or ArrowRight in right-to-left Chips. It has no inputs and no State.
 *
 * Requires a nearest `ogComboboxMultiple`: under an `ogCombobox` it fails, as a second mounted
 * Chips under one root does. It registers once Angular has set its inputs, so the chips of a
 * block that hasn't hydrated can't be reached by the keys until it hydrates.
 */
@Directive({
  selector: "[ogComboboxChips]",
  exportAs: "ogComboboxChips",
  providers: [{ provide: ComboboxChipsOwner, useFactory: () => inject(ComboboxContext) }],
  host: {
    role: "toolbar",
    "(focusout)": "left($event)",
  },
})
export class OrigamiComboboxChips {
  readonly #context = inject(ComboboxContext);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);

  /** @internal Registers with the root once Angular has set the inputs. */
  ngOnInit(): void {
    this.#context.registerChips(this.#element, this.#destroyRef);
  }

  /** @internal Focus left an element inside Chips: `touch` unless it stays in the control. */
  protected left(event: FocusEvent): void {
    this.#context.chipsLeft(this.#element, event);
  }
}
