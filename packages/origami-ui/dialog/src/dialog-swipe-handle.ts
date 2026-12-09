import {
  DestroyRef,
  Directive,
  ElementRef,
  afterNextRender,
  forwardRef,
  inject,
  input,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { DialogSession } from "./dialog-session";
import type { SwipeBinding } from "./dialog-session";

/**
 * Which way a swipe dismisses: toward a physical edge, or toward the inline start or end edge of
 * Content's computed `direction`, so an `inline-end` sheet swipes left in a right-to-left page.
 */
export type OrigamiDialogSwipeDirection =
  | "up"
  | "down"
  | "left"
  | "right"
  | "inline-start"
  | "inline-end";

/** Whole, substitutable Swipe handle configuration, resolved after construction. */
export abstract class OrigamiDialogSwipeHandleOptions {
  /** Which way a swipe dismisses; a logical value is read against Content's `direction` at each press. */
  abstract readonly direction: Signal<OrigamiDialogSwipeDirection>;

  /**
   * Replaces every Swipe handle Option with an existing compatible provider.
   * @param type - Supplier of a compatible concrete or abstract provider class; forward references
   *   are supported.
   * @returns A local provider.
   */
  static provideExisting(
    type: () =>
      | Type<OrigamiDialogSwipeHandleOptions>
      | AbstractType<OrigamiDialogSwipeHandleOptions>,
  ): Provider {
    return { provide: OrigamiDialogSwipeHandleOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces every Swipe handle Option, without merging unused directive defaults.
   * @param factory - Runs in injection context; supply a `direction` signal.
   * @returns A local provider.
   */
  static provideFactory(factory: () => OrigamiDialogSwipeHandleOptions): Provider {
    return { provide: OrigamiDialogSwipeHandleOptions, useFactory: factory };
  }
}

/** Past this many px a press becomes a swipe, or gives up. */
const SLOP = 4;
/** The release velocity is measured over this many ms before the up. */
const VELOCITY_WINDOW = 100;
/** px/ms toward the edge that dismisses below half the size. */
const DISMISS_VELOCITY = 0.5;

type Sample = { readonly at: number; readonly offset: number };

/** A mouse or pen, whose buttons chord: a pen's tip is its primary button, its barrel another. */
function chords(event: PointerEvent): boolean {
  return event.pointerType === "mouse" || event.pointerType === "pen";
}

/** One press, from `pointerdown` until its release, cancel or give-up. */
type Gesture = {
  readonly pointerId: number;
  readonly x: number;
  readonly y: number;
  readonly horizontal: boolean;
  /** -1 toward the left or top edge, 1 toward the right or bottom. */
  readonly sign: number;
  readonly binding: SwipeBinding;
  readonly tracking: AbortController;
  acquired: boolean;
  offset: number;
  samples: Sample[];
};

/**
 * A region of a modal Dialog presented as a sheet, such as its header or a grab bar, that
 * dismisses it when dragged toward `direction`'s edge. The whole Content follows the drag: Content
 * gets `--og-dialog-swipe-x` and `--og-dialog-swipe-y` in px, which the consumer's CSS reads
 * (`translate: var(--og-dialog-swipe-x, 0px) var(--og-dialog-swipe-y, 0px)`), and `data-swiping`
 * while dragging, to turn its transition off. Requires a nearest Dialog Content; it may sit on
 * Content's own element only for a sheet without a scrolling body, as the whole box becomes the
 * surface. Any number may be mounted, one gesture at a time.
 *
 * - **Press.** A primary `pointerdown` (mouse, touch or pen; button 0) inside the handle's
 *   border box, not prevented by a descendant, while the Dialog is open and topmost. The handle
 *   doesn't capture the pointer yet, so a tap on a control inside it stays a click.
 * - **Drag.** Once the pointer moves more than 4 px toward the edge, and more than across, the
 *   handle captures it and the offset follows, clamped at rest. Moving away from the edge or
 *   across first gives up for that press.
 * - **Release.** Past half of Content's size on that axis, or at 0.5 px/ms toward the edge over
 *   the last 100 ms, the swipe dismisses as Escape does: the topmost layer closes, so a Popover or
 *   Tooltip open inside closes first and the dialog springs back, and Escape's vetoes apply. When
 *   the dialog itself closes, the offset is kept through its exit, so the exit starts where the
 *   pointer let go. Anything else springs back. The `pointerup` ending a drag is prevented, so it
 *   isn't an outside press for a Popover or Tooltip open inside; a tap without a drag still is.
 * - **Interruptions.** A cancel, a lost capture, or an application close or reopen between pointer
 *   events springs back without dismissing. A newer modal doesn't stop a drag, but a release while
 *   it is open springs back.
 *
 * Set `touch-action: none` on the handle, or touch scrolls instead, and `user-select: none`
 * against mouse text selection. A click after an uninterrupted drag, if the browser sends one,
 * lands on the handle itself, not on a control inside it. Keep controls with their own drag,
 * such as a range input, outside the handle. Vertical writing modes aren't supported. Listeners
 * attach after hydration; a press before it does nothing.
 *
 * Reentrancy: a listener that destroys it, replaces its Options or parts, writes its state or moves
 * focus while it's still opening, closing, activating or dragging isn't supported (repository
 * rule).
 *
 * @example
 * ```html
 * <dialog ogDialogContent class="sheet">
 *   <header ogDialogSwipeHandle direction="inline-end" class="sheet-header">
 *     <h2 ogDialogTitle>Filters</h2>
 *     <button ogDialogClose>Close</button>
 *   </header>
 * </dialog>
 * ```
 */
@Directive({
  selector: "[ogDialogSwipeHandle]",
  exportAs: "ogDialogSwipeHandle",
  providers: [OrigamiDialogSwipeHandleOptions.provideExisting(() => OrigamiDialogSwipeHandle)],
})
export class OrigamiDialogSwipeHandle implements OrigamiDialogSwipeHandleOptions {
  /** Which way a swipe dismisses; replaced Options supply the effective one instead. */
  readonly direction = input.required<OrigamiDialogSwipeDirection>();

  readonly #options = injectDeferred(OrigamiDialogSwipeHandleOptions);
  readonly #handle = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #session = inject(DialogSession);
  #gesture: Gesture | null = null;

  constructor() {
    const listening = new AbortController();

    // Native listeners after hydration: Angular's would replay a press made before it.
    // While the handle holds the capture, the pointer's events target it and are handled there,
    // after a consumer's own listeners on it, which may still veto or reopen.
    afterNextRender(() => {
      const options = { signal: listening.signal };

      this.#handle.addEventListener("pointerdown", this.#press, options);
      this.#handle.addEventListener("pointermove", this.#capturedMove, options);
      this.#handle.addEventListener("pointerup", this.#capturedRelease, options);
      this.#handle.addEventListener("lostpointercapture", this.#lostCapture, options);
    });

    inject(DestroyRef).onDestroy(() => {
      listening.abort();

      const gesture = this.#gesture;

      if (gesture !== null) {
        this.#retire(gesture);
        this.#session.endSwipe(gesture.binding, false);
      }
    });
  }

  readonly #press = (event: PointerEvent): void => {
    const isPrimaryPress = event.isPrimary && event.button === 0;

    if (!isPrimaryPress || event.defaultPrevented || this.#gesture !== null) {
      return;
    }

    // A handle on Content also receives backdrop presses, which land outside its box.
    const box = this.#handle.getBoundingClientRect();
    const inside =
      event.clientX >= box.left &&
      event.clientX <= box.right &&
      event.clientY >= box.top &&
      event.clientY <= box.bottom;

    if (!inside) {
      return;
    }

    // Before the claim, so a throwing Options read leaves no slot held.
    const edge = this.#edge();
    const horizontal = edge === "left" || edge === "right";
    let sign = 1;

    if (edge === "left" || edge === "up") {
      sign = -1;
    }

    // The session ends the gesture when the dialog closes or its session ends mid-press.
    const binding = this.#session.claimSwipe(() => {
      if (this.#gesture !== null) {
        this.#retire(this.#gesture);
      }
    });

    if (binding === null) {
      return;
    }

    const tracking = new AbortController();

    this.#gesture = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      horizontal,
      sign,
      binding,
      tracking,
      acquired: false,
      offset: 0,
      samples: [{ at: event.timeStamp, offset: 0 }],
    };

    // On the document for the whole press, in the capture phase, so a descendant can't stop it:
    // until acquired it handles the pointer, so a fast first move off a thin handle still counts;
    // then it only ends the drag when the handle no longer holds the capture.
    const document = this.#handle.ownerDocument;
    const options = { capture: true, signal: tracking.signal };

    document.addEventListener("pointermove", this.#trackedMove, options);
    document.addEventListener("pointerup", this.#trackedRelease, options);
    document.addEventListener("pointercancel", this.#cancel, options);
  };

  /** The physical edge a swipe dismisses toward, resolved once per press. */
  #edge(): "up" | "down" | "left" | "right" {
    const direction = this.#options().direction();

    if (direction !== "inline-start" && direction !== "inline-end") {
      return direction;
    }

    const rtl = getComputedStyle(this.#session.element).direction === "rtl";
    const towardEnd = direction === "inline-end";

    if (towardEnd === rtl) {
      return "left";
    }

    return "right";
  }

  // The document's listeners ran first and ended the drag if the capture is gone. The acquiring
  // move also reaches here when it targets the handle; sampling it twice changes nothing.
  readonly #capturedMove = (event: PointerEvent): void => {
    if (this.#gesture?.acquired) {
      this.#move(event);
    }
  };

  readonly #capturedRelease = (event: PointerEvent): void => {
    if (this.#gesture?.acquired) {
      this.#release(event);
    }
  };

  readonly #trackedMove = (event: PointerEvent): void => {
    if (this.#tracks(event)) {
      this.#move(event);
    }
  };

  readonly #trackedRelease = (event: PointerEvent): void => {
    if (this.#tracks(event)) {
      this.#release(event);
    }
  };

  /**
   * Whether the document handles the event: until acquisition it does. After it, the handle's
   * own listener does while the handle holds the capture, whether requested at acquisition or
   * already held implicitly by a touch pressed on it. A capture withdrawn without a
   * `lostpointercapture`, such as by a consumer's `releasePointerCapture` in the dispatch that
   * requested it or in `gotpointercapture`, is found missing at the pointer's next event, and the
   * drag ends as on a lost capture.
   */
  #tracks(event: PointerEvent): boolean {
    const gesture = this.#gesture;

    if (gesture === null || event.pointerId !== gesture.pointerId) {
      return false;
    }

    if (!gesture.acquired) {
      return true;
    }

    if (!this.#handle.hasPointerCapture(gesture.pointerId)) {
      this.#cancel(event);
    }

    return false;
  }

  readonly #move = (event: PointerEvent): void => {
    const gesture = this.#gesture;

    if (gesture === null || event.pointerId !== gesture.pointerId) {
      return;
    }

    // The primary button (a pen's tip) is up while another stays down, which sends no
    // `pointerup`, or a mouse was released where no `pointerup` reached the document, such as
    // outside the window.
    const primaryReleased = chords(event) && (event.buttons & 1) === 0;

    if (primaryReleased) {
      this.#finish(gesture, event, true);

      return;
    }

    const along = this.#along(gesture, event);
    const across = Math.abs(this.#across(gesture, event));

    if (!gesture.acquired) {
      const acquires = along > SLOP && along > across;

      if (!acquires) {
        const givesUp = across > SLOP || along < -SLOP;

        if (givesUp) {
          this.#retire(gesture);
          this.#session.endSwipe(gesture.binding, false);
        }

        return;
      }

      if (!this.#session.swipeValid(gesture.binding)) {
        this.#retire(gesture);
        this.#session.endSwipe(gesture.binding, false);

        return;
      }

      gesture.acquired = true;

      try {
        this.#handle.setPointerCapture(event.pointerId);
      } catch (error) {
        this.#retire(gesture);
        this.#session.endSwipe(gesture.binding, false);

        throw error;
      }
    }

    this.#sample(gesture, event.timeStamp, along);
  };

  readonly #release = (event: PointerEvent): void => {
    const gesture = this.#gesture;

    if (gesture === null || event.pointerId !== gesture.pointerId) {
      return;
    }

    // Another button of a chord came up while the primary one still drags.
    const primaryHeld = chords(event) && (event.buttons & 1) !== 0;

    if (primaryHeld) {
      return;
    }

    // The browser releases the capture after the up, so the click lands on the handle rather
    // than on a control inside it that the drag started from.
    this.#finish(gesture, event, false);
  };

  readonly #cancel = (event: PointerEvent): void => {
    const gesture = this.#gesture;

    if (gesture !== null && event.pointerId === gesture.pointerId) {
      this.#retire(gesture);
      this.#session.endSwipe(gesture.binding, false);
    }
  };

  /**
   * Only the handle's own capture, once acquired, counts: a touch's implicit capture by the
   * pressed control moving to the handle isn't a loss.
   */
  readonly #lostCapture = (event: PointerEvent): void => {
    const gesture = this.#gesture;

    if (gesture !== null && gesture.acquired && event.target === this.#handle) {
      this.#cancel(event);
    }
  };

  /**
   * The `pointerup` releasing an acquired drag is prevented, so section 10 doesn't take the press
   * as an outside one: layers inside close only by the Escape rule, a sprung-back drag closes none.
   */
  #consumeRelease(gesture: Gesture, event: PointerEvent): void {
    if (gesture.acquired && event.type === "pointerup") {
      event.preventDefault();
    }
  }

  #finish(gesture: Gesture, event: PointerEvent, releaseCapture: boolean): void {
    this.#retire(gesture, releaseCapture);
    this.#consumeRelease(gesture, event);

    if (!gesture.acquired) {
      this.#session.endSwipe(gesture.binding, false);

      return;
    }

    // The release position counts, written while `data-swiping` still holds transitions off.
    this.#sample(gesture, event.timeStamp, this.#along(gesture, event));

    const box = this.#session.element.getBoundingClientRect();
    let size = box.height;

    if (gesture.horizontal) {
      size = box.width;
    }

    const isPastHalf = gesture.offset >= size / 2;
    const isFlick = gesture.offset > 0 && this.#velocity(gesture) >= DISMISS_VELOCITY;

    this.#session.endSwipe(gesture.binding, isPastHalf || isFlick);
  }

  /** Toward the edge, over the samples within the window; fewer than two measure 0. */
  #velocity(gesture: Gesture): number {
    const samples = gesture.samples;
    const last = samples[samples.length - 1]!;
    const first = samples[0]!;
    const elapsed = last.at - first.at;

    if (elapsed <= 0) {
      return 0;
    }

    return (last.offset - first.offset) / elapsed;
  }

  #sample(gesture: Gesture, at: number, along: number): void {
    gesture.offset = Math.max(0, along);
    gesture.samples.push({ at, offset: gesture.offset });

    while (gesture.samples.length > 1 && gesture.samples[0]!.at < at - VELOCITY_WINDOW) {
      gesture.samples.shift();
    }

    const offset = gesture.sign * gesture.offset;

    if (gesture.horizontal) {
      this.#session.moveSwipe(gesture.binding, offset, 0);
    } else {
      this.#session.moveSwipe(gesture.binding, 0, offset);
    }
  }

  /** Signed displacement toward the edge. */
  #along(gesture: Gesture, event: PointerEvent): number {
    if (gesture.horizontal) {
      return gesture.sign * (event.clientX - gesture.x);
    }

    return gesture.sign * (event.clientY - gesture.y);
  }

  #across(gesture: Gesture, event: PointerEvent): number {
    if (gesture.horizontal) {
      return event.clientY - gesture.y;
    }

    return event.clientX - gesture.x;
  }

  /** Forgets the press and its listeners; the session's slot is the caller's to end. */
  #retire(gesture: Gesture, releaseCapture = true): void {
    this.#gesture = null;
    gesture.tracking.abort();

    if (releaseCapture && gesture.acquired && this.#handle.hasPointerCapture(gesture.pointerId)) {
      this.#handle.releasePointerCapture(gesture.pointerId);
    }
  }
}
