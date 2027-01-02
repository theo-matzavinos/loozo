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
    "(keydown)": "!forwardKey($event) || props().onkeydown($event)",
    "(focusout)": "onFocusOut($event)",
  },
})
export class OrigamiTabsList {
  readonly #context = inject(TabsContext);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  /** @internal List attributes from the current machine snapshot. */
  protected readonly props = computed(() => this.#context.api().getListProps());

  /** @internal Preserve vertical page scrolling on horizontal Lists. */
  protected forwardKey(event: KeyboardEvent): boolean {
    if (
      (event.key === "ArrowUp" || event.key === "ArrowDown") &&
      this.props()["aria-orientation"] === "horizontal"
    ) {
      return false;
    }
    this.#context.readDirection(event, this.#element);
    return true;
  }

  /** @internal Restore selected entry when focus moves directly into a different tab list. */
  protected onFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget;
    if (
      next instanceof Element &&
      next.getAttribute("role") === "tab" &&
      !this.#element.contains(next)
    ) {
      this.#context.leaveList();
    }
  }
}
