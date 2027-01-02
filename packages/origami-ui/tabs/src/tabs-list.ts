import { Directive, ElementRef, computed, inject } from "@angular/core";
import { TabsContext } from "./tabs";

/** Contains the tab buttons. Supply an accessible name with aria-label or aria-labelledby. */
@Directive({
  selector: "[ogTabsList]",
  host: {
    "[id]": "props().id",
    "[attr.role]": "props().role",
    "[attr.aria-orientation]": "props()['aria-orientation']",
    "[attr.data-scope]": "props()['data-scope']",
    "[attr.data-part]": "props()['data-part']",
    "[attr.data-focus]": "props()['data-focus']",
    "[attr.data-orientation]": "props()['data-orientation']",
    "(keydown)": "readDirection($event); props().onkeydown($event)",
  },
})
export class OrigamiTabsList {
  readonly #context = inject(TabsContext);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  /** @internal List attributes from the current machine snapshot. */
  protected readonly props = computed(() => this.#context.api().getListProps());

  /** @internal Read the List direction before Zag dispatches a horizontal arrow. */
  protected readDirection(event: KeyboardEvent): void {
    this.#context.readDirection(event, this.#element);
  }
}
