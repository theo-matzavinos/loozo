import {
  DestroyRef,
  ElementRef,
  Injector,
  Service,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from "@angular/core";
import type { Signal, WritableSignal } from "@angular/core";
import { FORM_FIELD } from "@angular/forms/signals";
import { ɵdocumentOrder } from "@loozo/origami-ui/collection";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { Subject } from "rxjs";
import { OrigamiReorderListOptions } from "./reorder-list-options";
import { autoScrollDistance, dropNeighbour, mountedOrder, reorderedValue } from "./reorder-math";
import type { OrigamiReorderMessageEvent } from "./reorder-messages";
import { replayed } from "./replayed";

/** How far a pressed pointer travels before the press becomes a drag. */
const activationDistance = 4;

/** Whether `element` scrolls its block axis for the user: it overflows and `overflow-y` lets it. */
function scrollsVertically(element: Element): boolean {
  const overflow = getComputedStyle(element).overflowY;

  return (
    (overflow === "auto" || overflow === "scroll") && element.scrollHeight > element.clientHeight
  );
}

/** Whether `style` gives its element any containment, which stops overflow propagation. */
function isContained(style: CSSStyleDeclaration): boolean {
  const contains = style.contain !== "" && style.contain !== "none";

  return contains || (style.contentVisibility !== "" && style.contentVisibility !== "visible");
}

/**
 * Whether `<body>`'s overflow applies to the viewport instead of the body: the root's overflow is
 * `visible` on both axes and neither the root nor the body has any containment (CSS Overflow 3,
 * overflow propagation; CSS Containment 2).
 */
function bodyOverflowPropagates(document: Document): boolean {
  const body = document.body;

  if (body === null) {
    return false;
  }

  const root = getComputedStyle(document.documentElement);
  const isVisible = root.overflowX === "visible" && root.overflowY === "visible";

  return isVisible && !isContained(root) && !isContained(getComputedStyle(body));
}

/**
 * Whether the user may scroll `document`'s viewport: its `overflow-y`, the body's while the body's
 * overflow propagates to it, else the root's, isn't `hidden` or `clip`.
 */
function viewportScrolls(document: Document): boolean {
  const source = bodyOverflowPropagates(document) ? document.body : document.documentElement;
  const overflow = getComputedStyle(source).overflowY;

  return overflow !== "hidden" && overflow !== "clip";
}

/** An ancestor that clips its descendants' overflow, and on which axes. */
interface ClippingBox {
  readonly box: Element;
  readonly x: boolean;
  readonly y: boolean;
}

/**
 * Whether `style` makes its element the containing block of `position: fixed` descendants: a
 * transform, perspective, filter, layout or paint containment, or a `will-change` of one of them
 * (CSS Transforms 2, Filter Effects 1 and 2, CSS Containment 2, CSS Will Change 1). A query
 * container (`container-type`) applies only style and size containment, so it doesn't
 * (CSS Conditional 5).
 */
function holdsFixed(style: CSSStyleDeclaration): boolean {
  const isSet = (value: string) => value !== "" && value !== "none";

  return (
    isSet(style.transform) ||
    isSet(style.translate) ||
    isSet(style.rotate) ||
    isSet(style.scale) ||
    isSet(style.perspective) ||
    isSet(style.filter) ||
    isSet(style.backdropFilter) ||
    /\b(layout|paint|strict|content)\b/.test(style.contain) ||
    (style.contentVisibility !== "" && style.contentVisibility !== "visible") ||
    /\b(transform|translate|rotate|scale|perspective|filter|contain)\b/.test(style.willChange)
  );
}

/**
 * The ancestors of `element` on its containing-block chain, nearest first, with their computed
 * styles: the only ancestors whose overflow can clip or scroll it (CSS Overflow 3, overflow
 * clipping). A `position: fixed` box skips to the nearest ancestor that holds fixed descendants,
 * else leaves the document's boxes; an absolutely positioned one to the nearest positioned
 * ancestor or one that holds fixed descendants. A `display: contents` ancestor has no box.
 */
function* containingAncestors(
  element: Element,
): Generator<{ readonly box: Element; readonly style: CSSStyleDeclaration }> {
  let position = getComputedStyle(element).position;
  let box = element.parentElement;

  while (box !== null) {
    const style = getComputedStyle(box);
    const contains =
      position === "fixed"
        ? holdsFixed(style)
        : position !== "absolute" || style.position !== "static" || holdsFixed(style);

    if (contains && style.display !== "contents") {
      yield { box, style };
      position = style.position;
    }

    box = box.parentElement;
  }
}

/**
 * The ancestors of `element` that clip it, nearest first, each with the axes its overflow clips:
 * those below `<body>` on its containing-block chain (see `containingAncestors`), and `<body>`
 * itself when it's on that chain and its overflow doesn't propagate to the viewport.
 */
function clippingBoxes(element: Element): ClippingBox[] {
  const document = element.ownerDocument;
  const clips: ClippingBox[] = [];

  for (const { box, style } of containingAncestors(element)) {
    if (box === document.documentElement) {
      break;
    }

    if (box === document.body && bodyOverflowPropagates(document)) {
      break;
    }

    const x = style.overflowX !== "visible";
    const y = style.overflowY !== "visible";

    if (x || y) {
      clips.push({ box, x, y });
    }

    if (box === document.body) {
      break;
    }
  }

  return clips;
}

/** The ancestors of `element` that clip its block axis, nearest first (see `clippingBoxes`). */
function clippingAncestors(element: Element): Element[] {
  return clippingBoxes(element)
    .filter((clip) => clip.y)
    .map((clip) => clip.box);
}

/**
 * Whether the client point (`x`, `y`) is in the visible part of `element`'s border box: inside the
 * viewport, and inside every ancestor that clips it on each axis that ancestor clips (see
 * `clippingBoxes`).
 */
function isVisiblyInside(element: Element, x: number, y: number): boolean {
  const rect = element.getBoundingClientRect();
  const page = element.ownerDocument.documentElement;
  let left = Math.max(rect.left, 0);
  let top = Math.max(rect.top, 0);
  let right = Math.min(rect.right, page.clientWidth);
  let bottom = Math.min(rect.bottom, page.clientHeight);

  for (const clip of clippingBoxes(element)) {
    const box = clip.box.getBoundingClientRect();

    if (clip.x) {
      const inner = box.left + clip.box.clientLeft;

      left = Math.max(left, inner);
      right = Math.min(right, inner + clip.box.clientWidth);
    }

    if (clip.y) {
      const inner = box.top + clip.box.clientTop;

      top = Math.max(top, inner);
      bottom = Math.min(bottom, inner + clip.box.clientHeight);
    }
  }

  return x >= left && x <= right && y >= top && y <= bottom;
}

/** @internal An item value: a string, number or boolean, compared with `Object.is`. */
export type ReorderValue = string | number | boolean;

/** @internal An item's live readers, registered from its `ngOnInit` and removed with its view. */
export interface ReorderItemRecord {
  readonly element: HTMLElement;
  readonly value: Signal<ReorderValue>;
  /** The item's own `label`; null means its trimmed text, read when a message is built. */
  readonly label: Signal<string | null>;
  /** The item's own disabled policy, not the root's. */
  readonly disabled: Signal<boolean>;
  /** The item's Grip element while one is registered. */
  readonly grip: WritableSignal<HTMLElement | null>;
}

/** @internal What a grab or drag started from; a change of either identity cancels it. */
export interface ReorderSnapshot {
  readonly mounted: readonly ReorderItemRecord[];
  readonly registryVersion: object;
}

/** @internal A live keyboard grab or pointer drag. */
export interface ReorderSession {
  readonly mode: "keyboard" | "pointer";
  readonly item: ReorderItemRecord;
  /**
   * The root value's own entry the item matched when the session started, so State reads the
   * list's typed value, not the item's live, separately typed one.
   */
  readonly value: ReorderValue;
  /** The item's index in the mounted order when the session started. */
  readonly from: number;
  /** The final index the item would have if dropped now. */
  readonly slot: number;
  readonly snapshot: ReorderSnapshot;
  /** The item's label when the session started, for a message after the item unregistered. */
  readonly label: string;
  /** A pointer drag's translation of the item, in px, for `--og-reorder-offset`; 0 for a grab. */
  readonly offset: number;
}

/**
 * A pressed pointer on a Grip: pending until it travels `activationDistance`, then the drag of
 * its `session`. Owns the drag's native listeners and its animation frame.
 */
interface ReorderDrag {
  readonly record: ReorderItemRecord;
  readonly grip: HTMLElement;
  readonly pointerId: number;
  readonly pressX: number;
  readonly pressY: number;
  /** The item's top at the press, before any offset. */
  readonly pressTop: number;
  readonly snapshot: ReorderSnapshot;
  /** Removes the drag's native pointer and scroll listeners. */
  readonly listeners: AbortController;
  /** The activated drag's session; null while the press is pending. */
  session: ReorderSession | null;
  /** The latest pointer point, read again by every frame. */
  x: number;
  y: number;
  frame: number | null;
  /** The box the activated drag auto-scrolls, found at activation; null while pending or none. */
  scroller: Element | null;
  /** The scroller's ancestors that clip it, found with it. */
  clips: readonly Element[];
  /** The previous auto-scroll frame's time; null while the pointer is outside the edge zones. */
  scrolledAt: number | null;
  /** The fraction of a pixel the auto-scroll still owes. */
  owed: number;
}

/** @internal The Instructions part's registration: its live effective ID. */
export interface ReorderInstructionsRecord {
  readonly id: Signal<string>;
}

/** @internal Where a keyboard grab's slot goes: one step, or to either end. */
export type ReorderStep = "up" | "down" | "first" | "last";

/** @internal Nearest logical Reorder list owner. Not an application authoring API. */
@Service({ autoProvided: false })
export class ReorderContext {
  readonly #options = injectDeferred(OrigamiReorderListOptions);
  readonly #binding = inject(FORM_FIELD, { self: true, optional: true });
  readonly #items = signal<readonly ReorderItemRecord[]>([]);
  readonly #instructions = signal<ReorderInstructionsRecord | null>(null);
  readonly #session = signal<ReorderSession | null>(null);
  readonly #status = signal("");
  readonly #touches = new Subject<void>();
  readonly #injector = inject(Injector);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  #destroyed = false;
  /** Incremented per commit; only the latest commit's after-render callback acts. */
  #moveToken = 0;
  /** The latest commit's token until its after-render callback runs; null otherwise. */
  #restoring: number | null = null;
  /** A focusout with no target seen while restoring, settled by the after-render callback. */
  #deferredTouch = false;
  /** Incremented per announcement, so a formatter's nested announcement supersedes its caller's. */
  #feedback = 0;
  /** The pressed pointer, pending or dragging; null otherwise. */
  #drag: ReorderDrag | null = null;
  /** The trailing-click latch armed by an activated drag's end; null otherwise. */
  #latch: AbortController | null = null;

  readonly value = computed(() => this.#options().value());
  readonly disabled = computed(() => this.#options().disabled());
  readonly messages = computed(() => this.#options().messages());
  /** The bound field's `readonly()`; false without `[formField]` on the root's element. */
  readonly readonly = computed(() => this.#binding?.state().readonly() ?? false);
  /**
   * User moves are dropped: the root is disabled, or its bound field is readonly or disabled. The
   * field's `disabled()` is read live because `[formField]` writes the root's `disabled` input only
   * at the next update pass, after a same-turn handler may already have disabled the field.
   */
  readonly blocked = computed(
    () => this.disabled() || this.readonly() || (this.#binding?.state().disabled() ?? false),
  );
  /**
   * The effective value filtered to values that have a registered item, in the value's order,
   * each mapped to its record: the items a move counts positions and slots over.
   */
  readonly mounted = computed<readonly ReorderItemRecord[]>(() =>
    mountedOrder(this.value(), this.#items(), (record) => record.value()),
  );
  /**
   * A fresh token whenever an item registers or unregisters, a registered item's value changes,
   * a Grip registers or unregisters, or the Instructions registration changes.
   */
  readonly registryVersion = computed(() => {
    for (const record of this.#items()) {
      record.value();
      record.grip();
    }

    this.#instructions();

    return {};
  });
  /** The registered Instructions' effective ID, or null while there is none. */
  readonly instructionsId = computed(() => this.#instructions()?.id() ?? null);
  /** The live grab or drag, or null. */
  readonly session = this.#session.asReadonly();
  /**
   * The session while it still holds: its snapshot is current and its item may still move. In the
   * same turn as a change, before the cancel effect runs, a stale session already reads null.
   */
  readonly activeSession = computed(() => {
    const session = this.#session();

    if (session === null || !this.#current(session.snapshot) || !this.#movable(session.item)) {
      return null;
    }

    return session;
  });
  /** Where the active session would land: the item beside its slot and the side, or null. */
  readonly #drop = computed(() => {
    const session = this.activeSession();

    if (session === null) {
      return null;
    }

    return dropNeighbour(session.snapshot.mounted, session.item, session.slot);
  });
  /** The active pointer drag's session, or null: a pending press isn't a drag. */
  readonly dragging = computed(() => {
    const session = this.activeSession();

    if (session === null || session.mode !== "pointer") {
      return null;
    }

    return session;
  });
  /** The latest message for Status; empty until the first one. */
  readonly status = this.#status.asReadonly();
  /** Emits synchronously when focus leaves the root's element. */
  readonly touches = this.#touches.asObservable();

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.#destroyed = true;
      this.#endSession();
      this.#endDrag();
      this.#clearLatch();
      this.#touches.complete();
    });

    // A grab or drag whose list, item or permissions changed underneath ends without a write.
    effect(() => {
      const session = this.#session();

      if (session !== null && this.activeSession() === null) {
        untracked(() => this.cancel("changed"));
      }
    });
  }

  /**
   * Registers the Instructions part from its `ngOnInit`, unless its view is already destroyed;
   * `destroyRef` removes exactly this registration. A second Instructions in one list throws.
   */
  registerInstructions(record: ReorderInstructionsRecord, destroyRef: DestroyRef): void {
    if (destroyRef.destroyed) {
      return;
    }

    if (this.#instructions() !== null) {
      throw new Error("A Reorder list has one ogReorderInstructions.");
    }

    this.#instructions.set(record);
    destroyRef.onDestroy(() => {
      if (this.#instructions() === record) {
        this.#instructions.set(null);
      }
    });
  }

  /**
   * Registers an item's Grip from the Grip's `ngOnInit`, unless its view is already destroyed;
   * `destroyRef` clears it while the item still holds this Grip. A second Grip in one item throws.
   */
  registerGrip(record: ReorderItemRecord, grip: HTMLElement, destroyRef: DestroyRef): void {
    if (destroyRef.destroyed) {
      return;
    }

    if (record.grip() !== null) {
      throw new Error("A Reorder item has one ogReorderGrip.");
    }

    record.grip.set(grip);
    destroyRef.onDestroy(() => {
      if (record.grip() === grip) {
        record.grip.set(null);
      }
    });
  }

  /**
   * Starts a keyboard grab of `record`, if it may move: the session starts at its own slot and
   * Status announces `grabbed`. A live session of another item ends first.
   */
  grab(record: ReorderItemRecord): void {
    if (this.#session() !== null) {
      this.cancel("user");
    }

    if (!this.canMove(record)) {
      return;
    }

    const mounted = this.mounted();
    const from = mounted.indexOf(record);
    const value = this.#entry(record);

    if (value === null) {
      return;
    }

    const next: ReorderSession = {
      mode: "keyboard",
      item: record,
      value,
      from,
      slot: from,
      snapshot: { mounted, registryVersion: this.registryVersion() },
      label: this.#label(record),
      offset: 0,
    };

    this.#session.set(next);
    this.#announce(
      () => this.messages().grabbed(this.#event(record, from, from)),
      () => this.#holdsKeyboard(next),
    );
  }

  /**
   * Moves a keyboard grab's slot one step or to an end, clamped to the mounted order. A change
   * announces `moved` and scrolls the item the slot lands beside into view, or the item itself back
   * at its own slot; a stale session cancels instead. A `moved` formatter that ends or changes the
   * session takes over: nothing is announced or scrolled for this step.
   */
  step(record: ReorderItemRecord, step: ReorderStep): void {
    const session = this.#session();

    if (session === null || session.item !== record) {
      return;
    }

    if (this.activeSession() === null) {
      this.cancel("changed");

      return;
    }

    const last = session.snapshot.mounted.length - 1;
    let slot = session.slot;

    if (step === "up") {
      slot = Math.max(0, slot - 1);
    } else if (step === "down") {
      slot = Math.min(last, slot + 1);
    } else if (step === "first") {
      slot = 0;
    } else {
      slot = last;
    }

    if (slot === session.slot) {
      return;
    }

    const next: ReorderSession = { ...session, slot };

    this.#session.set(next);

    const published = this.#announce(
      () => this.messages().moved(this.#event(record, slot, session.from)),
      () => this.#holdsKeyboard(next),
    );

    if (!published) {
      return;
    }

    const target = dropNeighbour(session.snapshot.mounted, record, slot)?.item ?? record;

    target.element.scrollIntoView({ block: "nearest" });
  }

  /** Where a grab or drag would land, for `data-drop`: before or after which item, or null. */
  dropMark(record: ReorderItemRecord): "before" | "after" | null {
    const drop = this.#drop();

    if (drop === null || drop.item !== record) {
      return null;
    }

    return drop.side;
  }

  /**
   * Registers an item from its `ngOnInit`, unless its view is already destroyed; `destroyRef`
   * removes exactly this record.
   */
  register(record: ReorderItemRecord, destroyRef: DestroyRef): void {
    if (destroyRef.destroyed) {
      return;
    }

    this.#items.update((items) => [...items, record]);
    destroyRef.onDestroy(() => {
      const remaining: ReorderItemRecord[] = [];

      for (const registered of this.#items()) {
        if (registered !== record) {
          remaining.push(registered);
        }
      }

      this.#items.set(remaining);
    });
  }

  /**
   * Whether a user may move the item now: the root is alive and not blocked, the item is enabled
   * and its value has a place in the mounted order.
   */
  canMove(record: ReorderItemRecord): boolean {
    if (this.#destroyed || this.blocked() || record.disabled()) {
      return false;
    }

    return this.mounted().includes(record);
  }

  /**
   * Focuses the first item's Grip, in the mounted order, whose item a user may move. Does nothing
   * while there is none.
   * @param options - Passed to the Grip's native `focus()`.
   */
  focus(options?: FocusOptions): void {
    for (const record of this.mounted()) {
      const grip = record.grip();

      if (grip && this.canMove(record)) {
        grip.focus(options);

        return;
      }
    }
  }

  /**
   * Focus left the root's element. A focusout with no target during a commit's re-render (the
   * engine drops focus to `body` while Angular moves the keyed rows) waits for the after-render
   * callback, which either restores focus or emits it once.
   * @param target - The focusout's `relatedTarget`, already known to be outside the root.
   */
  left(target: EventTarget | null): void {
    if (this.#destroyed) {
      return;
    }

    if (target === null && this.#restoring !== null) {
      this.#deferredTouch = true;

      return;
    }

    // A real exit supersedes a held-back transient one: it's one departure, notified once.
    this.#deferredTouch = false;
    this.#touches.next();
  }

  /**
   * The one write path of every completed move: a Move click, a keyboard drop and a pointer drop.
   * Checks eligibility at event time, ends a live session, then writes the new value once. After
   * the render that applies it, the latest commit announces where the item settled (see
   * `#settle`), puts focus back on `actor` if the re-render dropped it to `body`, and scrolls
   * `actor` into view while it has focus.
   * @param record - The moved item.
   * @param slot - Its final index in the mounted order.
   * @param actor - The Grip or Move button that acted, which gets focus back.
   */
  commit(record: ReorderItemRecord, slot: number, actor: HTMLElement): void {
    const session = this.#session();
    const isSessionDrop = session !== null && session.item === record;

    if (isSessionDrop && !this.#current(session.snapshot)) {
      this.cancel("changed");

      return;
    }

    if (!this.canMove(record)) {
      if (session !== null) {
        this.cancel("changed");
      }

      return;
    }

    const mounted = this.mounted();
    const from = mounted.indexOf(record);

    this.#endSession();

    const mountedValues = mounted.map((entry) => entry.value());
    const next = reorderedValue(this.value(), mountedValues, record.value(), slot);

    if (next === null) {
      if (isSessionDrop) {
        this.#announce(() =>
          this.messages().canceled({ ...this.#event(record, from, from), reason: "user" }),
        );
        // The list may have scrolled away while grabbed; a Grip that still has focus shows again.
        this.reveal(actor);
      }

      return;
    }

    this.#moveToken++;

    const token = this.#moveToken;
    // An announcement after this one, from a `valueChange` listener or the render, is newer than
    // the drop: `dropped` doesn't overwrite it.
    const feedback = this.#feedback;

    this.#restoring = token;

    try {
      this.#options().value.set(next);
    } catch (error) {
      // A replacement signal may throw; nothing will render this move, so its touch window ends.
      this.#endRestore(token);

      throw error;
    }

    // A `valueChange` listener may destroy the list.
    if (this.#destroyed) {
      return;
    }

    // `mixedReadWrite` runs after every `write` callback, so where the row rendered and where focus
    // is are read as the consumer left them.
    afterNextRender(
      { mixedReadWrite: () => this.#settle(token, feedback, record, from, actor) },
      { injector: this.#injector },
    );
  }

  /**
   * Ends a live grab or drag without a write and announces `canceled`. A session that no longer
   * holds (see `activeSession`) ends with `changed` whatever `reason` asked for: its item didn't
   * return anywhere.
   */
  cancel(reason: "user" | "changed"): void {
    const session = this.#session();

    if (session === null) {
      return;
    }

    const effective = this.activeSession() === null ? "changed" : reason;

    this.#endSession();
    this.#announce(() => {
      const from = session.from;
      // A removed item's Options may be torn down: name it as it was named when picked up.
      const isRegistered = this.#items().includes(session.item);
      const label = isRegistered ? this.#label(session.item) : session.label;
      const event = this.#event(session.item, from, from, this.mounted().length, label);

      return this.messages().canceled({ ...event, reason: effective });
    });
  }

  /**
   * A press on a Grip. A live primary press of a registered Grip whose item may move, with no
   * grab or drag in progress, focuses the Grip and captures the pointer: the press is pending, and
   * becomes a drag once the pointer travels `activationDistance`. The focus runs listeners
   * synchronously, so the press is checked again after it. A replayed press does nothing.
   */
  press(event: PointerEvent, record: ReorderItemRecord, grip: HTMLElement): void {
    if (replayed(event) || event.button !== 0 || !event.isPrimary) {
      return;
    }

    // The next press ends a trailing-click latch.
    this.#clearLatch();

    const current = this.#drag;

    if (current !== null) {
      if (current.grip.hasPointerCapture(current.pointerId)) {
        return;
      }

      // Its pointer lost capture without its `lostpointercapture` yet.
      this.#abandon(current, false, "user");
    }

    if (!this.#pressable(record, grip)) {
      return;
    }

    event.preventDefault();
    grip.focus({ preventScroll: true });

    const isFocused = grip.ownerDocument.activeElement === grip;

    if (!isFocused || !this.#pressable(record, grip)) {
      return;
    }

    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    const drag: ReorderDrag = {
      record,
      grip,
      pointerId: event.pointerId,
      pressX: event.clientX,
      pressY: event.clientY,
      pressTop: record.element.getBoundingClientRect().top,
      snapshot: { mounted: this.mounted(), registryVersion: this.registryVersion() },
      listeners,
      session: null,
      x: event.clientX,
      y: event.clientY,
      frame: null,
      scroller: null,
      clips: [],
      scrolledAt: null,
      owed: 0,
    };
    // A dispatched press can name a pointer the engine doesn't have (capture throws) or one whose buttons are
    // all up (capture is refused silently); either way nothing starts.
    try {
      grip.setPointerCapture(event.pointerId);
    } catch {
      return;
    }
    if (!grip.hasPointerCapture(event.pointerId)) {
      return;
    }

    grip.addEventListener("pointermove", (moved) => this.#move(moved, drag), options);
    grip.addEventListener("pointerup", (up) => this.#up(up, drag), options);
    grip.addEventListener(
      "pointercancel",
      (canceled) => {
        // A canceled pointer sends no click.
        if (this.#drag === drag && canceled.pointerId === drag.pointerId) {
          this.#abandon(drag, true, "user");
        }
      },
      options,
    );
    grip.addEventListener(
      "lostpointercapture",
      (lost) => {
        if (this.#drag === drag && lost.pointerId === drag.pointerId) {
          this.#abandon(drag, false, "user");
        }
      },
      options,
    );
    // A Grip taken out of the document without being destroyed loses capture at the document, not
    // at the Grip, and its other listeners hear nothing more: the drag ends as a change underneath.
    grip.ownerDocument.addEventListener(
      "lostpointercapture",
      (lost) => {
        // Only a loss fired at the document itself: another element's loss bubbles here too.
        const isDetached = lost.target === grip.ownerDocument;

        if (this.#drag === drag && lost.pointerId === drag.pointerId && isDetached) {
          this.#abandon(drag, false, "changed");
        }
      },
      options,
    );
    this.#drag = drag;
  }

  /**
   * Ends a pending or active drag on a Grip that is being destroyed, without a write: the Grip's
   * removal is a change underneath, whatever its registration says yet.
   */
  releaseGrip(grip: HTMLElement): void {
    const drag = this.#drag;

    if (drag !== null && drag.grip === grip) {
      this.#abandon(drag, false, "changed");
    }
  }

  /** Whether a press may start a drag: the list is live, idle, and `grip` is `record`'s Grip. */
  #pressable(record: ReorderItemRecord, grip: HTMLElement): boolean {
    return (
      this.#session() === null &&
      this.#drag === null &&
      record.grip() === grip &&
      grip.isConnected &&
      this.canMove(record)
    );
  }

  /**
   * A move of the drag's pointer. A move without the primary button ends the drag as a cancel; a
   * pending press activates once the pointer travels far enough; an active drag measures in the
   * next animation frame.
   */
  #move(event: PointerEvent, drag: ReorderDrag): void {
    if (this.#drag !== drag || event.pointerId !== drag.pointerId) {
      return;
    }

    // Releasing the primary button while another is held sends no `pointerup`, only this move.
    if ((event.buttons & 1) === 0) {
      this.#abandon(drag, true, "user");

      return;
    }

    drag.x = event.clientX;
    drag.y = event.clientY;

    if (drag.session === null) {
      // A pending press that no longer holds ends silently and gives its capture back.
      if (!this.#pendingHolds(drag)) {
        this.#release(drag, false);

        return;
      }

      const travel = Math.hypot(drag.x - drag.pressX, drag.y - drag.pressY);

      if (travel >= activationDistance) {
        this.#activate(drag);
      }

      return;
    }

    this.#schedule(drag);
  }

  /** Whether a pending press may still become a drag: nothing it pressed on has changed. */
  #pendingHolds(drag: ReorderDrag): boolean {
    const isCurrent = this.#current(drag.snapshot) && drag.record.grip() === drag.grip;

    return isCurrent && this.canMove(drag.record) && this.#session() === null;
  }

  /**
   * Turns a pending press into a drag, unless the list, the item or its Grip changed since the
   * press: the session starts at the item's own slot, `data-dragging` is set and Status
   * announces `grabbed`. From now on a scroll anywhere measures again.
   */
  #activate(drag: ReorderDrag): void {
    const record = drag.record;
    const value = this.#entry(record);

    if (!this.#pendingHolds(drag) || value === null) {
      this.#release(drag, false);

      return;
    }

    const from = drag.snapshot.mounted.indexOf(record);
    const next: ReorderSession = {
      mode: "pointer",
      item: record,
      value,
      from,
      slot: from,
      snapshot: drag.snapshot,
      label: this.#label(record),
      offset: 0,
    };

    drag.session = next;
    drag.scroller = this.#scroller();
    drag.clips =
      drag.scroller === null || drag.scroller === drag.scroller.ownerDocument.scrollingElement
        ? []
        : clippingAncestors(drag.scroller);
    this.#session.set(next);
    drag.grip.ownerDocument.addEventListener("scroll", () => this.#schedule(drag), {
      capture: true,
      passive: true,
      signal: drag.listeners.signal,
    });
    this.#announce(
      () => this.messages().grabbed(this.#event(record, from, from)),
      () => this.activeSession() === next,
    );
    this.#schedule(drag);
  }

  /** Measures the active drag in the next animation frame, once however many events ask. */
  #schedule(drag: ReorderDrag): void {
    if (drag.frame !== null || this.#drag !== drag || drag.session === null) {
      return;
    }

    const view = drag.grip.ownerDocument.defaultView;

    if (view === null) {
      return;
    }

    drag.frame = view.requestAnimationFrame((time) => {
      drag.frame = null;
      this.#frame(drag, time);
    });
  }

  /**
   * One frame of an active drag: a stale session, or a Grip or row out of the document, cancels;
   * otherwise the scroller auto-scrolls
   * while the pointer is in an edge zone, then the offset and slot follow the latest pointer point
   * over live geometry, so they include that scroll, and a slot change announces `moved`. A frame
   * that scrolled asks for the next one.
   */
  #frame(drag: ReorderDrag, time: number): void {
    const session = this.#session();

    if (this.#drag !== drag || session === null || session !== drag.session) {
      return;
    }

    if (this.activeSession() !== session) {
      this.cancel("changed");

      return;
    }

    // A Grip or row taken out of the document without being destroyed loses capture only at the
    // next pointer event; a still pointer keeps scheduling frames, so the frame ends the drag.
    if (!drag.grip.isConnected || !session.item.element.isConnected) {
      this.#abandon(drag, false, "changed");

      return;
    }

    const isScrolling = this.#autoScroll(session, drag, time);
    const { slot, offset } = this.#measure(session, drag, drag.y);

    if (isScrolling) {
      this.#schedule(drag);
    }

    if (slot === session.slot && offset === session.offset) {
      return;
    }

    const next: ReorderSession = { ...session, slot, offset };

    drag.session = next;
    this.#session.set(next);

    if (slot !== session.slot) {
      this.#announce(
        () => this.messages().moved(this.#event(session.item, slot, session.from)),
        () => this.activeSession() === next,
      );
    }
  }

  /**
   * The box an activated drag auto-scrolls: the root if it scrolls vertically, else its nearest
   * ancestor below `<body>` on its containing-block chain (see `containingAncestors`) that does,
   * else `<body>` if it's on that chain and scrolls itself (its overflow doesn't propagate to the
   * viewport), else the document's scroller. None when the chain leaves the document through a
   * `position: fixed` box with no ancestor holding it: scrolling the page wouldn't move the list.
   */
  #scroller(): Element | null {
    const document = this.#element.ownerDocument;
    const page = document.scrollingElement;

    if (scrollsVertically(this.#element)) {
      return this.#element;
    }

    let box: Element = this.#element;
    let isEscaped = true;

    for (const ancestor of containingAncestors(this.#element)) {
      box = ancestor.box;

      if (box === page || box === document.body || box === document.documentElement) {
        isEscaped = false;
        break;
      }

      if (scrollsVertically(box)) {
        return box;
      }
    }

    // A chain that ends below `<body>` ends at a fixed box no ancestor holds (the viewport is its
    // containing block) or an absolute one under the initial containing block, which the page
    // scroller moves.
    if (isEscaped && getComputedStyle(box).position === "fixed") {
      return null;
    }

    // The body scrolls itself only while its overflow doesn't propagate: a root `visible` on both
    // axes hands the body's overflow to the viewport, and the page scroller covers that.
    const body = document.body;
    const isOwnScroller = !bodyOverflowPropagates(document) && scrollsVertically(body);

    if (box === body && body !== page && isOwnScroller) {
      return body;
    }

    return page;
  }

  /**
   * Scrolls the drag's scroller one frame's worth toward the visible edge the pointer is within
   * `autoScrollZone` of, its edges clipped by its clipping ancestors and the viewport, until the
   * list's last other item (or first, going up) is fully in view or the scroller can't move: the
   * last step goes no further than that item's edge, rounded up to whole pixels. Whole pixels
   * only, owing the rest; nothing while no part of the scroller is visible. The list's end, not the scroller's, bounds it: the dragged item's own translation
   * extends the scroll range as it scrolls, so that range never ends.
   * @returns Whether to keep going: the pointer is in a zone and the last scroll moved the box.
   */
  #autoScroll(session: ReorderSession, drag: ReorderDrag, time: number): boolean {
    const scroller = drag.scroller;

    if (scroller === null) {
      return false;
    }

    const isPage = scroller === scroller.ownerDocument.scrollingElement;

    // A lock can come during the drag, as when a modal Dialog opens: read it every frame.
    if (isPage ? !viewportScrolls(scroller.ownerDocument) : !scrollsVertically(scroller)) {
      drag.scrolledAt = null;
      drag.owed = 0;

      return false;
    }

    const viewport = scroller.ownerDocument.documentElement.clientHeight;
    let top = 0;
    let bottom = viewport;

    if (!isPage) {
      const rect = scroller.getBoundingClientRect();
      const inner = rect.top + scroller.clientTop;

      top = Math.max(top, inner);
      bottom = Math.min(bottom, inner + scroller.clientHeight);
    }

    for (const clip of drag.clips) {
      const inner = clip.getBoundingClientRect().top + clip.clientTop;

      top = Math.max(top, inner);
      bottom = Math.min(bottom, inner + clip.clientHeight);
    }

    if (bottom <= top) {
      drag.scrolledAt = null;
      drag.owed = 0;

      return false;
    }

    const toTop = drag.y - top;
    const toBottom = bottom - drag.y;
    const isUp = toTop < toBottom;
    const elapsed = drag.scrolledAt === null ? 16 : time - drag.scrolledAt;
    const distance = autoScrollDistance(Math.min(toTop, toBottom), elapsed);
    const others = session.snapshot.mounted.filter((record) => record !== session.item);
    const end = others.at(isUp ? 0 : -1)?.element.getBoundingClientRect();
    const remaining = end === undefined ? 0 : Math.ceil(isUp ? top - end.top : end.bottom - bottom);

    if (distance === 0 || remaining <= 0) {
      drag.scrolledAt = null;
      drag.owed = 0;

      return false;
    }

    drag.scrolledAt = time;
    drag.owed += distance;

    const step = Math.min(Math.floor(drag.owed), remaining);

    if (step === 0) {
      return true;
    }

    drag.owed -= step;

    const before = scroller.scrollTop;

    scroller.scrollBy({ top: isUp ? -step : step, behavior: "instant" });

    if (scroller.scrollTop === before) {
      // At the scroller's end: a later pointer move tries again.
      drag.scrolledAt = null;
      drag.owed = 0;

      return false;
    }

    return true;
  }

  /**
   * Where the dragged item is at pointer `y`, from live geometry: its offset is the pointer's
   * travel since the press less its own layout movement since then (a scroll moves it too), and
   * its slot counts the other items whose midpoint is above `y`.
   */
  #measure(
    session: ReorderSession,
    drag: ReorderDrag,
    y: number,
  ): { readonly slot: number; readonly offset: number } {
    const element = session.item.element;
    const applied = Number.parseFloat(element.style.getPropertyValue("--og-reorder-offset"));
    let top = element.getBoundingClientRect().top;

    if (Number.isFinite(applied)) {
      top -= applied;
    }

    const offset = y - drag.pressY - (top - drag.pressTop);
    let slot = 0;

    for (const other of session.snapshot.mounted) {
      if (other === session.item) {
        continue;
      }

      const rect = other.element.getBoundingClientRect();

      if (rect.top + rect.height / 2 < y) {
        slot++;
      }
    }

    return { slot, offset };
  }

  /**
   * The drag's pointer came up. A pending press ends without a write. An active drag whose Grip or
   * row left the document cancels as `changed`; one released inside the visible part of the root's
   * border box (see `isVisiblyInside`) commits at the slot measured at the release point; elsewhere,
   * as below a pane that clips the list, it cancels.
   */
  #up(event: PointerEvent, drag: ReorderDrag): void {
    if (this.#drag !== drag || event.pointerId !== drag.pointerId) {
      return;
    }

    const session = drag.session;

    if (session === null || this.#session() !== session) {
      this.#release(drag, true);

      return;
    }

    // A listener earlier on the release's own dispatch path may have taken the Grip or the row out
    // of the document: its capture loss hasn't been processed yet, so the release checks.
    const isDetached = !drag.grip.isConnected || !session.item.element.isConnected;

    if (this.activeSession() !== session || isDetached) {
      this.#release(drag, true);
      this.cancel("changed");

      return;
    }

    if (!isVisiblyInside(this.#element, event.clientX, event.clientY)) {
      this.#release(drag, true);
      this.cancel("user");

      return;
    }

    const { slot } = this.#measure(session, drag, event.clientY);

    this.#release(drag, true);
    this.commit(session.item, slot, drag.grip);
  }

  /**
   * Ends `drag` and cancels its session with `reason` if that is still live.
   * @param released - Whether the drag's pointer is already up or canceled; see `#release`.
   */
  #abandon(drag: ReorderDrag, released: boolean, reason: "user" | "changed"): void {
    const session = drag.session;

    this.#release(drag, released);

    if (session !== null && this.#session() === session) {
      this.cancel(reason);
    }
  }

  /**
   * Ends `drag` without touching its session: removes its listeners and frame and releases its
   * capture; an activated drag arms the trailing-click latch.
   * @param released - Whether the drag's pointer is already up or canceled. Otherwise, as when a
   *   key or a change ends the drag mid-press, the latch waits for that pointer's release.
   */
  #release(drag: ReorderDrag, released: boolean): void {
    if (this.#drag !== drag) {
      return;
    }

    this.#drag = null;
    drag.listeners.abort();

    if (drag.frame !== null) {
      drag.grip.ownerDocument.defaultView?.cancelAnimationFrame(drag.frame);
      drag.frame = null;
    }

    if (drag.grip.hasPointerCapture(drag.pointerId)) {
      drag.grip.releasePointerCapture(drag.pointerId);
    }

    if (drag.session !== null && !this.#destroyed) {
      this.#armLatch(drag.grip, released ? null : drag.pointerId);
    }
  }

  /** Ends the live drag, if any, without announcing: its session already ended. */
  #endDrag(): void {
    const drag = this.#drag;

    if (drag !== null) {
      this.#release(drag, false);
    }
  }

  /**
   * After an activated drag ends, swallows the one trusted pointer `click` (`detail` above 0) the
   * engine sends to its Grip for that press, so it never reaches the Grip's own listeners; a
   * keyboard activation (`detail` 0) always passes. The latch ends after that click, at the next
   * `pointerdown`, or at the next task after the press's pointer is released: at once when it
   * already is, otherwise once `pointerId`'s `pointerup` or `pointercancel` arrives.
   */
  #armLatch(grip: HTMLElement, pointerId: number | null): void {
    this.#clearLatch();

    const latch = new AbortController();
    const document = grip.ownerDocument;
    const options = { capture: true, signal: latch.signal };
    const clear = (): void => {
      if (this.#latch === latch) {
        this.#clearLatch();
      }
    };

    document.addEventListener(
      "click",
      (event) => {
        const target = event.target;
        const isOnGrip = target instanceof Node && grip.contains(target);

        if (event.isTrusted && event.detail > 0 && isOnGrip) {
          event.preventDefault();
          event.stopImmediatePropagation();
          clear();
        }
      },
      options,
    );
    document.addEventListener("pointerdown", clear, options);

    let timer: ReturnType<typeof setTimeout> | null = null;
    const expire = (): void => {
      timer ??= setTimeout(clear, 0);
    };

    latch.signal.addEventListener("abort", () => {
      if (timer !== null) {
        clearTimeout(timer);
      }
    });

    if (pointerId === null) {
      expire();
    } else {
      const released = (event: PointerEvent): void => {
        if (event.pointerId === pointerId) {
          expire();
        }
      };

      document.addEventListener("pointerup", released, options);
      document.addEventListener("pointercancel", released, options);
    }

    this.#latch = latch;
  }

  #clearLatch(): void {
    const latch = this.#latch;

    this.#latch = null;
    latch?.abort();
  }

  /**
   * Whether a keyboard transition still owns its feedback after a formatter ran: `session` is the
   * active session, and its item's registered Grip has focus. A formatter that changed the list,
   * disabled the item or moved focus, even to nowhere, takes over.
   */
  #holdsKeyboard(session: ReorderSession): boolean {
    const grip = session.item.grip();

    if (this.activeSession() !== session || grip === null) {
      return false;
    }

    return grip.ownerDocument.activeElement === grip;
  }

  /** Scrolls `element` into view while it still has focus in a live list. */
  reveal(element: HTMLElement): void {
    const isFocused = element.ownerDocument.activeElement === element;

    if (!this.#destroyed && element.isConnected && isFocused) {
      element.scrollIntoView({ block: "nearest" });
    }
  }

  /**
   * Builds a message and sets Status, unless building it announced something newer, the list is
   * gone, or `holds` reads false afterwards: a formatter is consumer code that may cancel, grab
   * or move.
   * @returns Whether the message was published.
   */
  #announce(build: () => string, holds: () => boolean = () => true): boolean {
    this.#feedback++;

    const turn = this.#feedback;
    const message = build();

    if (this.#destroyed || turn !== this.#feedback || !holds()) {
      return false;
    }

    this.#status.set(message);

    return true;
  }

  #label(record: ReorderItemRecord): string {
    return record.label() ?? record.element.textContent?.trim() ?? "";
  }

  /** The root value's own entry for `record`'s value, matched with `Object.is`. */
  #entry(record: ReorderItemRecord): ReorderValue | null {
    const target = record.value();

    for (const entry of this.value()) {
      if (Object.is(entry, target)) {
        return entry;
      }
    }

    return null;
  }

  /** Whether the item may still move, as `canMove` without the mounted-order check. */
  #movable(record: ReorderItemRecord): boolean {
    return !this.#destroyed && !this.blocked() && !record.disabled();
  }

  #current(snapshot: ReorderSnapshot): boolean {
    return (
      this.mounted() === snapshot.mounted && this.registryVersion() === snapshot.registryVersion
    );
  }

  #endSession(): void {
    this.#session.set(null);
    // A drag ends with its session, whichever path ended it.
    this.#endDrag();
  }

  /**
   * The moved item's index among the participating items' elements in DOM order, read now; −1
   * when it's gone, and null when the commit is no longer the latest or the list is gone.
   */
  #renderedIndex(token: number, record: ReorderItemRecord): RenderedIndex | null {
    if (this.#destroyed || token !== this.#moveToken) {
      return null;
    }

    const elements: HTMLElement[] = [];

    for (const participant of this.mounted()) {
      elements.push(participant.element);
    }

    elements.sort(ɵdocumentOrder);

    return { index: elements.indexOf(record.element), total: elements.length };
  }

  /**
   * The latest commit's announcement and focus restoration. `feedback` is the announcement count
   * at the commit; a newer announcement keeps Status. The `dropped` formatter is consumer
   * code that may move focus, destroy the list or commit again, so focus, connection and the
   * token are read after it, right before focus is restored.
   */
  #settle(
    token: number,
    feedback: number,
    record: ReorderItemRecord,
    from: number,
    actor: HTMLElement,
  ): void {
    try {
      if (this.#destroyed || token !== this.#moveToken) {
        return;
      }

      // Where the row settled: still registered, in the document, at its index in DOM order. The
      // owner may answer the write with another order, and a `write` callback of this render or
      // the formatter may remove the row or restore the value.
      const settled = (): RenderedIndex | null => {
        const isPresent = this.#items().includes(record) && record.element.isConnected;
        const rendered = isPresent ? this.#renderedIndex(token, record) : null;

        return rendered !== null && rendered.index !== -1 ? rendered : null;
      };
      const rendered = settled();

      // Nothing announced since the commit. Status reports the settled outcome: `dropped` where the
      // row rendered, at `slot` or wherever the owner put it, or `canceled` as `changed` when the
      // owner put it back at its start. The formatter is consumer code, so the row is read again
      // before publishing.
      if (rendered !== null && feedback === this.#feedback) {
        const { index, total } = rendered;
        const event = this.#event(record, index, from, total);

        this.#announce(
          () =>
            index === from
              ? this.messages().canceled({ ...event, reason: "changed" })
              : this.messages().dropped(event),
          // The formatter may also render a changed list: what it was given must still hold.
          () => {
            const now = settled();

            return now?.index === index && now.total === total;
          },
        );
      }

      if (this.#destroyed || token !== this.#moveToken) {
        return;
      }

      const document = actor.ownerDocument;
      const active = document.activeElement;
      const focusLost = active === null || active === document.body;
      const actorAvailable =
        this.#items().includes(record) && record.element.isConnected && actor.isConnected;

      if (!actorAvailable) {
        return;
      }

      if (focusLost) {
        record.element.scrollIntoView({ block: "nearest" });
        actor.focus({ preventScroll: true });
      }

      // The render may have moved the focused actor out of view: a tall row dropped below a short
      // one keeps its place in the scroller while the short row moves above it.
      this.reveal(actor);
    } finally {
      this.#endRestore(token);
    }
  }

  /**
   * Ends `token`'s touch window, unless a newer commit owns it: a focusout it held back emits now
   * if focus ended outside the list or nowhere.
   */
  #endRestore(token: number): void {
    if (this.#restoring !== token) {
      return;
    }

    this.#restoring = null;

    const deferredTouch = this.#deferredTouch;

    this.#deferredTouch = false;

    if (deferredTouch && !this.#destroyed && !this.#holdsFocus()) {
      this.#touches.next();
    }
  }

  #holdsFocus(): boolean {
    const active = this.#element.ownerDocument.activeElement;

    if (active === null || active === this.#element.ownerDocument.body) {
      return false;
    }

    return this.#element.contains(active);
  }

  /** A message event for `record` at the 0-based `position`, started from the 0-based `from`. */
  #event(
    record: ReorderItemRecord,
    position: number,
    from: number,
    total = this.mounted().length,
    label = this.#label(record),
  ): OrigamiReorderMessageEvent {
    return {
      label,
      position: position + 1,
      total,
      from: from + 1,
    };
  }
}

interface RenderedIndex {
  /** The moved item's index among the participating items' elements in DOM order; −1 if gone. */
  readonly index: number;
  readonly total: number;
}
