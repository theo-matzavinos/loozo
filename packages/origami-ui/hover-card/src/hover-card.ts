import {
  DestroyRef,
  Directive,
  ElementRef,
  Injector,
  Service,
  booleanAttribute,
  computed,
  forwardRef,
  inject,
  input,
  model,
  signal,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type, WritableSignal } from "@angular/core";
import {
  OrigamiPopover,
  OrigamiPopoverOptions,
  ɵOrigamiFloating,
  ɵOrigamiPopoverInputOwner,
} from "@loozo/origami-ui/popover";
import { injectDeferred, ɵOrigamiLayer } from "@loozo/origami-ui/utils";
import type { ɵOrigamiIntent } from "@loozo/origami-ui/utils";
import { HoverCardIntent } from "./hover-card-intent";

/** Whole, substitutable root configuration, resolved after construction. */
export abstract class OrigamiHoverCardOptions {
  /**
   * Requested open state; direct model default false. Hover and focus intent, Escape and outside
   * dismissal write it; it isn't native visibility or exit retention.
   */
  abstract readonly open: WritableSignal<boolean>;
  /**
   * Blocks opening by hover and keyboard focus, default false. Application writes still open the
   * card, and closing is unaffected.
   */
  abstract readonly disabled: Signal<boolean>;
  /**
   * Hover and keyboard-focus delay before opening, in milliseconds, direct default 600. Read once,
   * when an open is scheduled; a value that isn't finite or lies outside 0 to 2,147,483,647 throws
   * `RangeError` then rather than clamping.
   */
  abstract readonly openDelay: Signal<number>;
  /**
   * Delay after the last hold ends before an open the card made itself closes, in milliseconds,
   * direct default 300. Validated when an open is scheduled and read when a close is scheduled,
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
    type: () => Type<OrigamiHoverCardOptions> | AbstractType<OrigamiHoverCardOptions>,
  ): Provider {
    return { provide: OrigamiHoverCardOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all root Options, without merging unused directive defaults.
   * @param factory - Injection-context factory supplying `open`, `disabled`, `openDelay` and
   *   `closeDelay`. Ordinary writable signals are valid.
   * @returns A local provider; writes do not fabricate outputs from an unused directive model.
   */
  static provideFactory(factory: () => OrigamiHoverCardOptions): Provider {
    return { provide: OrigamiHoverCardOptions, useFactory: factory };
  }
}

/** @internal Nearest logical Hover card owner. Not exported as an application authoring API. */
@Service({ autoProvided: false })
export class HoverCardContext {
  /** The root's element: the element Anchor of its Trigger joins the Popover on it. */
  readonly host: Element = inject<ElementRef<Element>>(ElementRef).nativeElement;
  readonly #options = injectDeferred(OrigamiHoverCardOptions);
  readonly #injector = inject(Injector);
  readonly #trigger = signal<HTMLElement | null>(null);
  readonly #content = signal<HTMLElement | null>(null);
  #destroyed = false;

  readonly desired = computed(() => this.#options().open());
  readonly disabled = computed(() => this.#options().disabled());
  /** The registered Trigger's element, or null. */
  readonly trigger: Signal<HTMLElement | null> = this.#trigger.asReadonly();
  /** The registered Content's element, or null. */
  readonly content: Signal<HTMLElement | null> = this.#content.asReadonly();
  /** Hover, focus and press intent; browser events only. */
  readonly intent: HoverCardIntent = new HoverCardIntent(this);
  /**
   * The composed Popover's input owner: the Trigger stands in its Trigger's place, and an eligible
   * restore goes through the intent, so it never reopens the card.
   */
  readonly inputOwner: ɵOrigamiPopoverInputOwner = {
    input: this.trigger,
    restore: (input, inside) => this.intent.restore(input, inside),
  };

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.#destroyed = true;
      this.intent.destroyed();
    });
  }

  /** Whether the root is destroyed; nothing is written afterwards. */
  isDestroyed(): boolean {
    return this.#destroyed;
  }

  /** The effective `open` Option, which the composed Popover reads and writes as its own. */
  open(): WritableSignal<boolean> {
    return this.#options().open;
  }

  /** The effective delays, unvalidated; their readers validate them. */
  openDelay(): number {
    return this.#options().openDelay();
  }

  closeDelay(): number {
    return this.#options().closeDelay();
  }

  /**
   * The composed Popover's dismissal layer, on the root's own element: its document, decision,
   * presentation and focus membership.
   */
  layer(): ɵOrigamiLayer {
    return this.#injector.get(ɵOrigamiLayer, undefined, { self: true });
  }

  /** The effective decision: a new object for every write of the effective `open`. */
  decision(): ɵOrigamiIntent {
    return this.layer().intent();
  }

  /** Writes requested intent through the effective Options, then synchronizes the presentation. */
  request(open: boolean): void {
    this.write(open);
    this.synchronize();
  }

  /** Writes requested intent through the effective Options; its listeners run inside the write. */
  write(open: boolean): void {
    this.#options().open.set(open);
  }

  /** Makes the composed presentation current within this event; it can throw on invalid Options. */
  synchronize(): void {
    const presentation = this.layer().presentation;

    if (presentation instanceof ɵOrigamiFloating) {
      presentation.synchronize();
    }
  }

  /** Registers the Trigger from its `ngOnInit`, unless its view is already destroyed; `destroyRef` removes it. */
  registerTrigger(element: HTMLElement, destroyRef: DestroyRef): void {
    this.#register(this.#trigger, element, "trigger", destroyRef, () =>
      this.intent.triggerRemoved(),
    );
  }

  /** Registers Content from its `ngOnInit`, unless its view is already destroyed; `destroyRef` removes it. */
  registerContent(element: HTMLElement, destroyRef: DestroyRef): void {
    this.#register(this.#content, element, "content", destroyRef, () =>
      this.intent.contentRemoved(),
    );
  }

  /** A hook earlier in the part's view can destroy that view before the part's `ngOnInit` runs. */
  #register(
    slot: WritableSignal<HTMLElement | null>,
    element: HTMLElement,
    role: string,
    destroyRef: DestroyRef,
    removed: () => void,
  ): void {
    if (destroyRef.destroyed) {
      return;
    }

    if (slot() !== null) {
      throw new Error(`Hover card supports only one mounted ${role}.`);
    }

    slot.set(element);
    destroyRef.onDestroy(() => {
      if (slot() === element) {
        slot.set(null);
        removed();
      }
    });
  }
}

/**
 * Locally provided readonly facade for the nearest Hover card root; nested roots have independent
 * owners.
 */
@Service({ autoProvided: false })
export class OrigamiHoverCardState {
  readonly #context = inject(HoverCardContext);
  /** Effective requested intent, not native participation, paint readiness or retained exit. Never writable. */
  readonly open: Signal<boolean> = this.#context.desired;
  /** Effective root disabled, which blocks opening by hover and keyboard focus only. Never writable. */
  readonly disabled: Signal<boolean> = this.#context.disabled;
}

/**
 * Hover card owner: a preview card for a link, one mounted Trigger and one mounted Content
 * authored right after it. It composes `ogPopover`, so Content is a Popover's: native top layer
 * next to the Trigger, Escape and outside dismissal, nesting both ways with Popover, Menu and
 * Tooltip, and inside a Dialog. Parts belong to the nearest root.
 *
 * Hover with a mouse or pen, or keyboard focus (`:focus-visible`) on the Trigger, opens it after
 * `openDelay`, if that source is still there then. Touch, pointer-initiated focus, a disabled root
 * and a Trigger matching `:disabled` never open it; a `pointerdown` or `click` on the Trigger,
 * including Enter on a link, cancels a pending open and leaves an open card open. Opening is
 * edge-triggered: after any close, a new hover or keyboard focus has to start. Focus stays on the
 * Trigger when it opens; Tab moves into the card in authored order.
 *
 * An open the card made itself stays open while the pointer is over the Trigger or Content (top
 * layer descendants of Content included), crosses the corridor between them, or presses inside
 * Content, and while the Trigger has keyboard focus or focus is inside Content; it closes
 * `closeDelay` after the last of them ends. It also closes when its Trigger or Content is removed
 * or Content stops being shown for another reason, such as an enclosing Popover closing. An
 * application-opened card stays open until the application, Escape or an outside press closes
 * it. Escape restores focus to the Trigger only when focus was inside the card, without reopening
 * it. Cards don't join Tooltip's delay group, and each card is independent.
 *
 * The Trigger binds no attribute: give Content its role and name, such as `role="dialog"` with
 * `aria-labelledby` naming the link's own `id`, and keep the card's information and actions
 * available at the link's destination or elsewhere on the page.
 *
 * SSR emits Content closed with its children and `inert`, without timers, geometry or listeners;
 * an initially-open card activates after its own hydration without an entrance replay. Hover
 * before hydration isn't replayed; a replayed `focus` starts the keyboard source only if the
 * Trigger is still focused and `:focus-visible`, and not while a Trigger `mousedown`'s latch is set
 * (until the next Trigger focus, `click` or `blur`, or a reset scheduled for a later task).
 *
 * @example
 * ```html
 * <span ogHoverCard>
 *   <a ogHoverCardTrigger href="/people/ada" id="ada-link">@ada</a>
 *   <span ogHoverCardContent class="card" role="dialog" aria-labelledby="ada-link" [gap]="8">
 *     <span class="name">Ada Lovelace</span>
 *     <a href="/people/ada">View profile</a>
 *   </span>
 * </span>
 * ```
 */
@Directive({
  selector: "[ogHoverCard]",
  exportAs: "ogHoverCard",
  hostDirectives: [OrigamiPopover],
  providers: [
    OrigamiHoverCardOptions.provideExisting(() => OrigamiHoverCard),
    HoverCardContext,
    OrigamiHoverCardState,
    // The Trigger stands in the composed Popover's Trigger's place; restores go through the intent.
    { provide: ɵOrigamiPopoverInputOwner, useFactory: () => inject(HoverCardContext).inputOwner },
    // One `open`: the composed Popover reads and writes the effective Option, so Escape and outside
    // dismissal write it too. Popover's disabled only gates its own Trigger and restore.
    OrigamiPopoverOptions.provideFactory(() => ({
      open: inject(HoverCardContext).open(),
      disabled: computed(() => false),
      dismissible: computed(() => true),
    })),
  ],
})
export class OrigamiHoverCard implements OrigamiHoverCardOptions {
  /** Own requested-state model, default false; `openChange` emits writes to this model. Replaced Options do not emit unused model outputs. */
  readonly open = model(false);
  /** Own boolean-attribute-coerced disabled input, default false. Blocks opening by hover and keyboard focus, not application writes or closing. */
  readonly disabled = input(false, { transform: booleanAttribute });
  /**
   * Own open delay input in milliseconds, default 600. Replaced Options supply the effective value
   * instead. An invalid effective value throws `RangeError` when an open is scheduled.
   */
  readonly openDelay = input(600);
  /**
   * Own close delay input in milliseconds, default 300. Replaced Options supply the effective
   * value instead. An invalid effective value throws `RangeError` when an open or a close is
   * scheduled.
   */
  readonly closeDelay = input(300);
  /** Local readonly facade of effective root Options. */
  readonly state = inject(OrigamiHoverCardState);
}
