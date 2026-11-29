import { Directive, inject, signal } from "@angular/core";
import { OrigamiButton, OrigamiButtonOptions } from "@loozo/origami-ui/button";
import { SortHeaderContext } from "./sort-header-context";

/**
 * Sorts by its header's column; composes `ogButton`, so it is a native `type="button"`.
 * `data-sort` mirrors its header's direction. A click, Enter or Space reads the root's `disabled`
 * and sort at the event and assigns the header's next sort once; focus stays on the button. While
 * the root is disabled it is disabled but focusable (`aria-disabled="true"`, `data-disabled`, no
 * native `disabled`) and writes nothing; the consumer's own `(click)` listeners still run.
 *
 * It reads only its header, which holds the root it resolved. Its label is the consumer's, usually
 * the column's name; it has no `aria-pressed` and no description. Requires a nearest Sort Header.
 */
@Directive({
  selector: "button[ogSortButton]",
  hostDirectives: [OrigamiButton],
  providers: [
    OrigamiButtonOptions.provideFactory(() => {
      const header = inject(SortHeaderContext);

      return {
        disabled: header.root.disabled,
        focusableWhenDisabled: signal(true).asReadonly(),
      };
    }),
  ],
  host: {
    "[attr.data-sort]": "direction()",
    "(click)": "clicked()",
  },
})
export class OrigamiSortButton {
  readonly #header = inject(SortHeaderContext);

  /** @internal The header's mark. */
  protected readonly direction = this.#header.direction;

  /** @internal Activates the header's column, read at the event. */
  protected clicked(): void {
    this.#header.activate();
  }
}
