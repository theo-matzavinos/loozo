import { ErrorHandler, PLATFORM_ID, effect, inject, untracked } from "@angular/core";
import { isPlatformServer } from "@angular/common";
import { ɵgraceArea, ɵinsideGraceArea } from "@loozo/origami-ui/popover";
import type { ɵGracePoint } from "@loozo/origami-ui/popover";
import { ɵdeepActiveElement, ɵflatTreeContains } from "@loozo/origami-ui/utils";
import type { ɵOrigamiIntent } from "@loozo/origami-ui/utils";
import type { HoverCardContext } from "./hover-card";

/** The largest delay `setTimeout` honors, in milliseconds. */
const MAX_DELAY = 2_147_483_647;

type Timer = ReturnType<typeof setTimeout>;

/** A pending open: the closed decision it started under, and its timer. */
type Pending = { readonly decision: ɵOrigamiIntent; readonly timer: Timer };
/** A scheduled close of the card's own open `decision`. */
type Closing = { readonly decision: ɵOrigamiIntent; readonly timer: Timer };
/** The corridor captured when the pointer left the Trigger or Content toward the other. */
type Transit = {
  readonly polygon: readonly ɵGracePoint[];
  readonly pointer: PointerIdentity;
  readonly decision: ɵOrigamiIntent;
};
/**
 * The parts whose hover holds a press's release point ended, for that pointer and the card's own
 * open: until a real `pointerenter` or `pointerleave` of a part arrives, that pointer's moves decide
 * its hold (Firefox sends neither after a selection drag that comes back over the part).
 */
type Reconcile = {
  readonly pointer: PointerIdentity;
  readonly decision: ɵOrigamiIntent;
  readonly parts: Set<"trigger" | "content">;
};
/** A primary press that began inside Content, by its pointer. */
type Press = { readonly pointer: PointerIdentity; readonly decision: ɵOrigamiIntent };
/**
 * A pointer by its type and ID: an emulated touch can reuse the mouse's ID (Firefox gives both 0),
 * and it is still another pointer.
 */
type PointerIdentity = { readonly id: number; readonly type: string };

function isPointer(event: Event, pointer: PointerIdentity): boolean {
  return (
    event instanceof PointerEvent &&
    event.pointerId === pointer.id &&
    event.pointerType === pointer.type
  );
}
/** The decision that was current when Content was last seen revealed, and that reveal's epoch. */
type Revealed = { readonly decision: ɵOrigamiIntent; readonly epoch: number };

/** Validates an effective delay; 0 acts at once and fractions truncate as `setTimeout` does. */
function validDelay(value: number, name: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > MAX_DELAY) {
    throw new RangeError(
      `Hover card ${name} must be a finite number of milliseconds between 0 and ${MAX_DELAY}.`,
    );
  }

  return value;
}

/**
 * Hover, keyboard-focus and press intent of one Hover card root. Opening needs a live opening
 * source (Trigger hover, Trigger keyboard focus) when `openDelay` expires, under the closed
 * decision it started under. An open the card made itself closes `closeDelay` after the last hold
 * ends, and when its part is removed or its Content loses its reveal; it never closes another
 * decision. Writes go through the effective `open` Option. Runs on browser events only.
 * Constructed in its root's injection context.
 */
export class HoverCardIntent {
  readonly #context: HoverCardContext;
  readonly #errorHandler = inject(ErrorHandler);
  readonly #server = isPlatformServer(inject(PLATFORM_ID));
  #hovered = false;
  #keyboardFocused = false;
  #contentHovered = false;
  #contentFocused = false;
  /**
   * Set by a `mousedown` on the Trigger until a reset it schedules for a later task. The browser
   * focuses as that `mousedown`'s default action, in the same task, so the next Trigger focus is
   * taken as the press's own. That focus, any Trigger blur, the Trigger's `click` or the reset
   * ends it.
   */
  #pointerFocus = false;
  #pointerFocusEnd: Timer | null = null;
  /** Set while the composed Popover's restore focuses the Trigger: that focus starts no source. */
  #restoring = false;
  /** The decision this intent's own open produced; any later decision replaces it. */
  #opened: ɵOrigamiIntent | null = null;
  #pending: Pending | null = null;
  #closing: Closing | null = null;
  #transit: Transit | null = null;
  #press: Press | null = null;
  #revealed: Revealed | null = null;
  #reconcile: Reconcile | null = null;
  /** Counts the opens this intent started: only the latest one settles. */
  #openGeneration = 0;
  #destroyed = false;

  constructor(context: HoverCardContext) {
    this.#context = context;

    if (this.#server) {
      return;
    }

    // Reveal loss: the card's own open closes when its Content stops being shown for any reason
    // but a decision, such as an enclosing Popover closing or losing a part. A reveal recorded
    // under an earlier decision never closes a newer one.
    effect(() => {
      const presentation = this.#context.layer().presentation;
      const ready = presentation.ready();

      untracked(() => this.#observeReveal(ready, presentation.epoch()));
    });

    // Cleanup only: once the effective decision stops being the card's own open, the corridor
    // and press that belonged to it end at once. A pending open isn't touched.
    effect(() => {
      const decision = this.#context.decision();

      untracked(() => {
        if (this.#opened !== null && decision !== this.#opened) {
          this.#endTransit();
          this.#endPress();
          this.#endReconcile();
          this.#cancelClose();
        }
      });
    });
  }

  /** Whether the effective decision is still the one this intent's own open produced. */
  ownsOpen(): boolean {
    return this.#ownOpen() !== null;
  }

  /** The card's own open decision while it is the effective one, else null. */
  #ownOpen(): ɵOrigamiIntent | null {
    const opened = this.#opened;

    if (opened === null || this.#context.decision() !== opened) {
      return null;
    }

    return opened;
  }

  triggerEnter(event: PointerEvent): void {
    if (event.pointerType === "touch") {
      return;
    }

    this.#endReconcileOf("trigger", event);
    this.#hovered = true;
    this.#endTransit();
    this.#holdReturned();
    this.#sourceStarted();
  }

  triggerLeave(element: HTMLElement, event: PointerEvent): void {
    // A leave of a hover hold already ended at a press's release point is stale (Firefox sends a
    // selection drag's leave only after its pointerup): it arms no corridor from where it lands.
    if (event.pointerType === "touch" || this.#staleLeave("trigger", element, event)) {
      return;
    }

    this.#endReconcileOf("trigger", event);

    if (!this.#hovered) {
      return;
    }

    this.#hovered = false;
    this.#sourceEnded();
    this.#armTransit(event, element, this.#context.content());
    this.#release();
  }

  contentEnter(event: PointerEvent): void {
    if (event.pointerType === "touch") {
      return;
    }

    this.#endReconcileOf("content", event);
    this.#contentHovered = true;
    this.#endTransit();
    this.#holdReturned();
  }

  contentLeave(element: HTMLElement, event: PointerEvent): void {
    // As for the Trigger: a leave whose hold already ended changes nothing.
    if (event.pointerType === "touch" || this.#staleLeave("content", element, event)) {
      return;
    }

    this.#endReconcileOf("content", event);

    if (!this.#contentHovered) {
      return;
    }

    this.#contentHovered = false;
    this.#armTransit(event, element, this.#context.trigger());
    this.#release();
  }

  /** A `pointerdown` or `click` on the Trigger, pointer or keyboard, retires a pending open (D7). */
  triggerActivate(): void {
    this.#cancelPending();
  }

  /** A `click` also ends a press's focus: every focus a press causes comes before its `click`. */
  triggerClick(): void {
    this.#endPointerFocus();
    this.triggerActivate();
  }

  /** A pointer press keeps the focus it causes from being a keyboard source. */
  triggerMouseDown(): void {
    this.#endPointerFocus();
    this.#pointerFocus = true;
    this.#pointerFocusEnd = setTimeout(() => this.#endPointerFocus());
  }

  triggerFocus(element: HTMLElement): void {
    const pointer = this.#pointerFocus;

    this.#endPointerFocus();

    // Only the focused element matches :focus-visible, so a stale or replayed focus of a Trigger
    // that no longer has focus is ignored too. The restore's own focus starts nothing.
    if (pointer || this.#restoring || !element.matches(":focus-visible")) {
      // Focus may have arrived from Content, whose hold the focusout left in place for it.
      this.#release();

      return;
    }

    this.#keyboardFocused = true;
    this.#holdReturned();
    this.#sourceStarted();
  }

  triggerBlur(element: HTMLElement, event: FocusEvent): void {
    // Any blur, stale or not, ends a press's focus: a later focus is a new one.
    this.#endPointerFocus();

    // A stale or replayed blur of a Trigger that has focus again is ignored.
    const root = element.getRootNode() as Document | ShadowRoot;

    if (root.activeElement === element) {
      return;
    }

    this.#keyboardFocused = false;
    this.#sourceEnded();

    // Moving into Content keeps the hold: Content's focusin follows this blur.
    if (!this.#movesInto(event.relatedTarget, this.#context.content())) {
      this.#release();
    }
  }

  contentFocusIn(): void {
    this.#contentFocused = true;
    this.#holdReturned();
  }

  contentFocusOut(element: HTMLElement, event: FocusEvent): void {
    const next = event.relatedTarget;

    if (next instanceof Node && ɵflatTreeContains(element, next)) {
      return;
    }

    this.#contentFocused = false;

    // Moving to the Trigger keeps the hold until its focus decides whether it is a keyboard one.
    if (!this.#movesInto(next, this.#context.trigger())) {
      this.#release();
    }
  }

  /** After a render: removing the focused descendant fires no focusout in every engine. */
  reconcileContentFocus(element: HTMLElement): void {
    if (!this.#contentFocused) {
      return;
    }

    const active = ɵdeepActiveElement(this.#context.layer().document);

    if (active === null || !ɵflatTreeContains(element, active)) {
      this.#contentFocused = false;
      this.#guard(() => this.#release());
    }
  }

  /**
   * Content's capture-phase `pointerdown`: a trusted primary press acquires the press hold for its
   * pointer while the card's own open is in effect and no press is held. It is a native listener,
   * which Angular's hydration replay never calls, so a press made before hydration never acquires.
   */
  contentPointerDown(event: PointerEvent): void {
    const isLivePrimary = event.isTrusted && event.button === 0;
    const opened = this.#ownOpen();

    if (!isLivePrimary || this.#press !== null || opened === null) {
      return;
    }

    this.#press = { pointer: { id: event.pointerId, type: event.pointerType }, decision: opened };

    const document = this.#context.layer().document;

    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
      document.addEventListener(type, this.#pressEnd, true);
    }

    document.addEventListener("pointermove", this.#pressMove, true);
    document.addEventListener("dragend", this.#pressDragEnd, true);
    document.addEventListener("drop", this.#pressDragEnd, true);
    document.defaultView?.addEventListener("blur", this.#pressDragEnd);
  }

  /**
   * The composed Popover's eligible restore. Only when focus was inside the card does focus return
   * to the Trigger, and that focus starts no opening source.
   */
  restore(input: HTMLElement, inside: boolean): void {
    if (!inside) {
      return;
    }

    this.#restoring = true;

    try {
      input.focus();
    } finally {
      this.#restoring = false;
    }
  }

  /** The Trigger is removed: its sources end, and the card's own open closes. */
  triggerRemoved(): void {
    this.#cancelPending();
    this.#endPointerFocus();
    this.#hovered = false;
    this.#keyboardFocused = false;
    this.#partRemoved();
  }

  /** Content is removed: its holds end, and the card's own open closes. */
  contentRemoved(): void {
    this.#contentHovered = false;
    this.#contentFocused = false;
    this.#partRemoved();
  }

  /** The root is destroyed: every timer and listener ends and nothing is written afterwards. */
  destroyed(): void {
    this.#destroyed = true;
    this.#cancelPending();
    this.#cancelClose();
    this.#endTransit();
    this.#endPress();
    this.#endReconcile();
    this.#endPointerFocus();
  }

  /**
   * A removed part ends the corridor and press, and closes the card's own open. The write waits
   * for a microtask: a part torn down with its root, which Angular destroys after its embedded
   * views, writes nothing.
   */
  #partRemoved(): void {
    this.#endTransit();
    this.#endPress();
    this.#endReconcile();
    this.#cancelClose();

    if (!this.ownsOpen()) {
      return;
    }

    const opened = this.#opened;

    queueMicrotask(() => {
      if (!this.#destroyed && opened === this.#opened && this.ownsOpen()) {
        this.#guard(() => this.#request(false));
      }
    });
  }

  /** An opening source started: with the card closed, schedule an open under this decision. */
  #sourceStarted(): void {
    if (this.#context.desired()) {
      return;
    }

    const decision = this.#context.decision();

    // Another source under the same decision doesn't restart it.
    if (this.#pending !== null && this.#pending.decision === decision) {
      return;
    }

    this.#cancelPending();

    const delay = this.#validDelays();

    if (delay === 0) {
      this.#fire(decision);

      return;
    }

    const timer = setTimeout(() => {
      if (this.#pending?.timer !== timer) {
        return;
      }

      this.#pending = null;
      // The delays were validated when this open was scheduled; an expiry reads none of them.
      this.#guard(() => this.#fire(decision));
    }, delay);

    this.#pending = { decision, timer };
  }

  /** No opening source left: the pending open is cancelled. */
  #sourceEnded(): void {
    if (!this.#sourceLive()) {
      this.#cancelPending();
    }
  }

  /** Opens only if its decision is still the effective one, a source is live and nothing blocks. */
  #fire(decision: ɵOrigamiIntent): void {
    if (
      this.#destroyed ||
      this.#context.decision() !== decision ||
      !this.#sourceLive() ||
      this.#blocked()
    ) {
      return;
    }

    this.#open();
  }

  /**
   * Writes the open, then settles once its synchronous listeners returned: a lost part closes it,
   * another decision wins, and otherwise the decision is recorded as the card's own and reconciled
   * against the holds, so a listener that moved focus away leaves no card up. Only the latest open
   * settles: one a listener started inside this write supersedes it. The presentation then
   * synchronizes with the final decision, after the settle, also when a newer open or the settle's
   * own close already did (a repeat of the same decision does nothing), so an error it throws, such
   * as invalid Content Options a listener wrote, still leaves the open settled. When the settle
   * throws, its error is the one rethrown and a different synchronization error after it goes to
   * the `ErrorHandler`, even when that handler throws; the same error again, such as invalid
   * Options the settle's own close already threw on, isn't reported twice.
   */
  #open(): void {
    const generation = ++this.#openGeneration;
    const trigger = this.#context.trigger();
    const content = this.#context.content();

    this.#context.write(true);

    let settleFailed = false;
    let settleError: unknown = null;

    try {
      this.#settle(generation, trigger, content);
    } catch (error) {
      settleFailed = true;
      settleError = error;
    }

    // Always the final decision, whatever a newer open or a request synchronized before it: a
    // listener can still have written after them. A repeat of the same decision moves nothing.
    try {
      this.#context.synchronize();
    } catch (error) {
      if (!settleFailed) {
        throw error;
      }

      // The settle's own close can have thrown this same error, cached by the configuration read.
      if (error !== settleError) {
        this.#reportSecondary(error);
      }
    }

    if (settleFailed) {
      throw settleError;
    }
  }

  /**
   * Reports an error raised after another one is already being thrown. A handler that throws, say
   * to surface it in development, received it and doesn't replace the first, which is the one
   * thrown.
   */
  #reportSecondary(error: unknown): void {
    try {
      this.#errorHandler.handleError(error);
    } catch {
      // The first error is the one thrown.
    }
  }

  /** Writes requested intent and synchronizes the presentation. */
  #request(open: boolean): void {
    this.#context.request(open);
  }

  #settle(generation: number, trigger: HTMLElement | null, content: HTMLElement | null): void {
    const superseded = generation !== this.#openGeneration;

    if (this.#destroyed || superseded) {
      return;
    }

    const decision = this.#context.decision();

    // A listener closed it: another decision won.
    if (!decision.open) {
      return;
    }

    // Content not yet registered when the open began (a split hydration boundary) isn't lost.
    const triggerLost = this.#context.trigger() !== trigger;
    const contentLost = content !== null && this.#context.content() !== content;

    if (triggerLost || contentLost) {
      this.#request(false);

      return;
    }

    this.#opened = decision;
    this.#endTransit();
    this.#endPress();
    this.#endReconcile();
    this.#cancelClose();
    this.#release();
  }

  #blocked(): boolean {
    const trigger = this.#context.trigger();

    return trigger === null || this.#context.disabled() || trigger.matches(":disabled");
  }

  #sourceLive(): boolean {
    return this.#hovered || this.#keyboardFocused;
  }

  #held(): boolean {
    const opened = this.#opened;

    return (
      this.#hovered ||
      this.#contentHovered ||
      this.#keyboardFocused ||
      this.#contentFocused ||
      (this.#transit !== null && this.#transit.decision === opened) ||
      (this.#press !== null && this.#press.decision === opened)
    );
  }

  /** A hold returned: a scheduled close is cancelled. */
  #holdReturned(): void {
    this.#cancelClose();
  }

  /**
   * A hold ended: with none left, the card's own open closes after `closeDelay`, at once for 0.
   * An invalid `closeDelay` throws here and the card stays open until the next hold change.
   */
  #release(): void {
    const decision = this.#ownOpen();

    if (this.#destroyed || decision === null || this.#held()) {
      return;
    }

    if (this.#closing !== null && this.#closing.decision === decision) {
      return;
    }

    this.#cancelClose();

    const delay = validDelay(this.#context.closeDelay(), "closeDelay");

    if (delay === 0) {
      this.#request(false);

      return;
    }

    const timer = setTimeout(() => {
      if (this.#closing?.timer !== timer) {
        return;
      }

      this.#closing = null;
      this.#guard(() => {
        if (!this.#destroyed && this.#context.decision() === decision && !this.#held()) {
          this.#request(false);
        }
      });
    }, delay);

    this.#closing = { decision, timer };
  }

  /**
   * A leave arms the corridor toward shown Content (or back) for the card's own open. A leave out
   * of the document (`relatedTarget` null) arms none.
   */
  #armTransit(event: PointerEvent, from: HTMLElement, to: HTMLElement | null): void {
    this.#endTransit();

    const decision = this.#ownOpen();
    const leftDocument = event.relatedTarget === null;

    if (
      decision === null ||
      to === null ||
      leftDocument ||
      !this.#context.layer().presentation.ready()
    ) {
      return;
    }

    this.#transit = {
      polygon: ɵgraceArea(
        { x: event.clientX, y: event.clientY },
        from.getBoundingClientRect(),
        to.getBoundingClientRect(),
      ),
      pointer: { id: event.pointerId, type: event.pointerType },
      decision,
    };

    const document = this.#context.layer().document;

    document.addEventListener("pointermove", this.#transitMove, true);
    document.addEventListener("pointerout", this.#transitOut, true);
  }

  /** Capture phase, so a widget stopping the move can't hide it. */
  readonly #transitMove = (event: PointerEvent): void => {
    const transit = this.#transit;

    if (transit === null || !isPointer(event, transit.pointer)) {
      return;
    }

    if (ɵinsideGraceArea({ x: event.clientX, y: event.clientY }, transit.polygon)) {
      return;
    }

    this.#endTransit();
    this.#guard(() => this.#release());
  };

  /** The pointer left the document: the corridor ends. */
  readonly #transitOut = (event: PointerEvent): void => {
    const transit = this.#transit;

    if (transit === null || !isPointer(event, transit.pointer) || event.relatedTarget !== null) {
      return;
    }

    this.#endTransit();
    this.#guard(() => this.#release());
  };

  #endTransit(): void {
    if (this.#transit === null) {
      return;
    }

    this.#transit = null;

    const document = this.#context.layer().document;

    document.removeEventListener("pointermove", this.#transitMove, true);
    document.removeEventListener("pointerout", this.#transitOut, true);
  }

  /** The press's pointer was released, cancelled or lost capture. */
  readonly #pressEnd = (event: Event): void => {
    if (this.#press === null || !isPointer(event, this.#press.pointer)) {
      return;
    }

    // Only a release carries the point the pointer is at; a cancel or a capture loss doesn't.
    this.#pressEnded(event.type === "pointerup" ? (event as PointerEvent) : null);
  };

  /** A move of the press's pointer with no button down: the release went unseen. */
  readonly #pressMove = (event: PointerEvent): void => {
    if (this.#press === null || !isPointer(event, this.#press.pointer) || event.buttons !== 0) {
      return;
    }

    this.#pressEnded(event);
  };

  /**
   * A native drag can end without `pointerup`, and the window can lose focus mid-press. A `drop`
   * carries the point it landed at; `dragend` and `blur` carry none to rely on.
   */
  readonly #pressDragEnd = (event: Event): void => {
    if (this.#press !== null) {
      this.#pressEnded(event.type === "drop" ? (event as DragEvent) : null);
    }
  };

  /**
   * Ends the press, then, from the point the pointer was released at, drops the hover holds of its
   * pointer the browser hasn't ended yet, before releasing: Firefox delivers a text-selection
   * drag's `pointerup` where it ends but its `pointerleave` only on the next move.
   */
  #pressEnded(release: MouseEvent | null): void {
    const pointer = this.#press?.pointer ?? null;

    this.#endPress();

    if (release !== null && pointer !== null && pointer.type !== "touch") {
      this.#dropStaleHover(pointer, release.clientX, release.clientY);
    }

    this.#guard(() => this.#release());
  }

  /**
   * Drops a hover hold whose part isn't under the point: the topmost element there, top layer
   * included, decides, so a nested top-layer descendant of Content still counts as Content. A hold
   * dropped here isn't final: until a real `pointerenter` or `pointerleave` of that part arrives,
   * moves of that pointer decide it (`#reconcileMove`), for the card's own open only.
   */
  #dropStaleHover(pointer: PointerIdentity, x: number, y: number): void {
    const dropped = new Set<"trigger" | "content">();

    if (this.#contentHovered && !this.#over("content", x, y)) {
      this.#contentHovered = false;
      dropped.add("content");
    }

    if (this.#hovered && !this.#over("trigger", x, y)) {
      this.#hovered = false;
      this.#sourceEnded();
      dropped.add("trigger");
    }

    const decision = this.#ownOpen();

    if (dropped.size === 0 || decision === null) {
      return;
    }

    this.#endReconcile();
    this.#reconcile = { pointer, decision, parts: dropped };
    this.#context.layer().document.addEventListener("pointermove", this.#reconcileMove, true);
  }

  /** Whether the topmost element at the point, top layer included, is inside the part. */
  #over(part: "trigger" | "content", x: number, y: number): boolean {
    const element = part === "content" ? this.#context.content() : this.#context.trigger();
    const hit = this.#context.layer().document.elementFromPoint(x, y);

    return hit !== null && element !== null && ɵflatTreeContains(element, hit);
  }

  /**
   * A move of the reconciled pointer, in the document's capture phase: over a part whose hold was
   * dropped, the hold returns (cancelling a scheduled close); off it, the hold ends again.
   */
  readonly #reconcileMove = (event: PointerEvent): void => {
    const reconcile = this.#reconcile;

    if (reconcile === null || !isPointer(event, reconcile.pointer)) {
      return;
    }

    if (this.#ownOpen() !== reconcile.decision) {
      this.#endReconcile();

      return;
    }

    let ended = false;

    if (reconcile.parts.has("content")) {
      const over = this.#over("content", event.clientX, event.clientY);

      if (over && !this.#contentHovered) {
        this.#contentHovered = true;
        this.#holdReturned();
      } else if (!over && this.#contentHovered) {
        this.#contentHovered = false;
        ended = true;
      }
    }

    if (reconcile.parts.has("trigger")) {
      const over = this.#over("trigger", event.clientX, event.clientY);

      if (over && !this.#hovered) {
        this.#hovered = true;
        this.#holdReturned();
      } else if (!over && this.#hovered) {
        this.#hovered = false;
        ended = true;
      }
    }

    if (ended) {
      this.#guard(() => this.#release());
    }
  };

  /**
   * While a part is reconciled for this pointer, its `pointerleave` from a point still over the part
   * is stale (sent late for the drag) and ignored, so it can't undo a hold a later move restored.
   */
  #staleLeave(part: "trigger" | "content", element: HTMLElement, event: PointerEvent): boolean {
    const reconcile = this.#reconcile;

    if (reconcile === null || !reconcile.parts.has(part) || !isPointer(event, reconcile.pointer)) {
      return false;
    }

    const hit = this.#context.layer().document.elementFromPoint(event.clientX, event.clientY);

    return hit !== null && ɵflatTreeContains(element, hit);
  }

  /** A real boundary event of the part, for the reconciled pointer, ends its reconciliation. */
  #endReconcileOf(part: "trigger" | "content", event: PointerEvent): void {
    const reconcile = this.#reconcile;

    if (reconcile === null || !isPointer(event, reconcile.pointer)) {
      return;
    }

    reconcile.parts.delete(part);

    if (reconcile.parts.size === 0) {
      this.#endReconcile();
    }
  }

  #endReconcile(): void {
    if (this.#reconcile === null) {
      return;
    }

    this.#reconcile = null;
    this.#context.layer().document.removeEventListener("pointermove", this.#reconcileMove, true);
  }

  #endPress(): void {
    if (this.#press === null) {
      return;
    }

    this.#press = null;

    const document = this.#context.layer().document;

    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
      document.removeEventListener(type, this.#pressEnd, true);
    }

    document.removeEventListener("pointermove", this.#pressMove, true);
    document.removeEventListener("dragend", this.#pressDragEnd, true);
    document.removeEventListener("drop", this.#pressDragEnd, true);
    document.defaultView?.removeEventListener("blur", this.#pressDragEnd);
  }

  /**
   * Records the decision current when Content is seen revealed; a later loss of that reveal (ready
   * false, or an epoch past it) while that decision is still the card's own open closes it.
   */
  #observeReveal(ready: boolean, epoch: number): void {
    if (this.#destroyed) {
      return;
    }

    const revealed = this.#revealed;
    const opened = this.#ownOpen();
    const lost =
      revealed !== null &&
      (!ready || revealed.epoch !== epoch) &&
      opened !== null &&
      revealed.decision === opened;

    this.#revealed = ready ? { decision: this.#context.decision(), epoch } : null;

    if (lost) {
      this.#guard(() => this.#request(false));
    }
  }

  /** Both delays, validated when an open is scheduled; returns `openDelay`. */
  #validDelays(): number {
    const delay = validDelay(this.#context.openDelay(), "openDelay");

    validDelay(this.#context.closeDelay(), "closeDelay");

    return delay;
  }

  #movesInto(target: EventTarget | null, part: HTMLElement | null): boolean {
    return part !== null && target instanceof Node && ɵflatTreeContains(part, target);
  }

  /** Timer callbacks and native listeners report their errors through `ErrorHandler`. */
  #guard(run: () => void): void {
    try {
      run();
    } catch (error) {
      this.#errorHandler.handleError(error);
    }
  }

  #cancelPending(): void {
    if (this.#pending !== null) {
      clearTimeout(this.#pending.timer);
      this.#pending = null;
    }
  }

  #cancelClose(): void {
    if (this.#closing !== null) {
      clearTimeout(this.#closing.timer);
      this.#closing = null;
    }
  }

  #endPointerFocus(): void {
    this.#pointerFocus = false;

    if (this.#pointerFocusEnd !== null) {
      clearTimeout(this.#pointerFocusEnd);
      this.#pointerFocusEnd = null;
    }
  }
}
