import { DestroyRef, Service, computed, effect, inject, signal, untracked } from "@angular/core";
import type { WritableSignal } from "@angular/core";
import { EventPhase } from "@angular/core/primitives/event-dispatch";
import { FORM_FIELD } from "@angular/forms/signals";
import type { FieldState } from "@angular/forms/signals";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { Subject } from "rxjs";
import {
  fraction,
  gridValue,
  lastValue,
  nearestValue,
  pageDistance,
  renderedValue,
  sliderGrid,
  valueAbove,
  valueBelow,
} from "./slider-math";
import type { SliderGrid } from "./slider-math";
import { OrigamiSliderOptions } from "./slider-options";
import type { OrigamiSliderOrientation } from "./slider-options";

/** A registered Track or Thumb. */
export interface SliderPart {
  readonly element: HTMLElement;
}

/** A live pointer drag, captured on the Track that took the press. */
interface SliderGesture {
  readonly track: SliderPart;
  readonly pointerId: number;
  /** The press's distance from the value's position, kept while dragging; 0 on the Track. */
  readonly offset: number;
  /** The Track's computed direction at the press; ignored while vertical. */
  readonly rtl: boolean;
  /** The orientation at the press; a change ends the drag. */
  readonly vertical: boolean;
}

type SliderKeyAction = "next" | "previous" | "pageUp" | "pageDown" | "first" | "last";

/**
 * Whether Angular is replaying an event that reached the server-rendered element before it
 * hydrated: from the early event contract (`EventPhase.REPLAY`) or from a deferred block's queue
 * (`Event.NONE`). A live listener always sees capturing, at-target or bubbling; `isTrusted` can't
 * tell them apart. The event's default already happened and can't be prevented, and the pointer
 * it came from may have moved or been released since.
 */
function replayed(event: Event): boolean {
  return event.eventPhase === EventPhase.REPLAY || event.eventPhase === Event.NONE;
}

/** Prevents a live event's default; a replayed one's already happened. */
function prevent(event: Event): void {
  if (!replayed(event)) {
    event.preventDefault();
  }
}

/** The axis a press reads, kept for its drag. */
interface SliderAxis {
  readonly vertical: boolean;
  readonly rtl: boolean;
}

/** The pointer's client coordinate along the axis. */
function coordinate(event: PointerEvent, vertical: boolean): number {
  if (vertical) {
    return event.clientY;
  }

  return event.clientX;
}

function rtl(element: HTMLElement): boolean {
  return getComputedStyle(element).direction === "rtl";
}

/**
 * The action of a Slider key. ArrowLeft and ArrowRight swap in right-to-left text while
 * horizontal; while vertical they don't, and the Thumb's direction isn't read.
 */
function keyAction(key: string, thumb: HTMLElement, vertical: boolean): SliderKeyAction | null {
  switch (key) {
    case "ArrowUp":
      return "next";
    case "ArrowDown":
      return "previous";
    case "ArrowRight":
    case "ArrowLeft": {
      const isRight = key === "ArrowRight";

      if (vertical) {
        if (isRight) {
          return "next";
        }

        return "previous";
      }

      if (isRight !== rtl(thumb)) {
        return "next";
      }

      return "previous";
    }
    case "PageUp":
      return "pageUp";
    case "PageDown":
      return "pageDown";
    case "Home":
      return "first";
    case "End":
      return "last";
  }

  return null;
}

/** The allowed value a key moves to from the rendered value, or null when none lies that way. */
function keyTarget(action: SliderKeyAction, grid: SliderGrid, current: number): number | null {
  switch (action) {
    case "next":
      return valueAbove(grid, current);
    case "previous":
      return valueBelow(grid, current);
    case "first":
      return gridValue(grid, 0);
    case "last":
      return lastValue(grid);
  }

  if (action === "pageUp") {
    const target = nearestValue(grid, current + pageDistance(grid));

    if (target > current) {
      return target;
    }

    return null;
  }

  const target = nearestValue(grid, current - pageDistance(grid));

  if (target < current) {
    return target;
  }

  return null;
}

/**
 * @internal The Slider's private owner: the effective range, the registered Track and Thumb, the
 * live drag, the guarded user write and the commit that ends a user edit. It also owns the root's
 * Signal Forms binding (`FORM_FIELD` on the root's element), whose readonly state drops user
 * writes and which the Thumb's Field membership reads.
 */
@Service({ autoProvided: false })
export class SliderContext {
  readonly #options = injectDeferred(OrigamiSliderOptions);
  readonly #binding = inject(FORM_FIELD, { self: true, optional: true });
  readonly #touches = new Subject<void>();
  readonly #commits = new Subject<number>();
  readonly #track = signal<SliderPart | null>(null);
  readonly #thumb = signal<SliderPart | null>(null);
  readonly #gesture = signal<SliderGesture | null>(null);
  #destroyed = false;
  /** Whether the live drag made a user write; marked before the write's handlers run. */
  #gestureWrote = false;
  /** How many user writes are running their `valueChange` handlers, nested ones included. */
  #writeDepth = 0;
  /** A drag that wrote ended inside a write's handlers; the outermost write commits it. */
  #endedInWrite = false;

  readonly value = computed(() => this.#options().value());
  readonly min = computed(() => this.#options().min() ?? 0);
  readonly max = computed(() => this.#options().max() ?? 100);
  readonly disabled = computed(() => this.#options().disabled());
  /** `vertical` only for `vertical`; any other value, such as an untyped string, is horizontal. */
  readonly orientation = computed<OrigamiSliderOrientation>(() => {
    if (this.#options().orientation() === "vertical") {
      return "vertical";
    }

    return "horizontal";
  });
  readonly #grid = computed(() => sliderGrid(this.min(), this.max(), this.#options().step()));
  /** Whether a user write would apply: enabled, not form-readonly and a valid configuration. */
  readonly #writable = computed(() => {
    const formReadonly = this.#binding?.state().readonly() ?? false;

    return !this.disabled() && !formReadonly && this.#grid() !== null;
  });
  /** `aria-valuenow`: the value clamped to the range; under an invalid configuration, as it is. */
  readonly now = computed(() => {
    const grid = this.#grid();

    if (grid === null) {
      return this.value();
    }

    return renderedValue(grid, this.value());
  });
  /** The clamped value's position in the range, 0–100; 0 under an invalid configuration. */
  readonly percent = computed(() => {
    const grid = this.#grid();

    if (grid === null) {
      return 0;
    }

    return fraction(grid, this.value()) * 100;
  });
  /**
   * A live drag holds the Track's pointer capture while user writes apply and the orientation is
   * still the one it pressed with.
   */
  readonly dragging = computed(() => {
    const gesture = this.#gesture();

    return gesture !== null && this.#writable() && this.#onPressAxis(gesture);
  });
  /** Emits synchronously when focus leaves the Thumb; only `OrigamiSlider` reports it. */
  readonly touches = this.#touches.asObservable();
  /**
   * Emits the effective value synchronously when a user edit ends: after each key or replayed
   * press that wrote, and when a drag that wrote ends other than by destruction. Completes when
   * the root is destroyed. Only the root and State expose it.
   */
  readonly commits = this.#commits.asObservable();

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.#destroyed = true;
      this.#end(false);
      // Stops a delivery already under way, such as one whose handler destroyed the root.
      this.#commits.complete();
    });
    // Becoming disabled, readonly or invalid, or changing orientation, ends a drag at the first
    // change detection; moves check the same themselves. A change reverted before either isn't
    // observed.
    effect(() => {
      const gesture = this.#gesture();

      if (gesture !== null && (!this.#writable() || !this.#onPressAxis(gesture))) {
        untracked(() => this.#end(true));
      }
    });
  }

  /** Registers the Track from its `ngOnInit`, unless its view is already destroyed; `destroyRef` removes it. */
  registerTrack(part: SliderPart, destroyRef: DestroyRef): void {
    this.#register(this.#track, part, "track", destroyRef);
  }

  /** Registers the Thumb from its `ngOnInit`, unless its view is already destroyed; `destroyRef` removes it. */
  registerThumb(part: SliderPart, destroyRef: DestroyRef): void {
    this.#register(this.#thumb, part, "thumb", destroyRef);
  }

  /** A hook earlier in the part's view can destroy that view before the part's `ngOnInit` runs. */
  #register(
    slot: WritableSignal<SliderPart | null>,
    part: SliderPart,
    role: string,
    destroyRef: DestroyRef,
  ): void {
    if (destroyRef.destroyed) {
      return;
    }

    if (slot() !== null) {
      throw new Error(`Slider supports only one mounted ${role}.`);
    }

    slot.set(part);
    destroyRef.onDestroy(() => {
      if (slot() === part) {
        slot.set(null);
        // A drag never outlives the Track it captured on or the Thumb it moves.
        this.#end(false);
      }
    });
  }

  /**
   * The Signal Forms state bound on the root's element, or null without `[formField]`; read only
   * after the parts' `ngOnInit`, once Angular has set that binding.
   */
  formState(): FieldState<unknown> | null {
    return this.#binding?.state() ?? null;
  }

  /** Focuses the registered Thumb; nothing while none is registered or while disabled. */
  focus(options?: FocusOptions): void {
    if (this.disabled()) {
      return;
    }

    this.#thumb()?.element.focus(options);
  }

  /** Focus left the Thumb. */
  left(): void {
    this.#touches.next();
  }

  /**
   * A key on the Thumb. Handled keys prevent their default, also when they write nothing: at a
   * bound, while readonly or under an invalid configuration. A replayed key is applied once.
   */
  keydown(event: KeyboardEvent, thumb: HTMLElement): void {
    if (
      this.#destroyed ||
      this.disabled() ||
      event.defaultPrevented ||
      event.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    ) {
      return;
    }

    const action = keyAction(event.key, thumb, this.orientation() === "vertical");

    if (action === null) {
      return;
    }

    prevent(event);

    const grid = this.#grid();

    if (grid === null) {
      return;
    }

    const target = keyTarget(action, grid, renderedValue(grid, this.value()));

    if (target !== null && this.#write(target, false)) {
      this.#commit();
    }
  }

  /**
   * A press on a Track. A live primary press focuses the Thumb and, while writes apply, captures
   * the pointer for a drag; on the Track it moves the value to the pointer, on the Thumb it keeps
   * the grab offset. While another pointer's drag still holds its capture, a press is ignored, so
   * that drag goes on and commits at its own end; a drag whose capture is already gone ends first.
   * A replayed press is applied once, without a drag: it focuses the Thumb and moves the value to
   * the press point unless it was on the Thumb.
   */
  press(event: PointerEvent, track: SliderPart): void {
    if (
      this.#destroyed ||
      this.#track() !== track ||
      this.disabled() ||
      event.button !== 0 ||
      !event.isPrimary
    ) {
      return;
    }

    const live = !replayed(event);
    const current = this.#gesture();

    if (live && current !== null && current.pointerId !== event.pointerId) {
      const held = current.track.element.hasPointerCapture(current.pointerId);

      if (held) {
        return;
      }

      // The drag's pointer lost its capture without its `lostpointercapture` yet, as Firefox may
      // deliver it only before that pointer's next event.
      this.#end(true);
    }

    if (live) {
      event.preventDefault();
    }

    const thumb = this.#thumb();
    const target = event.target;
    const onThumb = thumb !== null && target instanceof Node && thumb.element.contains(target);

    thumb?.element.focus({ preventScroll: true });

    // Focus listeners run synchronously: Options signals and form state they write are read here,
    // while bindings and views they change apply only at the next change detection.
    if (this.#destroyed || this.#track() !== track || !this.#writable()) {
      return;
    }

    const axis = { vertical: this.orientation() === "vertical", rtl: rtl(track.element) };

    if (!live) {
      // The replayed press is the whole gesture: its write is a finished edit.
      if (!onThumb && this.#write(this.#pointerValue(event, 0, track, axis), false)) {
        this.#commit();
      }

      return;
    }

    let offset = 0;

    if (onThumb) {
      offset = coordinate(event, axis.vertical) - this.#anchor(track, axis);
    }

    track.element.setPointerCapture(event.pointerId);
    this.#gestureWrote = false;
    this.#gesture.set({ track, pointerId: event.pointerId, offset, ...axis });

    if (!onThumb) {
      this.#write(this.#pointerValue(event, 0, track, axis), true);
    }
  }

  /** A pointer move over or captured by a Track: the drag's pointer writes the nearest allowed value. */
  move(event: PointerEvent, track: SliderPart): void {
    const gesture = this.#gesture();

    if (
      replayed(event) ||
      gesture === null ||
      gesture.track !== track ||
      gesture.pointerId !== event.pointerId
    ) {
      return;
    }

    // A new orientation usually resizes the Track: the press's offset and axis no longer apply.
    if (this.#destroyed || !this.#writable() || !this.#onPressAxis(gesture)) {
      this.#end(true);

      return;
    }

    this.#write(this.#pointerValue(event, gesture.offset, track, gesture), true);
  }

  /** `pointerup`, `pointercancel` or `lostpointercapture` on a Track: the drag's pointer ends it. */
  release(event: PointerEvent, track: SliderPart): void {
    const gesture = this.#gesture();

    if (
      replayed(event) ||
      gesture === null ||
      gesture.track !== track ||
      gesture.pointerId !== event.pointerId
    ) {
      return;
    }

    this.#end(true);
  }

  /**
   * Ends the live drag; with `commit`, a drag that wrote commits, after the handlers of a write in
   * progress if it ends inside them. Destruction ends it without a commit.
   */
  #end(commit: boolean): void {
    const gesture = this.#gesture();

    if (gesture === null) {
      return;
    }

    const wrote = this.#gestureWrote;

    this.#gestureWrote = false;
    this.#gesture.set(null);

    if (gesture.track.element.hasPointerCapture(gesture.pointerId)) {
      gesture.track.element.releasePointerCapture(gesture.pointerId);
    }

    if (!commit || !wrote) {
      return;
    }

    if (this.#writeDepth > 0) {
      this.#endedInWrite = true;
    } else {
      this.#commit();
    }
  }

  /** Whether the orientation is still the one the drag pressed with. */
  #onPressAxis(gesture: SliderGesture): boolean {
    return gesture.vertical === (this.orientation() === "vertical");
  }

  /** Emits the effective value as it is, unless the root is destroyed. */
  #commit(): void {
    if (!this.#destroyed) {
      this.#commits.next(this.value());
    }
  }

  /**
   * The current value's position on the Track along the axis, in client pixels: from the
   * viewport's left while horizontal, from its top while vertical.
   */
  #anchor(track: SliderPart, axis: SliderAxis): number {
    const rect = track.element.getBoundingClientRect();
    const grid = this.#grid();
    let position = 0;

    if (grid !== null) {
      position = fraction(grid, this.value());
    }

    if (axis.vertical) {
      return rect.bottom - position * rect.height;
    }

    if (axis.rtl) {
      return rect.right - position * rect.width;
    }

    return rect.left + position * rect.width;
  }

  /**
   * The allowed value nearest to the pointer, less the grab offset, over the Track's border box,
   * read now: from its start edge while horizontal, from its bottom edge while vertical.
   */
  #pointerValue(
    event: PointerEvent,
    offset: number,
    track: SliderPart,
    axis: SliderAxis,
  ): number | null {
    const grid = this.#grid();
    const rect = track.element.getBoundingClientRect();
    const at = coordinate(event, axis.vertical) - offset;
    let position: number;

    if (axis.vertical) {
      if (rect.height <= 0) {
        return null;
      }

      position = (rect.bottom - at) / rect.height;
    } else {
      if (rect.width <= 0) {
        return null;
      }

      position = (at - rect.left) / rect.width;

      if (axis.rtl) {
        position = 1 - position;
      }
    }

    if (grid === null) {
      return null;
    }

    return nearestValue(grid, grid.min + position * (grid.max - grid.min));
  }

  /**
   * A user write: dropped after destruction, while disabled, while the root's `[formField]` is
   * readonly and under an invalid configuration, and when it equals the current value. Returns
   * whether it was admitted. A pointer write marks the drag as written before the write's
   * synchronous `valueChange` handlers run, so a drag they end still commits, once they return.
   * A write whose handlers throw out of the set drops that deferred commit.
   */
  #write(value: number | null, pointer: boolean): boolean {
    if (value === null || this.#destroyed || !this.#writable()) {
      return false;
    }

    const options = this.#options();

    if (options.value() === value) {
      return false;
    }

    if (pointer) {
      this.#gestureWrote = true;
    }

    let returned = false;

    this.#writeDepth++;

    try {
      options.value.set(value);
      returned = true;
    } finally {
      this.#writeDepth--;

      const outermost = this.#writeDepth === 0;

      if (outermost && this.#endedInWrite) {
        this.#endedInWrite = false;

        if (returned) {
          this.#commit();
        }
      }
    }

    return true;
  }
}
