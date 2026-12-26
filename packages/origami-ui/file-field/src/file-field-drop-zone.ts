import { Directive, computed, inject, linkedSignal } from "@angular/core";
import { EventPhase } from "@angular/core/primitives/event-dispatch";
import { FileFieldContext } from "./file-field-context";

/**
 * Whether Angular is replaying an event that reached the zone before it hydrated: its data store
 * is no longer readable, and the browser's default already happened.
 */
function replayed(event: Event): boolean {
  return event.eventPhase === EventPhase.REPLAY || event.eventPhase === Event.NONE;
}

/** Whether a drag carries files: `"Files"` is in its types, in every drag event's protected mode. */
function carriesFiles(event: DragEvent): boolean {
  return event.dataTransfer?.types.includes("Files") ?? false;
}

/**
 * The file drag events a zone has handled. A drag event bubbles from the innermost zone around its
 * target outwards, so an enclosing zone, of the same or another file field, finds it here and
 * leaves it alone: the innermost zone owns it. A `WeakSet` leaves the event itself untouched and
 * lets it go once dispatched.
 */
const handled = new WeakSet<Event>();

/**
 * Whether this zone owns `event`, which it then claims: a file drag Angular isn't replaying, which
 * no zone inside this one handled.
 */
function claim(event: DragEvent): boolean {
  if (replayed(event) || !carriesFiles(event) || handled.has(event)) {
    return false;
  }

  handled.add(event);

  return true;
}

/**
 * A drop target for an `ogFileField`: any element inside the root, or the root's own element. Put
 * it on the `<label>` around the Input, so that a click on it opens the picker too. It has no role
 * or keys of its own: the Input is the way to choose a file without dragging.
 *
 * A drop writes the first file and touches the field. Drags that carry no files are ignored. When
 * zones are nested, the innermost one under the pointer takes the drag, also when it belongs to
 * another field.
 *
 * It sets `data-drag-over` while a drag with files is over it. While the field is disabled it has
 * no `data-drag-over` and takes no drop, and the browser doesn't open the file either.
 *
 * A drop before the zone hydrates goes to a hydrated zone around it, or else gets the browser's
 * default, which can open the file in place of the page.
 *
 * @example
 * ```html
 * <label ogFileFieldDropZone class="zone">
 *   Choose a file or drag it here <input ogFileFieldInput class="sr-only" />
 * </label>
 * ```
 */
@Directive({
  selector: "[ogFileFieldDropZone]",
  host: {
    "[attr.data-drag-over]": "dragOver()",
    "(dragenter)": "entered($event)",
    "(dragover)": "over($event)",
    "(dragleave)": "leaving($event)",
    "(drop)": "dropped($event)",
  },
})
export class OrigamiFileFieldDropZone {
  readonly #context = inject(FileFieldContext);
  /**
   * The file drag's `dragenter`s over the zone and its descendants not yet left. A change of
   * disabled discards it once read, so a drag entered before disabling doesn't show again on
   * enabling.
   */
  readonly #depth = linkedSignal({ source: this.#context.disabled, computation: () => 0 });

  /** @internal Empty while a file drag is over the zone of an enabled field, else absent. */
  protected readonly dragOver = computed(() => {
    if (this.#depth() > 0 && !this.#context.disabled()) {
      return "";
    }

    return null;
  });

  /** @internal A file drag entered the zone or one of its descendants. */
  protected entered(event: DragEvent): void {
    if (!claim(event)) {
      return;
    }

    if (this.#context.disabled()) {
      this.#depth.set(0);

      return;
    }

    this.#depth.update((depth) => depth + 1);
  }

  /** @internal Accepts a file drag, or refuses it while disabled, so the browser opens nothing. */
  protected over(event: DragEvent): void {
    if (!claim(event)) {
      return;
    }

    event.preventDefault();

    const disabled = this.#context.disabled();

    if (disabled) {
      this.#depth.set(0);
    }

    if (event.dataTransfer !== null) {
      event.dataTransfer.dropEffect = disabled ? "none" : "copy";
    }
  }

  /** @internal A file drag left the zone or one of its descendants. */
  protected leaving(event: DragEvent): void {
    if (!claim(event)) {
      return;
    }

    if (this.#context.disabled()) {
      this.#depth.set(0);

      return;
    }

    this.#depth.update((depth) => Math.max(0, depth - 1));
  }

  /**
   * @internal A file drop: the browser doesn't open it; its first file, read now while the data
   * store is readable, is the user's choice.
   */
  protected dropped(event: DragEvent): void {
    if (!claim(event)) {
      return;
    }

    event.preventDefault();
    this.#depth.set(0);

    if (this.#context.disabled()) {
      return;
    }

    this.#context.select(event.dataTransfer?.files[0] ?? null, { touch: true });
  }
}
