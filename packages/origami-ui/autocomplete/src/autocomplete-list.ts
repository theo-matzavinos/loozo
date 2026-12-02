import {
  DestroyRef,
  Directive,
  ElementRef,
  HostAttributeToken,
  computed,
  inject,
  input,
} from "@angular/core";
import { injectUniqueId } from "@loozo/origami-ui/utils";
import { AutocompleteContext } from "./autocomplete-context";
import { AutocompleteListScope } from "./autocomplete-list-scope";
import { listLabel, listLabelledBy } from "./list-name";
import { keepsFocus } from "./replayed";

/**
 * The Autocomplete's inline list: `role="listbox"` in place, beside the input, participating while
 * it is mounted, also in server HTML. Keep it mounted for a command palette, whose list always
 * shows, or mount it by the root's request, `@if (ac.state.open())`, for suggestions that show
 * while typing asks for them. It has no layer: Escape ends the request and keeps its default, so
 * one Escape also closes an enclosing Dialog. Render only the items that match the text: a hidden
 * item that stays mounted can still be highlighted and chosen. A press inside it keeps focus in the
 * input, except a press on a text field inside it, such as a nested Autocomplete's input, which
 * takes focus and so ends the input's request. When the keys move the highlight, the list scrolls its nearest scrolling box inside the
 * List, or the List itself, to show the item, never the page.
 *
 * Its name follows Content's rules: the registered input's `aria-labelledby`, else its own static
 * `aria-labelledby`; its own static `aria-label`, else the input's static `aria-label` while
 * nothing names it by `aria-labelledby`. Requires a nearest Autocomplete root; a second mounted
 * list, Content or List, fails. It has no Options: its only input is its identity.
 */
@Directive({
  selector: "[ogAutocompleteList]",
  exportAs: "ogAutocompleteList",
  providers: [AutocompleteListScope],
  host: {
    role: "listbox",
    "[id]": "id()",
    "[attr.aria-labelledby]": "labelledBy()",
    "[attr.aria-label]": "label()",
    "(mousedown)": "pressed($event)",
  },
})
export class OrigamiAutocompleteList {
  /** Own ID input, default a generated opaque hosted identity, stable across hydration. */
  readonly id = input(injectUniqueId("autocomplete-list"));

  readonly #context = inject(AutocompleteContext);
  readonly #destroyRef = inject(DestroyRef);
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  /** The List's template `aria-labelledby`, not the element's: under hydration it holds the server's bound value. */
  readonly #staticLabelledBy = inject(new HostAttributeToken("aria-labelledby"), {
    optional: true,
  });
  /** The List's template `aria-label`, read like its `aria-labelledby`. */
  readonly #staticLabel = inject(new HostAttributeToken("aria-label"), { optional: true });

  /** @internal The registered input's `aria-labelledby`, else the List's own static one. */
  protected readonly labelledBy = listLabelledBy(this.#context, this.#staticLabelledBy);
  /** @internal The List's own static `aria-label`, else the input's while nothing labels the List. */
  protected readonly label = listLabel(this.#context, this.#staticLabel, this.labelledBy);

  constructor() {
    this.#context.scrollReveals(this.#host, () => true);
  }

  /** @internal Registers the List and its ID once Angular has set its inputs. */
  ngOnInit(): void {
    this.#context.registerList(
      { kind: "inline", participating: computed(() => true), id: this.id },
      this.#destroyRef,
    );
  }

  /** @internal Keeps focus in the input: a press inside the list doesn't move it, except to a text field. */
  protected pressed(event: MouseEvent): void {
    if (keepsFocus(event, this.#host)) {
      event.preventDefault();
    }
  }
}
