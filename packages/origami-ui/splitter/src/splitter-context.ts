import {
  DestroyRef,
  ElementRef,
  Service,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from "@angular/core";
import type { Signal } from "@angular/core";
import { EventPhase } from "@angular/core/primitives/event-dispatch";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { Subject } from "rxjs";
import {
  canonicalSizes,
  dragTarget,
  layoutEntry,
  overlayLayout,
  reachFirst,
  reachLast,
  rendersCollapsed,
  restoreTarget,
  collapseTarget,
  stepTarget,
} from "./splitter-math";
import type { SplitterBounds, SplitterReach, SplitterSizes } from "./splitter-math";
import { OrigamiSplitterOptions } from "./splitter-options";
import type { OrigamiSplitterLayout, OrigamiSplitterOrientation } from "./splitter-options";

/** A registered panel, as its root and Handles read it. */
export interface SplitterPanelRecord {
  readonly element: HTMLElement;
  /** The panel's layout key: its `value`, else its `id`. */
  readonly key: Signal<string>;
  /** The effective DOM ID. */
  readonly id: Signal<string>;
  /** The effective size: the layout's own finite entry, else `defaultSize`, possibly non-finite. */
  readonly size: Signal<number>;
  readonly defaultSize: Signal<number>;
  readonly min: Signal<number>;
  readonly max: Signal<number>;
  readonly collapsible: Signal<boolean>;
  readonly collapsedSize: Signal<number>;
  /**
   * The size Enter restores first: the last expanded size the panel rendered, or the expanded
   * size a user write that collapsed it replaced, whichever came last; undefined before either.
   */
  readonly memory: number | undefined;
  /** Sets the restore memory; returns this write's revision, for `forget`. */
  remember(size: number): number;
  /** Puts back `previous` unless the memory was set again after the write of `revision`. */
  forget(revision: number, previous: number | undefined): void;
}

/** A panel's resize constraints, read now. */
export function panelBounds(panel: SplitterPanelRecord): SplitterBounds {
  return {
    min: panel.min(),
    max: panel.max(),
    collapsible: panel.collapsible(),
    collapsedSize: panel.collapsedSize(),
  };
}

/** A Handle's two adjacent panels, in DOM order. */
export interface SplitterPair {
  readonly before: SplitterPanelRecord;
  readonly after: SplitterPanelRecord;
}

/** A Handle's primary panel and the peer that takes the rest of their total. */
export interface SplitterSides {
  readonly primary: SplitterPanelRecord;
  readonly peer: SplitterPanelRecord;
}

/** A Handle, as its root's input handling reads it. */
export interface SplitterHandleRecord {
  readonly element: HTMLElement;
  /** Whether the Handle's view is destroyed. */
  readonly destroyed: boolean;
  readonly disabled: Signal<boolean>;
  /** Whether the primary panel is the one after the Handle. */
  readonly primaryAfter: Signal<boolean>;
  /** Its pair in DOM order; null while unpaired. */
  readonly pair: Signal<SplitterPair | null>;
  /** Its pair as primary and peer; null while unpaired. */
  readonly sides: Signal<SplitterSides | null>;
  readonly reach: Signal<SplitterReach>;
}

type SplitterKeyAction = "grow" | "shrink" | "first" | "last" | "toggle";

/**
 * Whether Angular is replaying an event that reached the server-rendered element before it
 * hydrated: from the early event contract (`EventPhase.REPLAY`) or from a deferred block's queue
 * (`Event.NONE`). A live listener always sees capturing, at-target or bubbling. The event's
 * default already happened and can't be prevented.
 */
function replayed(event: Event): boolean {
  return event.eventPhase === EventPhase.REPLAY || event.eventPhase === Event.NONE;
}

function rtl(element: HTMLElement): boolean {
  return getComputedStyle(element).direction === "rtl";
}

/**
 * Whether writing `target` keeps the pair as it renders at `current`: the same primary size and
 * the peer's collapsed state unchanged, so the peer's sizes differ at most by the residue of
 * reconstructing it from the total.
 */
function sameState(sides: SplitterSides, current: SplitterSizes, target: SplitterSizes): boolean {
  const peer = panelBounds(sides.peer);

  return (
    current.primary === target.primary &&
    rendersCollapsed(peer, current.peer) === rendersCollapsed(peer, target.peer)
  );
}

/** A live pointer drag on a Handle, measured at its press. */
interface SplitterDrag {
  readonly handle: SplitterHandleRecord;
  readonly pointerId: number;
  readonly pair: SplitterPair;
  /** The pair's sizes at the press, the drag's origin: moving back returns to them. */
  readonly before: number;
  readonly after: number;
  /** The pair's two border boxes along the axis at the press. */
  readonly pixels: number;
  /** The press's client coordinate along the axis. */
  readonly origin: number;
  readonly vertical: boolean;
  /** The root's computed direction at the press, ignored while vertical. */
  readonly rtl: boolean;
  /** Removes the drag's native move and end listeners. */
  readonly listeners: AbortController;
  /** The pair's sizes as the drag last saw or wrote them; anything else ends it. */
  lastBefore: number;
  lastAfter: number;
  /** Whether the drag made a user write; marked before the write's handlers run. */
  wrote: boolean;
}

/** The pointer's client coordinate along the axis. */
function coordinate(event: PointerEvent, vertical: boolean): number {
  if (vertical) {
    return event.clientY;
  }

  return event.clientX;
}

/** The panel registered on `element`, if any. */
function lookup(
  panels: ReadonlyMap<Element, SplitterPanelRecord>,
  element: Element | null,
): SplitterPanelRecord | undefined {
  if (element === null) {
    return undefined;
  }

  return panels.get(element);
}

/** An element's border-box length along the axis. */
function length(element: HTMLElement, vertical: boolean): number {
  const rect = element.getBoundingClientRect();

  if (vertical) {
    return rect.height;
  }

  return rect.width;
}

/**
 * The action of a key on a Handle, for the panel before it: the axis arrows move the line
 * physically, so in a right-to-left horizontal root ArrowRight shrinks the panel before it, which
 * sits on the right. Off-axis arrows aren't handled.
 */
function keyAction(key: string, vertical: boolean, root: HTMLElement): SplitterKeyAction | null {
  switch (key) {
    case "Home":
      return "first";
    case "End":
      return "last";
    case "Enter":
      return "toggle";
    case "ArrowDown":
    case "ArrowUp":
      if (!vertical) {
        return null;
      }

      if (key === "ArrowDown") {
        return "grow";
      }

      return "shrink";
    case "ArrowRight":
    case "ArrowLeft":
      if (vertical) {
        return null;
      }

      if ((key === "ArrowRight") !== rtl(root)) {
        return "grow";
      }

      return "shrink";
  }

  return null;
}

/**
 * @internal The Splitter's private owner: the effective layout and orientation, the registry of
 * its mounted panels, keyed by element, which its Handles pair from, the Handles' keys and the
 * live drag, the guarded user write and the commit that ends a user edit.
 */
@Service({ autoProvided: false })
export class SplitterContext {
  readonly #options = injectDeferred(OrigamiSplitterOptions);
  readonly #panels = signal<ReadonlyMap<Element, SplitterPanelRecord>>(new Map());
  /** The root's element: its computed `direction` decides which way a horizontal drag runs. */
  readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** The layout as the Options hold it, never normalized. */
  readonly layout = computed(() => this.#options().layout());
  /** `vertical` only for `vertical`; any other value, such as an untyped string, is horizontal. */
  readonly orientation = computed<OrigamiSplitterOrientation>(() => {
    if (this.#options().orientation() === "vertical") {
      return "vertical";
    }

    return "horizontal";
  });
  readonly keyboardStep = computed(() => this.#options().keyboardStep());
  /**
   * The layout's own entries overlaid with every mounted panel's effective size, as it is, a
   * non-finite one included: what a user write sets and a commit carries, so unmounted panels'
   * entries survive a save.
   */
  readonly effectiveLayout: Signal<OrigamiSplitterLayout> = computed(() => {
    const sizes: (readonly [string, number])[] = [];

    for (const panel of this.#panels().values()) {
      sizes.push([panel.key(), panel.size()]);
    }

    return overlayLayout(this.layout(), sizes);
  });
  readonly #drag = signal<SplitterDrag | null>(null);
  readonly #commits = new Subject<OrigamiSplitterLayout>();
  #destroyed = false;
  /** How many user writes are running their `layoutChange` handlers, nested ones included. */
  #writeDepth = 0;
  /** The drags that wrote and ended inside a write's handlers; the outermost write commits each. */
  readonly #endedInWrite: SplitterDrag[] = [];

  /** Whether a pointer drag is live. */
  readonly dragging = computed(() => this.#drag() !== null);
  /** The Handle a live drag runs on. */
  readonly draggingHandle = computed(() => this.#drag()?.handle ?? null);
  /**
   * Emits the effective layout synchronously when a user edit ends: after each key that wrote,
   * and when a drag that wrote ends other than by destruction. Completes when the root is
   * destroyed.
   */
  readonly commits = this.#commits.asObservable();

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.#destroyed = true;
      this.#end(false);
      // Stops a delivery already under way, such as one whose handler destroyed the root.
      this.#commits.complete();
    });
    // A drag ends at the first change detection once its Handle is disabled or unpaired, the
    // orientation changes or another writer changed its pair's sizes; moves check the same.
    effect(() => {
      const drag = this.#drag();

      if (drag !== null && this.#stale(drag)) {
        untracked(() => this.#end(true));
      }
    });
  }

  /** The layout's own finite entry for `key`, else undefined. */
  entry(key: string): number | undefined {
    return layoutEntry(this.layout(), key);
  }

  /**
   * The registered panels on either side of a Handle's element: its previous and next element
   * siblings, both panels of this root, or null. Re-read whenever the registry changes, also for
   * a Handle with no element on either side yet; a DOM move that changes no registration isn't
   * observed.
   */
  pair(handle: HTMLElement): SplitterPair | null {
    const panels = this.#panels();
    const before = lookup(panels, handle.previousElementSibling);
    const after = lookup(panels, handle.nextElementSibling);

    if (before === undefined || after === undefined) {
      return null;
    }

    return { before, after };
  }

  /**
   * A key on a Handle. Arrow keys along the axis move the line by the keyboard step; Home and End
   * give the primary panel its lowest and highest reachable size; Enter collapses an expanded
   * collapsible primary panel to its collapse point, and restores a collapsed one to the first of
   * its memory, `defaultSize` and `min` above its collapsed size, at the nearest reachable sizes
   * where it is expanded, else does nothing. Ignored with Alt, Ctrl, Meta or
   * Shift, once `defaultPrevented`, during IME composition, and while the Handle is disabled or
   * unpaired. A live handled key prevents its default even when it writes nothing; a replayed one
   * is applied once.
   */
  keydown(event: KeyboardEvent, handle: SplitterHandleRecord): void {
    if (
      this.#destroyed ||
      handle.disabled() ||
      event.defaultPrevented ||
      event.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    ) {
      return;
    }

    const sides = handle.sides();

    if (sides === null) {
      return;
    }

    const action = keyAction(event.key, this.orientation() === "vertical", this.element);

    if (action === null) {
      return;
    }

    if (!replayed(event)) {
      event.preventDefault();
    }

    // A held Enter toggles once: its repeats are handled and write nothing.
    if (action === "toggle" && event.repeat) {
      return;
    }

    const reach = handle.reach();
    let target: SplitterSizes | null;

    if (action === "first") {
      target = reachFirst(reach);
    } else if (action === "last") {
      target = reachLast(reach);
    } else if (action === "toggle") {
      const primary = sides.primary;
      const bounds = panelBounds(primary);

      if (rendersCollapsed(bounds, primary.size())) {
        target = restoreTarget(reach, bounds, [
          primary.memory ?? Number.NaN,
          primary.defaultSize(),
          primary.min(),
        ]);
      } else {
        target = collapseTarget(reach, bounds);
      }
    } else {
      // Growing the panel before the Handle grows the primary one unless it's the one after.
      const grows = (action === "grow") !== handle.primaryAfter();

      target = stepTarget(reach, sides.primary.size(), this.keyboardStep(), grows ? 1 : -1);
    }

    if (target !== null && this.#write(sides, target, null)) {
      this.#commit();
    }
  }

  /**
   * Whether a press on `handle` may start a drag: the root and the Handle are alive, the Handle's
   * element is connected, enabled and paired, and no drag is live.
   */
  #pressable(handle: SplitterHandleRecord): boolean {
    return (
      !this.#destroyed &&
      !handle.destroyed &&
      handle.element.isConnected &&
      !handle.disabled() &&
      handle.pair() !== null &&
      this.#drag() === null
    );
  }

  /**
   * A press on a Handle. A live primary press of a paired, enabled Handle focuses it, captures
   * the pointer and starts a drag, measured now; it writes nothing yet. While another pointer's
   * drag still holds its capture, a press is ignored; a drag whose capture is already gone ends
   * first. A replayed press does nothing. The old drag's commit and the focus run listeners
   * synchronously, which may destroy, disable or unpair the Handle, destroy the root or start
   * another drag, so the press is checked again after each.
   */
  press(event: PointerEvent, handle: SplitterHandleRecord): void {
    if (replayed(event) || event.button !== 0 || !event.isPrimary) {
      return;
    }

    const current = this.#drag();

    if (current !== null) {
      if (current.handle.element.hasPointerCapture(current.pointerId)) {
        return;
      }

      // The drag's pointer lost its capture without its `lostpointercapture` yet, as Firefox may
      // deliver it only before that pointer's next event.
      this.#end(true);
    }

    if (!this.#pressable(handle)) {
      return;
    }

    event.preventDefault();
    handle.element.focus({ preventScroll: true });

    if (!this.#pressable(handle)) {
      return;
    }

    const pair = handle.pair();

    if (pair === null) {
      return;
    }

    const vertical = this.orientation() === "vertical";
    const before = pair.before.size();
    const after = pair.after.size();
    const pixels = length(pair.before.element, vertical) + length(pair.after.element, vertical);

    if (!Number.isFinite(before + after) || before + after <= 0 || pixels <= 0) {
      return;
    }

    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    const drag: SplitterDrag = {
      handle,
      pointerId: event.pointerId,
      pair,
      before,
      after,
      pixels,
      origin: coordinate(event, vertical),
      vertical,
      rtl: !vertical && rtl(this.element),
      listeners,
      lastBefore: before,
      lastAfter: after,
      wrote: false,
    };
    const finish = (finished: PointerEvent): void => {
      if (this.#drag() === drag && finished.pointerId === drag.pointerId) {
        this.#end(true);
      }
    };

    handle.element.setPointerCapture(event.pointerId);
    handle.element.addEventListener("pointermove", (moved) => this.#move(moved, drag), options);
    handle.element.addEventListener("pointerup", finish, options);
    handle.element.addEventListener("pointercancel", finish, options);
    handle.element.addEventListener("lostpointercapture", finish, options);
    this.#drag.set(drag);
  }

  /** Ends the drag on a Handle that is being destroyed, without a commit. */
  releaseHandle(handle: SplitterHandleRecord): void {
    if (this.#drag()?.handle === handle) {
      this.#end(false);
    }
  }

  /**
   * A move of the drag's pointer: the pointer's distance from the press, in the pair's own
   * pixels, moves the line from where it was pressed, to the nearest reachable sizes. The
   * primary panel's size is its own press size plus the signed distance, and sizes that render
   * as the press sizes do are the press sizes exactly, so a drag back to the press point restores
   * them while they are reachable. A drag gone stale ends instead.
   */
  #move(event: PointerEvent, drag: SplitterDrag): void {
    if (this.#drag() !== drag || event.pointerId !== drag.pointerId) {
      return;
    }

    // Releasing the primary button while another is held sends no `pointerup`, only this move
    // without the primary bit: it ends the drag as a release does.
    if ((event.buttons & 1) === 0) {
      this.#end(true);

      return;
    }

    if (this.#stale(drag)) {
      this.#end(true);

      return;
    }

    const sides = drag.handle.sides();

    if (sides === null) {
      return;
    }

    let delta = coordinate(event, drag.vertical) - drag.origin;

    // In a right-to-left row the panel before the Handle sits on its right.
    if (drag.rtl) {
      delta = -delta;
    }

    // The distance moves the line: it grows the panel before the Handle and shrinks the one after.
    const moved = (delta * (drag.before + drag.after)) / drag.pixels;
    let start: SplitterSizes = { primary: drag.before, peer: drag.after };
    let primary = drag.before + moved;

    if (drag.handle.primaryAfter()) {
      start = { primary: drag.after, peer: drag.before };
      primary = drag.after - moved;
    }

    const reach = drag.handle.reach();
    let target = dragTarget(reach, primary);

    // Back at the press sizes' rendered state, the press sizes themselves, unless a write would
    // snap one of them to a bound.
    if (target !== null && sameState(sides, start, target) && canonicalSizes(reach, start)) {
      target = start;
    }

    if (target !== null) {
      this.#write(sides, target, drag);
    }
  }

  /**
   * Whether the drag no longer applies: its Handle is disabled or paired differently, the
   * orientation changed, or its pair's sizes aren't the ones it last saw or wrote.
   */
  #stale(drag: SplitterDrag): boolean {
    const pair = drag.handle.pair();

    return (
      drag.handle.disabled() ||
      pair === null ||
      pair.before !== drag.pair.before ||
      pair.after !== drag.pair.after ||
      (this.orientation() === "vertical") !== drag.vertical ||
      drag.pair.before.size() !== drag.lastBefore ||
      drag.pair.after.size() !== drag.lastAfter
    );
  }

  /**
   * Ends the live drag; with `commit`, a drag that wrote commits, after the handlers of a write in
   * progress if it ends inside them. Destruction ends it without a commit.
   */
  #end(commit: boolean): void {
    const drag = this.#drag();

    if (drag === null) {
      return;
    }

    this.#drag.set(null);
    drag.listeners.abort();

    if (drag.handle.element.hasPointerCapture(drag.pointerId)) {
      drag.handle.element.releasePointerCapture(drag.pointerId);
    }

    if (!commit || !drag.wrote) {
      return;
    }

    if (this.#writeDepth > 0) {
      this.#endedInWrite.push(drag);
    } else {
      this.#commit();
    }
  }

  /** Emits the effective layout as it is, unless the root is destroyed. */
  #commit(): void {
    if (!this.#destroyed) {
      this.#commits.next(this.effectiveLayout());
    }
  }

  /**
   * A user write: one `set` of the effective layout with the pair's new sizes over it. Dropped
   * after destruction and when it keeps the pair's rendered state (`sameState`): a write keeps
   * the pair's total, so the peer's size would differ only by a rounding residue. Returns
   * whether it was set. A drag's write marks the drag as written, with the sizes it sets, before
   * the write's synchronous `layoutChange` handlers run, so each drag they end commits once, when
   * they return, if it still has written: a nested write of its own that threw took the mark back.
   * A write whose handlers throw out of the set drops those deferred commits. A set
   * that leaves the layout as it was, such as through a replacement layout signal's `equal`,
   * leaves the drag expecting the sizes it had, so it goes on, and keeps the restore memory it
   * had; a different layout ends it. A set that throws and leaves the layout as it was also
   * leaves the drag unwritten by it, and an end during that set, from a drag's write or a key's,
   * commits what the drag wrote before it.
   */
  #write(sides: SplitterSides, target: SplitterSizes, drag: SplitterDrag | null): boolean {
    if (
      this.#destroyed ||
      sameState(sides, { primary: sides.primary.size(), peer: sides.peer.size() }, target)
    ) {
      return false;
    }

    // A panel this write collapses remembers the expanded size it replaces, rendered or not, from
    // before its handlers run.
    const remembered: (readonly [SplitterPanelRecord, number | undefined, number])[] = [];

    for (const [panel, size] of [
      [sides.primary, target.primary],
      [sides.peer, target.peer],
    ] as const) {
      const bounds = panelBounds(panel);
      const current = panel.size();

      if (
        Number.isFinite(current) &&
        !rendersCollapsed(bounds, current) &&
        rendersCollapsed(bounds, size)
      ) {
        const previous = panel.memory;

        remembered.push([panel, previous, panel.remember(current)]);
      }
    }

    const prior = this.layout();
    const layout = overlayLayout(this.effectiveLayout(), [
      [sides.primary.key(), target.primary],
      [sides.peer.key(), target.peer],
    ]);
    let priorBefore = Number.NaN;
    let priorAfter = Number.NaN;
    const priorWrote = drag?.wrote ?? false;

    if (drag !== null) {
      priorBefore = drag.pair.before.size();
      priorAfter = drag.pair.after.size();
      drag.wrote = true;
      drag.lastBefore = layout[drag.pair.before.key()];
      drag.lastAfter = layout[drag.pair.after.key()];
    }

    // The setter kept the layout: nothing collapsed, so a memory this write set and nothing has
    // set since, such as a render in its handlers, even of the same size, goes back, and the
    // drag expects the sizes it had.
    const keepPrior = (): void => {
      for (const [panel, previous, revision] of remembered) {
        panel.forget(revision, previous);
      }

      if (drag !== null && this.#drag() === drag) {
        drag.lastBefore = priorBefore;
        drag.lastAfter = priorAfter;
      }
    };
    let returned = false;
    let failed = false;

    this.#writeDepth++;

    try {
      this.#options().layout.set(layout);
      returned = true;

      if (this.layout() === prior) {
        keepPrior();
      }
    } catch (error) {
      // A set that throws before replacing the layout, such as from a replacement signal's
      // `equal`, wrote nothing: the drag hasn't written by it either, and an end during it still
      // owes the commit of what the drag wrote before.
      if (this.layout() === prior) {
        failed = true;
        keepPrior();

        if (drag !== null) {
          drag.wrote = priorWrote;
        }
      }

      throw error;
    } finally {
      this.#writeDepth--;

      if (this.#writeDepth === 0) {
        const ended = this.#endedInWrite.splice(0);

        // Each ended drag owes what it still has written once the set settles: a nested write of
        // its own that threw with the layout as it was took its mark back, and a set that threw
        // with the layout as it was, a key write's included, leaves what it wrote before.
        for (const endedDrag of ended) {
          if ((returned || failed) && endedDrag.wrote) {
            this.#commit();
          }
        }
      }
    }

    return true;
  }

  /**
   * Registers a panel from its `ngOnInit`, unless its view is already destroyed; `destroyRef`
   * removes it.
   */
  registerPanel(panel: SplitterPanelRecord, destroyRef: DestroyRef): void {
    if (destroyRef.destroyed) {
      return;
    }

    this.#panels.update((panels) => new Map(panels).set(panel.element, panel));
    destroyRef.onDestroy(() => {
      this.#panels.update((panels) => {
        if (panels.get(panel.element) !== panel) {
          return panels;
        }

        const next = new Map(panels);

        next.delete(panel.element);

        return next;
      });

      // A drag never outlives a panel it resizes.
      const drag = this.#drag();

      if (drag !== null && (drag.pair.before === panel || drag.pair.after === panel)) {
        this.#end(false);
      }
    });
  }
}
