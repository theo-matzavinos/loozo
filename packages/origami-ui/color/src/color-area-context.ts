import {
  DestroyRef,
  ElementRef,
  LOCALE_ID,
  Service,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from "@angular/core";
import { EventPhase } from "@angular/core/primitives/event-dispatch";
import { FORM_FIELD } from "@angular/forms/signals";
import { ɵOrigamiFieldMembership } from "@loozo/origami-ui/field";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { Subject } from "rxjs";
import type { Observable } from "rxjs";
import type { OrigamiColor, OrigamiColorChannel } from "./color";
import { ColorOwner, NULL_BASE } from "./color-owner";
import { OrigamiColorAreaOptions } from "./color-area-options";
import { ColorPickerContext } from "./color-picker-context";
import { channelOnGrid, channelValueText } from "./color-slider-channel";

/** An area axis: x edits saturation, y brightness or lightness. */
export type ColorAreaAxis = "x" | "y";

/** A position on the plane, each coordinate 0–100. */
interface ColorAreaPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * A live pointer drag: its pointer, its grab offset from the colour's position, in pixels, and the
 * native move and end listeners it adds for its lifetime.
 */
interface ColorAreaGesture {
  readonly pointerId: number;
  readonly offset: ColorAreaPoint;
  readonly listeners: AbortController;
}

/** Page keys move a tenth of the 0–100 range. */
const PAGE = 10;

/**
 * Whether Angular replays the event from before hydration: from the early event contract
 * (`EventPhase.REPLAY`) or from a deferred block's queue (`Event.NONE`).
 */
function replayed(event: Event): boolean {
  return event.eventPhase === EventPhase.REPLAY || event.eventPhase === Event.NONE;
}

/** How near a whole value a coordinate counts as on it, as the axis values' snapping reads it. */
const GRID_TOLERANCE = 1e-9;

function clamp(value: number): number {
  return Math.min(100, Math.max(0, value));
}

/**
 * The coordinate a key writes from the rendered one, or null for a key the area doesn't handle:
 * ArrowRight and ArrowUp the next whole value above, ArrowLeft and ArrowDown the next below, so
 * an off-grid value lands on the grid; PageUp and PageDown a tenth of the range, then to the
 * grid; Home 0 and End 100. A value within 1e-9 of a whole one, as a conversion from another
 * space leaves it, steps from that whole value, so no key spends itself on the residue. The axes
 * are physical, so no key reads the direction.
 */
function keyCoordinate(key: string, rendered: number): number | null {
  const whole = Math.round(rendered);
  const value = Math.abs(rendered - whole) <= GRID_TOLERANCE ? whole : rendered;

  switch (key) {
    case "ArrowRight":
    case "ArrowUp":
      return clamp(Math.floor(value) + 1);
    case "ArrowLeft":
    case "ArrowDown":
      return clamp(Math.ceil(value) - 1);
    case "PageUp":
      return clamp(Math.round(value + PAGE));
    case "PageDown":
      return clamp(Math.round(value - PAGE));
    case "Home":
      return 0;
    case "End":
      return 100;
    default:
      return null;
  }
}

/**
 * @internal The nearest Color area's private owner: the colour it edits (the nearest picker's,
 * or its own), its projection onto the plane, its registrations, its pointer gesture and its
 * commits. Not an application authoring API.
 */
@Service({ autoProvided: false })
export class ColorAreaContext {
  readonly #options = injectDeferred(OrigamiColorAreaOptions);
  readonly #binding = inject(FORM_FIELD, { self: true, optional: true });
  readonly #locale = inject(LOCALE_ID);
  readonly #destroyRef = inject(DestroyRef);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #membership = new ɵOrigamiFieldMembership(() => this.#element.id, {
    labelable: false,
  });
  readonly #thumb = signal<HTMLElement | null>(null);
  readonly #axes = {
    x: signal<HTMLElement | null>(null),
    y: signal<HTMLElement | null>(null),
  };
  readonly #gesture = signal<ColorAreaGesture | null>(null);
  readonly #touches = new Subject<void>();
  /** Counts started gestures, so a press can tell whether a focus listener started another. */
  #gestureCount = 0;
  /** Whether the live gesture had a write admitted, set before that write's handlers run. */
  #gestureWrote = false;
  /** How many writes are running, so a gesture ended inside one commits after it returns. */
  #writeDepth = 0;
  #endedInWrite = false;

  /** The nearest picker, which owns the colour, or null for a standalone area. */
  readonly picker = inject(ColorPickerContext, { optional: true });
  /** The picker's guard and commit route, or the area's own. */
  readonly owner: ColorOwner =
    this.picker?.owner ??
    new ColorOwner({
      value: () => this.#options().value,
      disabled: () => this.#options().disabled(),
      readonly: () => this.#binding?.state().readonly() ?? false,
      destroyRef: this.#destroyRef,
    });
  /** The area's space; throws for anything other than `hsb` or `hsl`. */
  readonly space = computed(() => {
    const space = this.#options().space();
    const isPlane = space === "hsb" || space === "hsl";

    if (!isPlane) {
      throw new RangeError(`ogColorArea: space "${String(space)}" is not "hsb" or "hsl"`);
    }

    return space;
  });
  /** The channel on y: brightness in HSB, lightness in HSL. Saturation is always on x. */
  readonly yChannel = computed<OrigamiColorChannel>(() => {
    if (this.space() === "hsl") {
      return "lightness";
    }

    return "brightness";
  });
  /** The picker's disabled or the area's own. */
  readonly disabled = computed(() => this.owner.disabled() || this.#options().disabled());
  readonly #writable = computed(() => !this.disabled() && !this.owner.readonly());
  /** The colour, or the null base. */
  readonly #source = computed(() => this.owner.color() ?? NULL_BASE);
  /** The colour, or the null base, in the area's space: the one conversion point. */
  readonly edited = computed(() => this.#source().to(this.space()));
  /**
   * The colour's position, each coordinate 0–100. A coordinate converted from another space is on
   * its nearest whole value when within floating error of it; one read in the area's own space is
   * exact.
   */
  readonly #point = computed<ColorAreaPoint>(() => {
    const edited = this.edited();
    const yChannel = this.yChannel();
    const x = edited.get("saturation");
    const y = edited.get(yChannel);
    const isConverted = this.#source().space !== edited.space;

    if (isConverted) {
      return { x: channelOnGrid(x, "saturation"), y: channelOnGrid(y, yChannel) };
    }

    return { x, y };
  });
  readonly x = computed(() => this.#point().x);
  readonly y = computed(() => this.#point().y);
  /** The colour, or the null base, at full opacity, as `rgb()` text. */
  readonly colorText = computed(() => this.#source().with("alpha", 1).toString("rgb"));
  /** The plane at the colour's hue, as two sRGB gradient layers. */
  readonly background = computed(() => {
    const hue = this.edited().get("hue");
    const pure = `hsl(${hue} 100% 50%)`;

    if (this.space() === "hsl") {
      return (
        "linear-gradient(to top in srgb, #000, transparent, #fff), " +
        `linear-gradient(to right in srgb, hsl(0 0% 50%), ${pure})`
      );
    }

    return (
      "linear-gradient(to top in srgb, #000, transparent), " +
      `linear-gradient(to right in srgb, #fff, ${pure})`
    );
  });
  /** Whether a pointer drag is live and user writes apply. */
  readonly dragging = computed(() => this.#gesture() !== null && this.#writable());
  /** The axis slider `focus()` and an unfocused press move to: x, or y while x isn't registered. */
  readonly focusTarget = computed(() => this.#axes.x() ?? this.#axes.y());
  /** The Field's Label IDs while the area is its control; otherwise the static value. */
  readonly labelledBy = this.#membership.labelledBy;
  /** Emits when focus leaves a standalone area; never inside a picker, whose touch emits instead. */
  readonly touches: Observable<void> = this.#touches.asObservable();
  /**
   * The area's own commits, completing when it is destroyed: the standalone owner's, or, inside a
   * picker, which commits instead, a stream that emits nothing.
   */
  readonly commits: Observable<OrigamiColor | null> = this.#ownRoute(this.owner.commits);
  /**
   * An axis slider's `aria-readonly`, managed or null: inside a picker the picker's; standalone,
   * the bound field's while the area has `[formField]`.
   */
  readonly readonly = computed(() => {
    if (this.picker !== null) {
      return this.picker.sliderPart.readonly();
    }

    if (this.#binding === null) {
      return null;
    }

    return this.owner.readonly();
  });
  /**
   * An axis slider's `aria-invalid`, managed or null: inside a picker the picker's; standalone,
   * the Field's shown errors while the area is its control.
   */
  readonly invalid = computed(() => {
    if (this.picker !== null) {
      return this.picker.sliderPart.invalid();
    }

    if (!this.#membership.managed()) {
      return null;
    }

    return this.#membership.invalid() === "true";
  });

  constructor() {
    this.#destroyRef.onDestroy(() => {
      this.#end(false);
      this.#touches.complete();
    });
    // Becoming disabled or readonly ends a drag at the first change detection; moves check the
    // same themselves. A change reverted before either isn't observed.
    effect(() => {
      const isStopped = this.#gesture() !== null && !this.#writable();

      if (isStopped) {
        untracked(() => this.#end(true));
      }
    });
  }

  /**
   * Registers the root from its `ngOnInit`: with the nearest picker for its `focus()`, or, standalone,
   * with the nearest Field as a group control.
   * @param focus - The root's `focus()`.
   */
  register(focus: (options?: FocusOptions) => void): void {
    if (this.picker === null) {
      this.#membership.register(this.#destroyRef);

      return;
    }

    this.picker.register(
      {
        element: this.#element,
        disabled: this.disabled,
        thumb: this.focusTarget,
        focus,
      },
      this.#destroyRef,
    );
  }

  /** Registers the Thumb from its `ngOnInit`, unless its view is already destroyed. */
  registerThumb(element: HTMLElement, destroyRef: DestroyRef): void {
    if (destroyRef.destroyed) {
      return;
    }

    if (this.#thumb() !== null) {
      throw new Error("ogColorArea supports only one mounted thumb.");
    }

    this.#thumb.set(element);
    destroyRef.onDestroy(() => {
      if (this.#thumb() === element) {
        this.#thumb.set(null);
        // A drag never outlives the Thumb it may have grabbed.
        this.#end(false);
      }
    });
  }

  /** Registers an axis slider under its axis from its `ngOnInit`, unless its view is destroyed. */
  registerAxis(axis: ColorAreaAxis, element: HTMLElement, destroyRef: DestroyRef): void {
    if (destroyRef.destroyed) {
      return;
    }

    const registration = this.#axes[axis];

    if (registration() !== null) {
      throw new Error(`ogColorArea supports only one mounted ${axis} slider.`);
    }

    registration.set(element);
    destroyRef.onDestroy(() => {
      if (registration() === element) {
        registration.set(null);
      }
    });
  }

  /** The axis's coordinate, 0–100. */
  coordinate(axis: ColorAreaAxis): number {
    return this.#point()[axis];
  }

  /** The axis slider's `aria-valuetext`: the consumer's function's text, or the channel's default. */
  valueText(axis: ColorAreaAxis): string {
    const channel = this.#channel(axis);
    const custom = this.#options().valueText();

    if (custom !== undefined) {
      return custom(this.edited(), channel);
    }

    return channelValueText(this.coordinate(axis), channel, this.#locale);
  }

  /** Focuses the focus target; does nothing after destruction and while disabled. */
  focus(options?: FocusOptions): void {
    if (this.#destroyRef.destroyed || this.disabled()) {
      return;
    }

    this.focusTarget()?.focus(options);
  }

  /** Focus left a standalone area's element. */
  left(event: FocusEvent): void {
    if (this.picker !== null) {
      return;
    }

    const next = event.relatedTarget;
    const isInside = next instanceof Node && this.#element.contains(next);

    if (!isInside) {
      this.#touches.next();
    }
  }

  /**
   * A key on an axis slider: writes that axis only, from its rendered coordinate. Handled keys
   * prevent their default, also when they write nothing, except a replayed key, whose default
   * already happened. A replayed key is applied once.
   */
  keydown(event: KeyboardEvent, axis: ColorAreaAxis): void {
    const isIgnored =
      this.#destroyRef.destroyed ||
      this.disabled() ||
      event.defaultPrevented ||
      event.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey;

    if (isIgnored) {
      return;
    }

    const point = this.#point();
    const target = keyCoordinate(event.key, point[axis]);

    if (target === null) {
      return;
    }

    if (!replayed(event)) {
      event.preventDefault();
    }

    if (this.#write({ ...point, [axis]: target }, axis, false)) {
      this.#commit();
    }
  }

  /**
   * A press on the surface. A live primary press focuses an axis slider and, while writes apply,
   * captures the pointer for a drag: outside the Thumb it moves the colour to the pointer, on the
   * Thumb it keeps the grab offset. A replayed press is applied once, without a drag.
   */
  press(event: PointerEvent): void {
    const isIgnored =
      this.#destroyRef.destroyed || this.disabled() || event.button !== 0 || !event.isPrimary;

    if (isIgnored) {
      return;
    }

    const live = !replayed(event);
    const current = this.#gesture();
    const count = this.#gestureCount;

    if (live && current !== null) {
      const isHeld =
        current.pointerId !== event.pointerId && this.#element.hasPointerCapture(current.pointerId);

      if (isHeld) {
        return;
      }

      // The drag's pointer lost its capture without its `lostpointercapture` yet, as Firefox may
      // deliver it only before that pointer's next event, or pressed again without its end being
      // seen: the drag ends first, removing its listeners. Its commit listeners run synchronously
      // and may destroy or disable the area or start another press, which this press yields to.
      this.#end(true);

      const isOverridden =
        this.#destroyRef.destroyed || this.disabled() || this.#gestureCount !== count;

      if (isOverridden) {
        return;
      }
    }

    if (live) {
      event.preventDefault();
    }

    const thumb = this.#thumb();
    const isOnThumb =
      thumb !== null && event.target instanceof Node && thumb.contains(event.target);
    const active = this.#element.ownerDocument.activeElement;
    const isOnAxis = active !== null && (active === this.#axes.x() || active === this.#axes.y());

    if (!isOnAxis) {
      this.focusTarget()?.focus({ preventScroll: true });
    }

    // Focus listeners run synchronously: Options signals and form state they write are read here,
    // while bindings and views they change apply only at the next change detection. One that
    // detaches the area's view leaves it disconnected, where capture would throw.
    const isStale =
      this.#destroyRef.destroyed ||
      !this.#element.isConnected ||
      !this.#writable() ||
      this.#gestureCount !== count ||
      (isOnThumb && this.#thumb() !== thumb);

    if (isStale) {
      return;
    }

    const rect = this.#element.getBoundingClientRect();
    let offset: ColorAreaPoint = { x: 0, y: 0 };

    if (isOnThumb) {
      offset = {
        x: event.clientX - (rect.left + (rect.width * this.x()) / 100),
        y: event.clientY - (rect.bottom - (rect.height * this.y()) / 100),
      };
    }

    if (!live) {
      // The replayed press is the whole gesture: its write is a finished edit.
      if (!isOnThumb && this.#sample(event, rect, offset, false)) {
        this.#commit();
      }

      return;
    }

    // Move and end listeners exist only while a drag is live, so a pointer crossing a dormant area
    // binds nothing that would request its hydration.
    const listeners = new AbortController();
    const options = { signal: listeners.signal };

    this.#element.setPointerCapture(event.pointerId);
    this.#gestureWrote = false;
    this.#gestureCount += 1;
    this.#gesture.set({ pointerId: event.pointerId, offset, listeners });
    this.#element.addEventListener("pointermove", this.#moved, options);
    this.#element.addEventListener("pointerup", this.#released, options);
    this.#element.addEventListener("pointercancel", this.#released, options);
    this.#element.addEventListener("lostpointercapture", this.#released, options);

    if (!isOnThumb) {
      this.#sample(event, rect, offset, true);
    }
  }

  /** A move of the drag's pointer: writes the position under it, minus the grab offset. */
  readonly #moved = (event: PointerEvent): void => {
    const gesture = this.#gesture();
    const isOwn = gesture !== null && gesture.pointerId === event.pointerId;

    if (!isOwn) {
      return;
    }

    // Releasing the primary button while another is held sends no `pointerup`, only this move
    // without the primary bit: it ends the drag as a release does.
    if ((event.buttons & 1) === 0) {
      this.#end(true);

      return;
    }

    if (!this.#writable()) {
      this.#end(true);

      return;
    }

    this.#sample(event, this.#element.getBoundingClientRect(), gesture.offset, true);
  };

  /** `pointerup`, `pointercancel` or `lostpointercapture` of the drag's pointer ends it. */
  readonly #released = (event: PointerEvent): void => {
    const gesture = this.#gesture();

    if (gesture !== null && gesture.pointerId === event.pointerId) {
      this.#end(true);
    }
  };

  #channel(axis: ColorAreaAxis): OrigamiColorChannel {
    if (axis === "x") {
      return "saturation";
    }

    return this.yChannel();
  }

  /**
   * Writes the position under the pointer, over the root's border box, clamped to the plane and
   * rounded to whole values; a zero-size plane writes nothing.
   * @returns Whether a write was admitted.
   */
  #sample(event: PointerEvent, rect: DOMRect, offset: ColorAreaPoint, pointer: boolean): boolean {
    const isEmpty = rect.width === 0 || rect.height === 0;

    if (isEmpty) {
      return false;
    }

    const x = Math.round(clamp((100 * (event.clientX - offset.x - rect.left)) / rect.width));
    const y = Math.round(clamp((100 * (rect.bottom - event.clientY + offset.y)) / rect.height));

    return this.#write({ x, y }, null, pointer);
  }

  /**
   * A user write of a position: nothing when it is the rendered position, so null stays null and a
   * colour keeps its space at rest; otherwise one owner write of the colour with the area's
   * channels set (only the key's axis for a key). A pointer write marks the gesture as written
   * before the write's `valueChange` handlers run, so a gesture they end still commits, once they
   * return; a write whose handlers throw drops that deferred commit.
   * @returns Whether it was admitted.
   */
  #write(point: ColorAreaPoint, keyAxis: ColorAreaAxis | null, pointer: boolean): boolean {
    const isStill = point.x === this.x() && point.y === this.y();

    if (this.#destroyRef.destroyed || isStill) {
      return false;
    }

    let next = this.edited();

    if (keyAxis !== "y") {
      next = next.with("saturation", point.x);
    }

    if (keyAxis !== "x") {
      next = next.with(this.yChannel(), point.y);
    }

    let returned = false;

    this.#writeDepth += 1;

    try {
      const admitted = this.owner.write(next, () => {
        if (pointer) {
          this.#gestureWrote = true;
        }
      });

      returned = true;

      return admitted;
    } finally {
      this.#writeDepth -= 1;

      const isOutermost = this.#writeDepth === 0;

      if (isOutermost && this.#endedInWrite) {
        this.#endedInWrite = false;

        if (returned) {
          this.#commit();
        }
      }
    }
  }

  /**
   * Ends the live drag and releases its capture; with `commit`, a drag that wrote commits, after
   * the handlers of a write in progress if it ends inside them. Destruction ends it without one.
   */
  #end(commit: boolean): void {
    const gesture = this.#gesture();

    if (gesture === null) {
      return;
    }

    const wrote = this.#gestureWrote;

    this.#gestureWrote = false;
    this.#gesture.set(null);
    gesture.listeners.abort();

    if (this.#element.hasPointerCapture(gesture.pointerId)) {
      this.#element.releasePointerCapture(gesture.pointerId);
    }

    if (!commit || !wrote) {
      return;
    }

    if (this.#writeDepth > 0) {
      this.#endedInWrite = true;
    } else {
      this.#commit();
    }
  }

  /** Commits the owner once, unless this area is destroyed, also when the picker survives it. */
  #commit(): void {
    if (!this.#destroyRef.destroyed) {
      this.owner.commit();
    }
  }

  /** A standalone area's own stream; inside a picker, a silent one that completes with it. */
  #ownRoute<T>(stream: Observable<T>): Observable<T> {
    if (this.picker === null) {
      return stream;
    }

    const silent = new Subject<T>();

    this.#destroyRef.onDestroy(() => {
      silent.complete();
    });

    return silent.asObservable();
  }
}
