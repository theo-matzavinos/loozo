import { ElementRef, Service, computed, inject } from "@angular/core";
import { ɵOrigamiFieldMembership } from "@loozo/origami-ui/field";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { Subject } from "rxjs";
import { multipleGrid } from "./slider-math";
import { SliderModel } from "./slider-model";
import { SliderMultipleSlots } from "./slider-multiple-slots";
import { OrigamiSliderMultipleOptions } from "./slider-multiple-options";
import type { SliderSlots, SliderSlotsHost } from "./slider-slots";

/**
 * @internal `ogSliderMultiple`'s model: one value per Thumb over `OrigamiSliderMultipleOptions`,
 * and the root's membership in its nearest Field as a group control.
 */
@Service({ autoProvided: false })
export class SliderMultipleModel extends SliderModel {
  readonly #options = injectDeferred(OrigamiSliderMultipleOptions);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly kind = "many";
  readonly values = computed(() => this.#options().value());
  readonly min = computed(() => this.#options().minValue());
  readonly max = computed(() => this.#options().maxValue());
  readonly step = computed(() => this.#options().step());
  /** The least distance between neighbouring Thumbs, in whole steps. */
  readonly gapSteps = computed(() => this.#options().minStepsBetweenThumbs());
  readonly grid = computed(() =>
    multipleGrid(this.min(), this.max(), this.step(), this.gapSteps()),
  );
  readonly disabled = computed(() => this.#options().disabled());
  readonly orientation = computed(() => this.#options().orientation());
  /** The root's membership in its nearest Field, as a group a `<label for>` can't name. */
  readonly group = new ɵOrigamiFieldMembership(() => this.#element.id, { labelable: false });
  /** The root's and its State's `valueCommit`. */
  readonly commits = new Subject<readonly number[]>();

  slots(host: SliderSlotsHost): SliderSlots {
    return new SliderMultipleSlots(this, host);
  }

  /** Sets a fresh array with the slot replaced. */
  write(index: number, value: number): void {
    const next = [...this.values()];

    next[index] = value;
    this.#options().value.set(next);
  }

  commit(): void {
    const payload = this.#options().value();

    this.commits.next(payload);
  }

  complete(): void {
    this.commits.complete();
  }
}
