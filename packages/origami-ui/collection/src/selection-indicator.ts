import { DOCUMENT } from "@angular/common";
import { DestroyRef, ElementRef, afterEveryRender, inject } from "@angular/core";
import type { Signal } from "@angular/core";

/** A registered item: its element and whether its group selects it. */
interface SelectionItem {
  readonly element: HTMLElement;
  readonly selected: Signal<boolean>;
}

/** Where the Indicator goes, in its parent's padding-box coordinates and local CSS px. */
interface IndicatorGeometry {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * @internal Package-private: one group's selectable items for its selection indicator, owned by
 * the group's own Context, so an Indicator reads exactly the items whose selection that group
 * decides. Not an application API.
 */
export class ɵOrigamiSelectionItems {
  #items: readonly SelectionItem[] = [];

  /**
   * Registers an item until `destroyRef` ends; nothing when its view is already destroyed, as a
   * hook earlier in the item's view can destroy it before the item's `ngOnInit` runs.
   * @param element - The item's host element, which the Indicator measures.
   * @param selected - Whether the group selects the item; read at every measurement.
   * @param destroyRef - The item's lifetime.
   */
  register(element: HTMLElement, selected: Signal<boolean>, destroyRef: DestroyRef): void {
    if (destroyRef.destroyed) {
      return;
    }

    const item: SelectionItem = { element, selected };

    this.#items = [...this.#items, item];
    destroyRef.onDestroy(() => {
      const remaining: SelectionItem[] = [];

      for (const registered of this.#items) {
        if (registered !== item) {
          remaining.push(registered);
        }
      }

      this.#items = remaining;
    });
  }

  /** Every registered item's element. */
  elements(): readonly HTMLElement[] {
    return this.#items.map((item) => item.element);
  }

  /** The element of the one selected registered item; null when none or several are selected. */
  selected(): HTMLElement | null {
    let found: HTMLElement | null = null;

    for (const item of this.#items) {
      if (!item.selected()) {
        continue;
      }

      if (found !== null) {
        return null;
      }

      found = item.element;
    }

    return found;
  }
}

/** A used length (`getComputedStyle`). */
function used(value: string): number {
  return Number.parseFloat(value);
}

/** The parent's layout border-box size, in its own CSS px: unaffected by transforms. */
interface LayoutSize {
  readonly width: number;
  readonly height: number;
  /** From an observer entry; otherwise whole-px offset sizes, rounded. */
  readonly exact: boolean;
}

/** A ResizeObserver border-box size, logical: along the inline and block axes. */
interface LogicalSize {
  readonly inline: number;
  readonly block: number;
}

/**
 * The parent's layout border-box size: exact from its latest ResizeObserver border-box entry
 * (`observed`), mapped to width and height by `writingMode`, the parent's current one (every mode
 * but `horizontal-tb`, `sideways-*` included, lays the inline axis out vertically), while it agrees
 * with the current whole-px `offsetWidth`/`offsetHeight` within 1 px; those whole-px sizes before
 * the first entry arrives or after the parent changed size in this render, until its next entry
 * re-measures.
 */
function layoutSize(
  parent: HTMLElement,
  writingMode: string,
  observed: LogicalSize | undefined,
): LayoutSize {
  if (observed !== undefined) {
    const isVertical = writingMode !== "horizontal-tb";
    let size: LayoutSize = { width: observed.inline, height: observed.block, exact: true };

    if (isVertical) {
      size = { width: observed.block, height: observed.inline, exact: true };
    }

    const isCurrent =
      Math.abs(size.width - parent.offsetWidth) < 1 &&
      Math.abs(size.height - parent.offsetHeight) < 1;

    if (isCurrent) {
      return size;
    }
  }

  return { width: parent.offsetWidth, height: parent.offsetHeight, exact: false };
}

/**
 * The ratio of the parent's rendered size to its layout size on one axis: an ancestor's scale.
 * An axis on which the parent has no size shows no scale, so it counts as unscaled. So does one
 * whose rendered size is within 1 px of an inexact (whole-px) layout size: that difference is
 * the rounding of a fractional size as often as a scale, and the exact entry decides once it
 * arrives.
 */
function axisScale(rendered: number, layout: LayoutSize, axis: "width" | "height"): number {
  const size = layout[axis];
  const isRounding = !layout.exact && Math.abs(rendered - size) < 1;

  if (size === 0 || isRounding) {
    return 1;
  }

  return rendered / size;
}

/** A point in the frame's offset coordinates: those its children's `offsetLeft`/`offsetTop` use. */
interface OffsetPoint {
  readonly left: number;
  readonly top: number;
}

/**
 * The item's border-box position in `frame`'s offset coordinates: its `offsetLeft`/`offsetTop`
 * summed up its `offsetParent` chain to the frame, adding each intermediate offset parent's border.
 * Laid out by the browser, unaffected by transforms and scrolling, in whole px. Null when the frame
 * isn't in the chain (it isn't positioned).
 */
function offsetPosition(frame: HTMLElement, item: HTMLElement): OffsetPoint | null {
  let left = item.offsetLeft;
  let top = item.offsetTop;
  let parent = item.offsetParent;

  while (parent !== frame) {
    if (!(parent instanceof HTMLElement)) {
      return null;
    }

    left += parent.clientLeft + parent.offsetLeft;
    top += parent.clientTop + parent.offsetTop;
    parent = parent.offsetParent;
  }

  return { left, top };
}

/** Where the frame puts its absolutely positioned children's `left: 0; top: 0`. */
type Origin =
  /** Exact, in the frame's local px from its border-box edge, in content (scrolled) coordinates. */
  | { readonly kind: "rect"; readonly left: number; readonly top: number }
  /** In the frame's offset coordinates, within the rounding of two layout offsets. */
  | { readonly kind: "offset"; readonly left: number; readonly top: number };

/**
 * The frame's absolute-position origin, read from the Indicator `host`, an absolutely positioned
 * child, as the browser placed it: its position less its used `left`/`top` and margins. Engines
 * place scrollbar gutters differently across writing modes and directions, and this is where
 * they all agree. From the host's rect when the host has no transform of its own, exactly; from
 * its offsets otherwise. Null when the host isn't an absolutely positioned child of `frame`.
 */
function hostOrigin(
  host: HTMLElement,
  frame: HTMLElement,
  frameRect: DOMRect,
  scaleX: number,
  scaleY: number,
): Origin | null {
  if (host.offsetParent !== frame) {
    return null;
  }

  const style = getComputedStyle(host);
  const left = used(style.left) + used(style.marginLeft);
  const top = used(style.top) + used(style.marginTop);

  if (!Number.isFinite(left) || !Number.isFinite(top)) {
    return null;
  }

  const isUntransformed =
    style.transform === "none" &&
    style.translate === "none" &&
    style.scale === "none" &&
    style.rotate === "none";

  if (isUntransformed) {
    const rect = host.getBoundingClientRect();

    return {
      kind: "rect",
      left: (rect.left - frameRect.left) / scaleX + frame.scrollLeft - left,
      top: (rect.top - frameRect.top) / scaleY + frame.scrollTop - top,
    };
  }

  return { kind: "offset", left: host.offsetLeft - left, top: host.offsetTop - top };
}

/** A measurement, with what the parent's layout size behind it was. */
interface Measurement {
  readonly geometry: IndicatorGeometry;
  /** The size came from an observer entry that matches the parent's current offset size. */
  readonly exact: boolean;
  readonly fragmented: boolean;
}

/**
 * Measures `item` against `parent` for the Indicator `host`: offsets from the parent's
 * absolute-position origin (where an absolutely positioned child's `left: 0; top: 0` lands),
 * in content coordinates so they include the parent's scroll offset, and the item's size, in the
 * parent's local CSS px. The scale divides the parent's rendered rect by its layout size
 * (`observed`, see `layoutSize`). The origin is read from the shown host (see `hostOrigin`); a
 * transformed host gives it only in whole px, so the item's own whole-px layout position corrects
 * the rect value there. While the host is hidden it can't be read, and `clientLeft`/`clientTop`
 * stand in, which miss a start-side scrollbar gutter in some engines: the frame after the reveal
 * measures again from the shown host. A fragmented parent (more than one client rect) is measured
 * unscaled, against its first fragment. Null when the parent can't be a frame (inline,
 * `display: contents` or not rendered), the item isn't rendered, or a value isn't finite.
 */
function measure(
  parent: HTMLElement,
  item: HTMLElement,
  host: HTMLElement,
  observed: LogicalSize | undefined,
): Measurement | null {
  const itemRendered = item.getClientRects().length > 0;
  const parentRects = parent.getClientRects();
  const parentRendered = parentRects.length > 0;

  if (!itemRendered || !parentRendered) {
    return null;
  }

  const style = getComputedStyle(parent);
  const isInlineFrame = style.display === "inline" || style.display === "contents";

  if (isInlineFrame) {
    return null;
  }

  // A fragmented frame (across columns, say) has a bounding rect that unites its fragments, not
  // its layout box, which some engines report unfragmented: it's measured unscaled, against its
  // first fragment, where its absolutely positioned children's origin is.
  const isFragmented = parentRects.length > 1;
  const firstFragment = parentRects.item(0);
  let parentRect = parent.getBoundingClientRect();

  if (isFragmented && firstFragment !== null) {
    parentRect = firstFragment;
  }
  const itemRect = item.getBoundingClientRect();
  const box = layoutSize(parent, style.writingMode, observed);
  let scaleX = 1;
  let scaleY = 1;

  if (!isFragmented) {
    scaleX = axisScale(parentRect.width, box, "width");
    scaleY = axisScale(parentRect.height, box, "height");
  }
  // The item in the parent's local px from its border-box edge, in content coordinates.
  const itemLeft = (itemRect.left - parentRect.left) / scaleX + parent.scrollLeft;
  const itemTop = (itemRect.top - parentRect.top) / scaleY + parent.scrollTop;
  const width = itemRect.width / scaleX;
  const height = itemRect.height / scaleY;
  const origin = hostOrigin(host, parent, parentRect, scaleX, scaleY);
  let left = itemLeft - parent.clientLeft;
  let top = itemTop - parent.clientTop;

  if (origin?.kind === "rect") {
    left = itemLeft - origin.left;
    top = itemTop - origin.top;
  }

  // Whole px from layout: offsets ignore scrolling, like the content coordinates above. A
  // start-side gutter is whole px, so the rect value moves by the whole px it differs by.
  if (origin?.kind === "offset") {
    const position = offsetPosition(parent, item);

    if (position !== null) {
      left += Math.round(position.left - origin.left - left);
      top += Math.round(position.top - origin.top - top);
    }
  }

  const geometry: IndicatorGeometry = { left, top, width, height };
  const isFinite =
    Number.isFinite(geometry.left) &&
    Number.isFinite(geometry.top) &&
    Number.isFinite(geometry.width) &&
    Number.isFinite(geometry.height);

  if (!isFinite) {
    return null;
  }

  return { geometry, exact: box.exact, fragmented: isFragmented };
}

/**
 * The browser side of one Indicator: its observation of the frame and the items, its pending
 * frame, and the geometry it last wrote. Only `ɵattachSelectionIndicator` creates it, from a
 * render hook, so it never exists on the server.
 */
class SelectionIndicator {
  readonly #host: HTMLElement;
  readonly #items: ɵOrigamiSelectionItems;
  readonly #window: Window;
  readonly #observer: ResizeObserver;
  readonly #observed = new Set<Element>();
  /** The parent's latest ResizeObserver border-box size, logical: `measure` maps it. */
  #parentSize: LogicalSize | undefined = undefined;
  #written: IndicatorGeometry | null = null;
  #frame = 0;
  #destroyed = false;

  // A resize only requests the next frame's update: writing inside the observer callback could
  // change an observed box and leave its notification undeliverable (the ResizeObserver loop error).
  readonly #schedule = (): void => {
    if (this.#frame !== 0 || this.#destroyed) {
      return;
    }

    this.#frame = this.#window.requestAnimationFrame(() => {
      this.#frame = 0;
      this.update();
    });
  };

  constructor(host: HTMLElement, items: ɵOrigamiSelectionItems, window: Window) {
    this.#host = host;
    this.#items = items;
    this.#window = window;
    this.#observer = new ResizeObserver((entries) => {
      this.#record(entries);
      this.#schedule();
    });
    // A viewport change can move an item without resizing any observed box (a media query).
    window.addEventListener("resize", this.#schedule, { passive: true });
  }

  /** Observes the current frame and items, measures, and shows or hides the host. */
  update(): void {
    if (this.#destroyed) {
      return;
    }

    if (this.#frame !== 0) {
      this.#window.cancelAnimationFrame(this.#frame);
      this.#frame = 0;
    }

    const parent = this.#host.parentElement;
    const selected = this.#items.selected();

    this.#observe(parent);

    if (parent === null || selected === null) {
      this.#hide();

      return;
    }

    const measurement = measure(parent, selected, this.#host, this.#parentSize);

    if (measurement === null) {
      this.#hide();

      return;
    }

    // A hidden host reveals only on an exact size: the whole-px offset sizes can't tell a
    // fractional size from a small scale. Until then it stays hidden, and the parent's next entry
    // (the first after observing, or the one after it starts rendering or resizes) requests the
    // frame that measures again. A fragmented frame's entry never matches its offsets, and it's
    // measured unscaled anyway: any entry will do. A shown host moves on the estimate.
    const isMeasurable =
      measurement.exact || (measurement.fragmented && this.#parentSize !== undefined);

    if (!isMeasurable && this.#host.hasAttribute("hidden")) {
      return;
    }

    this.#show(measurement.geometry);
  }

  destroy(): void {
    this.#destroyed = true;
    this.#observer.disconnect();
    this.#window.removeEventListener("resize", this.#schedule);

    if (this.#frame !== 0) {
      this.#window.cancelAnimationFrame(this.#frame);
      this.#frame = 0;
    }
  }

  /**
   * Keeps the parent's latest border-box size from `entries`, logical as delivered: a writing-mode
   * change that keeps the logical size delivers no new entry, so `measure` maps it with the
   * parent's writing mode at that time.
   */
  #record(entries: readonly ResizeObserverEntry[]): void {
    const parent = this.#host.parentElement;

    for (const entry of entries) {
      const size = entry.borderBoxSize[0];

      if (entry.target === parent && size !== undefined) {
        this.#parentSize = { inline: size.inlineSize, block: size.blockSize };
      }
    }
  }

  /** Observes the parent's and every registered item's border box, and nothing else. */
  #observe(parent: HTMLElement | null): void {
    const wanted = new Set<Element>(this.#items.elements());

    if (parent !== null) {
      wanted.add(parent);
    }

    for (const element of this.#observed) {
      if (!wanted.has(element)) {
        this.#observer.unobserve(element);
        this.#observed.delete(element);
      }
    }

    if (parent === null || !this.#observed.has(parent)) {
      this.#parentSize = undefined;
    }

    for (const element of wanted) {
      if (!this.#observed.has(element)) {
        this.#observer.observe(element, { box: "border-box" });
        this.#observed.add(element);
      }
    }
  }

  #hide(): void {
    if (!this.#host.hasAttribute("hidden")) {
      this.#host.setAttribute("hidden", "");
    }
  }

  /**
   * Writes the changed variables, then removes `hidden` in the same task, so a host that was
   * hidden first renders at its measured place.
   */
  #show(geometry: IndicatorGeometry): void {
    const written = this.#written;
    const style = this.#host.style;

    if (written === null) {
      // Decorative: never take a press meant for the item under it.
      style.pointerEvents = "none";
    }

    const left = this.#write("--og-indicator-left", written?.left, geometry.left);
    const top = this.#write("--og-indicator-top", written?.top, geometry.top);
    const width = this.#write("--og-indicator-width", written?.width, geometry.width);
    const height = this.#write("--og-indicator-height", written?.height, geometry.height);

    this.#written = { left, top, width, height };

    if (this.#host.hasAttribute("hidden")) {
      this.#host.removeAttribute("hidden");
      // Measured from `clientLeft`/`clientTop` while hidden: once shown, the host's own placement
      // gives the origin, so one more frame measures from it.
      this.#schedule();
    }
  }

  /**
   * Writes `next` to `property` unless it is within 0.05 px of `previous`, what the property
   * already holds: measurement noise below that, such as a rect snapped to the engine's layout
   * unit (1/64 or 1/60 px), must not restart a consumer's transition. Returns the value the property now holds.
   */
  #write(property: string, previous: number | undefined, next: number): number {
    const isUnchanged = previous !== undefined && Math.abs(previous - next) <= 0.05;

    if (isUnchanged) {
      return previous;
    }

    this.#host.style.setProperty(property, `${next}px`);

    return next;
  }
}

/**
 * @internal Package-private: makes the calling Indicator part's host the indicator of the group
 * whose `items` it receives. Call it in the part's constructor, in injection context; the part
 * declares static `aria-hidden="true"` and `hidden`. In the browser it measures the one selected
 * registered item against the host's parent, in the `mixedReadWrite` phase after every
 * application render and in the frame after the parent, an item or the window resizes. It writes
 * `--og-indicator-left`, `--og-indicator-top`, `--og-indicator-width` and `--og-indicator-height`
 * (CSS px) and `pointer-events: none` on the host, then removes `hidden` in the same task; while
 * there is no single selected rendered item or no usable frame, it sets `hidden`. Nothing runs on
 * the server. The part's `DestroyRef` ends the observation. Not an application API.
 * @param items - The group's registry, from the group's own Context.
 */
export function ɵattachSelectionIndicator(items: ɵOrigamiSelectionItems): void {
  const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  const window = inject(DOCUMENT).defaultView;
  let indicator: SelectionIndicator | null = null;

  // Render hooks never run on the server, so the observer and listener exist only in a browser.
  afterEveryRender({
    mixedReadWrite: () => {
      if (window === null) {
        return;
      }

      indicator ??= new SelectionIndicator(host, items, window);
      indicator.update();
    },
  });

  inject(DestroyRef).onDestroy(() => {
    indicator?.destroy();
  });
}
