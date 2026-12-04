import {
  booleanAttribute,
  Directive,
  ElementRef,
  inject,
  input,
  model,
  numberAttribute,
} from "@angular/core";
import { CarouselContext } from "./carousel-context";
import { OrigamiCarouselOptions } from "./carousel-options";
import { OrigamiCarouselState } from "./carousel-state";

function nullableNumber(value: number | string | null | undefined): number | null {
  return value === null || value === undefined || value === "" ? null : numberAttribute(value);
}

/**
 * Carousel root, after the APG carousel pattern: a native horizontal scroll-snap viewport of
 * slides, one per view, that touch, trackpad and wheel swipe natively before and after hydration,
 * with Previous and Next (`ogCarouselPrevious`, `ogCarouselNext`), a grouped slide picker
 * (`ogCarouselPicker`) and optional auto-rotation with a Stop/Start control
 * (`ogCarouselRotation`). Only the settled slide is interactive; the others are `inert`.
 *
 * It binds `role="region"` and `aria-roledescription` ("carousel" by default), `data-moving`
 * while a move is live and `data-rotating` while rotation runs. The consumer names it
 * (`aria-label`), names every slide and control, and owns all layout; the viewport only binds
 * its scroll-snap container styles.
 *
 * @example
 * ```html
 * <section ogCarousel aria-label="Featured products" [(value)]="slide" #carousel="ogCarousel">
 *   <div ogCarouselViewport class="viewport">
 *     @for (p of products; track p.id) {
 *       <div ogCarouselSlide [value]="p.id" [attr.aria-labelledby]="'title-' + p.id">…</div>
 *     }
 *   </div>
 *   <button ogCarouselPrevious aria-label="Previous slide">‹</button>
 *   <button ogCarouselNext aria-label="Next slide">›</button>
 * </section>
 * ```
 */
@Directive({
  selector: "[ogCarousel]",
  exportAs: "ogCarousel",
  providers: [
    OrigamiCarouselOptions.provideExisting(() => OrigamiCarousel),
    CarouselContext,
    OrigamiCarouselState,
  ],
  host: {
    role: "region",
    "[attr.aria-roledescription]": "context.roleDescription()",
    "[attr.data-moving]": "context.moving() ? '' : null",
    "[attr.data-rotating]": "context.rotating() ? '' : null",
    "(focusin)": "context.focused($event)",
    "(pointerenter)": "context.hover(true)",
    "(pointerleave)": "context.hover(false)",
    "(document:visibilitychange)": "context.visibilityChanged()",
  },
})
export class OrigamiCarousel implements OrigamiCarouselOptions {
  /**
   * Own requested slide model, default null (the first slide). `valueChange` emits once for each
   * user-caused write: Previous, Next, a picker item, a rotation tick, or a native scroll that
   * settles on another slide, when the value differs from the current one. A new value through the incoming binding emits nothing and moves
   * the carousel there; a value naming no slide is kept and never corrected. Replaced Options
   * supply the effective writable value instead.
   */
  readonly value = model<string | null>(null);
  /**
   * Own Previous/Next wrap, default false, with boolean-attribute coercion. Replaced Options
   * supply the effective one instead.
   */
  readonly loop = input(false, { transform: booleanAttribute });
  /**
   * Own auto-rotation delay in milliseconds, default null (no rotation), with number-attribute
   * coercion. Rotation runs only with an `ogCarouselRotation` control, at least two slides and a
   * finite delay above 0.
   */
  readonly rotationInterval = input<number | null, number | string | null | undefined>(null, {
    transform: nullableNumber,
  });
  /** Own root `aria-roledescription`, default "carousel". */
  readonly roleDescription = input("carousel");
  /** Own slide `aria-roledescription`, default "slide". */
  readonly slideRoleDescription = input("slide");
  /** This root's readonly derived observation, shared with its descendants. */
  readonly state = inject(OrigamiCarouselState);

  /** @internal */
  protected readonly context = inject(CarouselContext);

  constructor() {
    this.context.registerRoot(inject<ElementRef<HTMLElement>>(ElementRef).nativeElement);
  }
}
