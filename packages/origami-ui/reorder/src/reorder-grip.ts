import { DestroyRef, Directive, ElementRef, computed, inject, signal } from "@angular/core";
import { OrigamiButton, OrigamiButtonOptions } from "@loozo/origami-ui/button";
import { ɵOrigamiDescribedBy } from "@loozo/origami-ui/utils";
import { ReorderContext } from "./reorder-context";
import type { ReorderItemRecord, ReorderStep } from "./reorder-context";
import { ReorderItemContext } from "./reorder-item";
import { replayed } from "./replayed";

const steps: Readonly<Record<string, ReorderStep>> = {
  ArrowUp: "up",
  ArrowDown: "down",
  Home: "first",
  End: "last",
};

/**
 * Its item's handle: drag it with a mouse, pen or finger, or pick the item up, move it and drop
 * it with the keyboard or a screen reader.
 * It composes `ogButton`, so it's a native `type="button"`, natively disabled while the item can't
 * move: while the item or the list is disabled, while the list's `[formField]` is readonly, or
 * while the item's value isn't in the list's value. Enter, Space or a screen reader's activation
 * picks the item up, and again drops it; while picked up, the arrow keys move its slot one step,
 * Home and End to either end, Escape cancels without closing a surrounding Dialog, and Tab or a
 * blur cancels. A primary press captures the pointer and becomes a drag after 4 px of travel:
 * the item follows the pointer through `--og-reorder-offset`, and a release inside the list drops
 * it where the pointer is, one outside cancels. Within 40 px of the visible top or bottom edge
 * of the list's scroller (the list itself if it scrolls, else its nearest scrolling ancestor, else
 * the page), the drag scrolls it, faster nearer the edge, until the list's first or last item is
 * in view. The click the engine sends after a drag doesn't reach the Grip's listeners; a click
 * without a drag doesn't pick up. Give the Grip `touch-action: none`, so a touch drag isn't a
 * scroll. A held Enter or Space repeats nothing. While the list has an `ogReorderInstructions`,
 * its `aria-describedby` names it. The consumer supplies its accessible name, such as
 * `aria-label="Reorder Billing"`. One per item; requires a nearest Reorder item.
 * @example
 * ```html
 * <button ogReorderGrip aria-label="Reorder Billing">⠿</button>
 * ```
 */
@Directive({
  selector: "button[ogReorderGrip]",
  exportAs: "ogReorderGrip",
  hostDirectives: [OrigamiButton, ɵOrigamiDescribedBy],
  providers: [
    OrigamiButtonOptions.provideFactory(() => {
      const root = inject(ReorderContext);
      const item = inject(ReorderItemContext);

      return {
        disabled: computed(() => {
          const record = item.record();

          return record === null || !root.canMove(record);
        }),
        focusableWhenDisabled: signal(false).asReadonly(),
      };
    }),
  ],
  host: {
    "(pointerdown)": "pointerdown($event)",
    "(click)": "clicked($event)",
    "(keydown)": "keydown($event)",
    "(blur)": "blurred($event)",
  },
})
export class OrigamiReorderGrip {
  readonly #root = inject(ReorderContext);
  readonly #item = inject(ReorderItemContext);
  readonly #describedBy = inject(ɵOrigamiDescribedBy, { self: true });
  readonly #element = inject<ElementRef<HTMLButtonElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);
  #destroyed = false;

  constructor() {
    this.#destroyRef.onDestroy(() => {
      this.#destroyed = true;
      this.#root.releaseGrip(this.#element);
    });
  }

  /** @internal Registers on its item and names the list's Instructions once inputs are set. */
  ngOnInit(): void {
    const record = this.#item.record();

    if (record !== null) {
      this.#root.registerGrip(record, this.#element, this.#destroyRef);
    }

    this.#describedBy.register(() => {
      const id = this.#root.instructionsId();

      if (id === null) {
        return [];
      }

      return [id];
    }, this.#destroyRef);
  }

  /**
   * @internal A keyboard or screen-reader activation (`detail` 0) picks the item up or drops it.
   * The Grip is focused first; its focus handlers may move focus elsewhere or change the list, so
   * nothing happens unless this registered Grip still has focus, and the grab or drop checks
   * eligibility again.
   */
  protected clicked(event: MouseEvent): void {
    if (replayed(event) || event.detail !== 0 || !this.#holds()) {
      return;
    }

    const record = this.#item.record();
    const session = this.#root.session();
    const isDrop = session !== null && session.item === record;

    if (record === null || (!isDrop && !this.#root.canMove(record))) {
      return;
    }

    const document = this.#element.ownerDocument;

    if (document.activeElement !== this.#element) {
      this.#element.focus();
    }

    const isFocused = document.activeElement === this.#element;

    if (!isFocused || !this.#holds() || this.#item.record() !== record) {
      return;
    }

    this.#grabOrDrop(record);
  }

  /** @internal A press: a pointer drag, pending until the pointer travels. */
  protected pointerdown(event: PointerEvent): void {
    const record = this.#item.record();

    if (record !== null && this.#holds()) {
      this.#root.press(event, record, this.#element);
    }
  }

  #grabOrDrop(record: ReorderItemRecord): void {
    const session = this.#root.session();

    // A pointer drag ends with its pointer, not with a key.
    if (session?.mode === "pointer") {
      return;
    }

    if (session !== null && session.item === record) {
      this.#root.commit(record, session.slot, this.#element);

      return;
    }

    this.#root.grab(record);
  }

  /** @internal */
  protected keydown(event: KeyboardEvent): void {
    if (replayed(event) || this.#destroyed) {
      return;
    }

    const isActivation = event.key === "Enter" || event.key === " ";

    // A held key would click again: grab, then drop, then grab.
    if (isActivation && event.repeat) {
      event.preventDefault();

      return;
    }

    const record = this.#item.record();
    const session = this.#root.session();

    if (record === null || session === null || session.item !== record) {
      return;
    }

    // Tab and Shift+Tab move on; the grab ends where it was.
    if (event.key === "Tab") {
      this.#root.cancel("user");

      return;
    }

    const isModified = event.altKey || event.ctrlKey || event.metaKey || event.shiftKey;

    if (isModified || event.isComposing) {
      return;
    }

    if (event.key === "Escape") {
      // Only a grab that still holds takes the key: a surrounding Dialog skips a handled Escape.
      const isLive = this.#root.activeSession()?.item === record;

      if (isLive) {
        event.preventDefault();
      }

      this.#root.cancel("user");

      if (isLive) {
        this.#root.reveal(this.#element);
      }

      return;
    }

    const step = steps[event.key];

    if (step === undefined || session.mode !== "keyboard") {
      return;
    }

    event.preventDefault();
    this.#root.step(record, step);
  }

  /** Whether this Grip is alive and is its item's registered Grip. */
  #holds(): boolean {
    return !this.#destroyed && this.#item.record()?.grip() === this.#element;
  }

  /**
   * @internal Focus leaving the Grip ends its grab: at once when it moved to another element. When
   * it went nowhere, the grab ends a microtask later, unless the Grip has focus again: an engine
   * that blurs a focused element as it's removed does so while Angular detaches the row, before
   * the item unregisters, and once it has, or the Grip is out of the document, the cancel reads as
   * a change, not a return.
   */
  protected blurred(event: FocusEvent): void {
    const record = this.#item.record();
    const session = this.#root.session();

    if (this.#destroyed || record === null || session === null || session.item !== record) {
      return;
    }

    if (event.relatedTarget !== null) {
      this.#root.cancel("user");

      return;
    }

    queueMicrotask(() => {
      const isFocused = this.#element.ownerDocument.activeElement === this.#element;

      if (this.#root.session() !== session || (isFocused && !this.#destroyed)) {
        return;
      }

      // A Grip taken out of the document, as an engine that blurs on removal reports it, is a
      // change underneath, not a return.
      this.#root.cancel(this.#element.isConnected ? "user" : "changed");
    });
  }
}
