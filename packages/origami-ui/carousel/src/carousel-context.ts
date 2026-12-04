import {
  DOCUMENT,
  DestroyRef,
  Injector,
  PLATFORM_ID,
  Service,
  afterNextRender,
  afterRenderEffect,
  computed,
  inject,
  signal,
  untracked,
} from "@angular/core";
import type { Signal, WritableSignal } from "@angular/core";
import { isPlatformBrowser } from "@angular/common";
import { ɵdocumentOrder } from "@loozo/origami-ui/collection";
import { injectDeferred } from "@loozo/origami-ui/utils";
import {
  logicalOffset,
  nearestIndex,
  onSnap,
  scrollToOffset,
  snapOffset,
} from "./carousel-geometry";
import { rotationDelay, stepIndex } from "./carousel-math";
import { OrigamiCarouselOptions } from "./carousel-options";
import type { OrigamiCarouselSlideOptions } from "./carousel-slide-options";

/** One registered slide: its host element and its live effective Options. */
export interface CarouselSlideRecord {
  readonly element: HTMLElement;
  readonly options: () => OrigamiCarouselSlideOptions;
}

/** Who opened a move: a control (Previous, Next, a picker item), a rotation tick or the model. */
type MoveOwner = "command" | "rotation" | "application";

/** The one live move; a newer one replaces it. Instant alignments open none. */
interface Move {
  readonly generation: number;
  readonly owner: MoveOwner;
  readonly target: CarouselSlideRecord;
  phase: "pending-render" | "scrolling";
  /** Qualifying user input arrived; it counts once a `scroll` follows it. */
  inputPending: boolean;
  /** User input scrolled the viewport during this move: its settle is the user's. */
  userInput: boolean;
  /** The one re-send after a stale end was sent. */
  resent: boolean;
  /** Scroll writes made for the move; a stillness check sampled before the latest is void. */
  writes: number;
  /** The write whose re-aim stillness check is pending: it alone judges a refusal. */
  sampling: number | null;
  /** The logical offset when that check started; an end after progress from it is the write's. */
  sampledFrom: number;
}

/** Viewport keys whose default action scrolls it. */
const scrollKeys = new Set(["ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown", " "]);

/**
 * @internal The Carousel root's private owner: the slide registry in DOM order, the three facts
 * (requested = the model, target, settled), the one live move and its generation, focus during a
 * move, and rotation. Every scroll write and every `scrollend` belongs to the live move or to the
 * user; the model is written only by user action (a control, a user settle, rotation).
 */
@Service({ autoProvided: false })
export class CarouselContext {
  readonly #options = injectDeferred(OrigamiCarouselOptions);
  readonly #injector = inject(Injector);
  readonly #document = inject(DOCUMENT);
  readonly #browser = isPlatformBrowser(inject(PLATFORM_ID));
  readonly #registered = signal<readonly CarouselSlideRecord[]>([]);
  readonly #rotationControls = signal(0);
  readonly #viewport = signal<HTMLElement | null>(null);
  #root: HTMLElement | null = null;
  /** The owned target, seeded at the first browser render. */
  readonly #owned = signal<CarouselSlideRecord | null>(null);
  readonly #settled = signal<CarouselSlideRecord | null>(null);
  readonly #move = signal<Move | null>(null);
  /** A command's move is scrolling: every slide is inert. */
  readonly #blocked = signal(false);
  readonly #attached = signal(false);
  /** Bumped when the model's own equality rejects a write, so reconciliation reads it again. */
  readonly #rejected = signal(0);
  readonly #intent = signal(true);
  #generation = 0;
  #destroyed = false;
  /** The generation of a removal fallback waiting for its render; ends are ignored until then. */
  #fallbackGeneration: number | null = null;
  /** The generation whose effects parked focus on the viewport. */
  #parked: number | null = null;
  /** The model value the carousel last wrote or saw. */
  #seen: string | null = null;
  /** The value of an application write naming no registered slide. */
  #unknown: string | null = null;
  #previousSlides: readonly CarouselSlideRecord[] = [];
  #width = 0;
  #observer: ResizeObserver | null = null;
  #resizeFrame = 0;
  #frames = new Set<number>();
  #timer: ReturnType<typeof setTimeout> | undefined;
  #timerGeneration = 0;
  #delay: number | null = null;
  #hovered = false;
  #ignoreHover = false;

  /** Registered slides in DOM order, sorted again only when membership changes. */
  readonly slides = computed(() => {
    const ordered = [...this.#registered()];

    ordered.sort((left, right) => ɵdocumentOrder(left.element, right.element));

    return ordered;
  });

  /**
   * The slide the carousel is at or heading to. Before the first browser render it is computed:
   * the requested slide among the slides registered so far, else the first.
   */
  readonly target = computed<CarouselSlideRecord | null>(() => {
    if (this.#attached()) {
      return this.#owned();
    }

    const requested = this.#options().value();
    const slides = this.slides();

    return slides.find((slide) => slide.options().value() === requested) ?? slides[0] ?? null;
  });
  readonly value = computed(() => this.target()?.options().value() ?? null);
  readonly index = computed(() => {
    const target = this.target();

    return target === null ? -1 : this.slides().indexOf(target);
  });
  readonly count = computed(() => this.slides().length);
  readonly previous = computed(
    () => this.#step(-1, this.#options().loop())?.options().value() ?? null,
  );
  readonly next = computed(() => this.#step(1, this.#options().loop())?.options().value() ?? null);
  readonly moving = computed(() => this.#move() !== null);
  readonly roleDescription = computed(() => this.#options().roleDescription());
  readonly slideRoleDescription = computed(() => this.#options().slideRoleDescription());
  readonly #viewportId = signal<Signal<string> | null>(null);
  /** The viewport's element ID, for Previous and Next's `aria-controls`. */
  readonly viewportId = computed(() => this.#viewportId()?.() ?? null);

  /** Rotation is possible: a valid interval, two slides and a rotation control. */
  readonly available = computed(() => {
    return (
      rotationDelay(this.#options().rotationInterval()) !== null &&
      this.slides().length >= 2 &&
      this.#rotationControls() > 0
    );
  });
  /** SSR and the first paint render `rotating` = available; intent is seeded at attach. */
  readonly rotating = computed(() => this.available() && this.#intent());

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.#destroyed = true;
      this.#generation++;
      this.#clearTimer();

      if (!this.#browser) {
        return;
      }

      this.#observer?.disconnect();
      cancelAnimationFrame(this.#resizeFrame);

      for (const frame of this.#frames) {
        cancelAnimationFrame(frame);
      }
    });

    if (!this.#browser) {
      return;
    }

    afterRenderEffect({
      mixedReadWrite: () => {
        const requested = this.#options().value();
        const slides = this.slides();

        this.#rejected();

        if (this.#attached()) {
          untracked(() => this.#reconcile(requested, slides));
        }
      },
    });
    afterRenderEffect({
      mixedReadWrite: () => {
        const rotating = this.rotating();
        const delay = this.#options().rotationInterval();

        if (this.#attached()) {
          untracked(() => this.#reconcileRotation(rotating, delay));
        }
      },
    });
  }

  /** Whether `slide` is interactive (not `inert`): the settled slide, except while a command scrolls. */
  interactive(slide: CarouselSlideRecord): boolean {
    if (!this.#attached()) {
      return this.target() === slide;
    }

    return !this.#blocked() && this.#settled() === slide;
  }

  registerRoot(element: HTMLElement): void {
    this.#root = element;
  }

  registerSlide(record: CarouselSlideRecord, destroyRef: DestroyRef): void {
    register(this.#registered, record, destroyRef);
  }

  registerRotation(destroyRef: DestroyRef): void {
    if (destroyRef.destroyed) {
      return;
    }

    this.#rotationControls.update((count) => count + 1);
    destroyRef.onDestroy(() => this.#rotationControls.update((count) => count - 1));
  }

  registerViewport(element: HTMLElement, id: Signal<string>, destroyRef: DestroyRef): void {
    if (destroyRef.destroyed) {
      return;
    }

    if (untracked(this.#viewport) !== null) {
      throw new Error("Carousel supports only one mounted Viewport.");
    }

    this.#viewport.set(element);
    this.#viewportId.set(id);

    // Passive and outside change detection: these fire every frame of a scroll or gesture.
    const passive = { passive: true } as const;
    const scrolled = () => this.scrolled();
    const input = (event: Event) => this.input(event);

    if (this.#browser) {
      element.addEventListener("scroll", scrolled, passive);
      element.addEventListener("wheel", input, passive);
      element.addEventListener("touchmove", input, passive);
    }

    destroyRef.onDestroy(() => {
      element.removeEventListener("scroll", scrolled);
      element.removeEventListener("wheel", input);
      element.removeEventListener("touchmove", input);

      if (this.#viewport() === element) {
        this.#viewport.set(null);
        this.#viewportId.set(null);
      }
    });
  }

  /** Previous/Next's destination from the target, or null at an end without loop. */
  stepTarget(delta: 1 | -1): CarouselSlideRecord | null {
    return this.#step(delta, this.#options().loop());
  }

  /** The registered slide with `value`, or null. */
  slideFor(value: string): CarouselSlideRecord | null {
    return this.slides().find((slide) => slide.options().value() === value) ?? null;
  }

  /**
   * The first browser render (the viewport's `afterNextRender`): seed the owned target from the
   * computed selection, read hover and focus for rotation, then adopt a pre-hydration scroll (D4).
   */
  attach(): void {
    const viewport = this.#viewport();

    if (this.#destroyed || viewport === null || this.#attached()) {
      return;
    }

    const target = this.target();
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const active = this.#document.activeElement;
    const root = this.#root;
    const keyboardFocus =
      active !== null && root !== null && root.contains(active) && active.matches(":focus-visible");

    this.#hovered = root?.matches(":hover") ?? false;
    this.#intent.set(!reduced && !keyboardFocus);
    this.#seen = this.#options().value();
    this.#unknown = this.#seen !== null && this.slideFor(this.#seen) === null ? this.#seen : null;
    this.#delay = this.#options().rotationInterval();
    this.#previousSlides = this.slides();
    this.#width = viewport.clientWidth;
    this.#owned.set(target);
    this.#settled.set(target);
    this.#attached.set(true);

    if (target !== null && this.#width > 0 && !onSnap(viewport, target.element)) {
      if (Math.abs(logicalOffset(viewport)) <= 1) {
        scrollToOffset(viewport, snapOffset(viewport, target.element), true);
      } else {
        // The scroll was the user's navigation: it stops rotation, as a swipe after hydration
        // does, before the adoption's write reaches `valueChange` listeners.
        this.#intent.set(false);
        this.#userSettle(null);

        // The adoption's write ran `valueChange` listeners, which can destroy the carousel.
        if (this.#destroyed) {
          return;
        }
      }
    }

    this.#observer = new ResizeObserver(() => {
      if (this.#resizeFrame !== 0) {
        return;
      }

      this.#resizeFrame = requestAnimationFrame(() => {
        this.#resizeFrame = 0;
        this.#resized();
      });
    });
    this.#observer.observe(viewport);
    this.#schedule();
  }

  /** A control's press: Previous, Next or a picker item. */
  press(target: CarouselSlideRecord | null): void {
    if (target !== null && this.#attached() && target !== this.target()) {
      this.#command(target, "command");
    }
  }

  /** Viewport input that may scroll it natively; it stops rotation whether or not it scrolls. */
  input(event: Event): void {
    const viewport = this.#viewport();

    if (viewport === null || !this.#qualifies(event, viewport)) {
      return;
    }

    const move = this.#move();

    // Input before the move's own scroll starts is superseded by that scroll: only input while
    // it runs can take the move over.
    if (move !== null && move.phase === "scrolling") {
      move.inputPending = true;
    }

    this.#stopRotation();
  }

  /** A viewport `scroll`: qualifying input followed by motion marks the live move as the user's. */
  scrolled(): void {
    const move = this.#move();

    if (move !== null && move.inputPending) {
      move.userInput = true;
    }
  }

  /** A viewport `scrollend`: attributed to the live move or to the user. */
  ended(): void {
    const viewport = this.#viewport();

    if (!this.#attached() || viewport === null || this.#destroyed) {
      return;
    }

    const move = this.#move();

    if (move === null && this.#fallbackGeneration === this.#generation) {
      // The ended move's motion: the fallback's render aligns and cancels it.
      return;
    }

    if (viewport.clientWidth !== this.#width) {
      if (move === null || !move.userInput || viewport.clientWidth === 0) {
        // Layout moved the viewport (hidden, revealed, resized) before the observer's frame:
        // the end is the layout's, not the user's.
        this.#resized();

        return;
      }

      // A takeover keeps its attribution: the user's gesture settles where it ends.
      this.#width = viewport.clientWidth;
    }

    if (viewport.clientWidth === 0) {
      // No box, no geometry: a late end can't settle (every slide shares one offset).
      return;
    }

    if (move === null) {
      this.#userSettle(null);

      return;
    }

    if (move.phase === "pending-render" || !this.#live(move)) {
      return;
    }

    if (onSnap(viewport, move.target.element)) {
      this.#complete(move.target, move);

      return;
    }

    if (move.userInput) {
      this.#userSettle(move);

      return;
    }

    if (move.sampling === move.writes) {
      if (Math.abs(logicalOffset(viewport) - move.sampledFrom) <= 1) {
        // A watched write hasn't moved the viewport yet: an end from the motion before it isn't a
        // refusal.
        return;
      }

      // The write moved the viewport and ended short: the end is its own.
      move.sampling = null;
    }

    this.#stale(move);
  }

  /** `focusin` on the root: keyboard focus stops rotation until an explicit Start. */
  focused(event: FocusEvent): void {
    if (event.target instanceof Element && event.target.matches(":focus-visible")) {
      this.#stopRotation();
    }
  }

  hover(over: boolean): void {
    this.#hovered = over;
    this.#ignoreHover = false;

    if (over) {
      this.#clearTimer();
    } else {
      this.#schedule();
    }
  }

  visibilityChanged(): void {
    if (this.#document.hidden) {
      this.#clearTimer();
    } else {
      this.#schedule();
    }
  }

  /** The rotation control's press; a replayed press only ever stops. */
  toggleRotation(replay: boolean): void {
    if (replay || this.rotating()) {
      this.#stopRotation();

      return;
    }

    if (!this.available() || !this.#attached()) {
      return;
    }

    this.#intent.set(true);
    this.#ignoreHover = this.#hovered;
    this.#schedule();
  }

  #step(delta: 1 | -1, wrap: boolean): CarouselSlideRecord | null {
    const slides = this.slides();
    const target = this.target();
    const index = target === null ? -1 : slides.indexOf(target);

    return slides[stepIndex(index, slides.length, delta, wrap)] ?? null;
  }

  #qualifies(event: Event, viewport: HTMLElement): boolean {
    if (event instanceof WheelEvent) {
      return event.deltaX !== 0 || event.shiftKey;
    }

    if (event instanceof KeyboardEvent) {
      return event.target === viewport && scrollKeys.has(event.key);
    }

    if (event instanceof PointerEvent) {
      // A click on the arriving slide also lands on the viewport while every slide is inert;
      // only a press on its scrollbar, outside the client box, scrolls it.
      return event.target === viewport && event.offsetY >= viewport.clientHeight;
    }

    return event.type === "touchmove";
  }

  #live(move: Move): boolean {
    return (
      !this.#destroyed &&
      this.#move() === move &&
      this.#owned() === move.target &&
      this.slides().includes(move.target) &&
      this.#viewport()?.isConnected === true
    );
  }

  #publish(slide: CarouselSlideRecord): void {
    const value = slide.options().value();

    // The carousel's own write replaces whatever request was waiting for its slide.
    this.#unknown = null;

    const previous = this.#options().value();

    if (value === previous) {
      return;
    }

    this.#seen = value;
    this.#options().value.set(value);

    if (this.#options().value() === previous) {
      // The model's own equality rejected the write: its request stands, and the next render's
      // reconciliation, which nothing else would wake, returns the carousel to it.
      this.#rejected.update((count) => count + 1);
    }
  }

  /**
   * A command: opens a move, sets the target and writes the model at once; its focus, inert and
   * scroll effects wait for Angular's next render, where an output listener's writes have landed.
   */
  #command(target: CarouselSlideRecord, owner: MoveOwner): void {
    if (this.#destroyed || this.#viewport()?.isConnected !== true) {
      return;
    }

    if (owner === "command") {
      this.#stopRotation();
    }

    this.#clearTimer();
    this.#unknown = null;

    const move: Move = {
      generation: ++this.#generation,
      owner,
      target,
      phase: "pending-render",
      inputPending: false,
      userInput: false,
      resent: false,
      writes: 0,
      sampling: null,
      sampledFrom: 0,
    };

    this.#owned.set(target);
    this.#move.set(move);

    if (owner !== "application") {
      this.#publish(target);

      // A listener that destroyed the carousel or opened a newer move ends this one here, before
      // it registers anything on a view that may be gone.
      if (!this.#live(move)) {
        return;
      }
    }

    this.#render(move);
  }

  /**
   * Runs the move's effects at the next render. When the model doesn't hold what the carousel last
   * saw (a request written after this render's reconciliation, or a write the model's own equality
   * rejected), the callback reconciles it first, which replaces the move or keeps it (an unknown
   * value, the same target).
   */
  #render(move: Move): void {
    afterNextRender(
      {
        mixedReadWrite: () => {
          if (!this.#live(move)) {
            return;
          }

          if (this.#options().value() !== this.#seen) {
            this.#reconcile(this.#options().value(), this.slides());

            if (!this.#live(move)) {
              return;
            }
          }

          this.#scroll(move);
        },
      },
      { injector: this.#injector },
    );
  }

  /** A command's effects at its render: park focus, then inert, then scroll or finish at once. */
  #scroll(move: Move): void {
    const viewport = this.#viewport()!;
    const outgoing = this.#settled();

    move.phase = "scrolling";

    if (outgoing !== null && outgoing.element.contains(this.#document.activeElement)) {
      viewport.focus({ preventScroll: true });

      if (!this.#live(move)) {
        return;
      }
    }

    this.#parked = this.#document.activeElement === viewport ? move.generation : null;
    this.#blocked.set(true);
    this.#syncInert();

    if (viewport.clientWidth === 0) {
      this.#complete(move.target, move);

      return;
    }

    this.#aimWatched(move);
  }

  /** Scrolls toward the target's current snap position, or completes when already there. */
  #aim(move: Move): void {
    const viewport = this.#viewport()!;

    move.writes += 1;

    if (onSnap(viewport, move.target.element)) {
      scrollToOffset(viewport, logicalOffset(viewport), true);
      this.#complete(move.target, move);

      return;
    }

    scrollToOffset(viewport, snapOffset(viewport, move.target.element), false);
  }

  /** A command's first write, or a width change's re-aim, watched for a refusal. */
  #aimWatched(move: Move): void {
    const before = logicalOffset(this.#viewport()!);

    this.#aim(move);

    if (this.#live(move)) {
      this.#watch(move, before);
    }
  }

  /**
   * Watches the move's latest write: a write the browser refuses without moving may send no
   * `scrollend`. The browser may pause a smooth scroll for a frame at a width change (Firefox) or
   * start one late (Chromium), so only six still frames spanning at least 100 ms count as a
   * refusal: the move then takes the one re-send, else finishes. Until the write moves the
   * viewport, an end belongs to the motion before it.
   */
  #watch(move: Move, before: number): void {
    const viewport = this.#viewport()!;
    const writes = move.writes;
    const start = performance.now();
    let still = 0;
    const check = () => {
      if (
        !this.#live(move) ||
        move.userInput ||
        move.writes !== writes ||
        Math.abs(logicalOffset(viewport) - before) > 1
      ) {
        if (move.sampling === writes) {
          move.sampling = null;
        }

        return;
      }

      still += 1;

      if (still < 6 || performance.now() - start < 100) {
        this.#frame(check);

        return;
      }

      move.sampling = null;

      if (move.resent) {
        this.#finish(move);
      } else {
        this.#resend(move);
      }
    };

    move.sampling = writes;
    move.sampledFrom = before;
    this.#frame(check);
  }

  /**
   * A stale end of a scrolling move: wait while motion runs, re-send the recomputed target once,
   * then finish on the next stale end or when the re-send is refused.
   */
  #stale(move: Move): void {
    const viewport = this.#viewport()!;
    const before = logicalOffset(viewport);
    const writes = move.writes;

    this.#frame(() => {
      if (
        !this.#live(move) ||
        move.userInput ||
        move.writes !== writes ||
        Math.abs(logicalOffset(viewport) - before) > 1
      ) {
        return;
      }

      if (move.resent) {
        this.#finish(move);

        return;
      }

      this.#resend(move);
    });
  }

  #resend(move: Move): void {
    const viewport = this.#viewport()!;

    if (onSnap(viewport, move.target.element)) {
      this.#complete(move.target, move);

      return;
    }

    move.resent = true;
    move.writes += 1;

    const before = logicalOffset(viewport);

    scrollToOffset(viewport, snapOffset(viewport, move.target.element), false);
    this.#watch(move, before);
  }

  /**
   * The one terminal path for a move that can't wait for a matching end: no width completes
   * logically, an aligned target completes, otherwise the nearest slide settles with the model
   * untouched (the browser refused the target, as with an unsupported layout). An instant write
   * to the current offset first ends any motion still pending from the move's writes, whose end
   * would otherwise read as a user settle.
   */
  #finish(move: Move): void {
    const viewport = this.#viewport()!;

    if (viewport.clientWidth > 0) {
      scrollToOffset(viewport, logicalOffset(viewport), true);
    }

    if (viewport.clientWidth === 0 || onSnap(viewport, move.target.element)) {
      this.#complete(move.target, move);

      return;
    }

    const slides = this.slides();
    const nearest =
      slides[
        nearestIndex(
          viewport,
          slides.map((slide) => slide.element),
        )
      ];

    this.#complete(nearest ?? move.target, move);
  }

  /**
   * Ends the live move at `slide`: commits it first (move cleared, target and settled, `inert`
   * off the slide), then publishes it when `publish` is set, then hands focus from the outgoing
   * slide or the parked viewport, and stops if a `valueChange` or focus handler opened a newer
   * move.
   */
  #complete(
    slide: CarouselSlideRecord,
    move: Move | null,
    fromViewport = false,
    publish = false,
  ): void {
    const viewport = this.#viewport();
    const active = this.#document.activeElement;
    const outgoing = this.#settled();
    const rescue =
      outgoing !== null &&
      outgoing !== slide &&
      outgoing.element.isConnected &&
      outgoing.element.contains(active);
    const parked =
      viewport !== null &&
      active === viewport &&
      (fromViewport || (move !== null && this.#parked === move.generation));
    const generation = this.#generation;

    this.#parked = null;
    this.#move.set(null);
    this.#blocked.set(false);
    this.#owned.set(slide);
    this.#settled.set(slide);

    // After the commit, so a handler's newer move outlives this one and its write stays the latest.
    // The slide is interactive first, so a listener can focus inside it; the outgoing slide stays
    // interactive until the handoff below.
    if (publish) {
      slide.element.inert = false;
      this.#publish(slide);

      if (this.#destroyed) {
        return;
      }
    }

    // A listener that moved focus has chosen its destination, unless that is inside a slide about
    // to become inert; a listener's newer move takes the focus over from the viewport, as its own
    // render would.
    const now = this.#document.activeElement;
    const stranded =
      now !== active &&
      now !== null &&
      !slide.element.contains(now) &&
      this.slides().some((other) => other !== slide && other.element.contains(now));

    if (((rescue || parked) && now === active) || stranded) {
      if (generation === this.#generation && slide.element.isConnected) {
        slide.element.inert = false;
        slide.element.focus({ preventScroll: true });
      } else if (viewport !== null && now !== viewport) {
        // A newer move, or a listener that removed the destination: the viewport holds focus for
        // the move's render or the removal's fallback to hand on.
        viewport.focus({ preventScroll: true });
      }
    }

    this.#syncInert();

    if (generation === this.#generation) {
      this.#schedule();
    }
  }

  /** A native scroll's settle, or a takeover's: the nearest slide is committed and published. */
  #userSettle(move: Move | null): void {
    const viewport = this.#viewport()!;
    const slides = this.slides();
    const nearest =
      slides[
        nearestIndex(
          viewport,
          slides.map((slide) => slide.element),
        )
      ];

    if (nearest === undefined) {
      return;
    }

    const previous = this.target();

    // A takeover's end may come while the move's own motion still runs: stop it there too.
    if (move !== null || !onSnap(viewport, nearest.element)) {
      scrollToOffset(viewport, snapOffset(viewport, nearest.element), true);
    }

    // The completion publishes between its commit and its focus handoff.
    this.#complete(nearest, move, false, previous !== nearest);
  }

  /** The viewport's width changed, read a frame after the browser's own re-snap. */
  #resized(): void {
    const viewport = this.#viewport();

    if (this.#destroyed || viewport === null) {
      return;
    }

    const width = viewport.clientWidth;

    if (width === this.#width) {
      return;
    }

    this.#width = width;

    const move = this.#move();
    const target = this.target();

    if (move === null && this.#fallbackGeneration === this.#generation) {
      // The pending fallback aligns at its render with the width read then.
      return;
    }

    if (move !== null) {
      if (move.phase !== "scrolling" || !this.#live(move)) {
        return;
      }

      // No width completes any move logically, a takeover's too; a takeover with width is left
      // to its gesture's own end.
      if (width === 0) {
        this.#finish(move);
      } else if (!move.userInput) {
        // The target's position moved with the width: aim the move there again. This isn't the
        // one re-send, and the move stays live until its motion ends.
        this.#aimWatched(move);
      }

      return;
    }

    if (target !== null && width > 0 && !onSnap(viewport, target.element)) {
      scrollToOffset(viewport, snapOffset(viewport, target.element), true);
      this.#complete(target, null);
    }
  }

  /** Registry and model changes, read after each render in the browser. */
  #reconcile(requested: string | null, slides: readonly CarouselSlideRecord[]): void {
    if (this.#destroyed) {
      return;
    }

    const target = this.#owned();
    const settled = this.#settled();
    const removed =
      target !== null && !slides.includes(target)
        ? target
        : settled !== null && !slides.includes(settled)
          ? settled
          : null;
    const changed = requested !== this.#seen;
    const formerIndex = removed === null ? 0 : Math.max(0, this.#previousSlides.indexOf(removed));
    // Slides inserted or removed before the kept target shift its snap position.
    const shifted =
      target !== null &&
      removed === null &&
      slides !== this.#previousSlides &&
      slides.indexOf(target) !== this.#previousSlides.indexOf(target);

    this.#previousSlides = slides;
    this.#seen = requested;

    if (removed !== null || target === null) {
      this.#fallBack(slides, target === null ? 0 : formerIndex, requested);
    }

    const late =
      this.#unknown !== null && this.slideFor(this.#unknown) !== null && !changed
        ? this.slideFor(this.#unknown)
        : null;

    if (changed) {
      this.#applicationWrite(requested);
    } else if (late !== null && late !== this.#owned()) {
      this.#command(late, "application");
    }

    // After the requests: a move they opened takes precedence (the guards see it).
    if (shifted && target !== null) {
      this.#keepAligned(target);
    }
  }

  /**
   * After a registry change that shifted the kept target's snap position (slides inserted or
   * removed before it) with nothing in flight: an engine may not re-snap to it (Firefox, at
   * times), so an instant scroll aligns it again. A live move re-aims on its own end; a pending
   * fallback aligns at its render. A change after the target leaves the viewport alone, so it
   * doesn't interrupt a native swipe.
   */
  #keepAligned(target: CarouselSlideRecord): void {
    const viewport = this.#viewport();

    if (
      viewport === null ||
      viewport.clientWidth === 0 ||
      this.#move() !== null ||
      this.#owned() !== target ||
      this.#fallbackGeneration === this.#generation ||
      onSnap(viewport, target.element)
    ) {
      return;
    }

    scrollToOffset(viewport, snapOffset(viewport, target.element), true);
  }

  /** The target or the settled slide left: the slide now at its former index takes over. */
  #fallBack(slides: readonly CarouselSlideRecord[], index: number, requested: string | null): void {
    const viewport = this.#viewport();
    const parked = viewport !== null && this.#document.activeElement === viewport;
    const generation = ++this.#generation;
    const requestedSlide =
      this.#owned() === null && requested !== null ? this.slideFor(requested) : null;
    const fallback = requestedSlide ?? slides[Math.min(index, slides.length - 1)] ?? null;

    this.#move.set(null);
    this.#parked = null;
    this.#blocked.set(false);
    this.#owned.set(fallback);
    this.#fallbackGeneration = fallback === null ? null : generation;

    // The removal is consumed here: a reconciliation that runs again before the fallback lands (a
    // command's render callback and the effect, or another registry change) doesn't see it twice.
    const settled = this.#settled();

    if (settled !== null && !slides.includes(settled)) {
      this.#settled.set(null);
    }

    if (fallback === null) {
      this.#settled.set(null);
      this.#syncInert();

      return;
    }

    afterNextRender(
      {
        mixedReadWrite: () => {
          if (
            this.#destroyed ||
            generation !== this.#generation ||
            viewport?.isConnected !== true
          ) {
            return;
          }

          this.#fallbackGeneration = null;

          // Always instant: it also cancels the ended move's motion, whose end would otherwise
          // read as a user settle somewhere else.
          if (viewport.clientWidth > 0) {
            scrollToOffset(viewport, snapOffset(viewport, fallback.element), true);
          }

          this.#complete(fallback, null, parked);
        },
      },
      { injector: this.#injector },
    );
  }

  /** A model value the carousel didn't write: a silent move, or remembered until it registers. */
  #applicationWrite(requested: string | null): void {
    const slides = this.slides();
    const slide = requested === null ? (slides[0] ?? null) : this.slideFor(requested);

    if (slide === null) {
      this.#unknown = requested;

      return;
    }

    this.#unknown = null;

    if (slide !== this.#owned()) {
      this.#command(slide, "application");
    }
  }

  #reconcileRotation(rotating: boolean, delay: number | null): void {
    if (delay !== this.#delay) {
      this.#delay = delay;
      this.#clearTimer();
    }

    if (!rotating) {
      this.#clearTimer();
    }

    this.#schedule();
  }

  #stopRotation(): void {
    this.#intent.set(false);
    this.#clearTimer();
  }

  #clearTimer(): void {
    this.#timerGeneration++;

    if (this.#timer !== undefined) {
      clearTimeout(this.#timer);
      this.#timer = undefined;
    }
  }

  /** Starts a full interval once rotating, unpaused and with no live move. */
  #schedule(): void {
    if (
      !this.#attached() ||
      this.#destroyed ||
      this.#timer !== undefined ||
      !this.rotating() ||
      this.#move() !== null ||
      this.#document.hidden ||
      (this.#hovered && !this.#ignoreHover)
    ) {
      return;
    }

    const delay = rotationDelay(this.#options().rotationInterval());

    if (delay === null) {
      return;
    }

    const generation = ++this.#timerGeneration;

    this.#timer = setTimeout(() => {
      this.#timer = undefined;

      if (generation === this.#timerGeneration && !this.#destroyed) {
        this.#tick();
      }
    }, delay);
  }

  #tick(): void {
    if (
      !this.rotating() ||
      this.#move() !== null ||
      this.#document.hidden ||
      (this.#hovered && !this.#ignoreHover)
    ) {
      return;
    }

    const next = this.#step(1, true);

    if (next !== null) {
      this.#command(next, "rotation");
    }
  }

  /** Mirrors `inert` to the DOM at once, where focus order depends on it; host bindings agree. */
  #syncInert(): void {
    for (const slide of this.slides()) {
      slide.element.inert = !this.interactive(slide);
    }
  }

  #frame(callback: () => void): void {
    const frame = requestAnimationFrame(() => {
      this.#frames.delete(frame);

      if (!this.#destroyed) {
        callback();
      }
    });

    this.#frames.add(frame);
  }
}

/** A hook earlier in the part's view can destroy that view before the part's `ngOnInit` runs. */
function register<T>(slot: WritableSignal<readonly T[]>, part: T, destroyRef: DestroyRef): void {
  if (destroyRef.destroyed) {
    return;
  }

  slot.update((parts) => [...parts, part]);
  destroyRef.onDestroy(() => slot.update((parts) => parts.filter((mounted) => mounted !== part)));
}
