import { DOCUMENT } from "@angular/common";
import {
  DestroyRef,
  Service,
  afterNextRender,
  afterRenderEffect,
  inject,
  signal,
} from "@angular/core";
import type { Signal } from "@angular/core";
import { resolveInset, selectCurrent } from "./toc-rule";
import type { TocCandidate } from "./toc-rule";

/** A link's registration: its effective heading ID, read at every measurement. */
interface TocRegistration {
  readonly heading: Signal<string>;
}

/** A registered heading's element, kept while it exists and is rendered. */
interface TocHeading {
  readonly id: string;
  readonly element: Element;
}

/**
 * @internal The table of contents root's private owner: the links' registrations and the current
 * heading, its only writer. In the browser it measures the document scroller and the registered
 * headings after the root's first render, on every window scroll and resize, whenever `<html>` or
 * `<body>` resizes, and after a render in which a registration or an effective heading changed.
 * It measures nothing on the server.
 */
@Service({ autoProvided: false })
export class TocContext {
  readonly #document = inject(DOCUMENT);
  readonly #current = signal<string | null>(null);
  readonly #registrations = signal<readonly TocRegistration[]>([]);

  /** The effective heading ID of the reader's location, or null. */
  readonly current = this.#current.asReadonly();

  constructor() {
    const destroyRef = inject(DestroyRef);

    afterNextRender(() => {
      this.#listen(destroyRef);
    });

    // Reading every registration's heading here tracks them, so a link added, removed or
    // retargeted measures again once its render has finished.
    afterRenderEffect({
      read: () => {
        this.#measure(this.#headingIds());
      },
    });
  }

  /**
   * Registers a link's effective heading until the link's `DestroyRef` ends; nothing when the
   * link's view is already destroyed.
   */
  register(heading: Signal<string>, destroyRef: DestroyRef): void {
    if (destroyRef.destroyed) {
      return;
    }

    const registration: TocRegistration = { heading };

    this.#registrations.update((registrations) => [...registrations, registration]);
    destroyRef.onDestroy(() => {
      this.#registrations.update((registrations) =>
        registrations.filter((entry) => entry !== registration),
      );
    });
  }

  #listen(destroyRef: DestroyRef): void {
    const window = this.#document.defaultView;

    if (window === null) {
      return;
    }

    const measure = (): void => {
      this.#measure(this.#headingIds());
    };
    const observer = new ResizeObserver(measure);

    window.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure, { passive: true });
    // Border boxes, so padding that moves the headings counts too.
    observer.observe(this.#document.documentElement, { box: "border-box" });

    // A root fixed at `height: 100%` doesn't resize while its content grows; the body does.
    if (this.#document.body !== null) {
      observer.observe(this.#document.body, { box: "border-box" });
    }

    destroyRef.onDestroy(() => {
      window.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
      observer.disconnect();
    });
  }

  #headingIds(): readonly string[] {
    return this.#registrations().map((registration) => registration.heading());
  }

  #measure(ids: readonly string[]): void {
    const window = this.#document.defaultView;
    const root = this.#document.documentElement;
    const scroller = this.#document.scrollingElement;

    if (window === null || scroller === null) {
      return;
    }

    const headings = this.#renderedHeadings(ids);
    const candidates: TocCandidate[] = [];

    // Rects and scroll metrics are in viewport pixels, while computed lengths ignore CSS `zoom`:
    // each length is scaled by its element's zoom, as the browser does when it aligns a fragment.
    for (const heading of headings) {
      const margin = Number.parseFloat(window.getComputedStyle(heading.element).scrollMarginTop);
      let top = heading.element.getBoundingClientRect().top;
      const hasMargin = Number.isFinite(margin) && margin !== 0;

      if (hasMargin) {
        top -= margin * effectiveZoom(heading.element, window);
      }

      candidates.push({ id: heading.id, top });
    }

    const padding = window.getComputedStyle(root).scrollPaddingTop;
    const rootZoom = effectiveZoom(root, window);

    this.#current.set(
      selectCurrent({
        candidates,
        // A percentage resolves against the scrollport in the root's own pixels; the whole
        // inset then scales to viewport pixels.
        base: resolveInset(padding, root.clientHeight / rootZoom) * rootZoom,
        scrollTop: scroller.scrollTop,
        maxScroll: scroller.scrollHeight - scroller.clientHeight,
      }),
    );
  }

  /**
   * The registered headings that exist and are rendered, once each, in document order. A heading
   * that carries `hidden` itself keeps a box under `hidden="until-found"`, which
   * `checkVisibility()` reports only for its contents, so the attribute is checked too.
   */
  #renderedHeadings(ids: readonly string[]): TocHeading[] {
    const headings: TocHeading[] = [];
    const seen = new Set<string>();

    for (const id of ids) {
      if (seen.has(id)) {
        continue;
      }

      seen.add(id);

      const element = this.#document.getElementById(id);

      if (element === null) {
        continue;
      }

      const rendered = !element.hasAttribute("hidden") && element.checkVisibility();

      if (rendered) {
        headings.push({ id, element });
      }
    }

    headings.sort((first, second) => {
      const position = first.element.compareDocumentPosition(second.element);
      const secondFollows = (position & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

      if (secondFollows) {
        return -1;
      }

      return 1;
    });

    return headings;
  }
}

/**
 * An element's effective CSS `zoom`: `currentCSSZoom` where the browser has it, otherwise (WebKit)
 * the product of its own and its ancestors' computed `zoom`.
 */
function effectiveZoom(element: Element, window: Window): number {
  // Typed as always present, but WebKit doesn't have it yet.
  const current: number | undefined = element.currentCSSZoom;
  const supported = typeof current === "number";

  if (supported) {
    return current;
  }

  let zoom = 1;

  for (let node: Element | null = element; node !== null; node = node.parentElement) {
    const own = Number.parseFloat(window.getComputedStyle(node).zoom);

    if (Number.isFinite(own)) {
      zoom *= own;
    }
  }

  return zoom;
}
