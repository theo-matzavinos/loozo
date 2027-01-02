import { Directive, ElementRef, afterEveryRender, computed, inject } from "@angular/core";
import { TabsContext } from "./tabs";

/** Optional decorative selection marker. Mount it with the positioned List and keep it mounted. Use CSS to hide it. */
@Directive({
  selector: "[ogTabsIndicator]",
  host: {
    "aria-hidden": "true",
    "[id]": "props().id",
    "[attr.data-scope]": "props()['data-scope']",
    "[attr.data-part]": "props()['data-part']",
    "[attr.data-orientation]": "props()['data-orientation']",
    "[hidden]": "hidden()",
    "[style]": "props().style",
    "[style.pointer-events]": "'none'",
    "(transitionend)": "props().ontransitionend($event)",
  },
})
export class OrigamiTabsIndicator {
  readonly #context = inject(TabsContext);
  /** @internal Position and transition properties from Zag. */
  protected readonly props = computed(() => this.#context.api().getIndicatorProps());
  /** @internal A cleared selection has no indicator even if Zag retains the last rectangle. */
  protected readonly hidden = computed(() => this.#context.value() === null || this.props().hidden);

  constructor() {
    const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    // An inherited direction change can move every Trigger without resizing one.
    afterEveryRender({
      read: () => {
        const list = element.closest<HTMLElement>('[role="tablist"]');
        if (list) {
          this.#context.syncIndicatorDirection(list);
        }
      },
    });
  }
}
