import { DestroyRef, Directive, ElementRef, computed, inject } from "@angular/core";
import { OrigamiButton, OrigamiButtonOptions } from "@loozo/origami-ui/button";
import { TreeItemContext } from "./tree-item";

/**
 * A Tree item's expand-collapse button, for a pointer and for a screen reader without a
 * keyboard. It is never a tab stop (static `tabindex="-1"`) and never in the arrow sequence:
 * keyboard users expand with Right and Left on the item. It composes `ogButton`, so it is
 * `type="button"` and, while its item is disabled, carries Button's disabled attributes, native
 * `disabled` included unless the item is `focusableWhenDisabled`. `aria-expanded` and empty
 * `data-expanded` follow its item while the item is a branch. A click, live or replayed, or Enter
 * or Space through the native button, focuses its item, so arrows continue from the row, and
 * toggles the item's expansion once, while the item is visible, enabled and a branch; a leaf's or
 * a disabled item's Toggle only focuses the item, if it can take focus, and expands nothing. It
 * never selects. The consumer names it, such as with `aria-label`; render it only on branches.
 * One per item: a second mounted Toggle fails. Requires a nearest Tree item.
 */
@Directive({
  selector: "button[ogTreeItemToggle]",
  hostDirectives: [OrigamiButton],
  providers: [
    OrigamiButtonOptions.provideFactory(() => {
      const item = inject(TreeItemContext);

      return {
        disabled: item.disabled,
        focusableWhenDisabled: item.focusableWhenDisabled,
      };
    }),
  ],
  host: {
    tabindex: "-1",
    "[attr.aria-expanded]": "ariaExpanded()",
    "[attr.data-expanded]": "expandedAttribute()",
    "(click)": "clicked()",
  },
})
export class OrigamiTreeItemToggle {
  readonly #item = inject(TreeItemContext);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);

  /** @internal Present only while its item is a branch. */
  protected readonly ariaExpanded = computed(() => {
    if (!this.#item.branch()) {
      return null;
    }

    return String(this.#item.expanded());
  });

  /** @internal Expanded host marker. */
  protected readonly expandedAttribute = computed(() => {
    if (this.#item.expanded()) {
      return "";
    }

    return null;
  });

  /** @internal Registers with its item once its view is set up; a second mounted Toggle fails clearly. */
  ngOnInit(): void {
    this.#item.registerToggle(this.#element, this.#destroyRef);
  }

  /**
   * @internal Native activation, live or replayed; acts once both it and its item have
   * registered. Its item doesn't also select: the bubbled click waits behind this one and, by
   * the time it runs, the item's ownership check excludes the registered Toggle.
   */
  protected clicked(): void {
    const tree = this.#item.tree;

    tree.whenReady(
      () => tree.registered(this.#item) && this.#item.hasToggle(this.#element),
      () => {
        if (!this.#destroyRef.destroyed) {
          tree.toggle(this.#item);
        }
      },
    );
  }
}
