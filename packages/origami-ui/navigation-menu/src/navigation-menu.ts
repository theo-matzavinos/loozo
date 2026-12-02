import {
  DestroyRef,
  Directive,
  ElementRef,
  Service,
  afterEveryRender,
  afterRenderEffect,
  computed,
  forwardRef,
  inject,
  input,
  model,
  numberAttribute,
  signal,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type, WritableSignal } from "@angular/core";
import { EventPhase } from "@angular/core/primitives/event-dispatch";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { NavigationMenuIntent } from "./navigation-menu-intent";
import type { NavigationMenuItemContext } from "./navigation-menu-item";

/** Whole, substitutable root configuration, resolved after construction. */
export abstract class OrigamiNavigationMenuOptions {
  /**
   * The value of the item requested open, `null` for none; direct model default `null`. Item
   * activation, hover intent and dismissal write it. It's a request, not a shown panel: an item
   * registered later with that value (in a `@defer` block, say) opens then, and a panel's exit
   * retention isn't part of it. A mounted Panel's State says what is shown.
   */
  abstract readonly value: WritableSignal<string | null>;
  /**
   * Mouse or pen rest on a Trigger before its panel opens while none is open, in milliseconds,
   * direct default 200. Read once, when an open is scheduled; a value that isn't finite or lies
   * outside 0 to 2,147,483,647 throws `RangeError` then rather than clamping.
   */
  abstract readonly openDelay: Signal<number>;
  /**
   * Delay after the pointer leaves a hover-opened item before its panel closes, in milliseconds,
   * direct default 150. Validated when an open is scheduled and read when a close is scheduled,
   * with `openDelay`'s bounds.
   */
  abstract readonly closeDelay: Signal<number>;

  /**
   * Replaces all root Options with an existing compatible provider.
   * @param type - Supplier of a compatible concrete or abstract provider class; supports forward
   *   references.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiNavigationMenuOptions> | AbstractType<OrigamiNavigationMenuOptions>,
  ): Provider {
    return { provide: OrigamiNavigationMenuOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all root Options, without merging unused directive defaults.
   * @param factory - Injection-context factory supplying `value`, `openDelay` and `closeDelay`.
   *   Ordinary writable signals are valid.
   * @returns A local provider; writes do not fabricate outputs from an unused directive model.
   */
  static provideFactory(factory: () => OrigamiNavigationMenuOptions): Provider {
    return { provide: OrigamiNavigationMenuOptions, useFactory: factory };
  }
}

/**
 * How the open item was opened: `hover` by mouse or pen rest, so it closes when the pointer leaves;
 * `sticky` by activation, the application or a promotion, so it doesn't close when the pointer
 * leaves; dismissal, another activation or a warm switch replaces it.
 */
export type NavigationMenuKind = "hover" | "sticky";

/**
 * The root's record of the open item. A new object for every write of `value`; delayed work
 * captures it and does nothing once it is no longer current. A promotion changes `kind` in place,
 * so work that doesn't depend on the kind, such as a Link's close, survives it.
 */
export type NavigationMenuDecision = {
  readonly value: string | null;
  readonly item: NavigationMenuItemContext | undefined;
  kind: NavigationMenuKind;
};

/** Whether `target` is a node inside `element`. */
function contained(element: Element | null, target: EventTarget | null): boolean {
  return target instanceof Node && element !== null && element.contains(target);
}

/** A top-layer element the nav may sit in, which takes Escape while shown: a Dialog or a popover. */
const LAYER = "dialog, [popover]";

/** An Escape the root may act on: not already handled, not composing. */

function escapeKey(event: KeyboardEvent): boolean {
  return event.key === "Escape" && !event.defaultPrevented && !event.isComposing;
}

/**
 * Whether Angular is replaying an event that reached the server-rendered nav before it hydrated:
 * eager hydration marks it `EventPhase.REPLAY`, incremental hydration delivers it after its
 * dispatch ended, in phase `NONE`. Its default already happened and can't be prevented.
 */
function replayed(event: Event): boolean {
  return event.eventPhase === EventPhase.REPLAY || event.eventPhase === Event.NONE;
}

/** A trusted primary-button press. */
function primaryPress(event: PointerEvent): boolean {
  return event.isTrusted && event.isPrimary && event.button === 0;
}

/**
 * An overlay in an open panel that takes Escape before the panel: a participating Origami
 * Popover-family Content (Floating marks a Content `inert` while it doesn't participate, also
 * during its exit), a native popover, or an open dialog.
 */
const OVERLAY = ":popover-open:not([inert]), dialog[open]";

/** @internal Nearest logical Navigation menu owner. Not exported as an application authoring API. */
@Service({ autoProvided: false })
export class NavigationMenuContext {
  /** The root's element: the nav whose subtree is "inside" for focus and presses. */
  readonly host: HTMLElement = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #options = injectDeferred(OrigamiNavigationMenuOptions);
  readonly #items = signal<ReadonlySet<NavigationMenuItemContext>>(new Set());
  #decision: NavigationMenuDecision = { value: null, item: undefined, kind: "sticky" };
  #destroyed = false;
  /** The item whose panel last received focus; cleared only by a real focus target outside it. */
  #focusClaim: NavigationMenuItemContext | null = null;
  /** Set by a trusted primary press inside the nav until the next task. */
  #insidePress: ReturnType<typeof setTimeout> | null = null;
  /**
   * The open decision under which a blank-space press took focus out of the nav and the panel
   * stayed: while it's current, the next focus beside the nav closes it.
   */
  #pressedAway: NavigationMenuDecision | null = null;
  /** Mouse and pen hover intent; its Triggers and Panels forward their pointer events to it. */
  readonly intent = new NavigationMenuIntent(this);

  /** The effective `value` Option, read at render by Items and Panels. */
  readonly value = computed(() => this.#options().value());

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.#destroyed = true;
      this.#focusClaim = null;
      this.#clearInsidePress();
      this.intent.clear();
    });

    // Browser only. One rule for every close path: focus that fell to the body from a closing
    // panel goes back to a trigger.
    afterEveryRender(() => this.#restoreFocus());

    // Browser only: document and window listeners exist while an item is open.
    afterRenderEffect((onCleanup) => {
      // An application write rebuilds the decision here at the latest, ending the hover timers
      // and corridor of the one it replaced.
      if (this.decision().item === undefined) {
        return;
      }

      const document = this.host.ownerDocument;
      const window = document.defaultView;

      if (window === null) {
        return;
      }

      const escape = (event: KeyboardEvent) => this.#escapeOutside(event);
      const press = (event: PointerEvent) => this.#press(event);
      const track = (event: PointerEvent) => this.intent.track(event);
      const arrived = (event: FocusEvent) => this.#focusArrived(event);
      // The Dialog or popover the nav sits in, open now or later: its own bubbling Escape reaches
      // it before the document's layer listener would dismiss it.
      const layer = this.host.parentElement?.closest<HTMLElement>(LAYER) ?? null;
      const escapeInLayer = (event: KeyboardEvent) => this.#escapeInLayer(event, layer!);

      window.addEventListener("keydown", escape);
      document.addEventListener("pointerdown", press, true);
      document.addEventListener("pointermove", track, true);
      document.addEventListener("focusin", arrived, true);
      layer?.addEventListener("keydown", escapeInLayer);
      onCleanup(() => {
        window.removeEventListener("keydown", escape);
        document.removeEventListener("pointerdown", press, true);
        document.removeEventListener("pointermove", track, true);
        document.removeEventListener("focusin", arrived, true);
        layer?.removeEventListener("keydown", escapeInLayer);
      });
    });
  }

  /** Whether the root is destroyed; nothing is written afterwards. */
  isDestroyed(): boolean {
    return this.#destroyed;
  }

  /** The effective delays, unvalidated; their readers validate them. */
  openDelay(): number {
    return this.#options().openDelay();
  }

  closeDelay(): number {
    return this.#options().closeDelay();
  }

  /** Registers an Item from its `ngOnInit`, unless its view is already destroyed; `destroyRef` removes it. */
  register(item: NavigationMenuItemContext, destroyRef: DestroyRef): void {
    if (destroyRef.destroyed) {
      return;
    }

    this.#items.update((items) => new Set(items).add(item));
    destroyRef.onDestroy(() => {
      this.#items.update((items) => {
        const remaining = new Set(items);
        remaining.delete(item);
        return remaining;
      });
    });
  }

  /** Whether `item` is registered with this root, not disabled, and the root is alive. */
  enabled(item: NavigationMenuItemContext): boolean {
    return !this.#destroyed && this.#items().has(item) && !item.disabled();
  }

  /** The registered item the effective `value` names, if any. */
  current(): NavigationMenuItemContext | undefined {
    const value = this.value();

    if (value === null) {
      return undefined;
    }

    for (const item of this.#items()) {
      if (item.value() === value) {
        return item;
      }
    }

    return undefined;
  }

  /** The enabled registered item whose Trigger contains `target`, if any. */
  triggerItem(target: EventTarget | null): NavigationMenuItemContext | undefined {
    if (!(target instanceof Node)) {
      return undefined;
    }

    for (const item of this.#items()) {
      if (item.trigger?.contains(target) && this.enabled(item)) {
        return item;
      }
    }

    return undefined;
  }

  /**
   * The current decision, rebuilt as `sticky` when the effective `value` or the item it names
   * changed without a write of this root (an application write or a late registration); the
   * hover intent of the one it replaces ends.
   */
  decision(): NavigationMenuDecision {
    const value = this.value();
    const item = this.current();

    if (value !== this.#decision.value || item !== this.#decision.item) {
      this.intent.clear();
      this.#decision = { value, item, kind: "sticky" };
    }

    return this.#decision;
  }

  /** Whether `decision` is still the current one and the effective `value` still matches it. */
  fresh(decision: NavigationMenuDecision): boolean {
    return !this.#destroyed && this.decision() === decision;
  }

  /**
   * Turns the current hover decision for `item` into a sticky one, in place, and ends its hover
   * timers and corridor; returns whether it did.
   */
  promote(item: NavigationMenuItemContext): boolean {
    const decision = this.decision();

    if (decision.item !== item || decision.kind !== "hover") {
      return false;
    }

    decision.kind = "sticky";
    this.intent.clear();
    return true;
  }

  /**
   * An Item's own expansion request, from its Trigger's activation: `true` opens it as `sticky`;
   * `false`, while `value` still names it, promotes a hover-opened panel (the panel under the
   * user's click stays) and closes a sticky one. Ignored once destroyed, for an unregistered item
   * and while the item is disabled.
   */
  request(item: NavigationMenuItemContext, expanded: boolean): void {
    if (!this.enabled(item)) {
      return;
    }

    if (expanded) {
      this.write(item, "sticky");
    } else if (this.value() === item.value() && !this.promote(item)) {
      this.write(null, "sticky");
    }
  }

  /**
   * The root's own `keydown`: Escape while focus is in the nav closes the open panel and prevents
   * the key, unless the panel holds an overlay that takes it first. Focus inside the panel moves to
   * its Trigger, and the panel turns `inert` at once: the next key can arrive before Angular
   * renders (its Panel reconciles `inert` after the render). An Escape replayed after hydration
   * closes the same way without being prevented. A focus handler that changes `value` while focus
   * moves to the Trigger takes precedence.
   */
  escape(event: KeyboardEvent): void {
    const current = this.current();

    if (current === undefined || !escapeKey(event)) {
      return;
    }

    const panel = current.panel;

    if (panel?.querySelector(OVERLAY)) {
      return;
    }

    if (!replayed(event)) {
      event.preventDefault();
    }

    const decision = this.decision();

    if (contained(panel, this.host.ownerDocument.activeElement)) {
      current.trigger?.focus();

      if (!this.fresh(decision)) {
        return;
      }
    }

    this.write(null, "sticky");

    if (panel !== null && current.panel === panel && this.current() !== current) {
      panel.inert = true;
    }
  }

  /**
   * The root's own `focusout`. Focus moving to an element outside the nav closes the open panel,
   * while `value` names a registered item, so an application request for an item not registered
   * yet stands; a move outside the claimed panel clears the focus claim. A blur to nowhere while a press inside the
   * nav is marked (a press on blank panel space blurs to the body in every engine), or to an element
   * around the nav, as Firefox and WebKit focus a Dialog the press is in, keeps the panel open and
   * drops the claim, so focus isn't pulled back to a Trigger. Any other blur to nowhere
   * keeps the claim; with no claim, the panel closes on a microtask if the document still has focus
   * and it isn't in the nav, so a window switch keeps it open. A focus move replayed after
   * hydration is ignored: it describes focus as it was before, not where it is now.
   */
  focusLeft(event: FocusEvent): void {
    if (replayed(event)) {
      return;
    }

    const destination = event.relatedTarget;

    if (
      destination instanceof Element &&
      this.#insidePress !== null &&
      destination.contains(this.host)
    ) {
      // A press on blank space focused a container of the nav, as Firefox and WebKit focus a
      // Dialog: like a blur to nowhere, nothing is left to restore focus from.
      this.#focusClaim = null;
      this.#pressedAway = this.decision();
      return;
    }

    if (destination instanceof Element) {
      if (this.#focusClaim !== null && !contained(this.#focusClaim.panel, destination)) {
        this.#focusClaim = null;
      }

      if (!contained(this.host, destination) && this.current() !== undefined) {
        this.write(null, "sticky");
      }

      return;
    }

    if (destination !== null) {
      return;
    }

    if (this.#insidePress !== null) {
      // A press on blank space blurs on purpose: nothing is left to restore focus from.
      this.#focusClaim = null;
      this.#pressedAway = this.decision();
      return;
    }

    if (this.#focusClaim !== null) {
      return;
    }

    const decision = this.decision();

    if (decision.item === undefined) {
      return;
    }

    queueMicrotask(() => {
      const document = this.host.ownerDocument;

      if (
        this.fresh(decision) &&
        document.hasFocus() &&
        !contained(this.host, document.activeElement)
      ) {
        this.write(null, "sticky");
      }
    });
  }

  /**
   * A Panel's `focusin`: while its item is open, it claims focus and turns sticky. One replayed
   * after hydration counts only while focus is still inside that Panel: focus held through
   * hydration is claimed, focus that has moved on is history.
   */
  panelFocused(item: NavigationMenuItemContext, event: FocusEvent): void {
    if (this.current() !== item) {
      return;
    }

    if (!replayed(event) || contained(item.panel, this.host.ownerDocument.activeElement)) {
      this.#focusClaim = item;
      this.promote(item);
    }
  }

  /**
   * A Link's unmodified primary activation: the open panel closes on the next task, after the
   * click's later listeners (a router link navigates first), if `value` still names the item that
   * was open at the click.
   */
  linkActivated(): void {
    const decision = this.decision();

    if (decision.item === undefined) {
      return;
    }

    setTimeout(() => {
      if (this.fresh(decision)) {
        this.write(null, "sticky");
      }
    });
  }

  /**
   * The window's bubbling `keydown`: Escape not handled and not from inside the nav closes the open
   * item. Like the press listener, it acts only while a registered item is current: until the
   * after-render effect replaces it, a listener can outlive an application write of a value no
   * registered item has yet, and that request must stand.
   */
  #escapeOutside(event: KeyboardEvent): void {
    if (
      escapeKey(event) &&
      this.current() !== undefined &&
      !contained(this.host, this.host.ownerDocument.activeElement)
    ) {
      this.write(null, "sticky");
    }
  }

  /**
   * The document's capture-phase `focusin` while an item is open, after a blank-space press left
   * focus outside the nav with its panel kept (on the body, or on a Dialog around the nav): the
   * next focus on an element beside the nav closes it, as a move out of the nav would have. Focus
   * coming back into the nav or a newer decision ends that, while the item list changing doesn't,
   * and an element around the nav taking focus again, as when the window regains it, keeps the
   * panel. Any other focus outside the nav, such as a Dialog's
   * initial focus beside a nav whose item the application requested, is not a leave.
   */
  #focusArrived(event: FocusEvent): void {
    const target = event.target;

    const marked = this.#pressedAway;

    if (marked === null || !(target instanceof Element) || target.contains(this.host)) {
      return;
    }

    this.#pressedAway = null;

    if (this.fresh(marked) && !contained(this.host, target) && this.current() !== undefined) {
      this.#focusClaim = null;
      this.write(null, "sticky");
    }
  }

  /**
   * The bubbling `keydown` of the Dialog or popover the nav sits in: Escape not handled and not from
   * inside the nav closes the open item before that layer, and is prevented so the layer stays. A
   * closed layer holds no focus, so its keys come only while it is shown. An overlay open inside the layer (`OVERLAY`), in the panel or not, takes it first.
   */
  #escapeInLayer(event: KeyboardEvent, layer: Element): void {
    if (
      escapeKey(event) &&
      this.current() !== undefined &&
      !contained(this.host, this.host.ownerDocument.activeElement) &&
      layer.querySelector(OVERLAY) === null
    ) {
      event.preventDefault();
      this.write(null, "sticky");
    }
  }

  /**
   * The document's capture-phase `pointerdown` while an item is open. A press inside the open
   * panel makes a hover-opened panel sticky.
   */
  #press(event: PointerEvent): void {
    const current = this.current();

    if (!primaryPress(event) || current === undefined) {
      return;
    }

    if (!contained(this.host, event.target)) {
      this.#focusClaim = null;
      this.write(null, "sticky");
      return;
    }

    this.#clearInsidePress();
    this.#insidePress = setTimeout(() => {
      this.#insidePress = null;
    });

    if (contained(current.panel, event.target)) {
      this.promote(current);
    }
  }

  #clearInsidePress(): void {
    if (this.#insidePress !== null) {
      clearTimeout(this.#insidePress);
      this.#insidePress = null;
    }
  }

  /**
   * After every render while a focus claim exists: if focus fell to the body, it moves to the
   * Trigger of the item `value` now names, else the claimed item's, whichever is connected, not
   * disabled and not inert. A real newer focus target suppresses it; a document without focus
   * keeps the claim for later. A panel retained through its exit drops focus when it turns inert,
   * and the root's `focusout` brings the render that restores it. A Trigger that doesn't take focus
   * (one not rendered) passes to the next; a focus handler that moves focus elsewhere ends it.
   */
  #restoreFocus(): void {
    const claim = this.#focusClaim;
    const document = this.host.ownerDocument;

    if (claim === null || !document.hasFocus()) {
      return;
    }

    const active = document.activeElement;

    if (active !== null && active !== document.body) {
      if (!contained(claim.panel, active)) {
        this.#focusClaim = null;
      }

      return;
    }

    this.#focusClaim = null;

    for (const trigger of [this.current()?.trigger, claim.trigger]) {
      if (
        trigger !== null &&
        trigger !== undefined &&
        trigger.isConnected &&
        !trigger.matches(":disabled") &&
        trigger.closest("[inert]") === null
      ) {
        trigger.focus();

        const now = document.activeElement;

        if (now !== null && now !== document.body) {
          return;
        }
      }
    }
  }

  /**
   * Writes the effective `value` for `next` (or `null`) and records the new decision, ending the
   * hover intent of the previous one. A write of the value already in effect changes nothing.
   */
  write(next: NavigationMenuItemContext | null, kind: NavigationMenuKind): void {
    if (this.#destroyed) {
      return;
    }

    const value = next === null ? null : next.value();

    if (value === this.value()) {
      return;
    }

    this.intent.clear();
    this.#decision = { value, item: next ?? undefined, kind };
    this.#options().value.set(value);
  }
}

/**
 * Locally provided readonly facade for the nearest Navigation menu root; nested roots have
 * independent owners.
 */
@Service({ autoProvided: false })
export class OrigamiNavigationMenuState {
  readonly #context = inject(NavigationMenuContext);
  /**
   * The effective value of the item requested open, `null` for none. A value no registered item
   * has yet opens nothing until that item registers. An Item's `state.expanded()` says it's the
   * requested item, also while its Panel isn't mounted or hydrated yet; a mounted Panel's
   * `state.open()` says it's shown or exiting. Never writable.
   */
  readonly value: Signal<string | null> = this.#context.value;
}

/**
 * Navigation menu owner for a site header: top-level items that are links, disclosure buttons, or
 * a link with its own disclosure button, each revealing a panel authored in its item. It follows
 * the APG disclosure navigation pattern, not a menu: no widget roles, links stay links, buttons
 * stay buttons, and every control and visible panel link is its own Tab stop in authored order.
 * At most one panel is open, the one whose item `value` names.
 *
 * Parts belong to the nearest root. A root inside another root's panel is unsupported.
 *
 * @example
 * ```html
 * <nav ogNavigationMenu aria-label="Main" [(value)]="openSection">
 *   <ul>
 *     <li ogNavigationMenuItem value="products">
 *       <button ogNavigationMenuTrigger>Products</button>
 *       <div ogNavigationMenuPanel>
 *         <a ogNavigationMenuLink href="/analytics">Analytics</a>
 *       </div>
 *     </li>
 *     <li><a href="/pricing">Pricing</a></li>
 *   </ul>
 * </nav>
 * ```
 */
@Directive({
  selector: "[ogNavigationMenu]",
  exportAs: "ogNavigationMenu",
  providers: [
    OrigamiNavigationMenuOptions.provideExisting(() => OrigamiNavigationMenu),
    NavigationMenuContext,
    OrigamiNavigationMenuState,
  ],
  host: {
    "(keydown)": "escape($event)",
    "(focusout)": "focusLeft($event)",
  },
})
export class OrigamiNavigationMenu implements OrigamiNavigationMenuOptions {
  /** Own open-item model, default `null`; `valueChange` emits writes to this model. Replaced Options do not emit unused model outputs. */
  readonly value = model<string | null>(null);
  /**
   * Own open delay input in milliseconds, default 200, number-attribute coerced. Replaced Options
   * supply the effective value instead. An invalid effective value throws `RangeError` when an
   * open is scheduled.
   */
  readonly openDelay = input(200, { transform: numberAttribute });
  /**
   * Own close delay input in milliseconds, default 150, number-attribute coerced. Replaced Options
   * supply the effective value instead. An invalid effective value throws `RangeError` when an
   * open or a close is scheduled.
   */
  readonly closeDelay = input(150, { transform: numberAttribute });
  /** Local readonly facade of effective root Options. */
  readonly state = inject(OrigamiNavigationMenuState);

  readonly #context = inject(NavigationMenuContext);

  /** @internal The root's Escape. */
  protected escape(event: KeyboardEvent): void {
    this.#context.escape(event);
  }

  /** @internal Focus leaving a control inside the root. */
  protected focusLeft(event: FocusEvent): void {
    this.#context.focusLeft(event);
  }
}
