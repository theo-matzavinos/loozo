import {
  DestroyRef,
  LOCALE_ID,
  Service,
  computed,
  inject,
  linkedSignal,
  signal,
} from "@angular/core";
import { FORM_FIELD } from "@angular/forms/signals";
import type { OrigamiSliderOptions } from "@loozo/origami-ui/slider";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { Subject } from "rxjs";
import type { Observable } from "rxjs";
import { OrigamiColor } from "./color";
import { ColorOwner, NULL_BASE } from "./color-owner";
import { ColorPickerContext } from "./color-picker-context";
import {
  channelOnGrid,
  channelValueText,
  sliderSpace,
  sliderStops,
  writeSpace,
} from "./color-slider-channel";
import { OrigamiColorSliderOptions } from "./color-slider-options";

/**
 * @internal The nearest Color slider's private owner: the colour it edits (the nearest picker's,
 * or its own), the channel projected for the composed `ogSlider`, and its gradient and value
 * text. Not an application authoring API.
 */
@Service({ autoProvided: false })
export class ColorSliderContext {
  readonly #options = injectDeferred(OrigamiColorSliderOptions);
  readonly #binding = inject(FORM_FIELD, { self: true, optional: true });
  readonly #locale = inject(LOCALE_ID);

  /** The nearest picker, which owns the colour, or null for a standalone slider. */
  readonly picker = inject(ColorPickerContext, { optional: true });
  /** The registered `ogColorSliderThumb`'s element, or null before it registers and after it goes. */
  readonly thumb = signal<HTMLElement | null>(null);
  /** The picker's guard and commit route, or the slider's own. */
  readonly owner: ColorOwner =
    this.picker?.owner ??
    new ColorOwner({
      value: () => this.#options().value,
      disabled: () => this.#options().disabled(),
      readonly: () => this.#binding?.state().readonly() ?? false,
      destroyRef: inject(DestroyRef),
    });
  readonly channel = computed(() => this.#options().channel());
  /** The effective space; throws for a channel outside an explicit space. */
  readonly space = computed(() => sliderSpace(this.channel(), this.#options().space()));
  /** The picker's disabled or the slider's own. */
  readonly disabled = computed(() => this.owner.disabled() || this.#options().disabled());
  readonly orientation = computed(() => this.#options().orientation());
  /** The colour, or the null base, in the space the slider writes in. */
  readonly #edited = computed(() => {
    const color = this.owner.color();
    const space = writeSpace(color, this.channel(), this.space());

    return (color ?? NULL_BASE).to(space);
  });
  /**
   * The channel's value in the write space. A value converted from another space is on its
   * nearest stop when within floating error of it; a value read in its own space is exact.
   */
  readonly channelValue = computed(() => {
    const edited = this.#edited();
    const value = edited.get(this.channel());
    const isConverted = (this.owner.color() ?? NULL_BASE).space !== edited.space;

    if (isConverted) {
      return channelOnGrid(value, this.channel());
    }

    return value;
  });
  /** The gradient stops along the channel. */
  readonly stops = computed(() => sliderStops(this.#edited(), this.channel()));
  /** The colour, or the null base, as `rgb()` text. */
  readonly colorText = computed(() => (this.owner.color() ?? NULL_BASE).toString("rgb"));
  /**
   * The Thumb's `aria-valuetext`: the consumer's function's, called with the colour in the space
   * the slider edits, where `color.get(channel)` is the channel unrounded (the Thumb's value
   * unless the Thumb snapped a converted one); or the channel's default.
   */
  readonly valueText = computed(() => {
    const custom = this.#options().valueText();

    if (custom !== undefined) {
      return custom(this.#edited(), this.channel());
    }

    return channelValueText(this.channelValue(), this.channel(), this.#locale);
  });
  /** The composed Slider's replacement Options: one channel of the colour. */
  readonly sliderOptions: OrigamiSliderOptions = {
    value: linkedSignal(() => this.channelValue(), {
      set: (next) => {
        const color = this.owner.color();
        const channel = this.channel();
        const space = writeSpace(color, channel, this.space());

        this.owner.write((color ?? NULL_BASE).to(space).with(channel, next));
      },
    }),
    min: computed(() => OrigamiColor.range(this.channel()).min),
    max: computed(() => OrigamiColor.range(this.channel()).max),
    step: computed(() => OrigamiColor.range(this.channel()).step),
    disabled: this.disabled,
    orientation: this.orientation,
  };
  /**
   * The slider's own commits, completing when it is destroyed: the standalone owner's, or, inside
   * a picker, which commits instead, a stream that emits nothing.
   */
  readonly commits: Observable<OrigamiColor | null> = this.#ownRoute(this.owner.commits);

  /** A standalone slider's own stream; inside a picker, a silent one that completes with it. */
  #ownRoute<T>(stream: Observable<T>): Observable<T> {
    if (this.picker === null) {
      return stream;
    }

    const silent = new Subject<T>();

    inject(DestroyRef).onDestroy(() => {
      silent.complete();
    });

    return silent.asObservable();
  }
}
