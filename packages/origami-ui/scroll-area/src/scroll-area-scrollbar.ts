import {
  DestroyRef,
  Directive,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  untracked,
} from "@angular/core";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { ScrollAreaContext } from "./scroll-area-context";
import type { ScrollAreaScrollbarPart } from "./scroll-area-context";
import type { OrigamiScrollAreaOrientation } from "./scroll-area-orientation";
import { ScrollAreaScrollbarContext } from "./scroll-area-scrollbar-context";
import { OrigamiScrollAreaScrollbarOptions } from "./scroll-area-scrollbar-options";

/**
 * The track of one scrollbar in an `ogScrollArea`, vertical by default, with an `ogScrollAreaThumb`
 * inside it. It must be inside a root; without one, or as the second mounted one of its
 * orientation, it throws. Don't change the `orientation` of a mounted one.
 *
 * Place it over the Viewport's edge with your CSS. While it has no `data-visible`, hide it with
 * `visibility`, not only `opacity`, or it still takes clicks. Give it `touch-action: none`, so that
 * a finger or pen can drag it.
 *
 * Dragging the Thumb scrolls the Viewport. A press elsewhere on the track moves the Thumb's centre
 * to the pointer and continues as a drag. Neither selects text or moves focus, and both need
 * content that overflows and a Thumb with room to move. A wheel over it scrolls its axis, and a
 * horizontal one takes a vertical wheel when there is no horizontal one. Once the axis is at its
 * end, a wheel further that way scrolls what is around the area. Ctrl with the wheel is left to the
 * browser.
 *
 * It sets `data-orientation`, `data-visible` while the root shows its bars and this axis overflows,
 * and `aria-hidden="true"`: keyboards and screen readers use the Viewport. A press before hydration
 * does nothing.
 */
@Directive({
  selector: "[ogScrollAreaScrollbar]",
  providers: [
    OrigamiScrollAreaScrollbarOptions.provideExisting(() => OrigamiScrollAreaScrollbar),
    ScrollAreaScrollbarContext,
  ],
  host: {
    "aria-hidden": "true",
    "[attr.data-orientation]": "orientationAttribute()",
    "[attr.data-visible]": "visibleAttribute()",
  },
})
export class OrigamiScrollAreaScrollbar implements OrigamiScrollAreaScrollbarOptions {
  /**
   * Own axis, default `"vertical"`. Replaced Options supply the effective orientation instead.
   * Read when the Scrollbar registers; don't change it while it's mounted.
   */
  readonly orientation = input<OrigamiScrollAreaOrientation>("vertical");

  readonly #options = injectDeferred(OrigamiScrollAreaScrollbarOptions);
  readonly #context = inject(ScrollAreaContext);
  readonly #destroyRef = inject(DestroyRef);
  readonly #part: ScrollAreaScrollbarPart = {
    element: inject<ElementRef<HTMLElement>>(ElementRef).nativeElement,
    rendered: false,
    axis: null,
    thumb: null,
  };

  /** @internal The effective orientation. */
  protected readonly orientationAttribute = computed(() => this.#options().orientation());
  /** @internal Present while the root is active and this axis overflows. */
  protected readonly visibleAttribute = computed(() => {
    let overflows = this.#context.overflowY();

    if (this.orientationAttribute() === "horizontal") {
      overflows = this.#context.overflowX();
    }

    if (this.#context.active() && overflows) {
      return "";
    }

    return null;
  });

  constructor() {
    inject(ScrollAreaScrollbarContext).part = this.#part;

    afterNextRender(() => {
      const element = this.#part.element;
      const pressed = (event: PointerEvent): void => {
        this.#context.pressed(this.#part, event);
      };
      const moved = (event: PointerEvent): void => {
        this.#context.moved(this.#part, event);
      };
      const released = (event: PointerEvent): void => {
        this.#context.released(this.#part, event);
      };
      const wheeled = (event: WheelEvent): void => {
        this.#context.wheeled(this.#part, event);
      };

      element.addEventListener("pointerdown", pressed);
      element.addEventListener("pointermove", moved);
      element.addEventListener("pointerup", released);
      element.addEventListener("pointercancel", released);
      element.addEventListener("lostpointercapture", released);
      element.addEventListener("wheel", wheeled, { passive: false });
      this.#destroyRef.onDestroy(() => {
        element.removeEventListener("pointerdown", pressed);
        element.removeEventListener("pointermove", moved);
        element.removeEventListener("pointerup", released);
        element.removeEventListener("pointercancel", released);
        element.removeEventListener("lostpointercapture", released);
        element.removeEventListener("wheel", wheeled);
      });
      this.#context.partRendered(this.#part);
    });
  }

  /** @internal Registers for its orientation once Angular has set its inputs; a second fails. */
  ngOnInit(): void {
    let axis: "x" | "y" = "y";

    if (untracked(() => this.#options().orientation()) === "horizontal") {
      axis = "x";
    }

    this.#context.registerScrollbar(this.#part, axis, this.#destroyRef);
  }
}
