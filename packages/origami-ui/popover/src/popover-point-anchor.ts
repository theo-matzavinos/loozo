import { DestroyRef, Directive, ElementRef, computed, inject, signal } from "@angular/core";
import type { Signal, WritableSignal } from "@angular/core";
import type { ɵOrigamiFloatingPoint } from "./floating";
import { PopoverBoundary, popoverOwnerOf } from "./popover";
import type { PopoverContext } from "./popover";

/**
 * @internal Package-private: names, on a point anchor's host, the element whose Popover root the
 * point anchor belongs to, such as `/menu`'s context-menu area naming its Menu root's element. The
 * composer provides it; reading it must not construct that root's other parts. Not an application
 * API.
 */
export abstract class ɵOrigamiPopoverPointOwner {
  /** The element of the Popover root this point anchor is the Anchor of. */
  abstract readonly host: Element;
}

/**
 * @internal Package-private: makes its host the Anchor of the Popover whose root is on the element
 * its composer names through `ɵOrigamiPopoverPointOwner`, never a Popover provided on the host
 * itself or between the two, and places Content against a viewport `point` the composer writes
 * instead of the host's box, as `/menu`'s context-menu area does. Composed as a host directive; it
 * binds nothing on the host. Not an application API.
 *
 * Content presents only once `point` is set, and the composer writes it only while no
 * presentation is active, since a new point is a new set of parts. The host doesn't count as inside
 * the Popover for outside presses, though it stays among its registered elements. It is also a
 * branch boundary: a Popover root authored inside the host, or co-applied to it, but outside the
 * owner's Content, whose nearest enclosing Popover is the owner takes the owner's parent instead,
 * so it presents whether the owner is open or not. Inside the owner's Content, even when that
 * Content is inside the host, a root nests under the owner as usual. Boundaries chain: one on a
 * nested area never hides an enclosing one.
 */
@Directive({
  providers: [
    {
      provide: PopoverBoundary,
      useFactory: (): PopoverBoundary => ({
        host: inject(ɵOrigamiPopoverPointOwner).host,
        outer: inject(PopoverBoundary, { optional: true, skipSelf: true }),
      }),
    },
  ],
})
export class ɵOrigamiPopoverPointAnchor {
  /** The viewport point Content is placed against, null until the composer's first write. */
  readonly point: WritableSignal<ɵOrigamiFloatingPoint | null> = signal(null);
  readonly #ownerHost = inject(ɵOrigamiPopoverPointOwner).host;
  /** The owner, found once every directive on the elements has constructed. */
  readonly #owner = signal<PopoverContext | null>(null);
  /**
   * A new object each time the owner's Content natively closed, after any exit: a presentation that
   * existed has ended, so a new point can present. Null before registration.
   */
  readonly nativeClose: Signal<object | null> = computed(
    () => this.#owner()?.floating.nativeClose() ?? null,
  );

  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);

  /** @internal Registers the host as the owner's Anchor; a second Anchor of either kind fails. */
  ngOnInit(): void {
    const owner = popoverOwnerOf(this.#ownerHost);

    if (owner === null) {
      throw new Error("A point anchor's owner element has no Popover root.");
    }

    this.#owner.set(owner);
    owner.registerAnchor({ element: this.#element, point: this.point }, this.#destroyRef);
  }
}
