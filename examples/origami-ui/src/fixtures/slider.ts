import {
  ChangeDetectorRef,
  Component,
  DestroyRef,
  Directive,
  ElementRef,
  booleanAttribute,
  computed,
  effect,
  inject,
  input,
  model,
  signal,
  viewChild,
} from "@angular/core";
import type { WritableSignal } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import {
  FormField,
  disabled,
  form,
  max,
  maxLength,
  min,
  minLength,
  readonly,
  validate,
} from "@angular/forms/signals";
import type { FormValueControl } from "@angular/forms/signals";
import {
  OrigamiField,
  OrigamiFieldDescription,
  OrigamiFieldError,
  OrigamiFieldLabel,
} from "@loozo/origami-ui/field";
import {
  OrigamiSlider,
  OrigamiSliderMultiple,
  OrigamiSliderMultipleOptions,
  OrigamiSliderMultipleState,
  OrigamiSliderOptions,
  OrigamiSliderState,
  type OrigamiSliderOrientation,
  OrigamiSliderThumb,
  OrigamiSliderTrack,
} from "@loozo/origami-ui/slider";

/**
 * A descendant of the Thumb reading its Slider State through DI; it logs each State commit as
 * `payload/value/dragging`, read inside the subscriber.
 */
@Directive({
  selector: "[sliderStateProbe]",
  host: {
    "[attr.data-value-state]": "state.value()",
    "[attr.data-percent-state]": "state.percent()",
    "[attr.data-disabled-state]": "state.disabled()",
    "[attr.data-dragging-state]": "state.dragging()",
    "[attr.data-commits-state]": "commits().join(' ')",
  },
})
export class SliderStateProbe {
  readonly state = inject(OrigamiSliderState);
  readonly commits = signal<string[]>([]);

  constructor() {
    this.state.valueCommit.pipe(takeUntilDestroyed()).subscribe((payload) => {
      const entry = `${payload}/${this.state.value()}/${this.state.dragging()}`;

      this.commits.update((entries) => [...entries, entry]);
    });
  }
}

/**
 * A consumer directive that is the Slider through `hostDirectives`, exposing the model, `min`,
 * `max`, `step`, `disabled` and `touch`, so `[formField]` on it finds the Slider's model; Forms
 * calls its `focus()`, which reaches the Thumb through the composed root's.
 */
@Directive({
  selector: "[composedSlider]",
  hostDirectives: [
    {
      directive: OrigamiSlider,
      inputs: ["value", "min", "max", "step", "disabled"],
      outputs: ["valueChange", "touch", "valueCommit"],
    },
  ],
})
export class ComposedSlider {
  readonly #slider = inject(OrigamiSlider);

  focus(options?: FocusOptions): void {
    this.#slider.focus(options);
  }
}

/** Replacement Options state the factory Slider reads; changed by the fixture's buttons. */
@Directive({ selector: "[sliderSettings]", exportAs: "sliderSettings" })
export class SliderSettings {
  readonly value = signal(50);
  readonly min = signal<number | undefined>(0);
  readonly max = signal<number | undefined>(200);
  readonly step = signal(5);
  readonly disabled = signal(false);
  readonly orientation = signal<OrigamiSliderOrientation>("horizontal");
  /** While armed, the Thumb's focus listener disables the slider. */
  readonly disableOnFocus = signal(false);
}

/** A consumer Slider with factory Options over its exposed own inputs and model output. */
@Directive({
  selector: "[factorySlider]",
  hostDirectives: [
    {
      directive: OrigamiSlider,
      inputs: ["value", "min", "max", "step", "disabled"],
      outputs: ["valueChange", "valueCommit"],
    },
  ],
  providers: [
    OrigamiSliderOptions.provideFactory(() => {
      const settings = inject(SliderSettings);

      return {
        value: settings.value,
        min: settings.min,
        max: settings.max,
        step: settings.step,
        disabled: settings.disabled,
        orientation: settings.orientation,
      };
    }),
  ],
})
export class FactorySlider {}

/** A consumer Slider whose existing Options are its own record. */
@Directive({
  selector: "[existingSlider]",
  exportAs: "existingSlider",
  hostDirectives: [OrigamiSlider],
  providers: [OrigamiSliderOptions.provideExisting(() => ExistingSlider)],
})
export class ExistingSlider implements OrigamiSliderOptions {
  readonly value = signal(3);
  readonly min = signal<number | undefined>(0);
  readonly max = signal<number | undefined>(10);
  readonly step = signal(1);
  readonly disabled = signal(false);
  readonly orientation = signal<OrigamiSliderOrientation>("horizontal");
}

/** A configuration and value the range slider's preset controls apply at once. */
interface RangePreset {
  readonly name: string;
  readonly value: readonly number[];
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly gap?: number;
  readonly thumbs?: number;
}

/** A focus listener a control arms on one of the range slider's Thumbs; it runs once. */
type RangeArm =
  | { readonly kind: "neighbour"; readonly thumb: number }
  | { readonly kind: "step"; readonly thumb: number }
  | { readonly kind: "shrink"; readonly thumb: number }
  | { readonly kind: "nested"; readonly thumb: number }
  | { readonly kind: "press"; readonly thumb: number }
  | { readonly kind: "third"; readonly thumb: number }
  | { readonly kind: "widen"; readonly thumb: number }
  | { readonly kind: "away"; readonly thumb: number };

const rangePresets: readonly RangePreset[] = [
  { name: "price", value: [20, 80] },
  { name: "max", value: [100, 100], gap: 0 },
  { name: "zero", value: [0, 0], gap: 0 },
  { name: "half", value: [50, 50], gap: 0 },
  { name: "pairs", value: [20, 20, 80, 80], gap: 0, thumbs: 4 },
  { name: "stack", value: [50, 50, 52], thumbs: 3 },
  { name: "third", value: [50, 50, 80], thumbs: 3 },
  { name: "unmounted", value: [20, 50, 50, 50], step: 10, gap: 0, thumbs: 3 },
  { name: "crossed", value: [80, 20], gap: 0 },
  { name: "stuck", value: [8, 2], max: 10, gap: 3 },
  { name: "empty", value: [] },
  { name: "coarse", value: [24, 24], step: 10, gap: 0 },
  { name: "decimal-gap", value: [0.5, 0.7999999999999999], max: 1, step: 0.1, gap: 2 },
  { name: "decimal-home", value: [0.39999999999999997, 0.8], max: 1, step: 0.1, gap: 3 },
  { name: "decimal-step", value: [0.2, 0.4], max: 1, step: 0.1, gap: 1 },
  { name: "decimal-origin", value: [0.16, 0.39], min: 0.05, max: 0.39, step: 0.1, gap: 1 },
  { name: "decimal-midpoint", value: [0.1, 0.2], max: 1, step: 0.01, gap: 0 },
  { name: "unsafe", value: [20, 80], max: 2 ** 56 },
  { name: "plateau", value: [-0.75, -0.5], min: -1, max: -0.5, step: 5.7e-17, gap: 0 },
  { name: "fine", value: [1e9, 1e9 + 1], min: 1e9, max: 1e9 + 1, step: 1e-8, gap: 0 },
];

/**
 * A descendant of a range Thumb reading its Slider State through DI; it logs each State commit
 * as `payload/same`, `same` when the payload is the array State `value()` returns.
 */
@Directive({
  selector: "[rangeStateProbe]",
  host: {
    "[attr.data-value-state]": "state.value().join(',')",
    "[attr.data-percents-state]": "state.percents().join(',')",
    "[attr.data-dragging-state]": "state.dragging()",
    "[attr.data-commits-state]": "commits().join(' ')",
  },
})
export class RangeStateProbe {
  readonly state = inject(OrigamiSliderMultipleState);
  readonly commits = signal<string[]>([]);

  constructor() {
    this.state.valueCommit.pipe(takeUntilDestroyed()).subscribe((payload) => {
      const entry = `${payload.join(",")}/${sameArray(payload, this.state.value())}`;

      this.commits.update((entries) => [...entries, entry]);
    });
  }
}

function sameArray(payload: readonly number[], value: readonly number[]): string {
  if (payload === value) {
    return "same";
  }

  return "copy";
}

/** A Thumb in a child component, so it registers after the Thumbs that follow it in the DOM. */
@Component({
  selector: "acceptance-range-late-thumb",
  imports: [OrigamiSliderThumb],
  template: `<div class="thumb" ogSliderThumb data-testid="late-thumb-0" aria-label="Low"></div>`,
  styles: `
    .thumb {
      position: absolute;
      inset-block-start: 2px;
      inset-inline-start: var(--og-slider-percent);
      inline-size: 20px;
      block-size: 20px;
      margin-inline-start: -10px;
      border-radius: 50%;
      background: #eeeeee;
    }
  `,
})
export class RangeLateThumb {}

/**
 * A consumer directive that is the range Slider through `hostDirectives` with the default Options,
 * exposing the model, its bounds, step, gap, `disabled`, `touch` and `valueCommit`, so
 * `[formField]` on it finds the Slider's model; Forms calls its `focus()`.
 */
@Directive({
  selector: "[composedRange]",
  hostDirectives: [
    {
      directive: OrigamiSliderMultiple,
      inputs: ["value", "minValue", "maxValue", "step", "minStepsBetweenThumbs", "disabled"],
      outputs: ["valueChange", "touch", "valueCommit"],
    },
  ],
})
export class ComposedRange {
  readonly #root = inject(OrigamiSliderMultiple);

  focus(options?: FocusOptions): void {
    this.#root.focus(options);
  }
}

/**
 * A consumer range Slider whose own record is its Options: its own `value` model and `disabled`
 * input, which `[formField]` binds, and fixed bounds; it exposes only the root's `touch` and
 * `valueCommit`, and reads the root's State after construction.
 */
@Directive({
  selector: "[ownRange]",
  exportAs: "ownRange",
  hostDirectives: [{ directive: OrigamiSliderMultiple, outputs: ["touch", "valueCommit"] }],
  providers: [OrigamiSliderMultipleOptions.provideExisting(() => OwnRange)],
  host: { "[attr.data-percents]": "percents()" },
})
export class OwnRange implements OrigamiSliderMultipleOptions, FormValueControl<readonly number[]> {
  readonly value = model<readonly number[]>([]);
  readonly disabled = input(false, { transform: booleanAttribute });
  readonly minValue = computed(() => 0);
  readonly maxValue = computed(() => 10);
  readonly step = computed(() => 1);
  readonly minStepsBetweenThumbs = computed(() => 1);
  readonly orientation = computed((): OrigamiSliderOrientation => "horizontal");
  readonly #root = inject(OrigamiSliderMultiple);
  readonly percents = computed(() => this.#root.state.percents().join(" "));

  focus(options?: FocusOptions): void {
    this.#root.focus(options);
  }
}

/** Replacement Options state the factory range Slider reads. */
@Directive({ selector: "[rangeSettings]", exportAs: "rangeSettings" })
export class RangeSettings {
  readonly value = signal<readonly number[]>([10, 30]);
  readonly disabled = signal(false);
}

/** A consumer range Slider with factory Options over its exposed own inputs and model output. */
@Directive({
  selector: "[factoryRange]",
  hostDirectives: [
    {
      directive: OrigamiSliderMultiple,
      inputs: ["value", "maxValue", "step"],
      outputs: ["valueChange", "valueCommit"],
    },
  ],
  providers: [
    OrigamiSliderMultipleOptions.provideFactory(() => {
      const settings = inject(RangeSettings);

      return {
        value: settings.value,
        minValue: computed(() => 0),
        maxValue: computed(() => 50),
        step: computed(() => 5),
        minStepsBetweenThumbs: computed(() => 1),
        disabled: settings.disabled,
        orientation: computed((): OrigamiSliderOrientation => "horizontal"),
      };
    }),
  ],
})
export class FactoryRange {}

@Component({
  selector: "acceptance-slider-range",
  imports: [
    FormField,
    OrigamiField,
    OrigamiFieldLabel,
    OrigamiFieldDescription,
    OrigamiFieldError,
    OrigamiSlider,
    OrigamiSliderMultiple,
    OrigamiSliderTrack,
    OrigamiSliderThumb,
    RangeStateProbe,
    RangeLateThumb,
    ComposedRange,
    OwnRange,
    RangeSettings,
    FactoryRange,
    SliderStateProbe,
  ],
  template: `
    <section>
      <h2>Range</h2>
      <div
        class="slider"
        ogSliderMultiple
        #range="ogSliderMultiple"
        data-testid="range"
        [class.vertical]="rangeOrientation() === 'vertical'"
        [(value)]="rangeValue"
        [minValue]="rangeMin()"
        [maxValue]="rangeMax()"
        [step]="rangeStep()"
        [minStepsBetweenThumbs]="rangeGap()"
        [disabled]="rangeDisabled()"
        [orientation]="rangeOrientation()"
        (valueChange)="rangeChanged($event)"
        (valueCommit)="rangeCommitted($event, range.state.value())"
        (touch)="rangeTouches.update(increment)"
      >
        <div class="track" ogSliderTrack data-testid="range-track" #rangeTrack>
          <div class="fill"></div>
          @for (index of rangeThumbIndexes(); track index) {
            <div
              class="thumb"
              ogSliderThumb
              [attr.data-testid]="'range-thumb-' + index"
              [attr.aria-label]="'Thumb ' + index"
              (focus)="rangeFocused(index, rangeTrack, range)"
            >
              @if (index === 0) {
                <span rangeStateProbe data-testid="range-probe"></span>
              }
            </div>
          }
        </div>
      </div>
      <output data-testid="range-value">{{ rangeValue().join(",") }}</output>
      <output data-testid="range-writes">{{ rangeWrites() }}</output>
      <output data-testid="range-log">{{ rangeLog().join(" ") }}</output>
      <output data-testid="range-commits">{{ rangeCommits().join(" ") }}</output>
      <output data-testid="range-touched">{{ rangeTouches() }}</output>
      <div class="controls">
        @for (preset of presets; track preset.name) {
          <button
            type="button"
            [attr.data-testid]="'range-preset-' + preset.name"
            (click)="apply(preset)"
          >
            {{ preset.name }}
          </button>
        }
        <button type="button" data-testid="range-shrink" (click)="shrink()">
          Keep the first value
        </button>
        <button
          type="button"
          data-testid="range-remove-thumb"
          (click)="rangeThumbs.set(rangeThumbs() - 1)"
        >
          Remove the last Thumb
        </button>
        <button type="button" data-testid="range-disable" (click)="rangeDisabled.update(flip)">
          Toggle disabled
        </button>
        <button
          type="button"
          data-testid="range-orientation"
          (click)="rangeOrientation.update(otherOrientation)"
        >
          Toggle orientation
        </button>
        <button
          type="button"
          data-testid="range-disable-on-change"
          (click)="disableOnChange.set(true)"
        >
          Disable on the next change
        </button>
        <button type="button" data-testid="range-focus" (click)="range.focus()">Focus</button>
        @for (arm of arms; track arm.kind) {
          <button
            type="button"
            [attr.data-testid]="'range-arm-' + arm.kind"
            (click)="armed.set(arm)"
          >
            Arm {{ arm.kind }}
          </button>
        }
      </div>
      <button
        type="button"
        data-testid="range-track-reset"
        (click)="rangeTrack.style.inlineSize = ''"
      >
        Restore the Track's width
      </button>
      <button type="button" data-testid="range-outside">Outside</button>
    </section>

    <section>
      <h2>Price</h2>
      <div ogField #priceField="ogField" data-testid="price-field">
        <span ogFieldLabel id="price-label">Price</span>
        <div
          class="slider"
          ogSliderMultiple
          #price="ogSliderMultiple"
          data-testid="price"
          [formField]="prices.price"
          maxValue="500"
          step="5"
          minStepsBetweenThumbs="2"
          (valueCommit)="log(priceCommits, $event.join(','), price.state.value().join(','))"
        >
          <div class="track" ogSliderTrack data-testid="price-track">
            <div class="fill"></div>
            @for (label of priceLabels; track $index) {
              <div
                class="thumb"
                ogSliderThumb
                [attr.data-testid]="'price-thumb-' + $index"
                [attr.aria-label]="label"
                [attr.aria-valuetext]="priceText(price.state.value()[$index])"
              >
                @if ($index === 0) {
                  <span tabindex="-1" data-testid="price-thumb-child">$</span>
                }
              </div>
            }
          </div>
        </div>
        <p ogFieldDescription id="price-description">From $0 to $500.</p>
        @if (priceField.state.errorsShown()) {
          <p ogFieldError id="price-error">Keep $10 between them.</p>
        }
        @if (priceSecond()) {
          <div class="slider" ogSliderMultiple data-testid="price-second" [value]="[1, 2]">
            <div class="track" ogSliderTrack>
              <div
                class="thumb"
                ogSliderThumb
                data-testid="price-second-thumb"
                aria-invalid="false"
              ></div>
              <div class="thumb" ogSliderThumb></div>
            </div>
          </div>
        }
      </div>
      <output data-testid="price-value">{{ priceModel().price.join(",") }}</output>
      <output data-testid="price-touched">{{ prices.price().touched() }}</output>
      <output data-testid="price-commits">{{ priceCommits().join(" ") }}</output>
      <output data-testid="price-errors">{{ priceErrors() }}</output>
      <button type="button" data-testid="price-empty" (click)="writePrice([])">
        Write no values
      </button>
      <button type="button" data-testid="price-three" (click)="writePrice([100, 200, 300])">
        Write three values
      </button>
      <button type="button" data-testid="price-narrow" (click)="writePrice([100, 105])">
        Write 100, 105
      </button>
      <button type="button" data-testid="price-readonly" (click)="priceReadonly.update(flip)">
        Toggle readonly
      </button>
      <button type="button" data-testid="price-disabled" (click)="priceDisabled.update(flip)">
        Toggle disabled
      </button>
      <button type="button" data-testid="price-focus" (click)="prices.price().focusBoundControl()">
        Focus the price control
      </button>
      <button type="button" data-testid="price-mount-second" (click)="priceSecond.set(true)">
        Mount a second slider
      </button>
    </section>

    <section>
      <h2>Sparse</h2>
      <div class="slider" ogSliderMultiple data-testid="sparse" [(value)]="sparseValue">
        <div class="track" ogSliderTrack data-testid="sparse-track">
          <div class="fill"></div>
          <div class="thumb" ogSliderThumb data-testid="sparse-thumb-0" aria-label="First"></div>
          <div
            class="thumb"
            ogSliderThumb
            data-testid="sparse-thumb-1"
            aria-label="Second"
            aria-valuetext="Second value"
          ></div>
        </div>
      </div>
      <output data-testid="sparse-value">{{ sparseValue().join(",") }}</output>
      <button type="button" data-testid="sparse-grow" (click)="sparseValue.set([40, 60])">
        Give the second Thumb a value
      </button>
    </section>

    <section>
      <h2>Stacked</h2>
      <div
        class="slider"
        ogSliderMultiple
        data-testid="stacked"
        minStepsBetweenThumbs="2"
        [(value)]="stackedValue"
        (valueChange)="stackedWrites.update(increment)"
        (valueCommit)="log(stackedCommits, $event.join(','))"
      >
        <div class="track" ogSliderTrack data-testid="stacked-track">
          <div class="thumb" ogSliderThumb data-testid="stacked-thumb-0" aria-label="Lower"></div>
          <div class="thumb" ogSliderThumb data-testid="stacked-thumb-1" aria-label="Middle"></div>
          <div class="thumb" ogSliderThumb data-testid="stacked-thumb-2" aria-label="Upper"></div>
        </div>
      </div>
      <output data-testid="stacked-value">{{ stackedValue().join(",") }}</output>
      <output data-testid="stacked-writes">{{ stackedWrites() }}</output>
      <output data-testid="stacked-commits">{{ stackedCommits().join(" ") }}</output>
    </section>

    <section>
      <h2>Late Thumb</h2>
      <div class="slider" ogSliderMultiple data-testid="late" [value]="[10, 50, 90]">
        <div class="track" ogSliderTrack data-testid="late-track">
          <acceptance-range-late-thumb />
          <div class="thumb" ogSliderThumb data-testid="late-thumb-1" aria-label="Middle"></div>
          <div class="thumb" ogSliderThumb data-testid="late-thumb-2" aria-label="High"></div>
        </div>
      </div>
    </section>

    <section>
      <h2>Composed range</h2>
      <div ogField data-testid="span-field">
        <span ogFieldLabel id="span-label">Span</span>
        <div
          class="slider"
          composedRange
          data-testid="span"
          [formField]="prices.span"
          maxValue="10"
          minStepsBetweenThumbs="1"
          (valueCommit)="log(spanCommits, $event.join(','))"
        >
          <div class="track" ogSliderTrack data-testid="span-track">
            <div class="thumb" ogSliderThumb data-testid="span-thumb-0" aria-label="From"></div>
            <div class="thumb" ogSliderThumb data-testid="span-thumb-1" aria-label="To"></div>
          </div>
        </div>
      </div>
      <output data-testid="span-value">{{ priceModel().span.join(",") }}</output>
      <output data-testid="span-touched">{{ prices.span().touched() }}</output>
      <output data-testid="span-commits">{{ spanCommits().join(" ") }}</output>
      <button type="button" data-testid="span-readonly" (click)="spanReadonly.update(flip)">
        Toggle readonly
      </button>
      <button type="button" data-testid="span-disabled" (click)="spanDisabled.update(flip)">
        Toggle disabled
      </button>
      <button type="button" data-testid="span-focus" (click)="prices.span().focusBoundControl()">
        Focus the span control
      </button>
    </section>

    <section>
      <h2>Own record range</h2>
      <div
        class="slider"
        ownRange
        data-testid="own"
        [formField]="prices.own"
        (valueCommit)="log(ownCommits, $event.join(','))"
      >
        <div class="track" ogSliderTrack data-testid="own-track">
          <div class="thumb" ogSliderThumb data-testid="own-thumb-0" aria-label="Start"></div>
          <div class="thumb" ogSliderThumb data-testid="own-thumb-1" aria-label="End"></div>
        </div>
      </div>
      <output data-testid="own-value">{{ priceModel().own.join(",") }}</output>
      <output data-testid="own-touched">{{ prices.own().touched() }}</output>
      <output data-testid="own-commits">{{ ownCommits().join(" ") }}</output>
      <button type="button" data-testid="own-disabled" (click)="ownDisabled.update(flip)">
        Toggle disabled
      </button>
      <button type="button" data-testid="own-focus" (click)="prices.own().focusBoundControl()">
        Focus the own control
      </button>
    </section>

    <section>
      <h2>Factory range</h2>
      <div
        class="slider"
        rangeSettings
        #rangeSettings="rangeSettings"
        factoryRange
        data-testid="factory-range"
        [value]="[0, 0]"
        maxValue="1000"
        step="1"
        (valueChange)="factoryRangeOutputs.update(increment)"
        (valueCommit)="log(factoryRangeCommits, $event.join(','))"
      >
        <div class="track" ogSliderTrack data-testid="factory-range-track">
          <div class="thumb" ogSliderThumb data-testid="factory-range-thumb-0" aria-label="A"></div>
          <div class="thumb" ogSliderThumb data-testid="factory-range-thumb-1" aria-label="B"></div>
        </div>
      </div>
      <output data-testid="factory-range-value">{{ rangeSettings.value().join(",") }}</output>
      <output data-testid="factory-range-outputs">{{ factoryRangeOutputs() }}</output>
      <output data-testid="factory-range-commits">{{ factoryRangeCommits().join(" ") }}</output>
      <button
        type="button"
        data-testid="factory-range-disable"
        (click)="rangeSettings.disabled.update(flip)"
      >
        Toggle disabled
      </button>
    </section>

    <section>
      <h2>Authored role</h2>
      <div class="slider" ogSlider data-testid="authored-role" [(value)]="authoredRoleValue">
        <div class="track" ogSliderTrack data-testid="authored-role-track">
          <div
            class="thumb"
            ogSliderThumb
            data-testid="authored-role-thumb"
            aria-label="Authored"
            [attr.role]="authoredRole"
          ></div>
        </div>
      </div>
    </section>

    <section>
      <h2>Reentrant commit</h2>
      <div
        class="slider"
        ogSlider
        data-testid="reentrant"
        [(value)]="reentrantValue"
        (valueCommit)="reentrantCommitted($event, reentrantThumb)"
      >
        <div class="track" ogSliderTrack data-testid="reentrant-track">
          <div
            class="thumb"
            ogSliderThumb
            #reentrantThumb
            data-testid="reentrant-thumb"
            aria-label="Reentrant"
          >
            <span sliderStateProbe data-testid="reentrant-probe"></span>
          </div>
        </div>
      </div>
      <output data-testid="reentrant-value">{{ reentrantValue() }}</output>
      <output data-testid="reentrant-commits">{{ reentrantCommits().join(" ") }}</output>
      <div
        class="slider"
        ogSliderMultiple
        data-testid="reentrant-range"
        [(value)]="reentrantRange"
        (valueCommit)="reentrantRangeCommitted($event, reentrantRangeThumb)"
      >
        <div class="track" ogSliderTrack data-testid="reentrant-range-track">
          <div
            class="thumb"
            ogSliderThumb
            #reentrantRangeThumb
            data-testid="reentrant-range-thumb-0"
            aria-label="Reentrant low"
          >
            <span rangeStateProbe data-testid="reentrant-range-probe"></span>
          </div>
          <div class="thumb" ogSliderThumb aria-label="Reentrant high"></div>
        </div>
      </div>
      <output data-testid="reentrant-range-value">{{ reentrantRange().join(",") }}</output>
      <output data-testid="reentrant-range-commits">{{ reentrantRangeCommits().join(" ") }}</output>
    </section>
  `,
  styles: `
    section {
      margin-block: 24px;
    }

    .slider {
      margin-inline: 80px;
    }

    .track {
      position: relative;
      inline-size: 400px;
      block-size: 24px;
      border-radius: 12px;
      background: #333333;
      touch-action: pan-y;
    }

    .fill {
      position: absolute;
      inset-block: 0;
      inset-inline-start: var(--og-slider-start);
      inset-inline-end: calc(100% - var(--og-slider-end));
      border-radius: 12px;
      background: #3b82f6;
    }

    .thumb {
      position: absolute;
      inset-block-start: 2px;
      inset-inline-start: var(--og-slider-percent);
      inline-size: 20px;
      block-size: 20px;
      margin-inline-start: -10px;
      border-radius: 50%;
      background: #eeeeee;
    }

    .thumb:focus-visible {
      z-index: 1;
      outline: 2px solid #93c5fd;
      outline-offset: 2px;
    }

    .thumb:not([role]) {
      visibility: hidden;
    }

    .vertical .track {
      inline-size: 24px;
      block-size: 400px;
      touch-action: pan-x;
    }

    .vertical .fill {
      inset-inline: 0;
      inset-block-start: calc(100% - var(--og-slider-end));
      inset-block-end: var(--og-slider-start);
    }

    .vertical .thumb {
      inset-block-start: auto;
      inset-block-end: var(--og-slider-percent);
      inset-inline-start: 2px;
      margin-inline-start: 0;
      margin-block-end: -10px;
    }

    .controls {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
    }
  `,
})
export class SliderRangeFixture {
  readonly presets = rangePresets;
  readonly arms: readonly RangeArm[] = [
    { kind: "neighbour", thumb: 0 },
    { kind: "step", thumb: 0 },
    { kind: "shrink", thumb: 0 },
    { kind: "nested", thumb: 1 },
    { kind: "press", thumb: 0 },
    { kind: "third", thumb: 1 },
    { kind: "widen", thumb: 0 },
    { kind: "away", thumb: 0 },
  ];
  readonly rangeValue = signal<readonly number[]>([20, 80]);
  readonly rangeMin = signal(0);
  readonly rangeMax = signal(100);
  readonly rangeStep = signal(1);
  readonly rangeGap = signal(2);
  readonly rangeThumbs = signal(2);
  readonly rangeDisabled = signal(false);
  readonly rangeOrientation = signal<OrigamiSliderOrientation>("horizontal");
  readonly rangeThumbIndexes = computed(() =>
    Array.from({ length: this.rangeThumbs() }, (_, index) => index),
  );
  readonly rangeWrites = signal(0);
  /** `change:<values>`, `handled:<values>` and `commit:<values>` from range's own handlers, in order. */
  readonly rangeLog = signal<string[]>([]);
  readonly rangeCommits = signal<string[]>([]);
  readonly rangeTouches = signal(0);
  readonly disableOnChange = signal(false);
  readonly armed = signal<RangeArm | null>(null);
  readonly priceLabels = ["Minimum price", "Maximum price"];
  readonly priceReadonly = signal(false);
  readonly priceDisabled = signal(false);
  readonly priceSecond = signal(false);
  readonly priceCommits = signal<string[]>([]);
  readonly spanReadonly = signal(false);
  readonly spanDisabled = signal(false);
  readonly spanCommits = signal<string[]>([]);
  readonly ownDisabled = signal(false);
  readonly ownCommits = signal<string[]>([]);
  readonly factoryRangeOutputs = signal(0);
  readonly factoryRangeCommits = signal<string[]>([]);
  readonly sparseValue = signal<readonly number[]>([40]);
  readonly stackedValue = signal<readonly number[]>([50, 50, 52]);
  readonly stackedWrites = signal(0);
  readonly stackedCommits = signal<string[]>([]);
  readonly authoredRoleValue = signal(40);
  /** A role the consumer binds on a single value's Thumb; it wins over the static one. */
  readonly authoredRole = "presentation";
  readonly reentrantValue = signal(40);
  readonly reentrantCommits = signal<string[]>([]);
  readonly reentrantRange = signal<readonly number[]>([20, 80]);
  readonly reentrantRangeCommits = signal<string[]>([]);
  readonly priceModel = signal<{ price: number[]; span: readonly number[]; own: number[] }>({
    price: [100, 350],
    span: [2, 6],
    own: [3, 7],
  });
  readonly prices = form(this.priceModel, (path) => {
    minLength(path.price, 2);
    maxLength(path.price, 2);
    validate(path.price, ({ value }) => {
      const [low, high] = value();

      if (low === undefined || high === undefined || high - low >= 10) {
        return undefined;
      }

      return { kind: "priceRange", message: "Keep $10 between them." };
    });
    readonly(path.price, () => this.priceReadonly());
    disabled(path.price, () => this.priceDisabled());
    readonly(path.span, () => this.spanReadonly());
    disabled(path.span, () => this.spanDisabled());
    disabled(path.own, () => this.ownDisabled());
  });
  /** The price field's error kinds, in order. */
  readonly priceErrors = computed(() => {
    const kinds: string[] = [];

    for (const error of this.prices.price().errors()) {
      kinds.push(error.kind);
    }

    return kinds.join(" ");
  });

  readonly #changeDetector = inject(ChangeDetectorRef);
  /** Whether a range change handler is running; only the outermost acts. */
  #changing = false;
  /** Whether the reentrant slider's commit handler already pressed its key. */
  #reentered = false;
  /** Whether the reentrant range's commit handler already pressed its key. */
  #rangeReentered = false;

  apply(preset: RangePreset): void {
    this.rangeMin.set(preset.min ?? 0);
    this.rangeMax.set(preset.max ?? 100);
    this.rangeStep.set(preset.step ?? 1);
    this.rangeGap.set(preset.gap ?? 2);
    this.rangeThumbs.set(preset.thumbs ?? 2);
    this.rangeValue.set(preset.value);
    this.rangeWrites.set(0);
    this.rangeLog.set([]);
    this.rangeCommits.set([]);
    this.armed.set(null);
  }

  shrink(): void {
    this.rangeValue.set(this.rangeValue().slice(0, 1));
  }

  rangeChanged(value: readonly number[]): void {
    this.rangeWrites.update((count) => count + 1);
    this.rangeLog.update((entries) => [...entries, `change:${value.join(",")}`]);

    if (this.#changing || !this.disableOnChange()) {
      return;
    }

    this.#changing = true;

    try {
      this.disableOnChange.set(false);
      this.rangeDisabled.set(true);
      this.#changeDetector.detectChanges();
      this.rangeLog.update((entries) => [...entries, `handled:${value.join(",")}`]);
    } finally {
      this.#changing = false;
    }
  }

  rangeCommitted(payload: readonly number[], value: readonly number[]): void {
    const entry = `${payload.join(",")}/${sameArray(payload, value)}`;

    this.rangeCommits.update((entries) => [...entries, entry]);
    this.rangeLog.update((entries) => [...entries, `commit:${payload.join(",")}`]);
  }

  /**
   * The armed focus listener of a range Thumb, run synchronously inside the focus: it writes the
   * root's model itself, or renders, since a binding applies only at the next change detection.
   */
  rangeFocused(index: number, track: HTMLElement, root: OrigamiSliderMultiple): void {
    const arm = this.armed();

    if (arm === null || arm.thumb !== index) {
      return;
    }

    this.armed.set(null);

    switch (arm.kind) {
      case "neighbour":
        root.value.update((value) => [value[0] ?? 0, 30, ...value.slice(2)]);
        break;
      case "step":
        this.rangeStep.set(10);
        this.#changeDetector.detectChanges();
        break;
      case "shrink":
        root.value.set([50]);
        break;
      case "nested":
        this.#nestedMove(track, 0.4);
        break;
      case "press":
        this.#nestedPress(track, 0.6);
        break;
      case "third":
        root.value.update((value) => [value[0] ?? 0, value[1] ?? 0, 58]);
        break;
      case "away":
        root.value.set([30, 46, 60]);
        break;
      case "widen":
        track.style.inlineSize = "800px";
        break;
    }
  }

  /** Dispatches a move of the captured pointer at a fraction of the Track, inside a focus listener. */
  #nestedMove(track: HTMLElement, at: number): void {
    const box = track.getBoundingClientRect();

    track.dispatchEvent(
      new PointerEvent("pointermove", {
        bubbles: true,
        pointerId: Number(track.getAttribute("data-pointer-id")),
        isPrimary: true,
        clientX: box.left + box.width * at,
        clientY: box.top + 1,
      }),
    );
  }

  /** Dispatches a second press of the same pointer at a fraction of the Track, inside a focus listener. */
  #nestedPress(track: HTMLElement, at: number): void {
    const box = track.getBoundingClientRect();

    track.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: Number(track.getAttribute("data-pointer-id")),
        isPrimary: true,
        clientX: box.left + box.width * at,
        clientY: box.top + 1,
      }),
    );
  }

  priceText(value: number | undefined): string | null {
    if (value === undefined) {
      return null;
    }

    return `$${value}`;
  }

  writePrice(price: number[]): void {
    this.priceModel.update((model) => ({ ...model, price }));
  }

  /** The reentrant range's handler: its first commit presses ArrowRight on its first Thumb, once. */
  reentrantRangeCommitted(payload: readonly number[], thumb: HTMLElement): void {
    this.reentrantRangeCommits.update((entries) => [...entries, payload.join(",")]);

    if (this.#rangeReentered) {
      return;
    }

    this.#rangeReentered = true;
    thumb.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }),
    );
  }

  /** The reentrant slider's handler: its first commit presses ArrowRight on the Thumb, once. */
  reentrantCommitted(payload: number, thumb: HTMLElement): void {
    this.reentrantCommits.update((entries) => [...entries, String(payload)]);

    if (this.#reentered) {
      return;
    }

    this.#reentered = true;
    thumb.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }),
    );
  }

  log(entries: WritableSignal<string[]>, ...parts: unknown[]): void {
    entries.update((list) => [...list, parts.join("/")]);
  }

  flip(value: boolean): boolean {
    return !value;
  }

  increment(value: number): number {
    return value + 1;
  }

  otherOrientation(orientation: OrigamiSliderOrientation): OrigamiSliderOrientation {
    if (orientation === "vertical") {
      return "horizontal";
    }

    return "vertical";
  }
}

@Component({
  selector: "acceptance-slider-fixture",
  imports: [
    FormField,
    OrigamiField,
    OrigamiFieldLabel,
    OrigamiFieldDescription,
    OrigamiFieldError,
    OrigamiSlider,
    OrigamiSliderTrack,
    OrigamiSliderThumb,
    SliderStateProbe,
    ComposedSlider,
    SliderSettings,
    FactorySlider,
    ExistingSlider,
    SliderRangeFixture,
  ],
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach slider behavior
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>

    <section>
      <h2>Main</h2>
      <div
        class="slider"
        ogSlider
        #main="ogSlider"
        data-testid="main"
        [(value)]="mainValue"
        [min]="mainMin()"
        [max]="mainMax()"
        [step]="mainStep()"
        [disabled]="mainDisabled()"
        (valueChange)="mainWrites.update(increment)"
        (valueCommit)="log(mainCommits, $event, mainValue(), main.state.value())"
      >
        <div class="track" ogSliderTrack data-testid="main-track">
          <span class="track-text">Volume track</span>
          <div class="range"></div>
          @if (mainThumb()) {
            <div class="thumb" ogSliderThumb data-testid="main-thumb" aria-label="Volume">
              <span sliderStateProbe data-testid="main-probe"></span>
            </div>
          }
        </div>
      </div>
      <output data-testid="main-value">{{ mainValue() }}</output>
      <output data-testid="main-writes">{{ mainWrites() }}</output>
      <output data-testid="main-commits">{{ mainCommits().join(" ") }}</output>
      <output data-testid="main-state"
        >{{ main.state.value() }} {{ main.state.percent() }} {{ main.state.disabled() }}
        {{ main.state.dragging() }}</output
      >
      <div class="controls">
        <button
          type="button"
          data-testid="main-config-default"
          (click)="configure(undefined, undefined, 1)"
        >
          Default range
        </button>
        <button type="button" data-testid="main-config-zoom" (click)="configure(20, 185, 10)">
          20 to 185 by 10
        </button>
        <button type="button" data-testid="main-config-decimal" (click)="configure(0, 1, 0.1)">
          0 to 1 by 0.1
        </button>
        <button type="button" data-testid="main-config-equal" (click)="configure(50, 50, 1)">
          Equal bounds
        </button>
        <button type="button" data-testid="main-config-zero-step" (click)="configure(0, 100, 0)">
          Zero step
        </button>
        @for (value of writes; track $index) {
          <button
            type="button"
            [attr.data-testid]="'main-write-' + value"
            (click)="mainValue.set(value)"
          >
            Write {{ value }}
          </button>
        }
        <button type="button" data-testid="main-disable" (click)="mainDisabled.update(flip)">
          Toggle disabled
        </button>
        <button type="button" data-testid="main-thumb-toggle" (click)="mainThumb.update(flip)">
          Toggle the Thumb
        </button>
        <button type="button" data-testid="main-focus" (click)="main.focus()">Focus</button>
      </div>
    </section>

    <section dir="rtl">
      <h2>Right to left</h2>
      <div class="slider" ogSlider data-testid="rtl" [(value)]="rtlValue">
        <div class="track" ogSliderTrack data-testid="rtl-track">
          <div class="range"></div>
          <div class="thumb" ogSliderThumb data-testid="rtl-thumb" aria-label="Balance"></div>
        </div>
      </div>
      <output data-testid="rtl-value">{{ rtlValue() }}</output>
    </section>

    <section>
      <h2>Lifetime</h2>
      @if (lifetimeRoot()) {
        <div
          class="slider"
          ogSlider
          #lifetime="ogSlider"
          data-testid="lifetime"
          [(value)]="lifetimeValue"
          [disabled]="lifetimeDisabled()"
          (valueChange)="lifetimeChanged($event)"
          (valueCommit)="lifetimeCommitted($event)"
        >
          <div class="track" ogSliderTrack data-testid="lifetime-track">
            @if (lifetimeThumb()) {
              <div
                #lifetimeThumbElement
                class="thumb"
                ogSliderThumb
                data-testid="lifetime-thumb"
                aria-label="Lifetime"
              ></div>
            }
          </div>
        </div>
      }
      <output data-testid="lifetime-value">{{ lifetimeValue() }}</output>
      <output data-testid="lifetime-writes">{{ lifetimeWrites() }}</output>
      <output data-testid="lifetime-log">{{ lifetimeLog().join(" ") }}</output>
      <output data-testid="lifetime-parent-commits">{{ lifetimeParentLog().join(" ") }}</output>
      <button type="button" data-testid="lifetime-remove-thumb" (click)="lifetimeThumb.set(false)">
        Remove the Thumb
      </button>
      <button type="button" data-testid="lifetime-remove-root" (click)="lifetimeRoot.set(false)">
        Remove the slider
      </button>
      <button type="button" data-testid="lifetime-restore" (click)="restoreLifetime()">
        Restore
      </button>
      <button type="button" data-testid="lifetime-reset" (click)="resetLifetime()">Reset</button>
      <button
        type="button"
        data-testid="lifetime-destroy-on-change"
        (click)="lifetimeDestroyOnChange.set(true)"
      >
        Destroy on change
      </button>
      <button
        type="button"
        data-testid="lifetime-disable-on-change"
        (click)="lifetimeDisableOnChange.set(true)"
      >
        Disable on change
      </button>
      <button
        type="button"
        data-testid="lifetime-nest-on-change"
        (click)="lifetimeNestOnChange.set(true)"
      >
        Press a key on change
      </button>
      <button
        type="button"
        data-testid="lifetime-destroy-on-commit"
        (click)="lifetimeDestroyOnCommit.set(true)"
      >
        Destroy on commit
      </button>
    </section>

    <section>
      <h2>Normalizing caller</h2>
      <div
        class="slider"
        ogSlider
        #capped="ogSlider"
        data-testid="capped"
        [(value)]="cappedValue"
        (valueCommit)="log(cappedCommits, $event, capped.state.value(), cappedValue)"
      >
        <div class="track" ogSliderTrack data-testid="capped-track">
          <div class="range"></div>
          <div class="thumb" ogSliderThumb data-testid="capped-thumb" aria-label="Capped"></div>
        </div>
      </div>
      <output data-testid="capped-commits">{{ cappedCommits().join(" ") }}</output>
    </section>

    <section>
      <h2>Signal Forms</h2>
      <div ogField #zoomField="ogField" data-testid="zoom-field">
        <span ogFieldLabel id="zoom-label">Zoom</span>
        <div
          class="slider"
          ogSlider
          #zoom="ogSlider"
          data-testid="zoom"
          [formField]="settings.zoom"
          step="10"
          (valueCommit)="log(zoomCommits, $event, zoom.state.value())"
        >
          <div class="track" ogSliderTrack data-testid="zoom-track">
            <div class="range"></div>
            <div
              class="thumb"
              ogSliderThumb
              data-testid="zoom-thumb"
              [attr.aria-valuetext]="zoom.state.value() + '%'"
            ></div>
          </div>
        </div>
        <p ogFieldDescription id="zoom-description">From 20% to 180%.</p>
        @if (zoomField.state.errorsShown()) {
          <p ogFieldError id="zoom-error">Choose a zoom inside the range.</p>
        }
      </div>
      <output data-testid="zoom-value">{{ model().zoom }}</output>
      <output data-testid="zoom-touched">{{ settings.zoom().touched() }}</output>
      <output data-testid="zoom-commits">{{ zoomCommits().join(" ") }}</output>
      <button type="button" data-testid="zoom-write" (click)="writeZoom(250)">Write 250</button>
      <button type="button" data-testid="zoom-min" (click)="zoomMin.set(50)">Minimum 50</button>
      <button type="button" data-testid="zoom-readonly" (click)="zoomReadonly.update(flip)">
        Toggle readonly
      </button>
      <button type="button" data-testid="zoom-disabled" (click)="zoomDisabled.update(flip)">
        Toggle disabled
      </button>
      <button type="button" data-testid="zoom-focus" (click)="settings.zoom().focusBoundControl()">
        Focus the zoom control
      </button>

      <div ogField data-testid="composed-field">
        <span ogFieldLabel>Opacity</span>
        <div
          class="slider"
          composedSlider
          data-testid="composed"
          [formField]="settings.opacity"
          (valueCommit)="log(composedCommits, $event)"
        >
          <div class="track" ogSliderTrack data-testid="composed-track">
            <div class="range"></div>
            <div class="thumb" ogSliderThumb data-testid="composed-thumb"></div>
          </div>
        </div>
      </div>
      <output data-testid="composed-value">{{ model().opacity }}</output>
      <output data-testid="composed-touched">{{ settings.opacity().touched() }}</output>
      <output data-testid="composed-commits">{{ composedCommits().join(" ") }}</output>
      <button
        type="button"
        data-testid="composed-focus"
        (click)="settings.opacity().focusBoundControl()"
      >
        Focus the opacity control
      </button>
      <button type="button" data-testid="composed-readonly" (click)="opacityReadonly.update(flip)">
        Toggle readonly
      </button>
    </section>

    <section sliderSettings #replaced="sliderSettings">
      <h2>Options replacement</h2>
      <div
        class="slider"
        factorySlider
        data-testid="factory"
        [value]="0"
        [min]="0"
        [max]="1000"
        [step]="1"
        (valueChange)="factoryOutputs.update(increment)"
        (valueCommit)="log(factoryCommits, $event, replaced.value())"
      >
        <div class="track" ogSliderTrack data-testid="factory-track">
          <div class="range"></div>
          <div
            class="thumb"
            ogSliderThumb
            data-testid="factory-thumb"
            aria-label="Factory"
            (focus)="disableOnFocus(replaced)"
          >
            <span sliderStateProbe data-testid="factory-probe"></span>
          </div>
        </div>
      </div>
      <output data-testid="factory-value">{{ replaced.value() }}</output>
      <output data-testid="factory-outputs">{{ factoryOutputs() }}</output>
      <output data-testid="factory-commits">{{ factoryCommits().join(" ") }}</output>
      <button type="button" data-testid="factory-disable" (click)="replaced.disabled.update(flip)">
        Toggle disabled
      </button>
      <button
        type="button"
        data-testid="factory-readonly-on-focus"
        (click)="replaced.disableOnFocus.set(true)"
      >
        Disable on focus
      </button>
      <button
        type="button"
        data-testid="factory-vertical"
        (click)="replaced.orientation.set('vertical')"
      >
        Make vertical
      </button>

      <div class="slider" existingSlider #existing="existingSlider" data-testid="existing">
        <div class="track" ogSliderTrack data-testid="existing-track">
          <div class="range"></div>
          <div class="thumb" ogSliderThumb data-testid="existing-thumb" aria-label="Existing">
            <span sliderStateProbe data-testid="existing-probe"></span>
          </div>
        </div>
      </div>
      <output data-testid="existing-value">{{ existing.value() }}</output>
      <button type="button" data-testid="existing-disable" (click)="existing.disabled.update(flip)">
        Toggle disabled
      </button>
    </section>

    <section>
      <h2>Cardinality</h2>
      @if (duplicateThumb()) {
        <div class="slider" ogSlider data-testid="duplicate-thumb">
          <div class="track" ogSliderTrack>
            <div class="thumb" ogSliderThumb aria-label="First"></div>
            <div class="thumb" ogSliderThumb aria-label="Second"></div>
          </div>
        </div>
      }
      @if (duplicateTrack()) {
        <div class="slider" ogSlider data-testid="duplicate-track">
          <div class="track" ogSliderTrack></div>
          <div class="track" ogSliderTrack></div>
        </div>
      }
      <button type="button" data-testid="mount-duplicate-thumb" (click)="duplicateThumb.set(true)">
        Mount two Thumbs
      </button>
      <button type="button" data-testid="mount-duplicate-track" (click)="duplicateTrack.set(true)">
        Mount two Tracks
      </button>
    </section>

    <section>
      <h2>Vertical</h2>
      <!-- A horizontal scroller, so a sideways touch on the vertical Track has something to pan. -->
      <div class="pan" data-testid="vertical-pan">
        <div
          class="slider vertical"
          ogSlider
          #vertical="ogSlider"
          data-testid="vertical"
          [(value)]="verticalValue"
          [orientation]="verticalOrientation()"
          (valueChange)="verticalWrites.update(increment)"
          (valueCommit)="log(verticalCommits, $event, verticalValue(), vertical.state.value())"
        >
          <div
            class="track"
            ogSliderTrack
            data-testid="vertical-track"
            [class.collapsed]="verticalCollapsed()"
          >
            <div class="range"></div>
            <div class="thumb" ogSliderThumb data-testid="vertical-thumb" aria-label="Level"></div>
          </div>
        </div>
        <div class="pan-room"></div>
      </div>
      <output data-testid="vertical-value">{{ verticalValue() }}</output>
      <output data-testid="vertical-writes">{{ verticalWrites() }}</output>
      <output data-testid="vertical-commits">{{ verticalCommits().join(" ") }}</output>
      <output data-testid="vertical-state">{{ vertical.state.orientation() }}</output>
      <button
        type="button"
        data-testid="vertical-orientation"
        (click)="verticalOrientation.update(otherOrientation)"
      >
        Toggle orientation
      </button>
      <button
        type="button"
        data-testid="vertical-collapse"
        (click)="verticalCollapsed.update(flip)"
      >
        Toggle a zero-height Track
      </button>
    </section>

    <section dir="rtl">
      <h2>Vertical, right to left</h2>
      <div
        class="slider vertical"
        ogSlider
        data-testid="vertical-rtl"
        orientation="vertical"
        [(value)]="verticalRtlValue"
        (valueChange)="verticalRtlWrites.update(increment)"
        (valueCommit)="log(verticalRtlCommits, $event, verticalRtlValue())"
      >
        <div class="track" ogSliderTrack data-testid="vertical-rtl-track">
          <div class="range"></div>
          <div class="thumb" ogSliderThumb data-testid="vertical-rtl-thumb" aria-label="Pan"></div>
        </div>
      </div>
      <output data-testid="vertical-rtl-value">{{ verticalRtlValue() }}</output>
      <output data-testid="vertical-rtl-writes">{{ verticalRtlWrites() }}</output>
      <output data-testid="vertical-rtl-commits">{{ verticalRtlCommits().join(" ") }}</output>
    </section>

    <acceptance-slider-range />
  `,
  styles: `
    section {
      margin-block: 24px;
    }

    .slider {
      margin-inline: 80px;
    }

    .track {
      position: relative;
      inline-size: 400px;
      block-size: 24px;
      border-radius: 12px;
      background: #333333;
      touch-action: pan-y;
    }

    .track-text {
      position: absolute;
      inset-inline-start: 160px;
      font-size: 10px;
      line-height: 24px;
    }

    .range {
      position: absolute;
      inset-block: 0;
      inset-inline-start: 0;
      inline-size: var(--og-slider-percent);
      border-radius: 12px;
      background: #3b82f6;
    }

    .thumb {
      position: absolute;
      inset-block-start: 2px;
      inset-inline-start: var(--og-slider-percent);
      inline-size: 20px;
      block-size: 20px;
      margin-inline-start: -10px;
      border-radius: 50%;
      background: #eeeeee;
    }

    .thumb:focus-visible {
      outline: 2px solid #93c5fd;
      outline-offset: 2px;
    }

    .pan {
      display: flex;
      inline-size: 600px;
      /* Room for the Thumb when the Track collapses to zero height, so it can still be grabbed. */
      min-block-size: 440px;
      overflow-x: auto;
    }

    .pan-room {
      flex: none;
      inline-size: 1200px;
    }

    .vertical .track {
      inline-size: 24px;
      block-size: 400px;
      touch-action: pan-x;
    }

    .vertical .track.collapsed {
      block-size: 0;
    }

    .vertical .range {
      inset-block: auto 0;
      inset-inline: 0;
      inline-size: auto;
      block-size: var(--og-slider-percent);
    }

    .vertical .thumb {
      inset-block-start: auto;
      inset-block-end: var(--og-slider-percent);
      inset-inline-start: 2px;
      margin-inline-start: 0;
      margin-block-end: -10px;
    }

    .controls {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
    }
  `,
})
export class SliderFixture {
  readonly attached = signal(false);
  readonly writes = [7.3, 150, -5, Number.NaN, 40, 0.3];
  readonly mainValue = signal(40);
  readonly mainMin = signal<number | undefined>(undefined);
  readonly mainMax = signal<number | undefined>(undefined);
  readonly mainStep = signal(1);
  readonly mainDisabled = signal(false);
  readonly mainThumb = signal(true);
  readonly mainWrites = signal(0);
  readonly mainCommits = signal<string[]>([]);
  readonly rtlValue = signal(40);
  readonly verticalValue = signal(40);
  readonly verticalOrientation = signal<OrigamiSliderOrientation>("vertical");
  readonly verticalCollapsed = signal(false);
  readonly verticalWrites = signal(0);
  readonly verticalCommits = signal<string[]>([]);
  readonly verticalRtlValue = signal(40);
  readonly verticalRtlWrites = signal(0);
  readonly verticalRtlCommits = signal<string[]>([]);
  readonly lifetimeRoot = signal(true);
  readonly lifetimeThumb = signal(true);
  readonly lifetimeValue = signal(40);
  readonly lifetimeWrites = signal(0);
  readonly lifetimeDisabled = signal(false);
  /** `change:<value>`, `handled:<value>` and `commit:<value>` from lifetime's own handlers, in order. */
  readonly lifetimeLog = signal<string[]>([]);
  /** Lifetime's State commits through a subscription the fixture owns, so it outlives the root. */
  readonly lifetimeParentLog = signal<string[]>([]);
  readonly lifetimeDestroyOnChange = signal(false);
  readonly lifetimeDisableOnChange = signal(false);
  readonly lifetimeNestOnChange = signal(false);
  readonly lifetimeDestroyOnCommit = signal(false);
  readonly cappedCommits = signal<string[]>([]);
  readonly zoomCommits = signal<string[]>([]);
  readonly composedCommits = signal<string[]>([]);
  readonly factoryCommits = signal<string[]>([]);
  readonly zoomMin = signal(20);
  readonly zoomReadonly = signal(false);
  readonly zoomDisabled = signal(false);
  readonly opacityReadonly = signal(false);
  readonly factoryOutputs = signal(0);
  readonly duplicateThumb = signal(false);
  readonly duplicateTrack = signal(false);
  readonly model = signal({ zoom: 100, opacity: 30 });
  readonly settings = form(this.model, (path) => {
    min(path.zoom, () => this.zoomMin());
    max(path.zoom, 180);
    readonly(path.zoom, () => this.zoomReadonly());
    disabled(path.zoom, () => this.zoomDisabled());
    readonly(path.opacity, () => this.opacityReadonly());
  });

  readonly #changeDetector = inject(ChangeDetectorRef);
  readonly #host: HTMLElement = inject(ElementRef).nativeElement;
  private readonly lifetime = viewChild<OrigamiSlider>("lifetime");
  private readonly lifetimeThumbElement = viewChild("lifetimeThumbElement", { read: ElementRef });
  /** A normalizing caller: its setter keeps at most 40, and an unchanged value never feeds back. */
  #capped = 40;
  /** How many of lifetime's change handlers are running; only the outermost acts. */
  #lifetimeChanges = 0;

  get cappedValue(): number {
    return this.#capped;
  }

  set cappedValue(value: number) {
    this.#capped = Math.min(value, 40);
  }

  constructor() {
    const destroyRef = inject(DestroyRef);
    let subscribed: OrigamiSlider | undefined;

    // Subscribes once per mounted lifetime root, for the fixture's lifetime, not the root's.
    effect(() => {
      const slider = this.lifetime();

      if (slider === undefined || slider === subscribed) {
        return;
      }

      subscribed = slider;
      slider.state.valueCommit.pipe(takeUntilDestroyed(destroyRef)).subscribe({
        next: (payload) =>
          this.lifetimeParentLog.update((entries) => [...entries, `commit:${payload}`]),
        complete: () => this.lifetimeParentLog.update((entries) => [...entries, "complete"]),
      });
    });
  }

  /** Appends the commit's payload and the values given, `/`-separated, read inside the handler. */
  log(entries: WritableSignal<string[]>, ...parts: unknown[]): void {
    const entry = parts.join("/");

    entries.update((list) => [...list, entry]);
    // Written synchronously, so a case can tell when a commit ran without waiting for a render.
    this.#host.setAttribute("data-last-commit", entry);
  }

  lifetimeChanged(value: number): void {
    this.lifetimeWrites.update((count) => count + 1);
    this.#append(`change:${value}`);

    if (this.#lifetimeChanges > 0) {
      return;
    }

    this.#lifetimeChanges++;

    try {
      if (this.lifetimeNestOnChange()) {
        this.lifetimeNestOnChange.set(false);
        this.lifetimeThumbElement()?.nativeElement.dispatchEvent(
          new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }),
        );
      }

      if (this.lifetimeDestroyOnChange()) {
        this.lifetimeDestroyOnChange.set(false);
        this.lifetimeRoot.set(false);
        this.#changeDetector.detectChanges();
        this.#append(`handled:${value}`);
      }

      if (this.lifetimeDisableOnChange()) {
        this.lifetimeDisableOnChange.set(false);
        this.lifetimeDisabled.set(true);
        this.#changeDetector.detectChanges();
        this.#append(`handled:${value}`);
      }
    } finally {
      this.#lifetimeChanges--;
    }
  }

  lifetimeCommitted(value: number): void {
    this.#append(`commit:${value}`);

    if (this.lifetimeDestroyOnCommit()) {
      this.lifetimeDestroyOnCommit.set(false);
      this.lifetimeRoot.set(false);
      this.#changeDetector.detectChanges();
    }
  }

  resetLifetime(): void {
    this.lifetimeRoot.set(true);
    this.lifetimeThumb.set(true);
    this.lifetimeDisabled.set(false);
    this.lifetimeValue.set(40);
    this.lifetimeDestroyOnChange.set(false);
    this.lifetimeDisableOnChange.set(false);
    this.lifetimeNestOnChange.set(false);
    this.lifetimeDestroyOnCommit.set(false);
    this.lifetimeLog.set([]);
    this.lifetimeParentLog.set([]);
  }

  #append(entry: string): void {
    this.lifetimeLog.update((entries) => [...entries, entry]);
  }

  flip(value: boolean): boolean {
    return !value;
  }

  otherOrientation(orientation: OrigamiSliderOrientation): OrigamiSliderOrientation {
    if (orientation === "vertical") {
      return "horizontal";
    }

    return "vertical";
  }

  increment(value: number): number {
    return value + 1;
  }

  configure(lowest: number | undefined, highest: number | undefined, step: number): void {
    this.mainMin.set(lowest);
    this.mainMax.set(highest);
    this.mainStep.set(step);
  }

  restoreLifetime(): void {
    this.lifetimeRoot.set(true);
    this.lifetimeThumb.set(true);
  }

  writeZoom(value: number): void {
    this.model.update((model) => ({ ...model, zoom: value }));
  }

  /** The armed Thumb focus listener: disables the slider synchronously, before the press goes on. */
  disableOnFocus(settings: SliderSettings): void {
    if (settings.disableOnFocus()) {
      settings.disableOnFocus.set(false);
      settings.disabled.set(true);
    }
  }
}
