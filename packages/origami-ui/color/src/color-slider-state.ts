import { Service, inject } from "@angular/core";
import type { Signal } from "@angular/core";
import { OrigamiSliderState } from "@loozo/origami-ui/slider";
import type { OrigamiSliderOrientation } from "@loozo/origami-ui/slider";
import type { Observable } from "rxjs";
import type { OrigamiColor, OrigamiColorChannel, OrigamiColorSpace } from "./color";
import { ColorSliderContext } from "./color-slider-context";

/** Locally provided readonly facade over the nearest Color slider; nested roots have independent owners. */
@Service({ autoProvided: false })
export class OrigamiColorSliderState {
  readonly #context = inject(ColorSliderContext);
  readonly #slider = inject(OrigamiSliderState);

  /** The colour it edits, as it is, or null: the picker's inside a picker. No writable alias. */
  readonly value: Signal<OrigamiColor | null> = this.#context.owner.color;
  /** The channel it edits. */
  readonly channel: Signal<OrigamiColorChannel> = this.#context.channel;
  /** The effective space: `space`, or the channel's default. */
  readonly space: Signal<OrigamiColorSpace> = this.#context.space;
  /**
   * The Thumb's value: the channel's value in the space it writes in, on the nearest stop when a
   * conversion to that space puts it within 1e-9 of one, exact when read in the colour's own space; the null base's while null.
   */
  readonly channelValue: Signal<number> = this.#context.channelValue;
  /** Effective disabled: the picker's or its own. */
  readonly disabled: Signal<boolean> = this.#context.disabled;
  /** The effective orientation, as `ogSlider` reads it. */
  readonly orientation: Signal<OrigamiSliderOrientation> = this.#slider.orientation;
  /** Whether a pointer drag is live, as `ogSlider` reads it. */
  readonly dragging: Signal<boolean> = this.#slider.dragging;
  /**
   * The slider's `valueCommit` commits: the colour once a user edit is finished. Silent inside a
   * picker, whose `valueCommit` commits instead. Completes when the slider is destroyed, also
   * inside a picker.
   */
  readonly valueCommit: Observable<OrigamiColor | null> = this.#context.commits;
}
