import { DestroyRef, Directive, ElementRef, afterNextRender, inject } from "@angular/core";
import { ScrollAreaContext } from "./scroll-area-context";
import type { ScrollAreaPart } from "./scroll-area-context";

/**
 * The scrolling element of an `ogScrollArea`. It must be inside one; without one, or as its second
 * mounted Viewport, it throws. Wheel, touch, keyboard, focus and `scrollTo` scroll it as they do
 * any element.
 *
 * Give it a size, such as `block-size: 100%` in a sized root or a `max-block-size`, or it grows
 * instead of scrolling. The user can scroll it along the axes that have an `ogScrollAreaScrollbar`;
 * the others are `overflow: hidden`. To override an axis, bind `[style.overflow-x]` or
 * `[style.overflow-y]` in your template.
 *
 * It sets `tabindex="0"`, which your static `tabindex` replaces, so that the keyboard can reach it,
 * and the styles `overflow-x`, `overflow-y` and `scrollbar-width: none`. It has no role or name:
 * give a meaningful region `role="region"` and an `aria-label`, and show its focus.
 *
 * If it can scroll before hydration, style it with a class or a `[style]` binding, not a static
 * `style` attribute: hydration briefly drops Origami's own styles from an element that has one.
 */
@Directive({
  selector: "[ogScrollAreaViewport]",
  host: {
    tabindex: "0",
    "[style.scrollbar-width]": "'none'",
    "[style.overflow-x]": "overflowX()",
    "[style.overflow-y]": "overflowY()",
  },
})
export class OrigamiScrollAreaViewport {
  readonly #context = inject(ScrollAreaContext);
  readonly #destroyRef = inject(DestroyRef);
  readonly #part: ScrollAreaPart = {
    element: inject<ElementRef<HTMLElement>>(ElementRef).nativeElement,
    rendered: false,
  };

  /** @internal `auto` while a horizontal Scrollbar is registered, else `hidden`. */
  protected readonly overflowX = this.#context.viewportOverflowX;
  /** @internal `auto` while a vertical Scrollbar is registered, else `hidden`. */
  protected readonly overflowY = this.#context.viewportOverflowY;

  constructor() {
    afterNextRender(() => {
      const element = this.#part.element;
      const scrolled = (): void => {
        this.#context.scrolled(this.#part);
      };

      element.addEventListener("scroll", scrolled, { passive: true });
      this.#destroyRef.onDestroy(() => {
        element.removeEventListener("scroll", scrolled);
      });
      this.#context.viewportRendered(this.#part);
    });
  }

  /** @internal Registers with the root once Angular has set its inputs; a second fails. */
  ngOnInit(): void {
    this.#context.registerViewport(this.#part, this.#destroyRef);
  }
}
