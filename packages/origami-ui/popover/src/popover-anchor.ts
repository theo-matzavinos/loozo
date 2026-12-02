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

/** Substitutable standalone Anchor identity. Co-located Trigger Options take precedence for the shared DOM ID. */
export abstract class OrigamiPopoverAnchorOptions {
  /** Effective reactive standalone DOM ID; never used as the private positioning association. */
  abstract readonly id: Signal<string>;

  /**
   * Substitutes the entire Anchor configuration.
   * @param type - Supplier of a compatible concrete or abstract provider class; forward references
   *   are supported.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiPopoverAnchorOptions> | AbstractType<OrigamiPopoverAnchorOptions>,
  ): Provider {
    return { provide: OrigamiPopoverAnchorOptions, useExisting: forwardRef(type) };
  }

  /**
   * Substitutes the standalone Anchor's effective ID signal.
   * @param factory - Injection-context factory supplying `id`.
   * @returns A local provider, not a merge with unused defaults.
   */
  static provideFactory(factory: () => OrigamiPopoverAnchorOptions): Provider {
    return { provide: OrigamiPopoverAnchorOptions, useFactory: factory };
  }
}

/**
 * Explicit positioning reference, required even when it shares the Trigger's native element.
 * Standalone Anchor uses its own effective ID; co-location uses Trigger Options for the shared ID.
 * Anchor's computed direction and writing mode define placement axes. Requires a nearest root;
 * duplicate mounted Anchor roles fail. No CSS anchor or source association is installed.
 */
@Directive({
  selector: "[ogPopoverAnchor]",
  providers: [OrigamiPopoverAnchorOptions.provideExisting(() => OrigamiPopoverAnchor)],
  host: { "[id]": "effectiveId()" },
})
export class OrigamiPopoverAnchor implements OrigamiPopoverAnchorOptions {
  /** Own standalone ID input, default a generated opaque hosted identity. Co-located Trigger Options override the shared DOM ID. */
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
