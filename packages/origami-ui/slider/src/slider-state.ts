import { Service, computed, inject } from "@angular/core";
import type { Signal } from "@angular/core";
import type { Observable } from "rxjs";
import { SliderContext } from "./slider-context";
import type { OrigamiSliderOrientation } from "./slider-options";
import { SliderValueModel } from "./slider-value-model";

/** Locally provided readonly facade for the nearest Slider root; nested roots have independent owners. */
@Service({ autoProvided: false })
export class OrigamiSliderState {
  readonly #context = inject(SliderContext);
  readonly #model = inject(SliderValueModel);

  /**
   * Effective value, as it is: an off-grid, out-of-range or non-finite value is never normalized.
   * No writable alias is exposed.
   */
  readonly value: Signal<number> = this.#model.value;
  /**
   * The value's position in the range, 0 to 100: the value clamped to `[min, max]`, a non-finite
   * one at `min`, and 0 under an invalid configuration. The root also binds it as the
   * `--og-slider-percent` custom property; it needs no layout, so server HTML carries it.
   */
  readonly percent: Signal<number> = computed(() => this.#context.percent(0));
  /** Effective disabled policy. External Options/model writes remain authoritative while disabled. */
  readonly disabled: Signal<boolean> = this.#context.disabled;
  /** Effective orientation: `vertical` only for `vertical`, `horizontal` for any other value. */
  readonly orientation: Signal<OrigamiSliderOrientation> = this.#context.orientation;
  /**
   * Whether a pointer drag is live: from a primary press on the Track until its pointer is
   * released, canceled or loses capture, or a part is destroyed, and false while the slider is
   * disabled or readonly; the drag itself ends at the next event of its pointer or change
   * detection after that. Always false on the server and for a press replayed before hydration.
   */
  readonly dragging: Signal<boolean> = this.#context.dragging;
  /**
   * The root's `valueCommit` commits: the effective value once a user edit is finished, after each
   * key or replayed Track press that writes and when a pointer drag that wrote ends other than by
   * destruction; never for external writes. The value is as State `value()` reads it, not
   * clamped. Completes when the root is destroyed. A listener that destroys the root, replaces its
   * Options or parts, writes its state or moves focus while it's still activating or dragging isn't
   * supported.
   */
  readonly valueCommit: Observable<number> = this.#model.commits.asObservable();
}
