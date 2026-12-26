import {
  DOCUMENT,
  DestroyRef,
  Directive,
  ElementRef,
  Service,
  afterEveryRender,
  computed,
  forwardRef,
  inject,
  input,
  signal,
  untracked,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import {
  OrigamiPresence,
  OrigamiPresenceOptions,
  OrigamiPresenceState,
  ɵOrigamiPresencePresentation,
} from "@loozo/origami-ui/presence";
import {
  injectDeferred,
  injectUniqueId,
  ɵOrigamiPresentationScope,
  ɵdeepActiveElement,
  ɵflatTreeContains,
} from "@loozo/origami-ui/utils";
import { PopoverContext } from "./popover";

/**
 * The side of the Anchor that Content opens on, resolved from the Anchor's writing mode and
 * direction: `block-end` is below it in horizontal writing.
 */
export type OrigamiPopoverSide = "block-start" | "block-end" | "inline-start" | "inline-end";

/**
 * Where Content lines up along the Anchor's edge: with its start edge, its center or its end edge.
 */
export type OrigamiPopoverAlign = "start" | "center" | "end";

/**
 * Configuration of a Popover's Content. By default `ogPopoverContent` provides it from its own
 * inputs. A replacement must supply all four signals; the directive's inputs and defaults are then
 * ignored.
 *
 * @example
 * ```ts
 * OrigamiPopoverContentOptions.provideFactory(() => ({
 *   id: signal("tasks"), side: signal<OrigamiPopoverSide>("block-end"),
 *   align: signal<OrigamiPopoverAlign>("start"), gap: signal(8),
 * }));
 * ```
 */
export abstract class OrigamiPopoverContentOptions {
  /** Content's DOM ID. The Trigger's `aria-controls` names it while Content is mounted. */
  abstract readonly id: Signal<string>;
  /**
   * The preferred side of the Anchor, default `block-end`. Content may open on the opposite side when
   * that fits better.
   */
  abstract readonly side: Signal<OrigamiPopoverSide>;
  /** Preferred alignment along the Anchor's edge, default `start`. It may flip or slide to fit. */
  abstract readonly align: Signal<OrigamiPopoverAlign>;
  /**
   * Distance from the Anchor in CSS pixels, default 0; use it instead of margins. It must be finite
   * and nonnegative: reading any other value throws a `RangeError`.
   */
  abstract readonly gap: Signal<number>;

  /**
   * Replaces Content's Options with another class on the same element.
   * @param type - Returns that class, which implements these Options; it may be declared later.
   */
  static provideExisting(
    type: () => Type<OrigamiPopoverContentOptions> | AbstractType<OrigamiPopoverContentOptions>,
  ): Provider {
    return { provide: OrigamiPopoverContentOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces Content's Options.
   * @param factory - Builds all of them: `id`, `side`, `align` and `gap`. It may call `inject()`.
   */
  static provideFactory(factory: () => OrigamiPopoverContentOptions): Provider {
    return { provide: OrigamiPopoverContentOptions, useFactory: factory };
  }
}

/**
 * Read-only: whether Content's children should be rendered. Inject it in Content or below it, or
 * read it from `ogPopoverContent`'s `state`.
 */
@Service({ autoProvided: false })
export class OrigamiPopoverContentState {
  readonly #presence = inject(OrigamiPresenceState);
  /**
   * True from the request to open until any exit animation has finished, also in server HTML for a
   * Popover that starts open. It isn't whether Content is visible: it turns true before Content has
   * been positioned.
   */
  readonly open: Signal<boolean> = this.#presence.open;
}

/**
 * The Popover's floating surface. It stays where you author it, is shown in the browser's top layer
 * and is positioned next to the Anchor. It belongs to the nearest `ogPopover`, on an ancestor or on
 * its own element; without one, or as a second mounted Content, it throws.
 *
 * It sets `popover="manual"`, `id`, `position: fixed` with its coordinates, `data-side` (the side it
 * was last placed on), the `--og-anchor-width` and `--og-available-height` custom properties, and
 * Presence's `data-entering`, `data-present` and `data-leaving`. It is `inert` while it isn't
 * shown and during its exit animation. Don't bind these, or call `showPopover()` or
 * `hidePopover()`, yourself.
 *
 * You supply its role, accessible name, size, overflow and animations. Render its children while
 * `state.open()` is true, scope a custom `display` to `:popover-open`, and use `gap` instead of
 * margins. It adds no focus trap or automatic focus; Tab follows the DOM order.
 *
 * It needs the browser's native Popover API, `ResizeObserver` and `IntersectionObserver`. It may
 * flip and slide to fit the viewport, but fitting isn't guaranteed. The Anchor's writing mode must
 * be `horizontal-tb`, `vertical-rl` or `vertical-lr`. If its current position can't be computed,
 * Content is hidden, `open` keeps its value and the error goes to Angular's `ErrorHandler`; it
 * isn't tried again until something changes, such as closing and reopening the Popover.
 *
 * In server HTML it is hidden until it hydrates. A listener that destroys the Popover, replaces its
 * Options or parts, writes its state or moves focus while it is still opening or closing isn't
 * supported.
 */
@Directive({
  selector: "[ogPopoverContent]",
  exportAs: "ogPopoverContent",
  hostDirectives: [OrigamiPresence],
  providers: [
    ɵOrigamiPresencePresentation,
    OrigamiPopoverContentState,
    OrigamiPopoverContentOptions.provideExisting(() => OrigamiPopoverContent),
    OrigamiPresenceOptions.provideFactory(() => ({ present: inject(PopoverContext).desired })),
    { provide: ɵOrigamiPresentationScope, useFactory: () => inject(PopoverContext).floating },
  ],
  host: {
    "[id]": "effectiveId()",
    "[attr.popover]": "'manual'",
    "[attr.inert]": "inactive()",
    "[style.position]": "'fixed'",
    "[style.right]": "'auto'",
    "[style.bottom]": "'auto'",
    "[style.margin]": "'0'",
    "(toggle)": "nativeToggle($event)",
    "(focusin)": "focusEntered()",
    "(focusout)": "focusLeft($event)",
  },
})
export class OrigamiPopoverContent implements OrigamiPopoverContentOptions {
  /** Content's DOM ID, default generated and the same after hydration. */
  readonly id = input(injectUniqueId("popover-content"));
  /**
   * The preferred side of the Anchor, default `block-end`: below it in horizontal writing. Content may
   * open on the opposite side when that fits better; `data-side` has the side it was last placed on.
   */
  readonly side = input<OrigamiPopoverSide>("block-end");
  /** Preferred alignment along the Anchor's edge, default `start`. It may flip or slide to fit. */
  readonly align = input<OrigamiPopoverAlign>("start");
  /**
   * Distance from the Anchor in CSS pixels, default 0; use it instead of margins. It must be finite
   * and nonnegative: any other value throws a `RangeError`.
   */
  readonly gap = input(0);
  /** Whether Content's children should be rendered, for `@if (content.state.open())`. */
  readonly state = inject(OrigamiPopoverContentState);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #context = inject(PopoverContext);
  readonly #options = injectDeferred(OrigamiPopoverContentOptions);
  readonly #presence = inject(OrigamiPresenceState);
  readonly #presentation = inject(ɵOrigamiPresencePresentation);
  readonly #destroyRef = inject(DestroyRef);
  #destroyed = false;
  /**
   * Focus is inside this Content's flat tree, from its own focus events; false on the server and
   * until focus first enters.
   */
  readonly #focusWithin = signal(false);
  /** @internal Effective host identity. */
  protected readonly effectiveId = computed(() => this.#options().id());
  /** @internal Inactive native Content cannot remain a focus target through retained exit. */
  protected readonly inactive = computed(() => {
    if (this.#context.participating()) {
      return null;
    }

    return "";
  });

  constructor() {
    this.#destroyRef.onDestroy(() => {
      this.#destroyed = true;
    });

    const document = inject(DOCUMENT);

    // Browser-only. Not every engine fires focusout when a render removes the focused
    // descendant, so after each render a claimed focus is checked against the document's.
    afterEveryRender({
      read: () => {
        if (!untracked(this.#focusWithin)) {
          return;
        }

        const active = ɵdeepActiveElement(document);

        if (active === null || !ɵflatTreeContains(this.#element, active)) {
          this.#focusWithin.set(false);
        }
      },
    });
  }

  /** @internal Registers Content once Angular has set its inputs; a second mounted Content fails clearly. */
  ngOnInit(): void {
    this.#context.registerContent(
      {
        element: this.#element,
        options: this.#options,
        presence: this.#presence,
        presentation: this.#presentation,
        focusWithin: this.#focusWithin.asReadonly(),
      },
      this.#destroyRef,
    );
  }

  /** @internal Focus entered this Content or moved inside it. */
  protected focusEntered(): void {
    this.#focusWithin.set(true);
  }

  /** @internal Focus left this Content unless it moves to another node inside it. */
  protected focusLeft(event: FocusEvent): void {
    const next = event.relatedTarget;

    this.#focusWithin.set(next instanceof Node && ɵflatTreeContains(this.#element, next));
  }

  /** @internal Consults current native state, never queued toggle intent. Bubbled descendant events are ignored. */
  protected nativeToggle(event: Event): void {
    if (!this.#destroyed && event.target === this.#element) {
      this.#context.floating.nativeToggle(this.#element);
    }
  }
}
