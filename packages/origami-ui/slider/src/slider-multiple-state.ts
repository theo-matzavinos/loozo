import { Service, inject } from "@angular/core";
import type { Signal } from "@angular/core";
import type { Observable } from "rxjs";
import { SliderContext } from "./slider-context";
import { SliderMultipleModel } from "./slider-multiple-model";
import type { OrigamiSliderOrientation } from "./slider-options";

/**
 * Locally provided readonly facade for the nearest Slider root with several thumbs; nested roots
 * have independent owners.
 */
@Service({ autoProvided: false })
export class OrigamiSliderMultipleState {
  readonly #context = inject(SliderContext);
  readonly #model = inject(SliderMultipleModel);

  /**
   * Effective values, as they are: unordered, off-grid, out-of-range or non-finite values are never
   * normalized. No writable alias is exposed.
   */
  readonly value: Signal<readonly number[]> = this.#model.values;
  /**
   * Each value's position in the range, 0 to 100: the value clamped to `[minValue, maxValue]`, a
   * non-finite one at `minValue`, and every one 0 under an invalid configuration. Each Thumb with
   * a value binds its own as `--og-slider-percent`; it needs no layout, so server HTML carries it.
   */
  readonly percents: Signal<readonly number[]> = this.#context.percents;
  /** Effective disabled policy. External Options/model writes remain authoritative while disabled. */
  readonly disabled: Signal<boolean> = this.#context.disabled;
  /** Effective orientation: `vertical` only for `vertical`, `horizontal` for any other value. */
  readonly orientation: Signal<OrigamiSliderOrientation> = this.#context.orientation;
  /**
   * Whether a pointer drag is live: from a primary press on the Track until its pointer is
   * released, canceled or loses capture, a part is destroyed or its Thumb loses its value, and
   * false while the slider is disabled or readonly; the drag itself ends at the next event of its
   * pointer or change detection after that. Always false on the server and for a press replayed
   * before hydration.
   */
  readonly dragging: Signal<boolean> = this.#context.dragging;
  /**
   * The root's `valueCommit` commits: the effective array once a user edit is finished, after
   * each key or replayed Track press that writes and when a pointer drag that wrote ends other
   * than by destruction; never for external writes. The array is the one State `value()` returns
   * at that moment, read once for every subscriber. Completes when the root is destroyed. A
   * listener that destroys the root, replaces its Options or parts, writes its state or moves focus
   * while it's still activating or dragging isn't supported.
   */
  readonly valueCommit: Observable<readonly number[]> = this.#model.commits.asObservable();
}
