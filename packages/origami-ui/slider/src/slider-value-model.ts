import { Service, computed } from "@angular/core";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { Subject } from "rxjs";
import type { SliderPart } from "./slider-context";
import {
  gridValue,
  lastValue,
  pointerValue,
  sliderGrid,
  valueAbove,
  valueBelow,
} from "./slider-math";
import type { SliderGrid, SliderRun } from "./slider-math";
import { SliderModel } from "./slider-model";
import { OrigamiSliderOptions } from "./slider-options";
import type {
  SliderHandoff,
  SliderPending,
  SliderPress,
  SliderSlots,
  SliderSlotsHost,
} from "./slider-slots";

/**
 * @internal `ogSlider`'s slot: its one Thumb, which may take every allowed value, bounded in ARIA
 * by the configured `min` and `max`. A press focuses that Thumb, and never waits.
 */
class SliderSingleSlot implements SliderSlots {
  readonly #source: Pick<SliderValueModel, "grid" | "min" | "max">;
  readonly #host: SliderSlotsHost;

  constructor(source: Pick<SliderValueModel, "grid" | "min" | "max">, host: SliderSlotsHost) {
    this.#source = source;
    this.#host = host;
  }

  order(parts: readonly SliderPart[]): readonly SliderPart[] {
    return parts;
  }

  /** The whole grid. */
  run(): SliderRun | null {
    const grid = this.#source.grid();

    if (grid === null) {
      return null;
    }

    return { low: gridValue(grid, 0), high: lastValue(grid) };
  }

  bounds(): readonly [number, number] {
    return [this.#source.min(), this.#source.max()];
  }

  /** The Thumb, if one is registered; a press without one still writes. */
  press(hit: SliderPart | undefined): SliderPress {
    return { thumb: this.#host.paired()[0] ?? null, direct: hit !== undefined, pending: null };
  }

  stuck(): SliderPending | null {
    return null;
  }

  handoff(): SliderHandoff | null {
    return null;
  }

  /** The fixed probes around the value. */
  adjacent(grid: SliderGrid, value: number, up: boolean): number | null {
    if (up) {
      return valueAbove(grid, value);
    }

    return valueBelow(grid, value);
  }

  /** Snapped from the position's value, then clamped, as the scalar always has. */
  pointerValue(grid: SliderGrid, position: number, run: SliderRun): number {
    return pointerValue(grid, position, run);
  }

  focus(options: FocusOptions | undefined): void {
    this.#host.paired()[0]?.element.focus(options);
  }
}

/** @internal `ogSlider`'s model: its one value as slot 0, over `OrigamiSliderOptions`. */
@Service({ autoProvided: false })
export class SliderValueModel extends SliderModel {
  readonly #options = injectDeferred(OrigamiSliderOptions);

  readonly kind = "one";
  /** The value as it is. */
  readonly value = computed(() => this.#options().value());
  readonly values = computed(() => [this.value()]);
  readonly min = computed(() => this.#options().min() ?? 0);
  readonly max = computed(() => this.#options().max() ?? 100);
  readonly grid = computed(() => sliderGrid(this.min(), this.max(), this.#options().step()));
  readonly disabled = computed(() => this.#options().disabled());
  readonly orientation = computed(() => this.#options().orientation());
  readonly group = null;
  /** The root's and its State's `valueCommit`. */
  readonly commits = new Subject<number>();

  slots(host: SliderSlotsHost): SliderSlots {
    return new SliderSingleSlot(this, host);
  }

  write(_index: number, value: number): void {
    this.#options().value.set(value);
  }

  commit(): void {
    const payload = this.#options().value();

    this.commits.next(payload);
  }

  complete(): void {
    this.commits.complete();
  }
}
