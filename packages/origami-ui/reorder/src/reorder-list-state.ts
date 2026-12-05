import { Service, computed, inject } from "@angular/core";
import type { Signal } from "@angular/core";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { ReorderContext } from "./reorder-context";
import { OrigamiReorderListOptions } from "./reorder-list-options";

/** Locally provided readonly facade over the nearest Reorder list; nested lists have independent owners. */
@Service({ autoProvided: false })
export class OrigamiReorderListState<
  T extends string | number | boolean = string | number | boolean,
> {
  readonly #options = injectDeferred<OrigamiReorderListOptions<T>>(OrigamiReorderListOptions);
  readonly #context = inject(ReorderContext);

  /**
   * Effective item values in order, including values no item has. Render the items from it, in
   * its order: filtering is fine, re-sorting isn't. No writable alias is exposed.
   */
  readonly value: Signal<readonly T[]> = computed(() => this.#options().value());
  /** Effective root disabled policy. External Options/model writes remain authoritative while disabled. */
  readonly disabled: Signal<boolean> = this.#context.disabled;
  /**
   * The value of the item being grabbed or dragged, or null. A pending press isn't a drag yet, and
   * a grab whose list, item or permissions changed reads null at once, in the same turn.
   */
  readonly active: Signal<T | null> = computed(() => {
    const session = this.#context.activeSession();

    if (!session) {
      return null;
    }

    // The session captured this entry from the root's own value, a `readonly T[]`.
    return session.value as T;
  });
  /** The latest announcement, the text `ogReorderStatus` shows; empty until the first one. */
  readonly status: Signal<string> = this.#context.status;
}
