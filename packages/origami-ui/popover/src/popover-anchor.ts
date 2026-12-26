import {
  DestroyRef,
  Directive,
  ElementRef,
  computed,
  forwardRef,
  inject,
  input,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import { injectDeferred, injectUniqueId } from "@loozo/origami-ui/utils";
import { PopoverContext, popoverOwnerOf } from "./popover";

/**
 * Configuration of a Popover's Anchor. By default `ogPopoverAnchor` provides it from its own input.
 * On an element that is also the Trigger, the Trigger's `id` is used instead.
 */
export abstract class OrigamiPopoverAnchorOptions {
  /** The Anchor's DOM ID, unless the element is also the Trigger. */
  abstract readonly id: Signal<string>;

  /**
   * Replaces the Anchor's Options with another class on the same element.
   * @param type - Returns that class, which implements these Options; it may be declared later.
   */
  static provideExisting(
    type: () => Type<OrigamiPopoverAnchorOptions> | AbstractType<OrigamiPopoverAnchorOptions>,
  ): Provider {
    return { provide: OrigamiPopoverAnchorOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces the Anchor's Options.
   * @param factory - Builds them: `id`. It may call `inject()`.
   */
  static provideFactory(factory: () => OrigamiPopoverAnchorOptions): Provider {
    return { provide: OrigamiPopoverAnchorOptions, useFactory: factory };
  }
}

/**
 * The element a Popover's Content is positioned against. It is always required: put it on the
 * Trigger to open next to the Trigger, or on another element. It belongs to the nearest `ogPopover`;
 * without one, or as a second mounted Anchor, it throws.
 *
 * Its writing mode and direction decide what Content's `side` and `align` mean. It sets only `id`,
 * no CSS `anchor-name`; on the Trigger's element, the Trigger's `id` is used.
 */
@Directive({
  selector: "[ogPopoverAnchor]",
  providers: [OrigamiPopoverAnchorOptions.provideExisting(() => OrigamiPopoverAnchor)],
  host: { "[id]": "effectiveId()" },
})
export class OrigamiPopoverAnchor implements OrigamiPopoverAnchorOptions {
  /**
   * The Anchor's DOM ID, default generated. Ignored on the Trigger's element, whose own `id` is used.
   */
  readonly id = input(injectUniqueId("popover-anchor"));
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #options = injectDeferred(OrigamiPopoverAnchorOptions);
  readonly #context = inject(PopoverContext);
  /** @internal Shared identity resolves from the Trigger token, not the Trigger directive instance. */
  protected readonly effectiveId = computed(() =>
    this.#context.anchorId(this.#element, this.#options),
  );

  readonly #destroyRef = inject(DestroyRef);

  /** @internal Registers this independent role once Angular has set its inputs; Trigger/Anchor co-location is valid. */
  ngOnInit(): void {
    this.#context.registerAnchor({ element: this.#element, point: null }, this.#destroyRef);
  }
}

/**
 * @internal Package-private: names, on an element Anchor's host, the element whose Popover root
 * that Anchor belongs to, as `ɵOrigamiPopoverPointOwner` does for a point anchor. The composer
 * provides it; reading it must not construct that root's other parts. Not an application API.
 */
export abstract class ɵOrigamiPopoverAnchorOwner {
  /** The element of the Popover root this element Anchor is the Anchor of. */
  abstract readonly host: Element;
}

/**
 * @internal Package-private: makes its host the Anchor of the Popover whose root is on the element
 * its composer names through `ɵOrigamiPopoverAnchorOwner`, never the nearest Popover, so a Popover
 * root between them doesn't take it. Like `ogPopoverAnchor`, but it binds nothing on the host (no
 * `id`). `/hover-card`'s Trigger composes it and names its card's root element. Unlike the point
 * anchor it is an ordinary Anchor: no point, no branch boundary, and it counts as inside for
 * outside presses. Composed as a host directive. Not an application API.
 */
@Directive({})
export class ɵOrigamiPopoverElementAnchor {
  // Captured at construction: the owner host belongs to the composer's injector, and a field
  // initializer reads it before any other part's lifecycle can change what is provided.
  readonly #ownerHost = inject(ɵOrigamiPopoverAnchorOwner).host;
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);

  /** @internal Registers the host as its owner's Anchor; a second Anchor of either kind fails. */
  ngOnInit(): void {
    const owner = popoverOwnerOf(this.#ownerHost);

    if (owner === null) {
      throw new Error("An element Anchor's owner element has no Popover root.");
    }

    owner.registerAnchor({ element: this.#element, point: null }, this.#destroyRef);
  }
}
