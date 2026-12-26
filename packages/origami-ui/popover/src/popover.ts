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

/**
 * Configuration of a Popover. By default `ogPopover` provides it from its own model and inputs. With
 * a replacement, the Popover reads and writes the replacement's `open`, so the directive's own `open`
 * and `openChange` don't follow it.
 */
export abstract class OrigamiPopoverOptions {
  /**
   * The requested open state, default false. The Trigger, Escape and an outside press write it.
   * Content can still be hidden while it is true.
   */
  abstract readonly open: WritableSignal<boolean>;
  /**
   * Disables the Trigger, default false. Escape, an outside press and your own writes to `open` still
   * work.
   */
  abstract readonly disabled: Signal<boolean>;
  /**
   * Whether Escape and an outside press may close this Popover, default true. While it is requested
   * open, false also stops them, and a parent's Trigger, from closing the Popovers it is nested in. Its
   * own Trigger ignores this flag, and so does setting `open` to false.
   */
  abstract readonly dismissible: Signal<boolean>;

  /**
   * Replaces the Popover's Options with another class on the same element.
   * @param type - Returns that class, which implements these Options; it may be declared later.
   */
  static provideExisting(
    type: () => Type<OrigamiPopoverOptions> | AbstractType<OrigamiPopoverOptions>,
  ): Provider {
    return { provide: OrigamiPopoverOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces the Popover's Options.
   * @param factory - Builds all of them: `open`, `disabled` and `dismissible`. It may call `inject()`.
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

/**
 * The nearest Popover's state, read-only. Inject it in the Popover or below it, or read it from
 * `ogPopover`'s `state`.
 */
@Service({ autoProvided: false })
export class OrigamiPopoverState {
  readonly #context = inject(PopoverContext);
  /**
   * The requested open state. It isn't whether Content is visible: a missing part or a closed parent
   * Popover hides Content and leaves this true.
   */
  readonly open: Signal<boolean> = this.#context.desired;
  /**
   * Whether the Popover's own `disabled` is on, which disables its Trigger. The Trigger's own
   * `disabled` isn't included.
   */
  readonly disabled: Signal<boolean> = this.#context.disabled;
  /**
   * The Popover's own `dismissible`. True doesn't promise that Escape or an outside press closes it: a
   * nested Popover that is requested open and not dismissible refuses for both.
   */
  readonly dismissible: Signal<boolean> = this.#context.dismissible;
}

/**
 * A non-modal Popover. It needs one mounted `ogPopoverTrigger`, `ogPopoverAnchor` and
 * `ogPopoverContent`; the Trigger and the Anchor can be the same element. Without one of them, or
 * while a parent Popover is closed, Content is hidden and `open` keeps its value.
 *
 * Escape closes the topmost open Popover or Tooltip, skipping one that is already closing; a press
 * outside closes the Popovers it is outside of. Each of these closes together with the Popovers
 * nested in it, and only if all of them that are requested open have `dismissible` set to true.
 * Setting `open` to false always closes: it hides the nested ones, which keep their own `open`.
 *
 * Escape returns focus to the Trigger, an outside press leaves it where the user put it, and
 * setting `open` to false returns it only if it was inside, hasn't moved elsewhere and the Popover
 * hasn't reopened. Focus isn't returned to a disabled, removed or inert Trigger.
 *
 * It writes no attributes. You supply roles, names, size and animations. There is no focus trap or
 * scroll lock, and moving focus out doesn't close it. Separate Popovers can be open together.
 *
 * A listener that destroys the Popover, replaces its Options or parts, writes its state or moves
 * focus while it is still opening or closing isn't supported.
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
  /**
   * The requested open state, default false. `openChange` emits when the Trigger, Escape, an
   * outside press or your code, through the directive, changes its value. With replaced Options the
   * Popover uses their `open`, and this one and `openChange` don't follow it.
   */
  readonly open = model(false);
  /**
   * Disables the Trigger, default false; a boolean attribute, so a bare `disabled` turns it on.
   * Escape, an outside press and your own writes to `open` still work.
   */
  readonly disabled = input(false, { transform: booleanAttribute });
  /**
   * Whether Escape and an outside press may close this Popover, default true; a boolean attribute, so
   * `dismissible="false"` turns it off. While this Popover is requested open, false also stops them,
   * and a parent's Trigger, from closing the Popovers it is nested in. Its own Trigger ignores this
   * flag, and so does setting `open` to false.
   */
  readonly dismissible = input(true, { transform: booleanAttribute });
  /** The Popover's read-only state, for templates. */
  readonly state = inject(OrigamiPopoverState);
}
