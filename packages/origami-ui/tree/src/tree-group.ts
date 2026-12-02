import { DestroyRef, Directive, ElementRef, computed, inject } from "@angular/core";
import {
  OrigamiCollapsiblePanel,
  OrigamiCollapsiblePanelOptions,
} from "@loozo/origami-ui/collapsible";
import { OrigamiPresenceState } from "@loozo/origami-ui/presence";
import { injectUniqueId } from "@loozo/origami-ui/utils";
import { TreeItemContext } from "./tree-item";

/**
 * A Tree item's `role="group"` container of its child items. Its presence makes the item a
 * branch, with `aria-expanded`. It composes `ogCollapsiblePanel` with a generated ID, so while the
 * item is collapsed it is `hidden` once a finite exit animation ends, or `hidden="until-found"`
 * when the item's `hiding` is `until-found` (find-in-page and fragment navigation then expand the
 * item, while it is enabled, in engines with `beforematch`), and `data-expanded` follows the item.
 * A mounted invalid control inside it requests the item's expansion. It has no inputs. It must
 * sit inside its item's element, with no other `ogCollapsible` between them; one per item, as a
 * second mounted Group fails. Gate lazily rendered children on `state.open()`. Requires a nearest
 * Tree item.
 */
@Directive({
  selector: "[ogTreeGroup]",
  exportAs: "ogTreeGroup",
  hostDirectives: [OrigamiCollapsiblePanel],
  providers: [
    OrigamiCollapsiblePanelOptions.provideFactory(() => {
      const id = injectUniqueId("tree-group");

      return { id: computed(() => id) };
    }),
  ],
  host: { role: "group" },
})
export class OrigamiTreeGroup {
  /**
   * This Group's readonly exit retention, from the Presence its Collapsible Panel composes:
   * `state.open()` stays true through a finite exit, so consumers gate lazy content on it.
   */
  readonly state = inject(OrigamiPresenceState);

  readonly #item = inject(TreeItemContext);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);

  /** @internal Registers as its item's branch once its view is set up; a second mounted Group fails clearly. */
  ngOnInit(): void {
    this.#item.registerGroup(this.#element, this.#destroyRef);
  }
}
