import {
  DestroyRef,
  Directive,
  ElementRef,
  Injector,
  PLATFORM_ID,
  Service,
  booleanAttribute,
  computed,
  forwardRef,
  inject,
  afterNextRender,
  input,
  model,
  signal,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type, WritableSignal } from "@angular/core";
import { isPlatformServer } from "@angular/common";
import type {
  OrigamiPresenceState,
  ɵOrigamiPresencePresentation,
} from "@loozo/origami-ui/presence";
import {
  injectDeferred,
  ɵOrigamiLayer,
  ɵOrigamiPresentationScope,
  ɵdeepActiveElement,
  ɵflatTreeContains,
} from "@loozo/origami-ui/utils";
import type { ɵOrigamiIntent } from "@loozo/origami-ui/utils";
import { ɵOrigamiFloating } from "./floating";
import type { ɵOrigamiFloatingPoint } from "./floating";
import type { OrigamiPopoverAnchorOptions } from "./popover-anchor";
import type { OrigamiPopoverContentOptions } from "./popover-content";
import type { OrigamiPopoverTriggerOptions } from "./popover-trigger";

/** Whole, substitutable root configuration, resolved after construction. */
export abstract class OrigamiPopoverOptions {
  /** Requested open state, writable by behavior; direct model default false. Not native visibility or exit retention. */
  abstract readonly open: WritableSignal<boolean>;
  /** Prevents Trigger activation, default false. External writes and dismissal remain authoritative. */
  abstract readonly disabled: Signal<boolean>;
  /**
   * User branch-dismissal permission, direct default true. The owner's own Trigger may bypass
   * only this owner's flag; any protected requested-open descendant still vetoes the whole
   * branch without partial writes. Script/model close ignores this permission.
   */
  abstract readonly dismissible: Signal<boolean>;

  /**
   * Replaces all root Options with an existing compatible provider.
   * @param type - Supplier of a compatible concrete or abstract provider class; supports forward
   *   references.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiPopoverOptions> | AbstractType<OrigamiPopoverOptions>,
  ): Provider {
    return { provide: OrigamiPopoverOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all root Options, without merging unused directive defaults.
   * @param factory - Injection-context factory supplying every required signal. Ordinary writable signals are valid.
   * @returns A local provider; writes do not fabricate outputs from an unused directive model.
   */
  static provideFactory(factory: () => OrigamiPopoverOptions): Provider {
    return { provide: OrigamiPopoverOptions, useFactory: factory };
  }
}

type Policy = { readonly disabled: boolean; readonly dismissible: boolean };
type IdentityPart = {
  readonly element: HTMLElement;
  /** A point anchor's viewport point, null until its first invocation; null for an Anchor. */
  readonly point: Signal<ɵOrigamiFloatingPoint | null> | null;
};
type TriggerPart = {
  readonly element: HTMLElement;
  readonly options: () => OrigamiPopoverTriggerOptions;
};
type ContentPart = {
  readonly element: HTMLElement;
  readonly options: () => OrigamiPopoverContentOptions;
  readonly presence: OrigamiPresenceState;
  readonly presentation: ɵOrigamiPresencePresentation;
  /** Focus is inside the Content, from its own focus events. */
  readonly focusWithin: Signal<boolean>;
};
type Parts = {
  readonly trigger: TriggerPart | null;
  readonly anchor: IdentityPart | null;
  readonly content: ContentPart | null;
};

/**
 * @internal Package-private: a composing root that supplies an element in its Popover's Trigger's
 * place, provided on the element that composes `ogPopover`: a combobox's or query field's own
 * `<input>`, which is also the Anchor, or Menu's context-menu opener, the element focused before
 * the area's latest invocation, wherever it is, which isn't the Anchor (the area is). While `input`
 * holds an element, that Popover presents without a Trigger, and Escape, Trigger dismissal and a
 * script close restore focus to that element instead of the Trigger, with the same eligibility.
 * Without one, or while `input` is null, Popover's own Trigger rules apply. Not an application API.
 */
export abstract class ɵOrigamiPopoverInputOwner {
  /** The composing root's element in the Trigger's place, or null while there is none. */
  abstract readonly input: Signal<HTMLElement | null>;
  /**
   * Optional: performs a focus restore Popover has decided on and found eligible, instead of
   * `input.focus()`, as `/hover-card` does to restore without reopening. `inside` is whether the
   * element focused before the close is, when the restore runs, inside this Popover's branch in
   * the flat tree; for a deferred script-close restore, which Popover schedules only when focus
   * was inside, it is true. Without it Popover focuses `input`.
   */
  readonly restore?: (input: HTMLElement, inside: boolean) => void;
}

/**
 * @internal Package-private, exported as `ɵOrigamiPopoverBoundary` for the context-menu point
 * anchor and the Autocomplete root; not an application API. A Popover branch boundary on an
 * element: a Popover root authored inside it, or on that element itself, but outside its owner's
 * Content, whose nearest enclosing Popover is the owner, the root on `host`, takes the owner's
 * parent as its own, as if the owner weren't there. `outer` is the next boundary up, so an inner
 * one never hides it.
 */
export abstract class PopoverBoundary {
  /** The element of the owning Popover root: the point anchor's root, or the Autocomplete root. */
  abstract readonly host: Element;
  /** The nearest boundary enclosing this one's element, null when there is none. */
  abstract readonly outer: PopoverBoundary | null;
}

/** Every Popover owner by the element whose root provides it: a point anchor finds its own by it. */
const popoverByHost = new WeakMap<Element, PopoverContext>();

/** @internal The Popover owner whose root is on `host`, null when there is none (yet). */
export function popoverOwnerOf(host: Element): PopoverContext | null {
  return popoverByHost.get(host) ?? null;
}

/** @internal Nearest logical Popover owner. Not exported as an application authoring API. */
@Service({ autoProvided: false })
export class PopoverContext {
  readonly #host = inject<ElementRef<Element>>(ElementRef).nativeElement;
  readonly #parent: PopoverContext | null = this.#resolveParent();
  readonly #server = isPlatformServer(inject(PLATFORM_ID));
  readonly #options = injectDeferred(OrigamiPopoverOptions);
  readonly #trigger = signal<TriggerPart | null>(null);
  readonly #anchor = signal<IdentityPart | null>(null);
  readonly #content = signal<ContentPart | null>(null);
  readonly #injector = inject(Injector);
  /** Stops each script-close restore still waiting for its render. */
  readonly #pendingRestores = new Set<() => void>();
  #destroyed = false;

  // Object identity detects invalidated/recomputed effective signal decisions, including
  // net-equal close/reopen before a pointer snapshot's next observation.
  readonly intent = computed<ɵOrigamiIntent>(() => ({ open: this.#options().open() }));
  readonly #policy = computed<Policy>(() => ({
    disabled: this.#options().disabled(),
    dismissible: this.#options().dismissible(),
  }));
  readonly desired = computed(() => this.intent().open);
  readonly disabled = computed(() => this.#policy().disabled);
  readonly dismissible = computed(() => this.#policy().dismissible);
  readonly parts = computed<Parts>(() => ({
    trigger: this.#trigger(),
    anchor: this.#anchor(),
    content: this.#content(),
  }));
  /**
   * Native presentation of Content against the Anchor, nested under the parent Popover's, or
   * without one under its modal scope's, the Dialog whose `<dialog>` contains its parts.
   */
  readonly floating: ɵOrigamiFloating = new ɵOrigamiFloating({
    label: "Popover",
    referenceLabel: "Anchor",
    intent: this.intent,
    // Derived from `parts` and the input owner's input, so its identity changes exactly when a
    // slot or that input does.
    parts: computed(() => {
      const parts = this.parts();
      const opener = parts.trigger !== null || this.#input() !== null;
      const anchor = parts.anchor;
      const point = anchor?.point?.() ?? null;
      // A point anchor is complete once an invocation gave it a point.
      const anchored = anchor !== null && (anchor.point === null || point !== null);

      return {
        reference: anchor?.element ?? null,
        point,
        content: parts.content,
        complete: opener && anchored && parts.content !== null,
      };
    }),
    parent: () => this.#parent?.floating ?? this.layer.scope()?.presentation ?? null,
    nextOrder: () => this.layer.nextOrder(),
    closed: (previous, interaction) => {
      const focus = ɵdeepActiveElement(this.layer.document);
      const restore = previous?.open === true && !interaction && this.layer.containsFocus(focus);

      // Restore only the owning closing trigger, never each suppressed descendant. After this
      // tick's render, so the Trigger's own content, also in a block or a child component, is
      // current when focus returns; still before the hide, in the earliest phase.
      if (restore && !this.#server) {
        this.#deferRestore(focus);
      }
    },
  });
  /**
   * Escape order and outside-pointer dismissal; a nested Popover joins its parent Popover's branch,
   * and without one its modal scope's.
   */
  readonly layer: ɵOrigamiLayer = new ɵOrigamiLayer({
    intent: this.intent,
    // Its identity changes exactly when parts or policy does: a captured branch must still match both.
    revision: computed(() => ({ parts: this.parts(), policy: this.#policy() })),
    dismissible: this.dismissible,
    parent: this.#parent?.layer ?? null,
    modal: null,
    joinsModalBranch: true,
    presentation: this.floating,
    containsTarget: (target) => {
      // A point anchor's element, a context-menu area, is outside: a press there closes the menu.
      let anchor = this.#anchor();

      if (anchor !== null && anchor.point !== null) {
        anchor = null;
      }

      for (const part of [this.#trigger(), anchor, this.#content()]) {
        if (part !== null && (target === part.element || part.element.contains(target))) {
          return true;
        }
      }

      return false;
    },
    containsFocus: (focus) => {
      const content = this.#content();

      return content !== null && ɵflatTreeContains(content.element, focus);
    },
    elements: () => {
      const elements: HTMLElement[] = [];

      for (const part of [this.#trigger(), this.#anchor(), this.#content()]) {
        if (part !== null) {
          elements.push(part.element);
        }
      }

      return elements;
    },
    closeFromInteraction: () => {
      this.floating.closeFromInteraction(() => this.#options().open.set(false));
    },
    restoreFocus: (expectedFocus) =>
      this.#restoreFocus(expectedFocus, this.layer.containsFocus(expectedFocus)),
  });
  readonly participating = this.floating.participating;
  readonly contentId = computed(() => this.#content()?.options().id() ?? null);
  /** Focus is inside this owner's own registered Content; false without one. */
  readonly contentHasFocus = computed(() => this.#content()?.focusWithin() ?? false);

  /**
   * The nearest enclosing Popover, except across a branch boundary: a root inside a point anchor of
   * that Popover but outside its Content takes that Popover's parent instead. Inside its Content the
   * root nests under it, even when that Content is inside the point anchor. Only the nearest is
   * decided here: a skipped Popover's own parent already applied this rule from its place.
   */
  #resolveParent(): PopoverContext | null {
    const nearest = inject(PopoverContext, { optional: true, skipSelf: true });

    if (nearest === null) {
      return null;
    }

    // Only Popover Content provides its owner's presentation as the scope.
    if (
      inject(ɵOrigamiPresentationScope, { optional: true, skipSelf: true }) === nearest.floating
    ) {
      return nearest;
    }

    // Each boundary up from this root's own element, where a Popover co-applied to a point
    // anchor's host is inside it, so an area on this root's element never hides an outer one.
    for (
      let boundary = inject(PopoverBoundary, { optional: true });
      boundary !== null;
      boundary = boundary.outer
    ) {
      if (boundary.host === nearest.#host) {
        return nearest.#parent;
      }
    }

    return nearest;
  }

  constructor() {
    popoverByHost.set(this.#host, this);

    inject(DestroyRef).onDestroy(() => {
      this.#destroyed = true;

      for (const stop of this.#pendingRestores) {
        stop();
      }

      this.layer.destroy();
      this.floating.destroy();
    });
  }

  /** Registers the Trigger from its `ngOnInit`, unless its view is already destroyed; `destroyRef` removes it. */
  registerTrigger(part: TriggerPart, destroyRef: DestroyRef): void {
    this.#register(this.#trigger, part, "trigger", destroyRef);
  }

  /** Registers the Anchor from its `ngOnInit`, unless its view is already destroyed; `destroyRef` removes it. */
  registerAnchor(part: IdentityPart, destroyRef: DestroyRef): void {
    this.#register(this.#anchor, part, "anchor", destroyRef);
  }

  /** Registers Content from its `ngOnInit`, unless its view is already destroyed; `destroyRef` removes it. */
  registerContent(part: ContentPart, destroyRef: DestroyRef): void {
    this.#register(this.#content, part, "content", destroyRef);
  }

  /** A hook earlier in the part's view can destroy that view before the part's `ngOnInit` runs. */
  #register<T>(
    slot: WritableSignal<T | null>,
    part: T,
    role: string,
    destroyRef: DestroyRef,
  ): void {
    if (destroyRef.destroyed) {
      return;
    }

    if (slot() !== null) {
      throw new Error(`Popover supports only one mounted ${role}.`);
    }

    slot.set(part);
    destroyRef.onDestroy(() => {
      if (slot() === part) {
        this.floating.suppress();
        slot.set(null);
        this.floating.schedule();
      }
    });
  }

  anchorId(element: HTMLElement, options: () => OrigamiPopoverAnchorOptions): string {
    const trigger = this.#trigger();

    if (trigger !== null && trigger.element === element) {
      return trigger.options().id();
    }

    return options().id();
  }

  activateTrigger(): void {
    if (this.#destroyed || this.disabled()) {
      return;
    }

    if (this.desired()) {
      this.layer.dismiss("trigger", true);
    } else {
      this.#options().open.set(true);
      this.floating.synchronize();
    }
  }

  /**
   * Restores a script close after this tick's render. Until then, focus moving to an element
   * outside the closing branch, a focusable `body` included, chooses another destination and
   * cancels the restore; focus falling to nothing from the inert closing Content fires no
   * `focusin`, so it doesn't.
   */
  #deferRestore(expectedFocus: Element | null): void {
    const document = this.layer.document;
    let moved = false;
    const focusIn = (event: FocusEvent): void => {
      const target = event.target;

      if (!(target instanceof Element) || !this.layer.containsFocus(target)) {
        moved = true;
      }
    };
    const stop = (): void => {
      document.removeEventListener("focusin", focusIn, true);
      this.#pendingRestores.delete(stop);
    };

    document.addEventListener("focusin", focusIn, true);
    this.#pendingRestores.add(stop);
    afterNextRender(
      {
        earlyRead: () => {
          stop();

          if (!moved) {
            this.#restoreScriptClose(expectedFocus);
          }
        },
      },
      { injector: this.#injector },
    );
  }

  /**
   * A script close's deferred restore, unless focus moved meanwhile: unless the Popover reopened,
   * focus returns while it is still on the element focused at the close, or once it fell to
   * nothing from the closing Content, which became inert.
   */
  #restoreScriptClose(expectedFocus: Element | null): void {
    if (this.#destroyed || this.desired()) {
      return;
    }

    const focus = ɵdeepActiveElement(this.layer.document);

    // Scheduled only when focus was inside the closing branch.
    if (focus === null || focus === this.layer.document.body) {
      this.#restoreFocus(focus, true);

      return;
    }

    this.#restoreFocus(expectedFocus, true);
  }

  /**
   * Restores focus to the restore target once every eligibility check passes. `inside` is whether
   * the focus before the close was inside this branch, read at restore time; only an input owner's
   * `restore` hook reads it.
   */
  #restoreFocus(expectedFocus: Element | null, inside: boolean): void {
    if (this.#destroyed || this.disabled()) {
      return;
    }

    const target = this.#restoreTarget();

    if (
      target === null ||
      !target.isConnected ||
      target.matches(":disabled") ||
      target.closest("[inert]") !== null ||
      ɵdeepActiveElement(this.layer.document) !== expectedFocus
    ) {
      return;
    }

    const owner = this.#owner();

    if (owner?.restore !== undefined && owner.input() === target) {
      owner.restore(target, inside);

      return;
    }

    target.focus();
  }

  /** The input owner's input, else the Trigger unless its own Options disable it. */
  #restoreTarget(): HTMLElement | null {
    const input = this.#input();

    if (input !== null) {
      return input;
    }

    const trigger = this.#trigger();

    if (trigger === null || trigger.options().disabled()) {
      return null;
    }

    return trigger.element;
  }

  /**
   * The input owner's input, resolved at each read rather than at construction: the owner is
   * the composing root, which itself depends on this Context, so resolving it while this Context
   * constructs is a circular dependency (NG0200). `self` reads only the root's own element, so a
   * nested Popover never inherits an ancestor's owner.
   */
  #input(): HTMLElement | null {
    return this.#owner()?.input() ?? null;
  }

  /** The input owner on the root's own element, resolved at each read as `#input()` explains. */
  #owner(): ɵOrigamiPopoverInputOwner | null {
    return this.#injector.get(ɵOrigamiPopoverInputOwner, null, { self: true });
  }
}

/** Nearest root's locally provided readonly facade; nested roots have independent owners. */
@Service({ autoProvided: false })
export class OrigamiPopoverState {
  readonly #context = inject(PopoverContext);
  /** Effective requested intent, not native participation, paint readiness or retained exit. Never writable. */
  readonly open: Signal<boolean> = this.#context.desired;
  /** Effective root disabled policy, which disables the Trigger; the Trigger's own disabled isn't included. External writes and Escape/outside dismissal are unaffected. */
  readonly disabled: Signal<boolean> = this.#context.disabled;
  /**
   * Readonly effective user-dismissal permission. Own Trigger close bypasses only this owner's
   * flag; a protected requested-open descendant still vetoes the whole branch. Script/model
   * close ignores dismissal permission.
   */
  readonly dismissible: Signal<boolean> = this.#context.dismissible;
}

/**
 * Non-modal Popover owner with one mounted Trigger, explicit Anchor and persistent Content.
 * Missing roles or parent suppression hide presentation without erasing requested intent.
 * Descendants use the nearest logical Angular DI owner; unrelated roots can coexist.
 * Consumer roles, names, styling, dimensions, scrolling and animations remain consumer-owned.
 * No focus trap, scroll lock, menu semantics or focus-departure close is supplied.
 *
 * Escape targets the most recently successfully native-activated participating Origami
 * Popover or Tooltip. Already-prevented or composing key events are ignored; a dismissal veto consumes
 * the request without falling through to an ancestor or another root. Coordinate updates
 * and reopening a retained exit before native hide do not change that promotion order.
 *
 * Outside dismissal requires trusted primary-button down and matching up outside the affected
 * branch; nested descendants count as inside their ancestors. Inside-to-outside drags,
 * prevented events, mismatched pointer/button, and cancellation or capture loss before matching
 * pointerup invalidate the gesture. Matching pointerup ends acquisition: later cancellation or
 * capture loss does not veto completion. Dismissal runs after pointerup dispatch finishes so
 * later listeners can still prevent that up event, and only if the captured branch remains
 * current.
 *
 * A user close requires every requested-open branch member's permission. The owner's own
 * Trigger bypasses only its own flag. Veto performs no writes or outputs; accepted branch
 * writes proceed descendant before ancestor. Script/model close is authoritative and suppresses
 * descendants without clearing their requested intent.
 *
 * Escape restores the relevant live eligible Trigger once. Outside dismissal preserves outside
 * focus. Script close restores focus only when it was inside the closing branch, and only after
 * that change detection has rendered, so the Trigger's own content, also in a block or a child
 * component, is current when focus returns; it restores while focus is still where it was, or
 * fell to nothing from the inert closing Content, and not if the Popover reopened or focus moved
 * outside the closing branch meanwhile, to `body` included. Suppressing nested focused content
 * restores the closing owner's Trigger once. Never restore a disconnected, destroyed, disabled or
 * inert Trigger.
 *
 * Reentrancy: a listener that destroys it, replaces its Options or parts, writes its state or moves
 * focus while it's still opening, closing, activating or dragging isn't supported (repository
 * rule).
 *
 * @example
 * ```html
 * <div ogPopover [(open)]="open">
 *   <button ogPopoverTrigger ogPopoverAnchor>Choose task</button>
 *   <section ogPopoverContent #content="ogPopoverContent" role="group" aria-label="Tasks" [gap]="8">
 *     @if (content.state.open()) { <button>Consumer-owned task</button> }
 *   </section>
 * </div>
 * ```
 */
@Directive({
  selector: "[ogPopover]",
  exportAs: "ogPopover",
  providers: [
    PopoverContext,
    OrigamiPopoverState,
    OrigamiPopoverOptions.provideExisting(() => OrigamiPopover),
    // Package-private: a composing Menu closes its submenu tree through its root's layer.
    { provide: ɵOrigamiLayer, useFactory: () => inject(PopoverContext).layer },
  ],
})
export class OrigamiPopover implements OrigamiPopoverOptions {
  /** Own requested-state model, default false; `openChange` emits accepted writes to this model. Replaced Options do not emit unused model outputs. */
  readonly open = model(false);
  /** Own boolean-attribute-coerced disabled input, default false. Blocks user Trigger activation, not authoritative writes or dismissal. */
  readonly disabled = input(false, { transform: booleanAttribute });
  /**
   * Own boolean-attribute-coerced user-dismissal input, default true. Replaced Options drive
   * effective policy. Own Trigger close bypasses only this owner's flag; a protected
   * requested-open descendant vetoes the whole branch. Script/model close is authoritative.
   */
  readonly dismissible = input(true, { transform: booleanAttribute });
  /** Local readonly facade of effective root Options. */
  readonly state = inject(OrigamiPopoverState);
}
