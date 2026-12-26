import {
  DestroyRef,
  Directive,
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
import { ɵOrigamiFloating } from "@loozo/origami-ui/popover";
import type {
  OrigamiPresenceState,
  ɵOrigamiPresencePresentation,
} from "@loozo/origami-ui/presence";
import { injectDeferred, ɵOrigamiLayer, ɵOrigamiPresentationScope } from "@loozo/origami-ui/utils";
import type { ɵOrigamiIntent } from "@loozo/origami-ui/utils";
import type { OrigamiTooltipContentOptions } from "./tooltip-content";
import { TooltipIntent } from "./tooltip-intent";

/** Whole, substitutable root configuration, resolved after construction. */
export abstract class OrigamiTooltipOptions {
  /**
   * Requested open state; direct model default false. Hover and focus intent, Trigger
   * activation, Escape and outside dismissal write it; it isn't native visibility or exit
   * retention.
   */
  abstract readonly open: WritableSignal<boolean>;
  /**
   * Blocks opening by hover and focus, default false. External writes still open the Tooltip,
   * and activation, Escape and outside dismissal still close it.
   */
  abstract readonly disabled: Signal<boolean>;
  /**
   * Hover delay in milliseconds before opening, direct default 600, skipped while the delay
   * group is warm. Keyboard focus opens at once. Read when a hover open is scheduled; a
   * non-finite or negative effective value throws `RangeError` then rather than clamping.
   */
  abstract readonly openDelay: Signal<number>;

  /**
   * Replaces all root Options with an existing compatible provider.
   * @param type - Supplier of a compatible concrete or abstract provider class; supports forward
   *   references.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiTooltipOptions> | AbstractType<OrigamiTooltipOptions>,
  ): Provider {
    return { provide: OrigamiTooltipOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all root Options, without merging unused directive defaults.
   * @param factory - Injection-context factory supplying `open`, `disabled` and `openDelay`.
   *   Ordinary writable signals are valid.
   * @returns A local provider; writes do not fabricate outputs from an unused directive model.
   */
  static provideFactory(factory: () => OrigamiTooltipOptions): Provider {
    return { provide: OrigamiTooltipOptions, useFactory: factory };
  }
}

type TriggerPart = { readonly element: HTMLElement };
type ContentPart = {
  readonly element: HTMLElement;
  readonly options: () => OrigamiTooltipContentOptions;
  readonly presence: OrigamiPresenceState;
  readonly presentation: ɵOrigamiPresencePresentation;
};
type Parts = { readonly trigger: TriggerPart | null; readonly content: ContentPart | null };

/** @internal Nearest logical Tooltip owner. Not exported as an application authoring API. */
@Service({ autoProvided: false })
export class TooltipContext {
  readonly #options = injectDeferred(OrigamiTooltipOptions);
  readonly #popoverPresentation = inject(ɵOrigamiPresentationScope, { optional: true });
  readonly #trigger = signal<TriggerPart | null>(null);
  readonly #content = signal<ContentPart | null>(null);

  // Object identity detects every effective decision, as Popover's does.
  readonly intent = computed<ɵOrigamiIntent>(() => ({ open: this.#options().open() }));
  readonly desired = computed(() => this.intent().open);
  readonly disabled = computed(() => this.#options().disabled());
  readonly parts = computed<Parts>(() => ({
    trigger: this.#trigger(),
    content: this.#content(),
  }));
  /**
   * Native presentation of Content against the Trigger. Inside Popover Content it presents only
   * while that Popover does; otherwise only while its modal scope does, the Dialog whose
   * `<dialog>` contains its parts; elsewhere it has no presentation parent.
   */
  readonly floating: ɵOrigamiFloating = new ɵOrigamiFloating({
    label: "Tooltip",
    referenceLabel: "Trigger",
    intent: this.intent,
    // Derived from `parts`, so its identity changes exactly when a slot does.
    parts: computed(() => {
      const parts = this.parts();

      return {
        reference: parts.trigger?.element ?? null,
        content: parts.content,
        complete: parts.trigger !== null && parts.content !== null,
      };
    }),
    parent: () => this.#popoverPresentation ?? this.layer.scope()?.presentation ?? null,
    nextOrder: () => this.layer.nextOrder(),
    closed: (previous) => this.interaction.closed(previous),
  });
  /** Escape order and outside-pointer dismissal as a one-member branch: never a Popover's member. */
  readonly layer: ɵOrigamiLayer = new ɵOrigamiLayer({
    intent: this.intent,
    revision: this.parts,
    dismissible: computed(() => true),
    parent: null,
    modal: null,
    joinsModalBranch: false,
    presentation: this.floating,
    containsTarget: (target) => {
      for (const part of [this.#trigger(), this.#content()]) {
        if (part !== null && (target === part.element || part.element.contains(target))) {
          return true;
        }
      }

      return false;
    },
    // Content is non-interactive and a Tooltip has no branch descendants.
    containsFocus: () => false,
    elements: () => {
      const elements: HTMLElement[] = [];

      for (const part of [this.#trigger(), this.#content()]) {
        if (part !== null) {
          elements.push(part.element);
        }
      }

      return elements;
    },
    closeFromInteraction: () => {
      this.floating.closeFromInteraction(() => this.#options().open.set(false));
    },
    restoreFocus: () => {
      // A Tooltip never moves focus.
    },
  });
  /** Hover, focus and press intent; browser events only. */
  readonly interaction: TooltipIntent = new TooltipIntent(this);
  readonly participating = this.floating.participating;
  readonly contentId = computed(() => this.#content()?.options().id() ?? null);

  constructor() {
    // The parts are destroyed with the root, and their removal ends any pending intent work.
    inject(DestroyRef).onDestroy(() => {
      this.interaction.destroyed();
      this.layer.destroy();
      this.floating.destroy();
    });
  }

  /** Registers the Trigger from its `ngOnInit`, unless its view is already destroyed; `destroyRef` removes it. */
  registerTrigger(part: TriggerPart, destroyRef: DestroyRef): void {
    this.#register(this.#trigger, part, "trigger", destroyRef, () =>
      this.interaction.triggerRemoved(),
    );
  }

  /** Registers Content from its `ngOnInit`, unless its view is already destroyed; `destroyRef` removes it. */
  registerContent(part: ContentPart, destroyRef: DestroyRef): void {
    this.#register(this.#content, part, "content", destroyRef, () =>
      this.interaction.contentRemoved(),
    );
  }

  /** A hook earlier in the part's view can destroy that view before the part's `ngOnInit` runs. */
  #register<T>(
    slot: WritableSignal<T | null>,
    part: T,
    role: string,
    destroyRef: DestroyRef,
    removed: () => void,
  ): void {
    if (destroyRef.destroyed) {
      return;
    }

    if (slot() !== null) {
      throw new Error(`Tooltip supports only one mounted ${role}.`);
    }

    slot.set(part);
    destroyRef.onDestroy(() => {
      if (slot() === part) {
        this.floating.suppress();
        slot.set(null);
        removed();
        this.floating.schedule();
      }
    });
  }

  /** The registered Trigger's element, or null. */
  trigger(): HTMLElement | null {
    return this.#trigger()?.element ?? null;
  }

  /** The registered Content's element, or null. */
  content(): HTMLElement | null {
    return this.#content()?.element ?? null;
  }

  /** The effective hover delay, unvalidated; its reader validates it. */
  openDelay(): number {
    return this.#options().openDelay();
  }

  /** Writes requested intent through the effective Options. */
  request(open: boolean): void {
    this.#options().open.set(open);
    this.floating.synchronize();
  }
}

/** Nearest root's locally provided readonly facade; nested roots have independent owners. */
@Service({ autoProvided: false })
export class OrigamiTooltipState {
  readonly #context = inject(TooltipContext);
  /** Effective requested intent, not native participation, paint readiness or retained exit. Never writable. */
  readonly open: Signal<boolean> = this.#context.desired;
  /** Effective root disabled, which blocks opening by hover and focus only. Never writable. */
  readonly disabled: Signal<boolean> = this.#context.disabled;
}

/**
 * A short description of a control, shown next to it. It needs one mounted `ogTooltipTrigger` and
 * one mounted `ogTooltipContent` inside it; parts belong to the nearest root. Content describes the
 * Trigger whether it's open or closed, and is shown in the browser's top layer like Popover
 * Content. The root writes no attributes.
 *
 * Hover with a mouse or pen opens it after `openDelay`, and keyboard focus (`:focus-visible`) at
 * once. Touch, focus from a press, a disabled root and a natively disabled Trigger don't open it.
 * After any close, hover or focus has to start anew to open it again.
 *
 * A Tooltip that hover or focus opened closes when neither holds it any longer; the pointer can
 * cross to Content and rest there. One that your code opened ignores the pointer and focus leaving.
 * A press or click on the Trigger, a press outside, and Escape while it is the topmost layer close
 * either. There is no auto-hide timeout.
 *
 * All Tooltips in an application share one delay group: while one that hover or focus opened is
 * open, and for 300 ms after, hovering another Trigger skips `openDelay`, unless the pointer is
 * crossing to the first one's Content. Only one of them is open at a time. Tooltips your code
 * opened aren't part of it.
 *
 * A Tooltip inside Popover or Dialog Content is shown only while that Content is, and keeps its
 * `open`. The server HTML has the description; a Tooltip that starts open is shown after hydration,
 * without its entrance. A hover before hydration isn't replayed.
 *
 * @example
 * ```html
 * <span ogTooltip>
 *   <button type="button" ogTooltipTrigger aria-label="Theme">…</button>
 *   <span ogTooltipContent class="tooltip" [gap]="6">Switch between light and dark</span>
 * </span>
 * ```
 */
@Directive({
  selector: "[ogTooltip]",
  exportAs: "ogTooltip",
  providers: [
    TooltipContext,
    OrigamiTooltipState,
    OrigamiTooltipOptions.provideExisting(() => OrigamiTooltip),
  ],
})
export class OrigamiTooltip implements OrigamiTooltipOptions {
  /** Own requested-state model, default false; `openChange` emits writes to this model. Replaced Options do not emit unused model outputs. */
  readonly open = model(false);
  /** Own boolean-attribute-coerced disabled input, default false. Blocks opening by hover and focus, not external writes or closing. */
  readonly disabled = input(false, { transform: booleanAttribute });
  /**
   * Own hover delay input in milliseconds, default 600. Replaced Options supply the effective
   * value instead. A non-finite or negative effective value throws `RangeError` when a hover
   * open is scheduled.
   */
  readonly openDelay = input(600);
  /** Local readonly facade of effective root Options. */
  readonly state = inject(OrigamiTooltipState);
}
