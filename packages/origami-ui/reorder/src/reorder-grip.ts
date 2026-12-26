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
 * The handle that moves its `ogReorderItem`, by dragging or with the keyboard. It must be a
 * `<button>` inside the item, one per item; without an item it throws. Give it a name that says
 * what it moves, such as `aria-label="Reorder Billing"`, and `touch-action: none`, so that a touch
 * drag doesn't scroll the page.
 *
 * A drag starts once the pointer has travelled 4 pixels. The item follows it through
 * `--og-reorder-offset`, which your CSS applies. Releasing inside the visible part of the list
 * drops the item there, and anywhere else puts it back. Near the top or bottom edge of what scrolls
 * the list, the drag scrolls it.
 *
 * Enter, Space or a screen reader's activation picks the item up, and again drops it. While it is
 * picked up, ArrowUp, ArrowDown, Home and End move it, Escape puts it back without closing a Dialog
 * around it, and so does moving focus away. A mouse click without a drag doesn't pick it up.
 *
 * It is natively disabled while the item can't move: the list or the item is disabled, the list's
 * bound field is readonly, or the list's value doesn't hold the item's.
 *
 * It sets `type="button"`, the disabled attributes and an `aria-describedby` that names the list's
 * `ogReorderInstructions`, if it has one. It composes `ogButton`, so don't add another button
 * primitive to it.
 *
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
