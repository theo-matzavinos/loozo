import { isPlatformBrowser } from "@angular/common";
import {
  Component,
  PLATFORM_ID,
  PendingTasks,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from "@angular/core";
import type { WritableSignal } from "@angular/core";
import {
  FormField,
  disabled,
  form,
  readonly as readonlyRule,
  required,
} from "@angular/forms/signals";
import {
  OrigamiColor,
  OrigamiColorPicker,
  OrigamiColorSlider,
  OrigamiColorSliderThumb,
  OrigamiColorSliderTrack,
} from "@loozo/origami-ui/color";
import type { OrigamiColorChannel } from "@loozo/origami-ui/color";
import {
  OrigamiField,
  OrigamiFieldDescription,
  OrigamiFieldError,
  OrigamiFieldLabel,
} from "@loozo/origami-ui/field";
import {
  ColorExistingSlider,
  ColorFactoryPicker,
  ColorLiveSlider,
  ReplacementColor,
  describeColor,
} from "./color-composer.js";
import { ColorLifetimes } from "./color-lifetimes.js";

// CP5–CP24. Every horizontal Track is 360 CSS px wide and 24 px tall, so one hue degree is one
// pixel, with a 20 px Thumb centred on `--og-slider-percent` by `margin-inline-start: -10px`;
// the vertical Track is 360 px tall. `picker` is a Field "Accent" with a Description and an Error
// shown while the Field shows errors, whose `ogColorPicker` has `[formField]` on a field holding
// `hsb(210 70% 40%)` under `required()` and toggled `readonly()` and `disabled()` rules, with hue,
// saturation (its own `disabled` toggled), brightness and opacity sliders; the hue slider logs its
// own `valueCommit` and `touch`, which must stay silent. `standalone` is a Field "Hue" whose
// `ogColorSlider` has `[formField]` on a field holding `hsb(210 70% 40%)` with a toggled
// `readonly()` rule. `nullable` is a picker `[(value)]` null with hue and opacity sliders.
// `hsl` is a picker `[(value)]` `hsl(210 80% 100%)` with lightness, HSL saturation and opacity
// sliders. `rtl` is a standalone saturation slider in a `dir="rtl"` section and `vertical` a
// standalone vertical brightness slider. `first` is a picker whose first slider is disabled
// and holds a button calling the picker's `focus()`. `unfocusable` is a picker whose hue part's
// Thumb is hidden and whose saturation part has no Thumb, each holding such a button. `live` is a
// picker whose hue part is color-composer.ts's live slider, disabled by script. color-lifetimes.ts
// mounts a hue Thumb whose view is destroyed before it registers, then a replacement, and reorders
// a picker's sliders after they register.
// `text` (an RGB `#3366ff`) and `text-null` (null) have a `valueText` function printing the
// colour's own value of the channel and its space. `server` is a picker on a field readonly only
// while the server renders; `authored` an unbound picker whose hue Thumb authors `aria-readonly`
// and `aria-invalid`. `part` is a picker whose hue part is toggled and whose saturation part stays;
// the hue part's State `valueCommit` is logged to `part-events`, the picker's to `part-commits`. `invalid` mounts a hue slider in `rgb` on demand.
// `factory` and `existing` are color-composer.ts's composers. Commit logs are read inside the
// handler: `payload/value`. In the browser `window.colorFixture` is this fixture. With
// `?hold-stability`, a browser-only pending task holds eager replay until
// `window.colorReleaseStability()`.

type Flag =
  | "readonly"
  | "disabled"
  | "saturationDisabled"
  | "standaloneReadonly"
  | "invalidShown"
  | "factoryDisabled"
  | "partShown"
  | "unfocusableThumbShown";

type Log =
  | "picker"
  | "pickerHueOwn"
  | "standalone"
  | "nullable"
  | "hsl"
  | "rtl"
  | "vertical"
  | "factory"
  | "existing"
  | "part";

const initial = OrigamiColor.hsb(210, 70, 40);

@Component({
  selector: "acceptance-color-fixture",
  host: { "[attr.data-client-rendered]": "clientRendered" },
  imports: [
    ColorExistingSlider,
    ColorLifetimes,
    ColorLiveSlider,
    ColorFactoryPicker,
    FormField,
    OrigamiColorPicker,
    OrigamiColorSlider,
    OrigamiColorSliderThumb,
    OrigamiColorSliderTrack,
    OrigamiField,
    OrigamiFieldDescription,
    OrigamiFieldError,
    OrigamiFieldLabel,
  ],
  providers: [{ provide: ReplacementColor, useExisting: ColorFixture }],
  styles: `
    :host {
      display: block;
      color-scheme: dark;
      background: #151820;
      color: #eef0f6;
      font:
        1rem/1.45 system-ui,
        sans-serif;
      padding: 1rem;
    }
    [ogColorSlider] {
      margin-block: 12px;
    }
    [ogColorSliderTrack] {
      position: relative;
      inline-size: 360px;
      block-size: 24px;
      border-radius: 4px;
      background: linear-gradient(to right in srgb, var(--og-color-slider-stops));
      touch-action: pan-y;
      forced-color-adjust: none;
    }
    [dir="rtl"] [ogColorSliderTrack] {
      background: linear-gradient(to left in srgb, var(--og-color-slider-stops));
    }
    [ogColorSliderThumb] {
      position: absolute;
      inset-block-start: 2px;
      inset-inline-start: var(--og-slider-percent);
      margin-inline-start: -10px;
      inline-size: 20px;
      block-size: 20px;
      box-sizing: border-box;
      border: 2px solid #fff;
      border-radius: 50%;
      background: var(--og-color);
    }
    [ogColorSliderThumb]:focus-visible {
      outline: 2px solid #ffce63;
      outline-offset: 2px;
    }
    .vertical [ogColorSliderTrack] {
      inline-size: 24px;
      block-size: 360px;
      background: linear-gradient(to top in srgb, var(--og-color-slider-stops));
      touch-action: pan-x;
    }
    .vertical [ogColorSliderThumb] {
      inset-block-start: auto;
      inset-inline-start: 2px;
      inset-block-end: var(--og-slider-percent);
      margin-inline-start: 0;
      margin-block-end: -10px;
    }
    [ogColorPicker] {
      padding: 4px;
      border-radius: 6px;
      outline: 1px solid #3a4152;
    }
    .swatch {
      display: inline-block;
      inline-size: 40px;
      block-size: 24px;
      background: var(--og-color);
    }
    output {
      display: block;
    }
  `,
  template: `
    <h1>Color</h1>
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach color behavior
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>

    <section>
      <h2>Picker</h2>
      <button type="button" data-testid="picker-before">Before the picker</button>
      <div ogField #pickerField="ogField">
        <span ogFieldLabel id="picker-label" data-testid="picker-label">Accent</span>
        <p ogFieldDescription id="picker-description">Pick a brand accent.</p>
        <div
          ogColorPicker
          #picker="ogColorPicker"
          [formField]="pickerForm.accent"
          data-testid="picker"
          (valueCommit)="log('picker', $event, pickerModel().accent)"
          (touch)="pickerTouches.update(increment)"
        >
          <span class="swatch" data-testid="picker-swatch"></span>
          <div
            ogColorSlider
            channel="hue"
            data-testid="picker-hue"
            (valueCommit)="log('pickerHueOwn', $event, null)"
            (touch)="pickerHueOwnTouches.update(increment)"
          >
            <div ogColorSliderTrack data-testid="picker-hue-track">
              <div ogColorSliderThumb aria-label="Hue" data-testid="picker-hue-thumb"></div>
            </div>
          </div>
          <div
            ogColorSlider
            channel="saturation"
            [disabled]="flags.saturationDisabled()"
            data-testid="picker-saturation"
          >
            <div ogColorSliderTrack data-testid="picker-saturation-track">
              <div
                ogColorSliderThumb
                aria-label="Saturation"
                data-testid="picker-saturation-thumb"
              ></div>
            </div>
          </div>
          <div ogColorSlider channel="brightness" data-testid="picker-brightness">
            <div ogColorSliderTrack data-testid="picker-brightness-track">
              <div
                ogColorSliderThumb
                aria-label="Brightness"
                data-testid="picker-brightness-thumb"
              ></div>
            </div>
          </div>
          <div ogColorSlider channel="alpha" data-testid="picker-alpha">
            <div ogColorSliderTrack data-testid="picker-alpha-track">
              <div ogColorSliderThumb aria-label="Opacity" data-testid="picker-alpha-thumb"></div>
            </div>
          </div>
        </div>
        @if (pickerField.state.errorsShown()) {
          <span ogFieldError id="picker-error" data-testid="picker-error">Pick a colour.</span>
        }
      </div>
      <button type="button" data-testid="picker-after">After the picker</button>
      <output data-testid="picker-value">{{ describe(pickerModel().accent) }}</output>
      <output data-testid="picker-commits">{{ logs.picker().join(" ") }}</output>
      <output data-testid="picker-hue-own-commits">{{ logs.pickerHueOwn().join(" ") }}</output>
      <output data-testid="picker-hue-own-touches">{{ pickerHueOwnTouches() }}</output>
      <output data-testid="picker-touches">{{ pickerTouches() }}</output>
      <output data-testid="picker-touched">{{ pickerForm.accent().touched() }}</output>
      <output
        data-testid="picker-state"
        [attr.data-value]="describe(picker.state.value())"
        [attr.data-disabled]="picker.state.disabled()"
        [attr.data-readonly]="picker.state.readonly()"
        [attr.data-invalid]="picker.state.invalid()"
      ></output>
      <button type="button" data-testid="picker-toggle-readonly" (click)="toggle('readonly')">
        Toggle readonly
      </button>
      <button type="button" data-testid="picker-toggle-disabled" (click)="toggle('disabled')">
        Toggle disabled
      </button>
      <button
        type="button"
        data-testid="picker-toggle-saturation"
        (click)="toggle('saturationDisabled')"
      >
        Toggle saturation disabled
      </button>
      <button type="button" data-testid="picker-external" (click)="setAccent(external)">
        Write an external colour
      </button>
      <button type="button" data-testid="picker-abc" (click)="setAccent(abc)">Write #abc</button>
      <button type="button" data-testid="picker-065" (click)="setAccent(green)">Write #065</button>
      <button type="button" data-testid="picker-near-opaque" (click)="setAccent(nearOpaque)">
        Write a near-opaque colour
      </button>
      <button type="button" data-testid="picker-null" (click)="setAccent(null)">Write null</button>
      <button type="button" data-testid="picker-reset" (click)="resetPicker()">Reset</button>
      <button
        type="button"
        data-testid="picker-focus"
        (click)="pickerForm.accent().focusBoundControl()"
      >
        Focus the bound control
      </button>
    </section>

    <section>
      <h2>Standalone</h2>
      <div ogField>
        <span ogFieldLabel id="standalone-label">Hue</span>
        <p ogFieldDescription id="standalone-description">The colour's hue.</p>
        <div
          ogColorSlider
          #standalone="ogColorSlider"
          channel="hue"
          [formField]="standaloneForm.hue"
          data-testid="standalone"
          (valueCommit)="log('standalone', $event, standaloneModel().hue)"
          (touch)="standaloneTouches.update(increment)"
        >
          <div ogColorSliderTrack data-testid="standalone-track">
            <div ogColorSliderThumb data-testid="standalone-thumb"></div>
          </div>
        </div>
      </div>
      <output data-testid="standalone-value">{{ describe(standaloneModel().hue) }}</output>
      <output data-testid="standalone-commits">{{ logs.standalone().join(" ") }}</output>
      <output data-testid="standalone-touches">{{ standaloneTouches() }}</output>
      <output data-testid="standalone-touched">{{ standaloneForm.hue().touched() }}</output>
      <output
        data-testid="standalone-state"
        [attr.data-value]="describe(standalone.state.value())"
        [attr.data-channel]="standalone.state.channel()"
        [attr.data-space]="standalone.state.space()"
        [attr.data-channel-value]="standalone.state.channelValue()"
        [attr.data-disabled]="standalone.state.disabled()"
        [attr.data-orientation]="standalone.state.orientation()"
        [attr.data-dragging]="standalone.state.dragging()"
      ></output>
      <button
        type="button"
        data-testid="standalone-toggle-readonly"
        (click)="toggle('standaloneReadonly')"
      >
        Toggle readonly
      </button>
    </section>

    <section>
      <h2>Null</h2>
      <div
        ogColorPicker
        [(value)]="values.nullable"
        data-testid="nullable"
        (valueCommit)="log('nullable', $event, values.nullable())"
      >
        <div ogColorSlider channel="hue" data-testid="nullable-hue">
          <div ogColorSliderTrack data-testid="nullable-hue-track">
            <div ogColorSliderThumb aria-label="Hue" data-testid="nullable-hue-thumb"></div>
          </div>
        </div>
        <div ogColorSlider channel="alpha" data-testid="nullable-alpha">
          <div ogColorSliderTrack data-testid="nullable-alpha-track">
            <div ogColorSliderThumb aria-label="Opacity" data-testid="nullable-alpha-thumb"></div>
          </div>
        </div>
      </div>
      <output data-testid="nullable-value">{{ describe(values.nullable()) }}</output>
      <output data-testid="nullable-commits">{{ logs.nullable().join(" ") }}</output>
    </section>

    <section>
      <h2>HSL</h2>
      <div
        ogColorPicker
        [(value)]="values.hsl"
        data-testid="hsl"
        (valueCommit)="log('hsl', $event, values.hsl())"
      >
        <div ogColorSlider channel="lightness" data-testid="hsl-lightness">
          <div ogColorSliderTrack data-testid="hsl-lightness-track">
            <div ogColorSliderThumb aria-label="Lightness" data-testid="hsl-lightness-thumb"></div>
          </div>
        </div>
        <div ogColorSlider channel="saturation" space="hsl" data-testid="hsl-saturation">
          <div ogColorSliderTrack data-testid="hsl-saturation-track">
            <div
              ogColorSliderThumb
              aria-label="Saturation"
              data-testid="hsl-saturation-thumb"
            ></div>
          </div>
        </div>
        <div ogColorSlider channel="alpha" data-testid="hsl-alpha">
          <div ogColorSliderTrack data-testid="hsl-alpha-track">
            <div ogColorSliderThumb aria-label="Opacity" data-testid="hsl-alpha-thumb"></div>
          </div>
        </div>
      </div>
      <output data-testid="hsl-value">{{ describe(values.hsl()) }}</output>
      <output data-testid="hsl-commits">{{ logs.hsl().join(" ") }}</output>
    </section>

    <section dir="rtl">
      <h2>Right to left</h2>
      <div
        ogColorSlider
        channel="saturation"
        [(value)]="values.rtl"
        data-testid="rtl"
        (valueCommit)="log('rtl', $event, values.rtl())"
      >
        <div ogColorSliderTrack data-testid="rtl-track">
          <div ogColorSliderThumb aria-label="Saturation" data-testid="rtl-thumb"></div>
        </div>
      </div>
      <output data-testid="rtl-value">{{ describe(values.rtl()) }}</output>
    </section>

    <section class="vertical">
      <h2>Vertical</h2>
      <div
        ogColorSlider
        channel="brightness"
        orientation="vertical"
        [(value)]="values.vertical"
        data-testid="vertical"
        (valueCommit)="log('vertical', $event, values.vertical())"
      >
        <div ogColorSliderTrack data-testid="vertical-track">
          <div ogColorSliderThumb aria-label="Brightness" data-testid="vertical-thumb"></div>
        </div>
      </div>
      <output data-testid="vertical-value">{{ describe(values.vertical()) }}</output>
      <output data-testid="vertical-commits">{{ logs.vertical().join(" ") }}</output>
    </section>

    <section>
      <h2>First part disabled</h2>
      <div ogColorPicker #first="ogColorPicker" [(value)]="values.first" data-testid="first">
        <div ogColorSlider channel="hue" disabled data-testid="first-hue">
          <div ogColorSliderTrack>
            <div ogColorSliderThumb aria-label="Hue" data-testid="first-hue-thumb"></div>
          </div>
          <button type="button" data-testid="first-inner-focus" (click)="first.focus()">
            Focus the picker from inside its first part
          </button>
        </div>
        <div ogColorSlider channel="alpha" data-testid="first-alpha">
          <div ogColorSliderTrack>
            <div ogColorSliderThumb aria-label="Opacity" data-testid="first-alpha-thumb"></div>
          </div>
        </div>
      </div>
      <button type="button" data-testid="first-focus" (click)="first.focus()">
        Focus the picker
      </button>
    </section>

    <section>
      <h2>A part disabled live</h2>
      <div ogColorPicker #livePicker="ogColorPicker" [(value)]="values.live">
        <div colorLiveSlider #liveSlider="colorLiveSlider" channel="hue">
          <div ogColorSliderTrack>
            <div ogColorSliderThumb aria-label="Hue" data-testid="live-hue-thumb"></div>
          </div>
        </div>
        <div ogColorSlider channel="alpha">
          <div ogColorSliderTrack>
            <div ogColorSliderThumb aria-label="Opacity" data-testid="live-alpha-thumb"></div>
          </div>
        </div>
      </div>
    </section>

    <color-lifetimes />

    <section>
      <h2>Parts without a focusable Thumb</h2>
      <div ogColorPicker #unfocusable="ogColorPicker" [(value)]="values.unfocusable">
        <div ogColorSlider channel="hue">
          <div ogColorSliderTrack>
            <div ogColorSliderThumb aria-label="Hue" hidden></div>
          </div>
          <button type="button" data-testid="hidden-thumb-focus" (click)="unfocusable.focus()">
            Focus the picker from a part whose Thumb is hidden
          </button>
        </div>
        <div ogColorSlider channel="saturation">
          <div ogColorSliderTrack>
            @if (flags.unfocusableThumbShown()) {
              <div ogColorSliderThumb aria-label="Saturation"></div>
            }
          </div>
          <button type="button" data-testid="missing-thumb-focus" (click)="unfocusable.focus()">
            Focus the picker from a part without a Thumb
          </button>
        </div>
        <div ogColorSlider channel="alpha">
          <div ogColorSliderTrack>
            <div
              ogColorSliderThumb
              aria-label="Opacity"
              data-testid="unfocusable-alpha-thumb"
            ></div>
          </div>
        </div>
      </div>
    </section>

    <section>
      <h2>Value text</h2>
      <div
        ogColorSlider
        channel="hue"
        [(value)]="values.text"
        [valueText]="hueText"
        data-testid="text"
      >
        <div ogColorSliderTrack>
          <div ogColorSliderThumb aria-label="Hue" data-testid="text-thumb"></div>
        </div>
      </div>
      <div
        ogColorSlider
        channel="hue"
        [(value)]="values.textNull"
        [valueText]="hueText"
        data-testid="text-null"
      >
        <div ogColorSliderTrack>
          <div ogColorSliderThumb aria-label="Hue" data-testid="text-null-thumb"></div>
        </div>
      </div>
    </section>

    <section>
      <h2>Part State</h2>
      <button type="button" data-testid="part-toggle" (click)="toggle('partShown')">
        Toggle the hue part
      </button>
      <div
        ogColorPicker
        [(value)]="values.part"
        data-testid="part"
        (valueCommit)="log('part', $event, values.part())"
      >
        @if (flags.partShown()) {
          <div ogColorSlider #partSlider="ogColorSlider" channel="hue">
            <div ogColorSliderTrack>
              <div ogColorSliderThumb aria-label="Hue" data-testid="part-hue-thumb"></div>
            </div>
          </div>
        }
        <div ogColorSlider channel="saturation">
          <div ogColorSliderTrack>
            <div
              ogColorSliderThumb
              aria-label="Saturation"
              data-testid="part-saturation-thumb"
            ></div>
          </div>
        </div>
      </div>
      <output data-testid="part-value">{{ describe(values.part()) }}</output>
      <output data-testid="part-events">{{ partEvents().join(" ") }}</output>
      <output data-testid="part-commits">{{ logs.part().join(" ") }}</output>
    </section>

    <section>
      <h2>Server readonly</h2>
      <div ogColorPicker [formField]="serverForm.accent" data-testid="server">
        <div ogColorSlider channel="hue">
          <div ogColorSliderTrack>
            <div ogColorSliderThumb aria-label="Hue" data-testid="server-hue-thumb"></div>
          </div>
        </div>
      </div>
      <div ogColorPicker [(value)]="values.authored" data-testid="authored">
        <div ogColorSlider channel="hue">
          <div ogColorSliderTrack>
            <div
              ogColorSliderThumb
              aria-label="Hue"
              aria-readonly="true"
              aria-invalid="true"
              data-testid="authored-hue-thumb"
            ></div>
          </div>
        </div>
      </div>
    </section>

    <section>
      <h2>Incompatible space</h2>
      <button type="button" data-testid="invalid-show" (click)="toggle('invalidShown')">
        Mount a hue slider in rgb
      </button>
      @if (flags.invalidShown()) {
        <div ogColorSlider channel="hue" space="rgb" data-testid="invalid">
          <div ogColorSliderTrack>
            <div ogColorSliderThumb aria-label="Hue" data-testid="invalid-thumb"></div>
          </div>
        </div>
      }
    </section>

    <section>
      <h2>Replaced Options</h2>
      <div
        colorFactoryPicker
        [value]="decoy"
        [disabled]="false"
        data-testid="factory"
        (valueCommit)="log('factory', $event, value())"
      >
        <div ogColorSlider channel="hue" data-testid="factory-hue">
          <div ogColorSliderTrack>
            <div ogColorSliderThumb aria-label="Hue" data-testid="factory-hue-thumb"></div>
          </div>
        </div>
      </div>
      <output data-testid="factory-value">{{ describe(value()) }}</output>
      <output data-testid="factory-commits">{{ logs.factory().join(" ") }}</output>
      <button type="button" data-testid="factory-toggle-disabled" (click)="toggleFactory()">
        Toggle disabled
      </button>
      <div
        colorExistingSlider
        #existing="colorExistingSlider"
        channel="brightness"
        data-testid="existing"
        (valueCommit)="log('existing', $event, existing.value())"
      >
        <div ogColorSliderTrack>
          <div ogColorSliderThumb aria-label="Hue" data-testid="existing-thumb"></div>
        </div>
      </div>
      <output data-testid="existing-value">{{ describe(existing.value()) }}</output>
      <output data-testid="existing-commits">{{ logs.existing().join(" ") }}</output>
    </section>
  `,
})
export class ColorFixture implements ReplacementColor {
  readonly clientRendered = isPlatformBrowser(inject(PLATFORM_ID)) || null;
  readonly #pendingTasks = inject(PendingTasks);
  readonly attached = signal(false);
  protected readonly describe = describeColor;
  protected readonly increment = (count: number): number => count + 1;
  protected readonly external = OrigamiColor.hsb(120, 50, 50);
  protected readonly decoy = OrigamiColor.rgb(0, 0, 0);
  /** RGB colours whose HSB hue converts with floating error: 210.00000000000003 and 169.99999999999997. */
  protected readonly abc = OrigamiColor.parse("#abc");
  protected readonly green = OrigamiColor.parse("#065");
  /** An alpha stored within floating error of 1 but in the space opacity writes in: not snapped. */
  protected readonly nearOpaque = OrigamiColor.hsb(210, 70, 40, 0.9999999995);
  protected readonly hueText = (color: OrigamiColor, channel: OrigamiColorChannel): string => {
    return `${channel} ${Math.round(color.get(channel))} of 360 in ${color.space}`;
  };

  readonly flags: Record<Flag, WritableSignal<boolean>> = {
    readonly: signal(false),
    disabled: signal(false),
    saturationDisabled: signal(false),
    standaloneReadonly: signal(false),
    invalidShown: signal(false),
    factoryDisabled: signal(false),
    partShown: signal(true),
    unfocusableThumbShown: signal(false),
  };
  readonly values = {
    nullable: signal<OrigamiColor | null>(null),
    hsl: signal<OrigamiColor | null>(OrigamiColor.hsl(210, 80, 100)),
    rtl: signal<OrigamiColor | null>(OrigamiColor.hsb(210, 40, 60)),
    vertical: signal<OrigamiColor | null>(OrigamiColor.hsb(210, 70, 40)),
    first: signal<OrigamiColor | null>(initial),
    text: signal<OrigamiColor | null>(OrigamiColor.parse("#3366ff")),
    textNull: signal<OrigamiColor | null>(null),
    authored: signal<OrigamiColor | null>(initial),
    part: signal<OrigamiColor | null>(initial),
    unfocusable: signal<OrigamiColor | null>(initial),
    live: signal<OrigamiColor | null>(initial),
  };
  // What the part's State `valueCommit` delivered: `next` per emission, `complete` once.
  readonly partEvents = signal<readonly string[]>([]);
  readonly partSlider = viewChild<OrigamiColorSlider>("partSlider");
  // CP12: the live part and its picker, which the test drives in one task through `colorFixture`.
  readonly liveSlider = viewChild<ColorLiveSlider>("liveSlider");
  readonly livePicker = viewChild<OrigamiColorPicker>("livePicker");
  readonly logs: Record<Log, WritableSignal<readonly string[]>> = {
    picker: signal([]),
    pickerHueOwn: signal([]),
    standalone: signal([]),
    nullable: signal([]),
    hsl: signal([]),
    rtl: signal([]),
    vertical: signal([]),
    factory: signal([]),
    existing: signal([]),
    part: signal([]),
  };
  readonly pickerTouches = signal(0);
  readonly pickerHueOwnTouches = signal(0);
  readonly standaloneTouches = signal(0);

  readonly pickerModel = signal<{ accent: OrigamiColor | null }>({ accent: initial });
  readonly pickerForm = form(this.pickerModel, (path) => {
    required(path.accent);
    readonlyRule(path.accent, () => this.flags.readonly());
    disabled(path.accent, () => this.flags.disabled());
  });

  readonly standaloneModel = signal<{ hue: OrigamiColor | null }>({ hue: initial });
  readonly standaloneForm = form(this.standaloneModel, (path) => {
    readonlyRule(path.hue, () => this.flags.standaloneReadonly());
  });

  // Readonly only while the server renders, so hydration must remove the server's aria-readonly.
  readonly serverModel = signal<{ accent: OrigamiColor | null }>({ accent: initial });
  readonly serverForm = form(this.serverModel, (path) => {
    readonlyRule(path.accent, () => !this.clientRendered);
  });

  // The factory composer's replacement Options.
  readonly value = signal<OrigamiColor | null>(OrigamiColor.hsb(0, 100, 100));
  readonly disabled = signal(false);

  constructor() {
    if (!this.clientRendered) {
      return;
    }

    (window as unknown as { colorFixture: ColorFixture }).colorFixture = this;

    effect(() => {
      const slider = this.partSlider();

      if (slider === undefined) {
        return;
      }

      untracked(() => {
        slider.state.valueCommit.subscribe({
          next: () => this.partEvents.update((events) => [...events, "next"]),
          complete: () => this.partEvents.update((events) => [...events, "complete"]),
        });
      });
    });

    const holdsStability = new URLSearchParams(location.search).has("hold-stability");

    if (holdsStability) {
      const release = this.#pendingTasks.add();

      (window as unknown as { colorReleaseStability: () => void }).colorReleaseStability = release;
    }
  }

  protected toggle(flag: Flag): void {
    this.flags[flag].update((value) => !value);
  }

  protected toggleFactory(): void {
    this.disabled.update((value) => !value);
  }

  protected setAccent(color: OrigamiColor | null): void {
    this.pickerForm.accent().value.set(color);
  }

  protected resetPicker(): void {
    this.pickerForm.accent().reset(initial);
  }

  protected log(name: Log, payload: OrigamiColor | null, value: OrigamiColor | null): void {
    this.logs[name].update((entries) => [
      ...entries,
      `${describeColor(payload)}/${describeColor(value)}`,
    ]);
  }
}
