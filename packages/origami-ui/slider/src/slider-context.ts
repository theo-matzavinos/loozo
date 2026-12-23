import {
  DestroyRef,
  InjectionToken,
  Service,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from "@angular/core";
import type { Signal } from "@angular/core";
import { EventPhase } from "@angular/core/primitives/event-dispatch";
import { FORM_FIELD } from "@angular/forms/signals";
import type { FieldState } from "@angular/forms/signals";
import { Subject } from "rxjs";
import {
  clampToRun,
  fraction,
  gridValue,
  lastValue,
  nearestValue,
  pageDistance,
  renderedValue,
} from "./slider-math";
import type { SliderGrid, SliderRun } from "./slider-math";
import { SliderModel } from "./slider-model";
import type { OrigamiSliderOrientation } from "./slider-options";
import type { SliderHandoff, SliderPending, SliderPress, SliderSlots } from "./slider-slots";

/**
 * @internal Package-private: provided on an `ogSlider`'s element by an Origami widget that
 * composes the Slider as one of its parts and is itself the form control, such as a colour
 * slider inside a colour picker. That Slider's Thumb never joins a Field. The widget manages its
 * `aria-invalid` and `aria-readonly`: `true` binds `"true"`, `false` removes the attribute, and
 * `null` keeps the Thumb's own static value. Its writable policy reads the widget's `readonly`
 * (null: not readonly) instead of a `[formField]` on its own element. Not an application
 * authoring API.
 */
export const ɵOrigamiSliderPart = new InjectionToken<{
  /** Whether the widget's Field shows errors, or null while the widget's invalid ARIA isn't managed. */
  readonly invalid: Signal<boolean | null>;
  /** Whether the widget's bound field is readonly, or null while the widget has no bound field. */
  readonly readonly: Signal<boolean | null>;
}>("ɵOrigamiSliderPart");

/** A registered Track or Thumb. */
export interface SliderPart {
  readonly element: HTMLElement;
}

/** A live pointer drag, captured on the Track that took the press. Replaced, never mutated. */
interface SliderGesture {
  /** Distinguishes this gesture from one started later, also during a focus. */
  readonly id: number;
  readonly track: SliderPart;
  readonly pointerId: number;
  /** The Thumb it moves; null for a single value pressed without a Thumb. */
  readonly thumb: SliderPart | null;
  /** The press's distance from the value's position, kept while dragging; 0 on the Track. */
  readonly offset: number;
  /** The Track's computed direction at the press; ignored while vertical. */
  readonly rtl: boolean;
  /** The orientation at the press; a change ends the drag. */
  readonly vertical: boolean;
  readonly pending: SliderPending | null;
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

/**
 * The allowed value a key moves to from the rendered value, or null when none lies that way; the
 * arrows take the root's slots' neighbouring value.
 */
function keyTarget(
  action: SliderKeyAction,
  grid: SliderGrid,
  current: number,
  slots: SliderSlots,
): number | null {
  switch (action) {
    case "next":
      return slots.adjacent(grid, current, true);
    case "previous":
      return slots.adjacent(grid, current, false);
    case "first":
      return gridValue(grid, 0);
    case "last":
      return lastValue(grid);
    case "pageUp":
    case "pageDown":
      break;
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
 * @internal The Slider's private owner, shared by both roots through their `SliderModel`: the
 * effective range, the registered Track and Thumbs in DOM order, the live drag, the guarded user
 * write and the commit that ends a user edit. It also owns the root's Signal Forms binding
 * (`FORM_FIELD` on the root's element), whose readonly state drops user writes.
 *
 * With several Thumbs, a write moves one slot to an allowed value at least the gap from its
 * neighbours' rendered values, compared exactly as decimals, and never changes another slot or
 * the length; a press on Thumbs stacked at one position waits for a move to pick the one that
 * can move that way.
 */
@Service({ autoProvided: false })
export class SliderContext {
  readonly #model = inject(SliderModel);
  readonly #binding = inject(FORM_FIELD, { self: true, optional: true });
  /** The composing widget's form policy, or null for an application's own Slider. */
  readonly part = inject(ɵOrigamiSliderPart, { self: true, optional: true });
  readonly #touches = new Subject<void>();
  readonly #track = signal<SliderPart | null>(null);
  readonly #registrations = signal<readonly SliderPart[]>([]);
  readonly #gesture = signal<SliderGesture | null>(null);
  /** The last gesture's ID; a press that sees it change during its focus stops. */
  #lastGesture = 0;
  #destroyed = false;
  /** Whether the live drag made a user write; marked before the write's handlers run. */
  #gestureWrote = false;
  /** How many user writes are running their `valueChange` handlers, nested ones included. */
  #writeDepth = 0;
  /** A drag that wrote ended inside a write's handlers; the outermost write commits it. */
  #endedInWrite = false;

  readonly kind = this.#model.kind;
  readonly values = this.#model.values;
  readonly disabled = computed(() => this.#model.disabled());
  readonly group = this.#model.group;
  /** `vertical` only for `vertical`; any other value, such as an untyped string, is horizontal. */
  readonly orientation = computed<OrigamiSliderOrientation>(() => {
    if (this.#model.orientation() === "vertical") {
      return "vertical";
    }

    return "horizontal";
  });
  /** Registered Thumbs in slot order, ordered again only when one registers or unregisters. */
  readonly #thumbs = computed(() => this.#slots.order(this.#registrations()));
  /** The Thumbs that have a value: the first `values().length` in DOM order. */
  readonly #paired = computed(() => this.#thumbs().slice(0, this.values().length));
  /** How many Thumbs have a value. */
  readonly pairedCount = computed(() => this.#paired().length);
  readonly #grid = this.#model.grid;
  /** The rules that differ between one value and several. */
  readonly #slots: SliderSlots = this.#model.slots({
    paired: this.#paired,
    now: (index) => this.now(index),
    destroyed: () => this.#destroyed,
  });
  /**
   * Whether a user write would apply: enabled, not form-readonly (the composing widget's, or the
   * root's `[formField]`) and a valid configuration.
   */
  readonly #writable = computed(() => {
    let formReadonly = this.#binding?.state().readonly() ?? false;

    if (this.part !== null) {
      formReadonly = this.part.readonly() ?? false;
    }

    return !this.disabled() && !formReadonly && this.#grid() !== null;
  });
  /** Each value's position in the range, 0–100; all 0 under an invalid configuration. */
  readonly percents = computed(() => {
    const grid = this.#grid();
    const percents: number[] = [];

    for (const value of this.values()) {
      if (grid === null) {
        percents.push(0);
      } else {
        percents.push(fraction(grid, value) * 100);
      }
    }

    return percents;
  });
  /**
   * A live drag holds the Track's pointer capture while user writes apply, the orientation is
   * still the one it pressed with and its Thumb has a value.
   */
  readonly dragging = computed(() => {
    const gesture = this.#gesture();

    return gesture !== null && this.#live(gesture);
  });
  /** Emits synchronously when focus leaves the Thumb, or the root with several Thumbs. */
  readonly touches = this.#touches.asObservable();

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.#destroyed = true;
      this.#end(false);
      // Stops a delivery already under way, such as one whose handler destroyed the root.
      this.#model.complete();
    });
    // Becoming disabled, readonly or invalid, changing orientation, or the moved Thumb losing its
    // value, ends a drag at the first change detection; moves check the same themselves. A change
    // reverted before either isn't observed.
    effect(() => {
      const gesture = this.#gesture();

      if (gesture !== null && !this.#live(gesture)) {
        untracked(() => this.#end(true));
      }
    });
  }

  /** Registers the Track from its `ngOnInit`, unless its view is already destroyed; `destroyRef` removes it. */
  registerTrack(part: SliderPart, destroyRef: DestroyRef): void {
    if (destroyRef.destroyed) {
      return;
    }

    if (this.#track() !== null) {
      throw new Error("Slider supports only one mounted track.");
    }

    this.#track.set(part);
    destroyRef.onDestroy(() => {
      if (this.#track() === part) {
        this.#track.set(null);
        // A drag never outlives the Track it captured on.
        this.#end(false);
      }
    });
  }

  /**
   * Registers a Thumb from its `ngOnInit`, unless its view is already destroyed; `destroyRef`
   * removes it. A single value takes one Thumb; several values take any number.
   */
  registerThumb(part: SliderPart, destroyRef: DestroyRef): void {
    if (destroyRef.destroyed) {
      return;
    }

    if (this.kind === "one" && this.#registrations().length > 0) {
      throw new Error("Slider supports only one mounted thumb.");
    }

    this.#registrations.update((parts) => [...parts, part]);
    destroyRef.onDestroy(() => {
      const remaining: SliderPart[] = [];

      for (const registered of this.#registrations()) {
        if (registered !== part) {
          remaining.push(registered);
        }
      }

      this.#registrations.set(remaining);

      // A drag never outlives the Thumb it moves; a single value's drag ends with its Thumb.
      const isMoved = this.kind === "one" || this.#gesture()?.thumb === part;

      if (isMoved) {
        this.#end(false);
      }
    });
  }

  /** The Thumb's index; -1 while it has no value. A single value's Thumb is always slot 0. */
  indexOf(part: SliderPart): number {
    return this.#index(part);
  }

  #index(part: SliderPart | null): number {
    if (this.kind === "one") {
      return 0;
    }

    if (part === null) {
      return -1;
    }

    const index = this.#thumbs().indexOf(part);

    if (index >= this.values().length) {
      return -1;
    }

    return index;
  }

  /** `aria-valuenow` of a slot: the value clamped to the range; under an invalid configuration, as it is. */
  now(index: number): number {
    const grid = this.#grid();
    const value = this.values()[index] ?? Number.NaN;

    if (grid === null) {
      return value;
    }

    return renderedValue(grid, value);
  }

  /** A slot's position in the range, 0–100; 0 under an invalid configuration. */
  percent(index: number): number {
    return this.percents()[index] ?? 0;
  }

  /**
   * `aria-valuemin` and `aria-valuemax` of a slot. A single value's are the configured bounds. On
   * a valid grid, a slot among several reaches its run's ends and its own value, or only its own
   * value while its run is empty; under an invalid configuration, the bounds as configured.
   */
  bounds(index: number): readonly [number, number] {
    return this.#slots.bounds(index);
  }

  /**
   * The Signal Forms state bound on the root's element, or null without `[formField]`; read only
   * after the parts' `ngOnInit`, once Angular has set that binding.
   */
  formState(): FieldState<unknown> | null {
    return this.#binding?.state() ?? null;
  }

  /**
   * Focuses the Thumb: a single value's registered one; with several, the first Thumb in DOM
   * order that has a value and takes focus, ending once focus moved anywhere. Nothing while
   * disabled or destroyed.
   */
  focus(options?: FocusOptions): void {
    if (this.#destroyed || this.disabled()) {
      return;
    }

    this.#slots.focus(options);
  }

  /** Focus left the Thumb, or the root with several Thumbs. */
  left(): void {
    this.#touches.next();
  }

  /**
   * A key on a Thumb. Handled keys prevent their default, also when they write nothing: at a
   * bound or a neighbour, while readonly or under an invalid configuration. A replayed key is
   * applied once. A Thumb without a value ignores every key.
   */
  keydown(event: KeyboardEvent, thumb: SliderPart): void {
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

    const index = this.#index(thumb);

    if (index < 0) {
      return;
    }

    const action = keyAction(event.key, thumb.element, this.orientation() === "vertical");

    if (action === null) {
      return;
    }

    prevent(event);

    const grid = this.#grid();

    if (grid === null) {
      return;
    }

    const target = this.#keyValue(action, grid, index);

    if (target !== null && this.#write(index, target, false)) {
      this.#commit();
    }
  }

  /**
   * The value a key writes to a slot, or null. Among several values, an arrow or Page key moves
   * toward its target within the slot's run, only in its own direction; Home and End move to the
   * run's ends, which repairs a crossed or off-grid value.
   */
  #keyValue(action: SliderKeyAction, grid: SliderGrid, index: number): number | null {
    const now = this.now(index);
    const target = keyTarget(action, grid, now, this.#slots);
    const run = this.#run(index);

    if (target === null || run === null) {
      return null;
    }

    if (action === "first") {
      return run.low;
    }

    if (action === "last") {
      return run.high;
    }

    const value = clampToRun(target, run);
    const isUp = action === "next" || action === "pageUp";
    const isAhead = (isUp && value > now) || (!isUp && value < now);

    if (!isAhead) {
      return null;
    }

    return value;
  }

  /**
   * A press on a Track. A live primary press focuses a Thumb and, while writes apply, captures
   * the pointer for a drag; on the Track it moves that Thumb to the pointer, on a Thumb it keeps
   * the grab offset. While another pointer's drag still holds its capture, a press is ignored, so
   * that drag goes on and commits at its own end; a drag whose capture is already gone ends first.
   * A replayed press is applied once, without a drag: it focuses the Thumb and moves it to the
   * press point unless it was on a Thumb or is pending. A press on Thumbs stacked at one position,
   * or on the Track where the stack's Thumb nearest to the pointer can't move, is pending: it
   * writes nothing, and its drag's first move away picks the stack's Thumb that can move that way.
   * A single Thumb that can't move isn't pending.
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

    const choice = this.#pressed(event, track);

    if (choice === null) {
      return;
    }

    const lastGesture = this.#lastGesture;

    choice.thumb?.element.focus({ preventScroll: true });

    // Focus listeners run synchronously: Options signals and form state they write are read here,
    // while bindings and views they change apply only at the next change detection.
    if (
      this.#destroyed ||
      this.#track() !== track ||
      !this.#writable() ||
      this.#lastGesture !== lastGesture
    ) {
      return;
    }

    const index = this.#index(choice.thumb);

    if (index < 0) {
      return;
    }

    const axis = { vertical: this.orientation() === "vertical", rtl: rtl(track.element) };
    const at = coordinate(event, axis.vertical);
    let pending = choice.pending;
    let value: number | null = null;

    if (!choice.direct) {
      const candidate = this.#pointerValue(index, this.#pointerPosition(at, track, axis));
      const isStill = candidate === null || candidate === this.values()[index];

      if (pending === null && isStill && choice.thumb !== null) {
        pending = this.#slots.stuck(choice.thumb, index);
      }

      // A pending press never writes, live or replayed.
      if (pending === null) {
        value = candidate;
      }
    }

    if (!live) {
      // The replayed press is the whole gesture: its write is a finished edit.
      if (value !== null && this.#write(index, value, false)) {
        this.#commit();
      }

      return;
    }

    let offset = 0;

    if (choice.direct) {
      offset = at - this.#anchor(track, axis, index);
    }

    track.element.setPointerCapture(event.pointerId);
    this.#gestureWrote = false;
    this.#lastGesture += 1;
    this.#gesture.set({
      id: this.#lastGesture,
      track,
      pointerId: event.pointerId,
      thumb: choice.thumb,
      offset,
      pending,
      ...axis,
    });

    if (value !== null) {
      this.#write(index, value, true);
    }
  }

  /**
   * What a press focuses, chosen without writing, by the root's slots: the Thumb with a value it
   * landed in, if any, and the pointer's raw value, read only if the slots need it.
   */
  #pressed(event: PointerEvent, track: SliderPart): SliderPress | null {
    const target = event.target;
    let hit: SliderPart | undefined;

    for (const part of this.#paired()) {
      if (target instanceof Node && part.element.contains(target)) {
        hit = part;
        break;
      }
    }

    return this.#slots.press(hit, () => {
      const axis = { vertical: this.orientation() === "vertical", rtl: rtl(track.element) };

      return this.#pointerPosition(coordinate(event, axis.vertical), track, axis);
    });
  }

  /**
   * A pointer move over or captured by a Track: the drag's pointer writes the nearest allowed
   * value its Thumb may take; a pending press resolves once a move picks a Thumb that can move.
   */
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

    if (!this.#continues(gesture)) {
      return;
    }

    const at = coordinate(event, gesture.vertical) - gesture.offset;
    const pending = gesture.pending;

    if (pending === null) {
      this.#drag(gesture, at);

      return;
    }

    this.#movePending(gesture, pending, at);
  }

  /**
   * A move while pending: once the focused Thumb's value leaves the stack the press is an ordinary
   * drag of it; otherwise a move whose raw value and snapped value both lie on one side of the
   * stack hands the gesture to the stack's end Thumb on that side, focusing it first, if it can
   * write there. After that focus the move goes on only while the gesture and its pending press
   * are the ones it read, and re-applies these rules.
   */
  #movePending(gesture: SliderGesture, pending: SliderPending, at: number): void {
    if (this.now(this.#index(pending.thumb)) !== pending.position) {
      this.#dragAsIs(gesture, at);

      return;
    }

    let handoff = this.#handoff(gesture, pending, at);

    if (handoff === null) {
      return;
    }

    let owner = gesture;
    const element = handoff.thumb.element;

    if (element.ownerDocument.activeElement !== element) {
      element.focus({ preventScroll: true });

      const current = this.#gesture();

      if (current === null || current.id !== gesture.id || current.pending !== pending) {
        return;
      }

      if (!this.#continues(current)) {
        return;
      }

      if (this.now(this.#index(pending.thumb)) !== pending.position) {
        this.#dragAsIs(current, at);

        return;
      }

      const again = this.#handoff(current, pending, at);

      if (again === null || again.thumb !== handoff.thumb) {
        return;
      }

      handoff = again;
      owner = current;
    }

    this.#gesture.set({ ...owner, thumb: handoff.thumb, pending: null });
    this.#write(handoff.index, handoff.value, true);
  }

  /** The write a pending press resolves to at `at`, by the root's slots, or null. */
  #handoff(gesture: SliderGesture, pending: SliderPending, at: number): SliderHandoff | null {
    const position = this.#pointerPosition(at, gesture.track, gesture);

    if (position === null) {
      return null;
    }

    return this.#slots.handoff(pending, position);
  }

  /** Ends a pending press as an ordinary drag of the Thumb it focused. */
  #dragAsIs(gesture: SliderGesture, at: number): void {
    const drag = { ...gesture, pending: null };

    this.#gesture.set(drag);
    this.#drag(drag, at);
  }

  /** Writes the nearest allowed value the gesture's Thumb may take at `at`, if any. */
  #drag(gesture: SliderGesture, at: number): void {
    const index = this.#index(gesture.thumb);
    const value = this.#pointerValue(index, this.#pointerPosition(at, gesture.track, gesture));

    if (value !== null) {
      this.#write(index, value, true);
    }
  }

  /**
   * Whether a gesture's move may go on: it ends, committing if it wrote, after destruction,
   * without its Track, and once it is no longer live.
   */
  #continues(gesture: SliderGesture): boolean {
    // A new orientation usually resizes the Track: the press's offset and axis no longer apply.
    if (this.#destroyed || this.#track() !== gesture.track || !this.#live(gesture)) {
      this.#end(true);

      return false;
    }

    return true;
  }

  /**
   * Whether a drag still applies: user writes apply, the orientation is the one it pressed with
   * and its Thumb has a value.
   */
  #live(gesture: SliderGesture): boolean {
    const isOnPressAxis = gesture.vertical === (this.orientation() === "vertical");

    return this.#writable() && isOnPressAxis && this.#index(gesture.thumb) >= 0;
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

  /** Emits the effective value as it is, read once for every subscriber, unless the root is destroyed. */
  #commit(): void {
    if (!this.#destroyed) {
      this.#model.commit();
    }
  }

  /** The values a slot may take on a valid grid; null while there are none. */
  #run(index: number): SliderRun | null {
    return this.#slots.run(index);
  }

  /**
   * A slot's value's position on the Track along the axis, in client pixels: from the
   * viewport's left while horizontal, from its top while vertical.
   */
  #anchor(track: SliderPart, axis: SliderAxis, index: number): number {
    const rect = track.element.getBoundingClientRect();
    const grid = this.#grid();
    let position = 0;

    if (grid !== null) {
      position = fraction(grid, this.values()[index] ?? Number.NaN);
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
   * The pointer's position at the client coordinate `at` over the Track's border box, read now,
   * 0 at `min` and 1 at `max` and unclamped: from its start edge while horizontal, from its bottom
   * edge while vertical. Null for a Track without size or under an invalid configuration.
   */
  #pointerPosition(at: number, track: SliderPart, axis: SliderAxis): number | null {
    const rect = track.element.getBoundingClientRect();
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

    if (this.#grid() === null) {
      return null;
    }

    return position;
  }

  /**
   * The allowed value a pointer at `position` writes to a slot: snapped, then clamped into the
   * slot's run (the whole grid for a single value); null while the run is empty.
   */
  #pointerValue(index: number, position: number | null): number | null {
    const grid = this.#grid();

    if (grid === null || position === null) {
      return null;
    }

    const run = this.#run(index);

    if (run === null) {
      return null;
    }

    return this.#slots.pointerValue(grid, position, run);
  }

  /**
   * A user write to one slot: dropped after destruction, while disabled, while the root's
   * `[formField]` is readonly and under an invalid configuration, and when it equals the slot's
   * value. Returns whether it was admitted. A pointer write marks the drag as written before the
   * write's synchronous `valueChange` handlers run, so a drag they end still commits, once they
   * return. A write whose handlers throw out of the set drops that deferred commit.
   */
  #write(index: number, value: number, pointer: boolean): boolean {
    if (this.#destroyed || !this.#writable()) {
      return false;
    }

    if (this.values()[index] === value) {
      return false;
    }

    if (pointer) {
      this.#gestureWrote = true;
    }

    let returned = false;

    this.#writeDepth++;

    try {
      this.#model.write(index, value);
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
