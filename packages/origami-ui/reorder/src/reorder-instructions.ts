import { DestroyRef, Directive, computed, inject, input } from "@angular/core";
import { injectUniqueId } from "@loozo/origami-ui/utils";
import { ReorderContext } from "./reorder-context";

/**
 * The nearest Reorder list's keyboard instructions: its text is the list's
 * `messages.instructions`, rendered on the server too, and every Grip of the list names it in
 * `aria-describedby`. Hide it visually, not with `hidden` or `display: none`, so the description
 * still reads. One per list; outside a Reorder list it stays empty and nothing names it.
 * @example
 * ```html
 * <p ogReorderInstructions class="sr-only"></p>
 * ```
 */
@Directive({
  selector: "[ogReorderInstructions]",
  exportAs: "ogReorderInstructions",
  host: {
    "[id]": "id()",
    "[textContent]": "text()",
  },
})
export class OrigamiReorderInstructions {
  /** Own ID input, default an opaque, hydration-stable generated ID. */
  readonly id = input(injectUniqueId("reorder-instructions"));

  readonly #root = inject(ReorderContext, { optional: true });
  readonly #destroyRef = inject(DestroyRef);

  /** @internal */
  protected readonly text = computed(() => this.#root?.messages().instructions ?? "");

  /** @internal Registers its ID with the list once Angular has set its inputs. */
  ngOnInit(): void {
    this.#root?.registerInstructions({ id: this.id }, this.#destroyRef);
  }
}
