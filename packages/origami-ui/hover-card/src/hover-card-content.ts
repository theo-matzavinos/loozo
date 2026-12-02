import {
  DestroyRef,
  Directive,
  ElementRef,
  PLATFORM_ID,
  Service,
  afterEveryRender,
  forwardRef,
  inject,
  input,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import { isPlatformServer } from "@angular/common";
import { OrigamiPopoverContent, OrigamiPopoverContentOptions } from "@loozo/origami-ui/popover";
import { OrigamiPresenceState } from "@loozo/origami-ui/presence";
import { injectUniqueId } from "@loozo/origami-ui/utils";
import { HoverCardContext } from "./hover-card";

/** Logical main-side placement, resolved from the Trigger's writing mode and direction. */
export type OrigamiHoverCardSide = "block-start" | "block-end" | "inline-start" | "inline-end";

/** Cross-axis logical alignment. `center` has no start/end edge preference. */
export type OrigamiHoverCardAlign = "start" | "center" | "end";

/**
 * Whole Content configuration; a replacement supplies all four fields, and defaults on an unused
 * directive never repair an incomplete one. Placement is Popover Content's against the Trigger:
 * the Trigger's axes, flip candidates, alignment-axis shift and `data-side`.
 *
 * @example
 * ```ts
 * OrigamiHoverCardContentOptions.provideFactory(() => ({
 *   id: signal("ada-card"), side: signal<OrigamiHoverCardSide>("block-end"),
 *   align: signal<OrigamiHoverCardAlign>("start"), gap: signal(8),
 * }));
 * ```
 */
export abstract class OrigamiHoverCardContentOptions {
  /** Effective reactive DOM ID of the Content element. */
  abstract readonly id: Signal<string>;
  /** Logical main side, direct default `block-end` (below the Trigger in horizontal writing). */
  abstract readonly side: Signal<OrigamiHoverCardSide>;
  /** Logical cross alignment, direct default `center`. */
  abstract readonly align: Signal<OrigamiHoverCardAlign>;
  /**
   * Main-side separation in CSS pixels, direct default 0. Must be finite and nonnegative;
   * reading invalid effective configuration throws `RangeError` rather than clamping. Use this
   * rather than host margins.
   */
  abstract readonly gap: Signal<number>;

  /**
   * Replaces every Content Option with an existing compatible provider.
   * @param type - Supplier of a compatible concrete or abstract provider class whose instances
   *   supply all four required signals; forward references are supported.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiHoverCardContentOptions> | AbstractType<OrigamiHoverCardContentOptions>,
  ): Provider {
    return { provide: OrigamiHoverCardContentOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces every Content Option, without merging unused directive defaults.
   * @param factory - Runs in injection context; supply `id`, `side`, `align` and finite
   *   nonnegative `gap` signals.
   * @returns A local provider.
   */
  static provideFactory(factory: () => OrigamiHoverCardContentOptions): Provider {
    return { provide: OrigamiHoverCardContentOptions, useFactory: factory };
  }
}

/** Local readonly observation of Content's composed Presence, not a separate writable alias. */
@Service({ autoProvided: false })
export class OrigamiHoverCardContentState {
  readonly #presence = inject(OrigamiPresenceState);
  /** True during preparation, open and finite exit. SSR retains initially-open children; native visibility is separate. */
  readonly open: Signal<boolean> = this.#presence.open;
}

/**
 * The card: persistent, authored-in-place native manual top-layer Content, composing
 * `ogPopoverContent`, shown next to the Trigger and never portaled, cloned or moved. Effective
 * `id`, `popover="manual"`, `position: fixed` with `right`, `bottom` and `margin` reset, `inert`
 * whenever it doesn't participate, `data-side` and Presence attributes, as Popover Content. Author
 * it right after the Trigger so Tab reaches it next; inside a paragraph use phrasing content such
 * as a `<span>`. Give it its role and name; hold no `autofocus` in it.
 *
 * Hovering it, focus inside it and a primary press that began in it keep an open the card made
 * itself open. Popovers, Menus, Tooltips and cards authored inside it nest under the card.
 * Requires a nearest Hover card root; a second mounted Content fails clearly when it registers.
 */
@Directive({
  selector: "[ogHoverCardContent]",
  exportAs: "ogHoverCardContent",
  hostDirectives: [OrigamiPopoverContent],
  providers: [
    OrigamiHoverCardContentOptions.provideExisting(() => OrigamiHoverCardContent),
    OrigamiPopoverContentOptions.provideFactory(() => inject(OrigamiHoverCardContentOptions)),
    OrigamiHoverCardContentState,
  ],
  host: {
    "(pointerenter)": "pointerEnter($event)",
    "(pointerleave)": "pointerLeave($event)",
    "(focusin)": "focusEntered()",
    "(focusout)": "focusLeft($event)",
  },
})
export class OrigamiHoverCardContent implements OrigamiHoverCardContentOptions {
  /** Own ID input, default a generated opaque hosted identity. Replaced Options supply every effective field instead. */
  readonly id = input(injectUniqueId("hover-card-content"));
  /** Own logical side input, default `block-end`; placement axes derive from the Trigger's computed style. */
  readonly side = input<OrigamiHoverCardSide>("block-end");
  /** Own logical cross alignment input, default `center`. */
  readonly align = input<OrigamiHoverCardAlign>("center");
  /**
   * Own main separation input in CSS pixels, default 0; replaced Options supply the effective
   * value instead. Effective values must be finite and nonnegative; an invalid one throws
   * `RangeError` when read.
   */
  readonly gap = input(0);
  /** Readonly Presence retention. Not native visibility or the root's requested state. */
  readonly state = inject(OrigamiHoverCardContentState);
  readonly #context = inject(HoverCardContext);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);

  constructor() {
    if (isPlatformServer(inject(PLATFORM_ID))) {
      return;
    }

    // Not every engine fires focusout when a render removes the focused descendant, so after each
    // render a claimed focus is checked against the document's.
    afterEveryRender({
      read: () => this.#context.intent.reconcileContentFocus(this.#element),
    });

    // Capture phase, so a descendant stopping the press can't hide it.
    const pointerDown = (event: PointerEvent): void => {
      this.#context.intent.contentPointerDown(event);
    };

    this.#element.addEventListener("pointerdown", pointerDown, true);
    this.#destroyRef.onDestroy(() => {
      this.#element.removeEventListener("pointerdown", pointerDown, true);
    });
  }

  /** @internal Registers Content once Angular has set its inputs; a second mounted Content fails clearly. */
  ngOnInit(): void {
    this.#context.registerContent(this.#element, this.#destroyRef);
  }

  /** @internal Hovering Content, or a top-layer descendant of it, holds the card's own open. */
  protected pointerEnter(event: PointerEvent): void {
    this.#context.intent.contentEnter(event);
  }

  /** @internal Ends the hover; arms the corridor back toward the Trigger. */
  protected pointerLeave(event: PointerEvent): void {
    this.#context.intent.contentLeave(this.#element, event);
  }

  /** @internal Focus inside Content holds the card's own open. */
  protected focusEntered(): void {
    this.#context.intent.contentFocusIn();
  }

  /** @internal Focus leaving Content ends that hold, unless it moves to the Trigger or stays inside. */
  protected focusLeft(event: FocusEvent): void {
    this.#context.intent.contentFocusOut(this.#element, event);
  }
}
