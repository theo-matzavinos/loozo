import {
  DOCUMENT,
  DestroyRef,
  Directive,
  ElementRef,
  afterNextRender,
  effect,
  inject,
  signal,
  untracked,
} from "@angular/core";
import { EventPhase } from "@angular/core/primitives/event-dispatch";
import { ɵOrigamiPopoverPointAnchor, ɵOrigamiPopoverPointOwner } from "@loozo/origami-ui/popover";
import type { ɵOrigamiFloatingPoint } from "@loozo/origami-ui/popover";
import { ɵdeepActiveElement, ɵflatTreeContains } from "@loozo/origami-ui/utils";
import { OrigamiMenuState } from "./menu";
import { menuContentHosts } from "./menu-content";
import { MenuContext, MenuHost } from "./menu-context";
import type { MenuBranch, MenuIntent } from "./menu-context";

/** How an invocation came: from a key, which hover in the menu then respects, or the pointer. */
type Modality = "keyboard" | "pointer";

/**
 * A touch press on the area, keyed by its contact: `opened` once it opened the menu, by its timer
 * or by a native `contextmenu`; `released` once that opened contact was lifted, which keeps it
 * correlated until its `click` or the next `pointerdown`.
 */
type Press = {
  readonly pointerId: number;
  /** Where the contact went down: the hold opens there. */
  readonly point: ɵOrigamiFloatingPoint;
  /** Where the contact is now, after any movement within the slop. */
  last: ɵOrigamiFloatingPoint;
  /** The element focused when the contact went down: the hold's opener. */
  readonly focus: Element | null;
  opened: boolean;
  released: boolean;
  /** Where the opened contact lifted, null before. */
  releasePoint: ɵOrigamiFloatingPoint | null;
};

/**
 * The focused element when a press in the area began, before its `mousedown` moved focus, with what
 * identifies that press's own `contextmenu`: its pointer, its button, and where it went down.
 */
type PressFocus = {
  readonly pointerId: number;
  readonly pointerType: string;
  readonly button: number;
  readonly point: ɵOrigamiFloatingPoint;
  readonly focus: Element | null;
};

/**
 * The close transaction a repeat waits on: the presentation's native close (`close` is the
 * observation before it), while `content` stays registered and `intent`, the closed decision the
 * area's close made, stays in force. `intent` is null while that close runs: only an accepted
 * close, or an exit already running, makes the invocation wait.
 */
type Repeat = {
  readonly content: HTMLElement;
  intent: MenuIntent | null;
  readonly close: object | null;
};

/**
 * An invocation while Content was still presented, one revision of its destination: it opens at
 * `point` once its repeat's native close arrives. A newer invocation replaces the revision and keeps
 * the repeat, so a gesture that found an older revision waiting retires only that one.
 */
type Pending = {
  readonly point: ɵOrigamiFloatingPoint;
  readonly modality: Modality;
  readonly repeat: Repeat;
};

/** The area that claimed each `contextmenu`: an enclosing area's menu treats it as outside. */
const claimedContextMenus = new WeakMap<Event, HTMLElement>();
/** The touch `pointerdown`s an inner area already started a press for. */
const claimedPresses = new WeakSet<Event>();
/** Every listening area in the document, for one outside dismissal per gesture and retirement. */
const areas = new Set<OrigamiContextMenuTrigger>();
/** The `contextmenu`s whose outside dismissal already ran, once for all areas. */
const dismissedOutside = new WeakSet<Event>();
/**
 * Every area's pending invocation when each gesture's dispatch began, stamped once at document
 * capture: a gesture retires only those, never one a listener made during its dispatch.
 */
const gestureStarts = new WeakMap<Event, ReadonlySet<Pending>>();

/** How long a touch press is held before it opens the menu, in milliseconds. */
const HOLD_DELAY = 500;
/** How far a held touch may move on either axis, in CSS pixels, before the press ends. */
const HOLD_SLOP = 10;

/**
 * Whether Angular is replaying an event that reached the server-rendered area before it hydrated:
 * eager hydration marks it `EventPhase.REPLAY`, incremental hydration delivers it after its
 * dispatch ended, in phase `NONE`. Its default already happened: the native menu showed.
 */
function replayed(event: Event): boolean {
  return event.eventPhase === EventPhase.REPLAY || event.eventPhase === Event.NONE;
}

/**
 * Where a `contextmenu` came from, by its own metadata: a pointer (a `PointerEvent` naming its
 * `pointerType`), no pointer (a `PointerEvent` with an empty `pointerType`, as from a key or an
 * assistive command), or unknown (a plain `MouseEvent`, which only its coordinates can relate to a
 * press).
 */
function originOf(event: MouseEvent): "pointer" | "none" | "unknown" {
  if (!(event instanceof PointerEvent)) {
    return "unknown";
  }

  if (event.pointerType === "") {
    return "none";
  }

  return "pointer";
}

/**
 * The keyboard invocation's point: `element`'s block-end, inline-start corner, in its own writing
 * mode and direction.
 */
function keyboardPoint(element: Element): ɵOrigamiFloatingPoint {
  const rect = element.getBoundingClientRect();
  const style = element.ownerDocument.defaultView!.getComputedStyle(element);
  const writingMode = style.writingMode;
  const isRtl = style.direction === "rtl";

  if (writingMode === "horizontal-tb") {
    if (isRtl) {
      return { x: rect.right, y: rect.bottom };
    }

    return { x: rect.left, y: rect.bottom };
  }

  const isLeftToRightBlock = writingMode === "vertical-lr" || writingMode === "sideways-lr";
  // sideways-lr runs its inline axis bottom to top.
  const isBottomUpInline = writingMode === "sideways-lr";
  let x = rect.left;
  let y = rect.top;

  if (isLeftToRightBlock) {
    x = rect.right;
  }

  if (isBottomUpInline !== isRtl) {
    y = rect.bottom;
  }

  return { x, y };
}

/**
 * A context-menu area for its nearest `ogMenu`: right-click, Ctrl+click on macOS, the ContextMenu
 * key, Shift+F10 and a touch long-press anywhere in it open that Menu's Content at the pointer
 * instead of the browser's menu, with focus on the first item. Everything after opening is Menu's:
 * items, checkable items, submenus, typeahead, Escape and Tab.
 *
 * The area adds nothing to its host: no role, `tabindex`, ID or ARIA, so name Content with
 * `aria-label` (it has no Trigger to be named by) and tell users the menu exists, with the same
 * actions offered elsewhere too. Content is placed against the pointer, below and toward the
 * inline end with the default `side` and `align`, flipping near the viewport's edges; the keys
 * place it at the focused element's block-end, inline-start corner. Content's `--og-anchor-width`
 * is `0px`.
 *
 * The opener is the element that had focus before the menu opened, wherever it was, else the area.
 * Escape returns focus to it and activation focuses it before `select` emits; Tab focuses it as the
 * starting point, so focus moves on from its place; an outside click or right-click leaves focus
 * where it went; a close you write returns focus to it only by Popover's script-close rules. An invocation while Content is still
 * shown closes the menu and opens it at the new point once the exit has ended, keeping that
 * element; the newest gesture wins, and a press or key elsewhere or another area's gesture cancels
 * it. Before the first invocation an `open` write presents nothing; after a close, an `open` write
 * reopens it at the last point. A listener that destroys the menu, replaces its Options or parts,
 * writes its state or moves focus while it's still opening, closing, activating or dragging isn't
 * supported.
 *
 * The innermost enabled area takes each gesture, so an `ogMenu` with its own area inside another
 * area is an independent menu, and a right-click inside any Menu Content in the area belongs to
 * that menu. While the Menu is disabled, the browser's menu shows, and becoming disabled ends a
 * touch press under way. A right-click outside closes each affected menu branch once, from its
 * outermost open menu, so a part of it that can't be dismissed keeps it open. A touch press opens after
 * 500 ms unless it moves more than 10 px or lifts first; set `-webkit-touch-callout: none` and
 * `user-select: none` on an area holding text or links. Gestures before hydration are ignored.
 *
 * Requires a nearest `ogMenu` root, not an `ogMenuSub`; a Menu has either one Trigger or one area,
 * and a second opener of either kind fails as a second Popover Anchor.
 *
 * @example
 * ```html
 * <div ogMenu>
 *   <div ogContextMenuTrigger class="canvas">…</div>
 *   <div ogMenuContent aria-label="Canvas actions">
 *     <button ogMenuItem (select)="paste()">Paste</button>
 *   </div>
 * </div>
 * ```
 */
@Directive({
  selector: "[ogContextMenuTrigger]",
  exportAs: "ogContextMenuTrigger",
  hostDirectives: [ɵOrigamiPopoverPointAnchor],
  providers: [
    // The point anchor belongs to the Menu root's Popover, never to one provided on this element.
    { provide: ɵOrigamiPopoverPointOwner, useFactory: () => ({ host: inject(MenuHost) }) },
  ],
  host: {
    "(contextmenu)": "contextmenu($event)",
    "(keydown)": "keydown($event)",
    "(pointerdown)": "pressed($event)",
  },
})
export class OrigamiContextMenuTrigger {
  /** The Menu root's readonly State. */
  readonly state = inject(OrigamiMenuState);

  readonly #menu = inject(MenuContext);
  readonly #anchor = inject(ɵOrigamiPopoverPointAnchor, { self: true });
  readonly #area = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #document = inject(DOCUMENT);
  readonly #destroyRef = inject(DestroyRef);
  /** The element the latest invocation returns focus to, null before the first. */
  readonly #opener = signal<HTMLElement | null>(null);
  #destroyed = false;
  /** The touch press in progress, or the opened one until its click or the next press. */
  #press: Press | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** The key of the accepted keyboard press, until its keyup. */
  #key: string | null = null;
  /** A pointer went down since the tracked key's keydown: a `contextmenu` now is the pointer's. */
  #keyPointer = false;
  #pending: Pending | null = null;
  /**
   * The latest press in the area and the focus it began with, until that gesture invokes, its
   * `click` ends it, or another `pointerdown` or `keydown` comes.
   */
  #pressFocus: PressFocus | null = null;
  /** The open decision the latest invocation's opening made, which Escape cancels until it's shown. */
  #opened: MenuIntent | null = null;

  constructor() {
    if (this.#menu.parent !== null) {
      throw new Error("ogContextMenuTrigger requires a nearest ogMenu root, not an ogMenuSub.");
    }

    this.#destroyRef.onDestroy(() => {
      this.#destroyed = true;
      this.#pending = null;
      this.#endPress();
      areas.delete(this);
    });

    // Becoming disabled ends the hold, the tracked key and the press's focus for good.
    effect(() => {
      if (this.#menu.disabled()) {
        untracked(() => {
          this.#endPress();
          this.#key = null;
          this.#pressFocus = null;
        });
      }
    });

    // A newer decision retires the pending invocation; the native close opens it.
    effect(() => {
      const intent = this.#menu.intent();
      const content = this.#menu.contentHost();
      const disabled = this.#menu.disabled();
      const close = this.#anchor.nativeClose();

      untracked(() => this.#settle(intent, content, disabled, close));
    });

    afterNextRender(() => this.#listen());
  }

  /** @internal Registers the area as its Menu's opener once Angular has set its inputs. */
  ngOnInit(): void {
    this.#menu.registerOpener({ element: this.#opener, id: null }, this.#destroyRef);
  }

  /** @internal Right-click, Ctrl+click, a screen reader's command and a touch hold's native event. */
  protected contextmenu(event: MouseEvent): void {
    const isClaimed = event.defaultPrevented;

    if (isClaimed || replayed(event) || this.#menu.disabled() || this.#inMenuWithin(event)) {
      return;
    }

    event.preventDefault();
    claimedContextMenus.set(event, this.#area);
    // The newest gesture wins from its claim: every other area's invocation that was waiting when
    // this dispatch began retires here; one a listener made during it is newer and stays.
    this.#retireOthers(event);

    // The keyboard press already invoked: the engine's own event for it opens nothing.
    if (this.#isKeyGesture(event)) {
      return;
    }

    // A touch contact's own event takes the focus its press began with, as its timer would.
    let focus = this.#pressFocusOf(event);
    const press = this.#pressOf(event);

    if (press !== null) {
      if (press.opened) {
        return;
      }

      press.opened = true;
      focus = press.focus;
      clearTimeout(this.#timer);
    }

    this.#invoke({ x: event.clientX, y: event.clientY }, "pointer", focus, event);
  }

  /** @internal The ContextMenu key, Shift+F10, and Escape during an invocation's opening. */
  protected keydown(event: KeyboardEvent): void {
    const isModified = event.altKey || event.ctrlKey || event.metaKey;

    if (event.defaultPrevented || event.isComposing || isModified || replayed(event)) {
      return;
    }

    // A key from inside a Menu Content authored within the area is that menu's.
    if (this.#inMenuWithin(event)) {
      return;
    }

    // Disabled at the event, as the button Trigger samples it: Escape is left to enclosing layers.
    if (event.key === "Escape") {
      if (!this.#endIfDisabled()) {
        this.#escape(event);
      }

      return;
    }

    const isContextKey = event.key === "ContextMenu" && !event.shiftKey;
    const isShiftF10 = event.key === "F10" && event.shiftKey;
    const [target] = event.composedPath();

    if ((!isContextKey && !isShiftF10) || this.#menu.disabled() || !(target instanceof Element)) {
      return;
    }

    event.preventDefault();

    // An auto-repeat of a press this area didn't accept, as one held from before hydration.
    if (event.repeat) {
      return;
    }

    this.#key = event.key;
    this.#keyPointer = false;
    this.#pressFocus = null;
    this.#invoke(keyboardPoint(target), "keyboard", ɵdeepActiveElement(this.#document), event);
  }

  /**
   * @internal Any press keeps the focus it began with, which its `mousedown` may move before the
   * `contextmenu`; a primary touch press starts a hold in the innermost enabled area.
   */
  protected pressed(event: PointerEvent): void {
    if (replayed(event)) {
      return;
    }

    const focus = ɵdeepActiveElement(this.#document);
    const point = { x: event.clientX, y: event.clientY };

    this.#pressFocus = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      button: event.button,
      point,
      focus,
    };

    const isTouch = event.pointerType === "touch" && event.isPrimary && event.button === 0;

    if (
      !isTouch ||
      claimedPresses.has(event) ||
      this.#menu.disabled() ||
      this.#inMenuWithin(event)
    ) {
      return;
    }

    claimedPresses.add(event);

    const press: Press = {
      pointerId: event.pointerId,
      point,
      last: point,
      focus,
      opened: false,
      released: false,
      releasePoint: null,
    };

    this.#endPress();
    this.#press = press;
    this.#timer = setTimeout(() => this.#held(press), HOLD_DELAY);
  }

  /** The hold's timer: opens unless the press ended, or the area went away or became disabled. */
  #held(press: Press): void {
    if (this.#press !== press || this.#destroyed || untracked(this.#menu.disabled)) {
      return;
    }

    press.opened = true;
    this.#pressFocus = null;
    this.#invoke(press.point, "pointer", press.focus, null);
  }

  /** Records, once per event, every area's pending invocation as its dispatch begins. */
  #stamp(event: Event): void {
    if (gestureStarts.has(event)) {
      return;
    }

    const existing = new Set<Pending>();

    for (const area of areas) {
      if (area.#pending !== null) {
        existing.add(area.#pending);
      }
    }

    gestureStarts.set(event, existing);
  }

  /**
   * Retires this area's pending invocation if `gesture` found it waiting when its dispatch began;
   * with no gesture (a hold's timer) or an unstamped one, whatever is pending.
   */
  #retire(gesture: Event | null): void {
    const existing = gesture === null ? undefined : gestureStarts.get(gesture);

    if (this.#pending !== null && (existing === undefined || existing.has(this.#pending))) {
      this.#pending = null;
    }
  }

  /** Retires every other area's pending invocation that `gesture` found waiting. */
  #retireOthers(gesture: Event | null): void {
    for (const area of areas) {
      if (area !== this) {
        area.#retire(gesture);
      }
    }
  }

  /** Escape from inside the area while an invocation's opening is pending: cancels it, consumed. */
  #escape(event: KeyboardEvent): void {
    const pending = this.#pending;

    if (pending !== null) {
      event.preventDefault();
      this.#pending = null;

      return;
    }

    const opened = this.#opened;
    const isOpening =
      opened !== null &&
      untracked(this.#menu.intent) === opened &&
      !untracked(this.#menu.participating);

    if (isOpening) {
      event.preventDefault();
      this.#menu.close();
    }
  }

  /**
   * One invocation at `point`, made with `focused` before it by `gesture` (null for a hold's timer).
   * It retires every other area's pending invocation that was waiting when `gesture` began: the
   * newest gesture wins. While Content is still shown, open or exiting, it closes
   * the tree and, once that close is accepted (or an exit already runs), waits for the native close,
   * keeping the current opener; a refused or superseded close leaves nothing waiting. Otherwise it
   * opens at once with `focused` as opener.
   */
  #invoke(
    point: ɵOrigamiFloatingPoint,
    modality: Modality,
    focused: Element | null,
    gesture: Event | null,
  ): void {
    this.#retireOthers(gesture);

    const pending = this.#pending;
    const content = untracked(this.#menu.contentHost);

    // Reused only while still admitted: inside its own close (no decision yet), or while its
    // decision and Content hold. A stale one is dropped and this event starts afresh.
    if (pending !== null) {
      const { repeat } = pending;
      const isClosing = repeat.intent === null;
      const isCurrent =
        repeat.intent === untracked(this.#menu.intent) &&
        repeat.content === content &&
        !untracked(this.#menu.disabled);

      // A new revision of the same repeat: a gesture that began before this one retires only the
      // revision it found.
      if (isClosing || isCurrent) {
        this.#pending = { point, modality, repeat };

        return;
      }

      this.#pending = null;
    }

    const isPresented = content !== null && content.matches(":popover-open");

    if (isPresented) {
      // Stored before the close: an invocation inside it revises this repeat, a retirement inside
      // it removes it, and either stands.
      const repeat: Repeat = { content, intent: null, close: untracked(this.#anchor.nativeClose) };

      this.#pending = { point, modality, repeat };

      if (untracked(this.#menu.open)) {
        // No focus move: the reopen's request takes it.
        this.#menu.closeTree(() => {});
      }

      if (this.#destroyed || this.#pending?.repeat !== repeat) {
        return;
      }

      const intent = untracked(this.#menu.intent);
      const isAccepted = !intent.open && untracked(this.#menu.contentHost) === content;

      if (!isAccepted) {
        this.#pending = null;

        return;
      }

      repeat.intent = intent;

      return;
    }

    this.#open(point, this.#openerFor(focused), modality);
  }

  /** `focused` unless it's the body or in this menu; else the area. */
  #openerFor(focused: Element | null): HTMLElement {
    // An SVG or MathML element counts as the area: an opener is an HTML element.
    if (
      focused instanceof HTMLElement &&
      focused !== this.#document.body &&
      !this.#menu.containsContent(focused)
    ) {
      return focused;
    }

    return this.#area;
  }

  /** Writes the invocation, then runs Menu's opening with a request for the first item. */
  #open(point: ɵOrigamiFloatingPoint, opener: HTMLElement, modality: Modality): void {
    this.#opener.set(opener);
    this.#anchor.point.set(point);

    if (modality === "keyboard") {
      this.#menu.keyed();
    } else {
      this.#menu.pointed();
    }

    this.#menu.enter("first");

    if (this.#destroyed) {
      return;
    }

    const intent = untracked(this.#menu.intent);

    this.#opened = null;

    if (intent.open) {
      this.#opened = intent;
    }
  }

  /** Retires the pending invocation on a newer decision, or opens it once Content natively closed. */
  #settle(
    intent: MenuIntent,
    content: HTMLElement | null,
    disabled: boolean,
    close: object | null,
  ): void {
    const pending = this.#pending;

    // A close in progress settles in `#invoke`.
    if (pending === null || pending.repeat.intent === null) {
      return;
    }

    const { repeat } = pending;

    if (disabled || content !== repeat.content || intent !== repeat.intent) {
      this.#pending = null;

      return;
    }

    if (close === repeat.close) {
      return;
    }

    this.#pending = null;
    this.#open(pending.point, untracked(this.#opener) ?? this.#area, pending.modality);
  }

  /** Whether the event came from inside a Menu's Content authored within this area. */
  #inMenuWithin(event: Event): boolean {
    for (const target of event.composedPath()) {
      if (target === this.#area) {
        return false;
      }

      if (menuContentHosts.has(target)) {
        return true;
      }
    }

    return false;
  }

  #inArea(target: EventTarget | null): boolean {
    return target instanceof Node && ɵflatTreeContains(this.#area, target);
  }

  #inContent(target: EventTarget | null): boolean {
    return target instanceof Element && this.#menu.containsContent(target);
  }

  /**
   * The touch press a `contextmenu` belongs to: one carrying pointer data matches by contact, one
   * with only mouse data by the press's last coordinates.
   */
  #pressOf(event: MouseEvent): Press | null {
    const press = this.#press;

    if (press === null) {
      return null;
    }

    const origin = originOf(event);

    if (origin === "none") {
      return null;
    }

    if (event instanceof PointerEvent && origin === "pointer") {
      const isContact = event.pointerType === "touch" && event.pointerId === press.pointerId;

      if (isContact) {
        return press;
      }

      return null;
    }

    for (const point of [press.point, press.last, press.releasePoint]) {
      if (point !== null && event.clientX === point.x && event.clientY === point.y) {
        return press;
      }
    }

    return null;
  }

  /**
   * The focus the press behind `event` began with, when the latest press in the area is that
   * `contextmenu`'s own (its pointer, or for one with mouse data only where it went down); else the
   * focus now, as for a screen reader's command. Either way the press's focus is used up.
   */
  #pressFocusOf(event: MouseEvent): Element | null {
    const snapshot = this.#pressFocus;

    this.#pressFocus = null;

    if (snapshot === null) {
      return ɵdeepActiveElement(this.#document);
    }

    const origin = originOf(event);
    let isOwn = event.clientX === snapshot.point.x && event.clientY === snapshot.point.y;

    if (origin === "none") {
      isOwn = false;
    } else if (event instanceof PointerEvent && origin === "pointer") {
      isOwn = event.pointerId === snapshot.pointerId && event.pointerType === snapshot.pointerType;
    }

    // A pointerdown is only its own button's press: a secondary button chorded onto a held primary
    // one sends no pointerdown of its own, so it reads focus as it is, Ctrl held or not. A Ctrl+click
    // whose event reports the primary button is its press's.
    const isOwnButton = snapshot.pointerType === "touch" || event.button === snapshot.button;

    if (isOwn && isOwnButton) {
      return snapshot.focus;
    }

    return ɵdeepActiveElement(this.#document);
  }

  /**
   * Whether `event` is the tracked key's own native `contextmenu`: during that press, with no pointer
   * down since, aimed at this area or its menu, where the key's focus is.
   */
  #isKeyGesture(event: MouseEvent): boolean {
    // A pointer's event, by its metadata or by a pointer down since the keydown, is never the key's.
    if (this.#key === null || this.#keyPointer || originOf(event) === "pointer") {
      return false;
    }

    return this.#inArea(event.target) || this.#inContent(event.target);
  }

  #endPress(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#press = null;
  }

  /** The document listeners: outside gestures, the tracked key and touch press, and the click. */
  #listen(): void {
    if (this.#destroyed) {
      return;
    }

    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    const capture = { capture: true, signal: listeners.signal };
    const view = this.#document.defaultView;

    this.#destroyRef.onDestroy(() => listeners.abort());

    // Capture, before any target or bubble listener: the gesture's start.
    this.#document.addEventListener("contextmenu", (event) => this.#stamp(event), capture);
    // Bubble, after any area and any Content's own listeners.
    this.#document.addEventListener(
      "contextmenu",
      (event) => this.#documentContextMenu(event),
      options,
    );

    this.#document.addEventListener(
      "keydown",
      (event) => {
        this.#stamp(event);

        if (!this.#inArea(event.target)) {
          this.#retire(event);
        }

        // A key is no press: its invocation reads focus as it is.
        this.#pressFocus = null;

        if (this.#key === null || this.#endIfDisabled()) {
          return;
        }

        // The tracked key's auto-repeats, wherever focus went meanwhile.
        if (event.key === this.#key) {
          event.preventDefault();
        } else {
          this.#key = null;
        }
      },
      capture,
    );
    this.#document.addEventListener(
      "keyup",
      (event) => {
        if (this.#key === null || this.#endIfDisabled()) {
          return;
        }

        if (event.key === this.#key) {
          event.preventDefault();
          this.#key = null;
        }
      },
      capture,
    );
    view?.addEventListener(
      "blur",
      () => {
        this.#key = null;
      },
      options,
    );

    this.#document.addEventListener(
      "pointerdown",
      (event) => {
        this.#stamp(event);

        if (!this.#inArea(event.target)) {
          this.#retire(event);
        }

        // A new press ends any hold and an opened one's correlation, and keeps its own focus. During
        // a tracked key, a `contextmenu` from now on is the pointer's.
        this.#endPress();
        this.#pressFocus = null;

        if (this.#key !== null) {
          this.#keyPointer = true;
        }
      },
      capture,
    );
    this.#document.addEventListener("pointermove", (event) => this.#moved(event), capture);

    for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
      this.#document.addEventListener(
        type,
        (event) => {
          this.#lifted(event);
          this.#pressEnded(event);
        },
        capture,
      );
    }

    // The hold's compatibility mousedown would move focus from the first item to Content.
    this.#document.addEventListener(
      "mousedown",
      (event) => {
        if (this.#endIfDisabled()) {
          return;
        }

        if (this.#press?.released === true && event.button === 0) {
          event.preventDefault();
        }
      },
      capture,
    );
    // The hold's click, often retargeted to the shown Content, reaches no listener. It is the next
    // pointer click after the opened contact's release, whatever pointer data an engine gives it
    // (WebKit reports touch clicks as mouse ones): a real mouse click comes after its own
    // `pointerdown`, which ends the correlation. Only a pointer produces a `MouseEvent` click with a
    // nonzero detail; a keyboard activation's (detail 0) and a script's plain `Event` pass and leave
    // the correlation in place.
    this.#document.addEventListener(
      "click",
      (event) => {
        const press = this.#press;
        const isHoldClick =
          press !== null && press.released && event instanceof MouseEvent && event.detail > 0;

        // A click ends its gesture: its press's focus belongs to nothing later.
        this.#pressFocus = null;

        if (isHoldClick && !this.#endIfDisabled()) {
          this.#press = null;
          event.preventDefault();
          event.stopImmediatePropagation();
        }
      },
      capture,
    );
    areas.add(this);
  }

  /**
   * Whether the root is disabled now, read at the event: then the hold, its correlation and the
   * tracked key end here, before any suppression, as the disabled effect would end them later.
   */
  #endIfDisabled(): boolean {
    if (!untracked(this.#menu.disabled)) {
      return false;
    }

    this.#endPress();
    this.#key = null;
    this.#pressFocus = null;

    return true;
  }

  /**
   * The latest press's focus ends with that press, however it ends: a cancel, a capture loss or a
   * release. A secondary button's release keeps it until the end of this task, since some engines
   * send that press's `contextmenu` right after its release.
   */
  #pressEnded(event: PointerEvent): void {
    const snapshot = this.#pressFocus;

    if (snapshot === null || snapshot.pointerId !== event.pointerId) {
      return;
    }

    const isSecondaryRelease = event.type === "pointerup" && event.button === 2;

    if (!isSecondaryRelease) {
      this.#pressFocus = null;

      return;
    }

    setTimeout(() => {
      if (this.#pressFocus === snapshot) {
        this.#pressFocus = null;
      }
    });
  }

  /**
   * A `contextmenu` anywhere, after the areas, unless this area's Menu is disabled: one of this
   * area's own key or hold is swallowed; while the menu is open, one inside its Content is
   * cancelled. Then the gesture's outside dismissal runs, once for every area.
   */
  #documentContextMenu(event: MouseEvent): void {
    if (untracked(this.#menu.disabled)) {
      this.#dismissOutside(event);

      return;
    }

    // Another area's claim already retired this area's pending invocation when it claimed; one
    // made since, by a listener during this event, is newer and stays.
    const claimant = claimedContextMenus.get(event);
    const isOwnGesture =
      claimant !== this.#area &&
      (this.#isKeyGesture(event) || this.#pressOf(event)?.opened === true);

    if (isOwnGesture) {
      event.preventDefault();
    } else if (untracked(this.#menu.open) && this.#inContent(event.target)) {
      if (!event.defaultPrevented) {
        event.preventDefault();
      }
    }

    this.#dismissOutside(event);
  }

  /** Whether `event` is outside this area's open menu: elsewhere, or claimed by another area. */
  #isOutside(event: MouseEvent): boolean {
    // Participating, as the outside-pointer path admits branches: a request that presents nothing
    // yet, as before its first point or with its Content not hydrated, stays.
    if (untracked(this.#menu.disabled) || !this.#menu.isParticipating()) {
      return false;
    }

    const claimant = claimedContextMenus.get(event);

    if (claimant === this.#area || this.#inContent(event.target)) {
      return false;
    }

    if (this.#isKeyGesture(event) || this.#pressOf(event)?.opened === true) {
      return false;
    }

    return claimant !== undefined || !this.#inArea(event.target);
  }

  /**
   * One outside dismissal for a `contextmenu`, as the outside-pointer path makes them: of the open
   * menus it's outside, only those not covered by another one in their dismissal branch are
   * dismissed, so a member that vetoes keeps its whole branch open. Their defaults stay intact.
   */
  #dismissOutside(event: MouseEvent): void {
    if (dismissedOutside.has(event)) {
      return;
    }

    dismissedOutside.add(event);

    const candidates: MenuContext[] = [];

    for (const area of areas) {
      if (area.#isOutside(event)) {
        candidates.push(area.#menu);
      }
    }

    // Every branch is captured before any dismissal's callbacks run; each is dismissed only while
    // its capture is still current.
    const branches: [MenuContext, MenuBranch][] = [];

    for (const menu of candidates) {
      if (!menu.coveredBy(candidates)) {
        branches.push([menu, menu.captureBranch()]);
      }
    }

    for (const [menu, branch] of branches) {
      menu.dismissOutside(branch);
    }
  }

  /** A move beyond the slop ends a hold that hasn't opened. */
  #moved(event: PointerEvent): void {
    const press = this.#press;

    if (press === null || press.released || press.pointerId !== event.pointerId) {
      return;
    }

    press.last = { x: event.clientX, y: event.clientY };

    if (press.opened) {
      return;
    }

    const isBeyondSlop =
      Math.abs(event.clientX - press.point.x) > HOLD_SLOP ||
      Math.abs(event.clientY - press.point.y) > HOLD_SLOP;

    if (isBeyondSlop) {
      this.#endPress();
    }
  }

  /** The contact lifting ends the hold; an opened one stays correlated until its click. */
  #lifted(event: PointerEvent): void {
    const press = this.#press;

    if (press === null || press.released || press.pointerId !== event.pointerId) {
      return;
    }

    clearTimeout(this.#timer);

    if (press.opened) {
      press.released = true;
      press.releasePoint = { x: event.clientX, y: event.clientY };

      return;
    }

    this.#press = null;
  }
}
