import { nearestOf, snapOffsetOf } from "./carousel-math";

/**
 * Rule G, read from the DOM at call time: snap offsets measured from the viewport's padding edge
 * in its computed direction, as logical scroll offsets that run from 0 at the inline start in LTR
 * and RTL alike. Supported layout: one slide per view, `scroll-snap-align: start`, any gap and
 * border, absolute-length `scroll-padding-inline-start`, and an ancestor's positive scale or
 * translation (the scale is divided out); rotation and skew aren't supported.
 */

/** Whether the viewport's computed direction is right to left. */
export function rightToLeft(viewport: HTMLElement): boolean {
  return getComputedStyle(viewport).direction === "rtl";
}

/** The viewport's logical scroll offset: `scrollLeft`, negated under RTL. */
export function logicalOffset(viewport: HTMLElement): number {
  return rightToLeft(viewport) ? -viewport.scrollLeft : viewport.scrollLeft;
}

/** The logical offset that puts `slide`'s start at the viewport's snapport start, clamped. */
export function snapOffset(viewport: HTMLElement, slide: HTMLElement): number {
  const style = getComputedStyle(viewport);
  const bounds = viewport.getBoundingClientRect();
  const rect = slide.getBoundingClientRect();
  const rtl = style.direction === "rtl";

  return snapOffsetOf({
    slideLeft: rect.left,
    slideRight: rect.right,
    viewportLeft: bounds.left,
    viewportRight: bounds.right,
    borderStart: parseFloat(rtl ? style.borderRightWidth : style.borderLeftWidth) || 0,
    paddingStart: parseFloat(style.scrollPaddingInlineStart) || 0,
    offset: rtl ? -viewport.scrollLeft : viewport.scrollLeft,
    maxOffset: viewport.scrollWidth - viewport.clientWidth,
    rtl,
    scale: inlineScale(bounds.width, style),
  });
}

/**
 * An ancestor's scale along the inline axis: the rendered width over the used border-box width,
 * which is layout px, fractional and unaffected by transforms. 1 while either is unknown or 0: a
 * viewport that isn't rendered keeps its specified computed width but has no rendered width.
 */
function inlineScale(rendered: number, style: CSSStyleDeclaration): number {
  const width = parseFloat(style.width);
  const layout =
    style.boxSizing === "border-box"
      ? width
      : width +
        parseFloat(style.paddingLeft) +
        parseFloat(style.paddingRight) +
        parseFloat(style.borderLeftWidth) +
        parseFloat(style.borderRightWidth);

  return rendered > 0 && Number.isFinite(layout) && layout > 0 && Math.abs(rendered - layout) > 0.05
    ? rendered / layout
    : 1;
}

/** Whether the viewport rests within 1 px of `slide`'s snap offset. */
export function onSnap(viewport: HTMLElement, slide: HTMLElement): boolean {
  return Math.abs(logicalOffset(viewport) - snapOffset(viewport, slide)) <= 1;
}

/** The index of the slide whose snap offset is nearest the current offset; ties go earlier. */
export function nearestIndex(viewport: HTMLElement, slides: readonly HTMLElement[]): number {
  return nearestOf(
    slides.map((slide) => snapOffset(viewport, slide)),
    logicalOffset(viewport),
  );
}

/** Scrolls to a logical offset; `instant` overrides CSS `scroll-behavior`, otherwise CSS owns it. */
export function scrollToOffset(viewport: HTMLElement, offset: number, instant: boolean): void {
  const left = rightToLeft(viewport) ? -offset : offset;

  if (instant) {
    viewport.scrollTo({ left, behavior: "instant" });
  } else {
    viewport.scrollTo({ left });
  }
}
