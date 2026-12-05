import { isPlatformBrowser } from "@angular/common";
import {
  ChangeDetectorRef,
  Component,
  ElementRef,
  PLATFORM_ID,
  PendingTasks,
  computed,
  inject,
  signal,
  viewChild,
} from "@angular/core";
import type { WritableSignal } from "@angular/core";
import { EventPhase } from "@angular/core/primitives/event-dispatch";
import {
  FormField,
  disabled,
  form,
  readonly as readonlyRule,
  required,
  submit,
} from "@angular/forms/signals";
import type { FieldTree } from "@angular/forms/signals";
import {
  OrigamiColor,
  OrigamiColorField,
  OrigamiColorFieldInput,
  OrigamiColorPicker,
  OrigamiColorSlider,
  OrigamiColorSliderThumb,
  OrigamiColorSliderTrack,
  OrigamiColorSwatch,
  OrigamiColorSwatchGroup,
  OrigamiColorSwatchItem,
} from "@loozo/origami-ui/color";
import type { OrigamiColorFormat } from "@loozo/origami-ui/color";
import {
  OrigamiField,
  OrigamiFieldDescription,
  OrigamiFieldError,
  OrigamiFieldLabel,
} from "@loozo/origami-ui/field";
import {
  ColorFactoryField,
  ColorFactorySwatches,
  ColorFixedSwatch,
  ColorRenamedInput,
  ReplacementFieldColor,
} from "./color-field-composer.js";
import { describeColor } from "./color-composer.js";

// CP39–CP62. `field` is a Field "Accent" with a Description and an Error shown while the Field
// shows errors, inside a form whose submit runs Signal Forms' `submit()`; its `ogColorField` has
// `[formField]` on a field holding `hsb(210 70% 40%)` under `required()` and toggled `readonly()`
// and `disabled()` rules, a format toggled between `hexa` and `hsl`, and an Input removable on its
// own; its Input's blurs and each native submit attempt (value, error kinds, commit count) are
// logged. `nullable` is an unbound field over null in `rgb`, logging each `input`,
// `compositionend`, `blur` and Enter `keydown` its Input receives and whether replay delivered it; `rounded` one in `hsb` over
// `hsb(210 70% 50.4%)`, printing the exact brightness; `alpha` one over
// `rgb(51 102 255 / 0.5)` whose format toggles between `hexa` and `hex`. `picker` is a Field
// "Brand" whose `ogColorPicker` has `[formField]` on a required field holding `hsb(210 70% 40%)`
// with toggled readonly and disabled rules, and holds a hue slider, a removable field in `hsl`
// (its own outputs and State `valueCommit` logged; a second field mounted on demand), a removable
// swatch group of Rose and Blue (its own outputs and State `valueCommit` logged) and a preview;
// armed, the picker's `valueChange` restores `hsb(210 70% 40%)` through the picker's own model,
// blurs the field's Input, or removes the field, its Input or the swatch group, or swaps the Input
// for the second field's, rendering at once; each picker commit samples the field's State text and
// the mounted Input's text, and, armed, blurs the Input. `composer` is color-field-composer.ts's factory field over an
// `hsl(0 100% 50%)` replacement in `hsl` with the renamed Input, in a Field "Composer".
// `swatches` is a Field "Preset" whose `ogColorSwatchGroup` has `[formField]` on a required field
// holding `hsb(0 100% 100%)` with toggled rules, over a keyed list of Rose `#e11d48`, Red
// `rgb(255 0 0)`, Pure red `hsb(0 100% 100%)`, Blue `#2563eb` and a disabled Grey `#808080`; the
// list reverses, Red is removable and Blue's colour changes on demand. `swatch-composer` is the
// factory group over `hsl(225 100% 60%)` with a fixed-colour swatch and a Rose swatch. `previews`
// holds a preview of the field's value, a null preview, a null and a Rose preview inside a picker
// over `hsb(210 70% 40%)` (painted with `var(--og-color, rgb(1 2 3))`), and one with an authored
// `role`. `bad` mounts a swatch with unparseable text on demand. `theme` is the integrated
// consumer: a Field "Theme" whose form (submit attempts logged) submits a required picker over null with hue and
// brightness sliders, a field, Rose and Blue swatches and a preview. In the browser
// `window.colorFieldFixture` is this fixture. With `?hold-stability`, a browser-only pending task
// holds eager replay until `window.colorFieldReleaseStability()`.

type Log =
  | "field"
  | "fieldChanges"
  | "fieldSaves"
  | "fieldAttempts"
  | "rounded"
  | "nullable"
  | "nullableEvents"
  | "alpha"
  | "picker"
  | "pickerFieldOwn"
  | "pickerFieldState"
  | "pickerSwatchesOwn"
  | "pickerSwatchesState"
  | "pickerSamples"
  | "composer"
  | "swatches"
  | "swatchesChanges"
  | "swatchComposer"
  | "theme"
  | "themeSaves"
  | "themeAttempts";

type Flag =
  | "fieldReadonly"
  | "fieldDisabled"
  | "fieldInputShown"
  | "pickerReadonly"
  | "pickerDisabled"
  | "pickerFieldShown"
  | "pickerInputShown"
  | "pickerFieldDisabled"
  | "pickerSecondField"
  | "pickerSwatchesShown"
  | "restoreOnChange"
  | "blurOnChange"
  | "blurOnCommit"
  | "removeFieldOnChange"
  | "removeInputOnChange"
  | "swapOnChange"
  | "removeSwatchesOnChange"
  | "swatchesReadonly"
  | "swatchesDisabled"
  | "swatchesReversed"
  | "redShown"
  | "blueDarker"
  | "badShown";

const initial = OrigamiColor.hsb(210, 70, 40);
const red = OrigamiColor.hsb(0, 100, 100);

interface Preset {
  readonly key: string;
  readonly label: string;
  readonly color: OrigamiColor | string;
  readonly disabled: boolean;
}

@Component({
  selector: "acceptance-color-field-fixture",
  host: { "[attr.data-client-rendered]": "clientRendered" },
  imports: [
    ColorFactoryField,
    ColorFactorySwatches,
    ColorFixedSwatch,
    ColorRenamedInput,
    FormField,
    OrigamiColorField,
    OrigamiColorFieldInput,
    OrigamiColorPicker,
    OrigamiColorSlider,
    OrigamiColorSliderThumb,
    OrigamiColorSliderTrack,
    OrigamiColorSwatch,
    OrigamiColorSwatchGroup,
    OrigamiColorSwatchItem,
    OrigamiField,
    OrigamiFieldDescription,
    OrigamiFieldError,
    OrigamiFieldLabel,
  ],
  providers: [{ provide: ReplacementFieldColor, useExisting: ColorFieldFixture }],
  styles: `
    :host {
      display: block;
      color-scheme: dark;
      background: #151820;
      color: #eef0f6;
      font:
        16px/24px system-ui,
        sans-serif;
      padding: 16px;
    }
    h1 {
      font-size: 32px;
      line-height: 40px;
    }
    h2 {
      font-size: 20px;
      line-height: 28px;
    }
    button,
    input,
    output {
      font: inherit;
    }
    output {
      display: block;
    }
    input[aria-invalid="true"] {
      outline: 2px solid #ff8080;
    }
    [ogColorSwatchGroup] {
      display: flex;
      gap: 8px;
    }
    [ogColorSwatchItem] {
      inline-size: 32px;
      block-size: 32px;
      border: 2px solid #fff;
      border-radius: 50%;
      background: var(--og-color);
    }
    [ogColorSwatchItem][data-checked] {
      outline: 2px solid #fff;
      outline-offset: 2px;
    }
    [ogColorSwatch] {
      display: inline-block;
      inline-size: 32px;
      block-size: 32px;
      background: var(--og-color, rgb(1 2 3));
    }
    [ogColorSliderTrack] {
      position: relative;
      inline-size: 360px;
      block-size: 24px;
      background: linear-gradient(to right in srgb, var(--og-color-slider-stops));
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
  `,
  template: `
    <h1>Color field and swatches</h1>
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach colour field behavior
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>

    <section>
      <h2>Field</h2>
      <button type="button" data-testid="field-before">Before the field</button>
      <form data-testid="field-form" (submit)="submitField($event)">
        <div ogField #fieldField="ogField">
          <label ogFieldLabel id="field-label">Accent</label>
          <p ogFieldDescription id="field-description">Type a colour.</p>
          <div
            ogColorField
            #field="ogColorField"
            [format]="fieldFormat()"
            [formField]="fieldForm.color"
            data-testid="field"
            (valueChange)="changed('fieldChanges', $event)"
            (valueCommit)="log('field', $event, fieldModel().color)"
            (touch)="fieldTouches.update(increment)"
          >
            @if (flags.fieldInputShown()) {
              <input
                ogColorFieldInput
                data-testid="field-input"
                (keydown)="noteEnter($event)"
                (blur)="fieldBlurs.update(increment)"
              />
            }
          </div>
          @if (fieldField.state.errorsShown()) {
            <span ogFieldError id="field-error">Fix the colour.</span>
          }
        </div>
        <button type="submit" data-testid="field-submit">Save</button>
      </form>
      <button type="button" data-testid="field-after">After the field</button>
      <output data-testid="field-value">{{ describe(fieldModel().color) }}</output>
      <output data-testid="field-commits">{{ logs.field().join(" ") }}</output>
      <output data-testid="field-changes">{{ logs.fieldChanges().join(" ") }}</output>
      <output data-testid="field-saves">{{ logs.fieldSaves().join(" ") }}</output>
      <output data-testid="field-attempts">{{ logs.fieldAttempts().join(" ") }}</output>
      <output data-testid="field-blurs">{{ fieldBlurs() }}</output>
      <output data-testid="field-touches">{{ fieldTouches() }}</output>
      <output data-testid="field-touched">{{ fieldForm.color().touched() }}</output>
      <output data-testid="field-errors">{{ kinds(fieldForm.color) }}</output>
      <output data-testid="field-enter">{{ enterDefaults().join(" ") }}</output>
      <output
        data-testid="field-state"
        [attr.data-value]="describe(field.state.value())"
        [attr.data-text]="field.state.text()"
        [attr.data-invalid]="field.state.invalid()"
        [attr.data-disabled]="field.state.disabled()"
        [attr.data-readonly]="field.state.readonly()"
      ></output>
      <button type="button" data-testid="field-toggle-readonly" (click)="toggle('fieldReadonly')">
        Toggle readonly
      </button>
      <button type="button" data-testid="field-toggle-disabled" (click)="toggle('fieldDisabled')">
        Toggle disabled
      </button>
      <button type="button" data-testid="field-toggle-format" (click)="toggleFieldFormat()">
        Toggle the format
      </button>
      <button type="button" data-testid="field-toggle-input" (click)="toggle('fieldInputShown')">
        Toggle the Input
      </button>
      <button type="button" data-testid="field-blue" (click)="setField(blue)">
        Write rgb(51 102 255)
      </button>
      <button type="button" data-testid="field-null" (click)="setField(null)">Write null</button>
      <button type="button" data-testid="field-reset" (click)="fieldForm.color().reset(initial)">
        Reset
      </button>
      <button
        type="button"
        data-testid="field-focus"
        (click)="fieldForm.color().focusBoundControl()"
      >
        Focus the bound control
      </button>
    </section>

    <section>
      <h2>Nullable</h2>
      <div
        ogColorField
        format="rgb"
        [(value)]="nullableValue"
        (valueCommit)="log('nullable', $event, nullableValue())"
      >
        <input
          ogColorFieldInput
          aria-label="Nullable"
          data-testid="nullable-input"
          (input)="arrived($event)"
          (compositionend)="arrived($event)"
          (blur)="arrived($event)"
          (keydown)="arrived($event)"
        />
      </div>
      <output data-testid="nullable-value">{{ describe(nullableValue()) }}</output>
      <output data-testid="nullable-commits">{{ logs.nullable().join(" ") }}</output>
      <output data-testid="nullable-events">{{ logs.nullableEvents().join(" ") }}</output>
    </section>

    <section>
      <h2>Rounded</h2>
      <div
        ogColorField
        format="hsb"
        [(value)]="roundedValue"
        (valueCommit)="log('rounded', $event, roundedValue())"
      >
        <input ogColorFieldInput aria-label="Rounded" data-testid="rounded-input" />
      </div>
      <output data-testid="rounded-value">{{ roundedValue()?.get("brightness") }}</output>
      <output data-testid="rounded-commits">{{ logs.rounded().join(" ") }}</output>
    </section>

    <section>
      <h2>Alpha</h2>
      <div
        ogColorField
        [format]="alphaFormat()"
        [(value)]="alphaValue"
        (valueCommit)="log('alpha', $event, alphaValue())"
      >
        <input ogColorFieldInput aria-label="Alpha" data-testid="alpha-input" />
      </div>
      <output data-testid="alpha-value">{{ describe(alphaValue()) }}</output>
      <output data-testid="alpha-commits">{{ logs.alpha().join(" ") }}</output>
      <button type="button" data-testid="alpha-toggle-format" (click)="toggleAlphaFormat()">
        Toggle hex
      </button>
    </section>

    <section>
      <h2>In a picker</h2>
      <form data-testid="picker-form" (submit)="submitPicker($event)">
        <div ogField #pickerField="ogField">
          <span ogFieldLabel id="picker-label">Brand</span>
          <div
            ogColorPicker
            #picker="ogColorPicker"
            [formField]="pickerForm.color"
            data-testid="picker"
            (valueChange)="pickerChanged()"
            (valueCommit)="pickerCommitted($event)"
            (touch)="pickerTouches.update(increment)"
          >
            @if (flags.pickerFieldShown()) {
              <div
                ogColorField
                #pickerColorField="ogColorField"
                format="hsl"
                [disabled]="flags.pickerFieldDisabled()"
                data-testid="picker-field"
                (valueCommit)="log('pickerFieldOwn', $event, null)"
                (touch)="pickerFieldTouches.update(increment)"
              >
                @if (flags.pickerInputShown()) {
                  <input ogColorFieldInput aria-label="Brand text" data-testid="picker-input" />
                }
              </div>
              <output
                data-testid="picker-field-state"
                [attr.data-text]="pickerColorField.state.text()"
                [attr.data-invalid]="pickerColorField.state.invalid()"
                [attr.data-disabled]="pickerColorField.state.disabled()"
              ></output>
              {{ watchPickerField(pickerColorField) }}
            }
            @if (flags.pickerSecondField()) {
              <div ogColorField>
                <input
                  ogColorFieldInput
                  aria-label="Second text"
                  data-testid="picker-second-input"
                />
              </div>
            }
            <div ogColorSlider channel="hue" data-testid="picker-hue">
              <div ogColorSliderTrack>
                <div ogColorSliderThumb aria-label="Hue" data-testid="picker-hue-thumb"></div>
              </div>
            </div>
            @if (flags.pickerSwatchesShown()) {
              <div
                ogColorSwatchGroup
                #pickerSwatches="ogColorSwatchGroup"
                aria-label="Brand presets"
                data-testid="picker-swatches"
                (valueCommit)="log('pickerSwatchesOwn', $event, null)"
                (touch)="pickerSwatchesTouches.update(increment)"
              >
                <button
                  ogColorSwatchItem
                  color="#e11d48"
                  aria-label="Rose"
                  data-testid="picker-rose"
                ></button>
                <button
                  ogColorSwatchItem
                  color="hsl(225 100% 60%)"
                  aria-label="Blue"
                  data-testid="picker-blue"
                ></button>
              </div>
              {{ watchPickerSwatches(pickerSwatches) }}
            }
            <span
              ogColorSwatch
              [color]="pickerModel().color"
              aria-label="Brand colour"
              data-testid="picker-preview"
            ></span>
          </div>
        </div>
        <button type="submit" data-testid="picker-submit">Save</button>
      </form>
      <button type="button" data-testid="picker-after">After the picker</button>
      <output data-testid="picker-value">{{ describe(pickerModel().color) }}</output>
      <output data-testid="picker-commits">{{ logs.picker().join(" ") }}</output>
      <output data-testid="picker-field-own">{{ logs.pickerFieldOwn().join(" ") }}</output>
      <output data-testid="picker-field-state-log">{{ logs.pickerFieldState().join(" ") }}</output>
      <output data-testid="picker-swatches-own">{{ logs.pickerSwatchesOwn().join(" ") }}</output>
      <output data-testid="picker-swatches-state-log">{{
        logs.pickerSwatchesState().join(" ")
      }}</output>
      <output data-testid="picker-touches">{{ pickerTouches() }}</output>
      <output data-testid="picker-field-touches">{{ pickerFieldTouches() }}</output>
      <output data-testid="picker-swatches-touches">{{ pickerSwatchesTouches() }}</output>
      <output data-testid="picker-errors">{{ kinds(pickerForm.color) }}</output>
      <output data-testid="picker-saves">{{ pickerSaves().join(" ") }}</output>
      <output data-testid="picker-samples">{{ logs.pickerSamples().join(" ") }}</output>
      <output data-testid="picker-touched">{{ pickerForm.color().touched() }}</output>
      <button type="button" data-testid="picker-toggle-readonly" (click)="toggle('pickerReadonly')">
        Toggle readonly
      </button>
      <button type="button" data-testid="picker-toggle-disabled" (click)="toggle('pickerDisabled')">
        Toggle disabled
      </button>
      <button type="button" data-testid="picker-toggle-field" (click)="toggle('pickerFieldShown')">
        Toggle the field
      </button>
      <button
        type="button"
        data-testid="picker-toggle-field-disabled"
        (click)="toggle('pickerFieldDisabled')"
      >
        Toggle the field's disabled
      </button>
      <button
        type="button"
        data-testid="picker-toggle-second"
        (click)="toggle('pickerSecondField')"
      >
        Toggle a second field
      </button>
      <button
        type="button"
        data-testid="picker-toggle-swatches"
        (click)="toggle('pickerSwatchesShown')"
      >
        Toggle the swatches
      </button>
      <button
        type="button"
        data-testid="picker-arm-restore"
        (click)="flags.restoreOnChange.set(true)"
      >
        Arm restore
      </button>
      <button type="button" data-testid="picker-arm-blur" (click)="flags.blurOnChange.set(true)">
        Arm blur
      </button>
      <button
        type="button"
        data-testid="picker-arm-commit-blur"
        (click)="flags.blurOnCommit.set(true)"
      >
        Arm a blur on commit
      </button>
      <button
        type="button"
        data-testid="picker-arm-remove-field"
        (click)="flags.removeFieldOnChange.set(true)"
      >
        Arm removing the field
      </button>
      <button
        type="button"
        data-testid="picker-arm-remove-input"
        (click)="flags.removeInputOnChange.set(true)"
      >
        Arm removing the Input
      </button>
      <button type="button" data-testid="picker-arm-swap" (click)="flags.swapOnChange.set(true)">
        Arm a swap to the second field
      </button>
      <button
        type="button"
        data-testid="picker-arm-remove-swatches"
        (click)="flags.removeSwatchesOnChange.set(true)"
      >
        Arm removing the swatches
      </button>
      <button type="button" data-testid="picker-null" (click)="pickerForm.color().value.set(null)">
        Write null
      </button>
      <button type="button" data-testid="picker-reset" (click)="pickerForm.color().reset(initial)">
        Reset
      </button>
      <button
        type="button"
        data-testid="picker-focus"
        (click)="pickerForm.color().focusBoundControl()"
      >
        Focus the bound control
      </button>
    </section>

    <section>
      <h2>Composer</h2>
      <div ogField>
        <label ogFieldLabel id="composer-label">Composer</label>
        <div
          colorFactoryField
          [value]="decoy"
          [disabled]="true"
          data-testid="composer"
          (valueCommit)="log('composer', $event, value())"
        >
          <input colorRenamedInput data-testid="composer-input" />
        </div>
      </div>
      <output data-testid="composer-value">{{ describe(value()) }}</output>
      <output data-testid="composer-commits">{{ logs.composer().join(" ") }}</output>
      <button type="button" data-testid="composer-toggle-disabled" (click)="disabled.update(flip)">
        Toggle the replacement's disabled
      </button>
    </section>

    <section>
      <h2>Swatches</h2>
      <div ogField #swatchesField="ogField">
        <span ogFieldLabel id="swatches-label">Preset</span>
        <p ogFieldDescription id="swatches-description">Pick a preset.</p>
        <div
          ogColorSwatchGroup
          #swatches="ogColorSwatchGroup"
          [formField]="swatchForm.color"
          data-testid="swatches"
          (valueChange)="changed('swatchesChanges', $event)"
          (valueCommit)="log('swatches', $event, swatchModel().color)"
          (touch)="swatchTouches.update(increment)"
        >
          @for (preset of presets(); track preset.key) {
            <button
              ogColorSwatchItem
              [color]="preset.color"
              [disabled]="preset.disabled"
              [attr.aria-label]="preset.label"
              [attr.data-testid]="'swatch-' + preset.key"
            ></button>
          }
        </div>
        @if (swatchesField.state.errorsShown()) {
          <span ogFieldError id="swatches-error">Pick one.</span>
        }
      </div>
      <button type="button" data-testid="swatches-after">After the swatches</button>
      <output data-testid="swatches-value">{{ describe(swatchModel().color) }}</output>
      <output data-testid="swatches-commits">{{ logs.swatches().join(" ") }}</output>
      <output data-testid="swatches-changes">{{ logs.swatchesChanges().join(" ") }}</output>
      <output data-testid="swatches-touches">{{ swatchTouches() }}</output>
      <output
        data-testid="swatches-state"
        [attr.data-value]="describe(swatches.state.value())"
        [attr.data-disabled]="swatches.state.disabled()"
      ></output>
      <button
        type="button"
        data-testid="swatches-toggle-readonly"
        (click)="toggle('swatchesReadonly')"
      >
        Toggle readonly
      </button>
      <button
        type="button"
        data-testid="swatches-toggle-disabled"
        (click)="toggle('swatchesDisabled')"
      >
        Toggle disabled
      </button>
      <button type="button" data-testid="swatches-reverse" (click)="toggle('swatchesReversed')">
        Reverse
      </button>
      <button type="button" data-testid="swatches-toggle-red" (click)="toggle('redShown')">
        Toggle Red
      </button>
      <button type="button" data-testid="swatches-darker-blue" (click)="toggle('blueDarker')">
        Toggle a darker Blue
      </button>
      <button type="button" data-testid="swatches-blue" (click)="setSwatches(royal)">
        Write #2563eb
      </button>
      <button type="button" data-testid="swatches-rgb-red" (click)="setSwatches(rgbRed)">
        Write rgb(255 0 0)
      </button>
      <button type="button" data-testid="swatches-hsb-red" (click)="setSwatches(red)">
        Write hsb(0 100% 100%)
      </button>
      <button type="button" data-testid="swatches-unmatched" (click)="setSwatches(unmatched)">
        Write #123456
      </button>
      <button type="button" data-testid="swatches-null" (click)="setSwatches(null)">
        Write null
      </button>
      <button type="button" data-testid="swatches-reset" (click)="swatchForm.color().reset(red)">
        Reset
      </button>
      <button
        type="button"
        data-testid="swatches-focus"
        (click)="swatchForm.color().focusBoundControl()"
      >
        Focus the bound control
      </button>
    </section>

    <section>
      <h2>Swatch composer</h2>
      <div
        colorFactorySwatches
        [value]="decoy"
        [disabled]="true"
        aria-label="Composer presets"
        data-testid="swatch-composer"
        (valueCommit)="log('swatchComposer', $event, swatchValue())"
      >
        <button
          colorFixedSwatch
          color="#000000"
          aria-label="Fixed"
          data-testid="swatch-fixed"
        ></button>
        <button
          ogColorSwatchItem
          color="#e11d48"
          aria-label="Rose"
          data-testid="swatch-composer-rose"
        ></button>
      </div>
      <output data-testid="swatch-composer-value">{{ describe(swatchValue()) }}</output>
      <output data-testid="swatch-composer-commits">{{ logs.swatchComposer().join(" ") }}</output>
      <button
        type="button"
        data-testid="swatch-composer-toggle-disabled"
        (click)="swatchDisabled.update(flip)"
      >
        Toggle the replacement's disabled
      </button>
    </section>

    <section>
      <h2>Previews</h2>
      <span
        ogColorSwatch
        [color]="fieldModel().color"
        aria-label="Accent preview"
        data-testid="preview-field"
      ></span>
      <span ogColorSwatch [color]="null" aria-label="No colour" data-testid="preview-null"></span>
      <span ogColorSwatch role="presentation" color="#e11d48" data-testid="preview-role"></span>
      <div ogColorPicker [value]="initial" data-testid="preview-picker">
        <span
          ogColorSwatch
          [color]="previewColor()"
          aria-label="Inside"
          data-testid="preview-inside"
        ></span>
      </div>
      <button type="button" data-testid="preview-rose" (click)="previewColor.set('#e11d48')">
        Show Rose
      </button>
      <button type="button" data-testid="preview-clear" (click)="previewColor.set(null)">
        Show none
      </button>
    </section>

    <section>
      <h2>Bad</h2>
      <button type="button" data-testid="bad-toggle" (click)="toggle('badShown')">
        Mount a bad swatch
      </button>
      @if (flags.badShown()) {
        <div ogColorSwatchGroup aria-label="Bad">
          <button ogColorSwatchItem color="nope" aria-label="Bad" data-testid="bad-swatch"></button>
        </div>
      }
    </section>

    <section>
      <h2>Theme</h2>
      <form data-testid="theme-form" (submit)="submitTheme($event)">
        <div ogField #themeField="ogField">
          <span ogFieldLabel id="theme-label">Theme</span>
          <div
            ogColorPicker
            [formField]="themeForm.color"
            data-testid="theme"
            (valueCommit)="log('theme', $event, themeModel().color)"
            (touch)="themeTouches.update(increment)"
          >
            <div ogColorSlider channel="hue" data-testid="theme-hue-slider">
              <div ogColorSliderTrack>
                <div ogColorSliderThumb aria-label="Theme hue" data-testid="theme-hue"></div>
              </div>
            </div>
            <div ogColorSlider channel="brightness" data-testid="theme-brightness-slider">
              <div ogColorSliderTrack>
                <div
                  ogColorSliderThumb
                  aria-label="Theme brightness"
                  data-testid="theme-brightness"
                ></div>
              </div>
            </div>
            <div ogColorField>
              <input ogColorFieldInput aria-label="Theme text" data-testid="theme-input" />
            </div>
            <div ogColorSwatchGroup aria-label="Theme presets" data-testid="theme-swatches">
              <button
                ogColorSwatchItem
                color="#e11d48"
                aria-label="Rose"
                data-testid="theme-rose"
              ></button>
              <button
                ogColorSwatchItem
                color="#2563eb"
                aria-label="Blue"
                data-testid="theme-blue"
              ></button>
            </div>
            <span
              ogColorSwatch
              [color]="themeModel().color"
              aria-label="Theme colour"
              data-testid="theme-preview"
            ></span>
          </div>
          @if (themeField.state.errorsShown()) {
            <span ogFieldError id="theme-error">Pick a theme colour.</span>
          }
        </div>
        <button type="submit" data-testid="theme-submit">Save the theme</button>
      </form>
      <button type="button" data-testid="theme-after">After the theme</button>
      <output data-testid="theme-value">{{ describe(themeModel().color) }}</output>
      <output data-testid="theme-commits">{{ logs.theme().join(" ") }}</output>
      <output data-testid="theme-saves">{{ logs.themeSaves().join(" ") }}</output>
      <output data-testid="theme-attempts">{{ logs.themeAttempts().join(" ") }}</output>
      <output data-testid="theme-touches">{{ themeTouches() }}</output>
      <output data-testid="theme-touched">{{ themeForm.color().touched() }}</output>
      <output data-testid="theme-errors">{{ kinds(themeForm.color) }}</output>
      <button type="button" data-testid="theme-reset" (click)="themeForm.color().reset(null)">
        Reset
      </button>
    </section>
  `,
})
export class ColorFieldFixture implements ReplacementFieldColor {
  readonly clientRendered = isPlatformBrowser(inject(PLATFORM_ID)) || null;
  readonly attached = signal(false);
  readonly initial = initial;
  protected readonly red = red;
  protected readonly blue = OrigamiColor.rgb(51, 102, 255);
  protected readonly rgbRed = OrigamiColor.rgb(255, 0, 0);
  protected readonly royal = OrigamiColor.parse("#2563eb");
  protected readonly unmatched = OrigamiColor.parse("#123456");
  protected readonly decoy = OrigamiColor.rgb(1, 2, 3);
  protected readonly describe = describeColor;
  protected readonly increment = (value: number): number => value + 1;

  /**
   * Logs an `input`, `compositionend`, `blur` or Enter `keydown` reaching the nullable Input, and
   * whether replay sent it.
   */
  protected arrived(event: Event): void {
    if (event instanceof KeyboardEvent && event.key !== "Enter") {
      return;
    }

    const phase = event.eventPhase === EventPhase.REPLAY || event.eventPhase === Event.NONE;

    this.#append("nullableEvents", `${event.type}:${phase ? "replayed" : "live"}`);
  }
  protected readonly flip = (value: boolean): boolean => !value;

  readonly flags: Record<Flag, WritableSignal<boolean>> = {
    fieldReadonly: signal(false),
    fieldDisabled: signal(false),
    fieldInputShown: signal(true),
    pickerReadonly: signal(false),
    pickerDisabled: signal(false),
    pickerFieldShown: signal(true),
    pickerInputShown: signal(true),
    pickerFieldDisabled: signal(false),
    pickerSecondField: signal(false),
    pickerSwatchesShown: signal(true),
    restoreOnChange: signal(false),
    blurOnChange: signal(false),
    blurOnCommit: signal(false),
    removeFieldOnChange: signal(false),
    removeInputOnChange: signal(false),
    swapOnChange: signal(false),
    removeSwatchesOnChange: signal(false),
    swatchesReadonly: signal(false),
    swatchesDisabled: signal(false),
    swatchesReversed: signal(false),
    redShown: signal(true),
    blueDarker: signal(false),
    badShown: signal(false),
  };
  readonly logs: Record<Log, WritableSignal<readonly string[]>> = {
    field: signal([]),
    fieldChanges: signal([]),
    fieldSaves: signal([]),
    fieldAttempts: signal([]),
    rounded: signal([]),
    nullable: signal([]),
    nullableEvents: signal([]),
    alpha: signal([]),
    picker: signal([]),
    pickerFieldOwn: signal([]),
    pickerFieldState: signal([]),
    pickerSwatchesOwn: signal([]),
    pickerSwatchesState: signal([]),
    pickerSamples: signal([]),
    composer: signal([]),
    swatches: signal([]),
    swatchesChanges: signal([]),
    swatchComposer: signal([]),
    theme: signal([]),
    themeSaves: signal([]),
    themeAttempts: signal([]),
  };

  readonly fieldFormat = signal<OrigamiColorFormat>("hexa");
  readonly fieldModel = signal<{ color: OrigamiColor | null }>({ color: initial });
  readonly fieldForm = form(this.fieldModel, (path) => {
    required(path.color);
    readonlyRule(path.color, () => this.flags.fieldReadonly());
    disabled(path.color, () => this.flags.fieldDisabled());
  });
  protected readonly fieldTouches = signal(0);
  protected readonly enterDefaults = signal<readonly string[]>([]);
  protected readonly fieldBlurs = signal(0);

  readonly nullableValue = signal<OrigamiColor | null>(null);
  /** Brightness 50.4 shows as 50% in `hsb`: re-parsing the shown text would write another grey. */
  readonly roundedValue = signal<OrigamiColor | null>(OrigamiColor.hsb(210, 70, 50.4));
  readonly alphaValue = signal<OrigamiColor | null>(OrigamiColor.rgb(51, 102, 255, 0.5));
  readonly alphaFormat = signal<OrigamiColorFormat>("hexa");

  readonly pickerModel = signal<{ color: OrigamiColor | null }>({ color: initial });
  readonly pickerForm = form(this.pickerModel, (path) => {
    required(path.color);
    readonlyRule(path.color, () => this.flags.pickerReadonly());
    disabled(path.color, () => this.flags.pickerDisabled());
  });
  protected readonly pickerTouches = signal(0);
  protected readonly pickerFieldTouches = signal(0);
  protected readonly pickerSwatchesTouches = signal(0);
  protected readonly pickerSaves = signal<readonly string[]>([]);
  readonly picker = viewChild.required<OrigamiColorPicker>("picker");
  readonly pickerColorField = viewChild<OrigamiColorField>("pickerColorField");
  readonly #watchedField = new WeakSet<OrigamiColorField>();
  readonly #watchedSwatches = new WeakSet<OrigamiColorSwatchGroup>();

  // ReplacementFieldColor: the composer field's and swatch group's effective Options.
  readonly value = signal<OrigamiColor | null>(OrigamiColor.hsl(0, 100, 50));
  readonly disabled = signal(false);
  readonly format = signal<OrigamiColorFormat>("hsl");
  readonly swatchValue = signal<OrigamiColor | null>(OrigamiColor.hsl(225, 100, 60));
  readonly swatchDisabled = signal(false);

  readonly swatchModel = signal<{ color: OrigamiColor | null }>({ color: red });
  readonly swatchForm = form(this.swatchModel, (path) => {
    required(path.color);
    readonlyRule(path.color, () => this.flags.swatchesReadonly());
    disabled(path.color, () => this.flags.swatchesDisabled());
  });
  protected readonly swatchTouches = signal(0);
  protected readonly presets = computed<readonly Preset[]>(() => {
    const presets: Preset[] = [{ key: "rose", label: "Rose", color: "#e11d48", disabled: false }];

    if (this.flags.redShown()) {
      presets.push({ key: "red", label: "Red", color: "rgb(255 0 0)", disabled: false });
    }

    presets.push(
      { key: "pure", label: "Pure red", color: red, disabled: false },
      {
        key: "blue",
        label: "Blue",
        color: this.flags.blueDarker() ? "#1d4ed8" : "#2563eb",
        disabled: false,
      },
      { key: "grey", label: "Grey", color: "#808080", disabled: true },
    );

    if (this.flags.swatchesReversed()) {
      presets.reverse();
    }

    return presets;
  });

  readonly previewColor = signal<string | null>(null);

  readonly themeModel = signal<{ color: OrigamiColor | null }>({ color: null });
  readonly themeForm = form(this.themeModel, (path) => {
    required(path.color);
  });
  protected readonly themeTouches = signal(0);

  readonly #changeDetector = inject(ChangeDetectorRef);
  readonly #pendingTasks = inject(PendingTasks);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  constructor() {
    if (this.clientRendered) {
      (window as unknown as { colorFieldFixture: ColorFieldFixture }).colorFieldFixture = this;

      const holdsStability = new URLSearchParams(location.search).has("hold-stability");

      if (holdsStability) {
        const release = this.#pendingTasks.add();

        (
          window as unknown as { colorFieldReleaseStability: () => void }
        ).colorFieldReleaseStability = release;
      }
    }
  }

  protected toggle(flag: Flag): void {
    this.flags[flag].update((value) => !value);
  }

  protected toggleFieldFormat(): void {
    this.fieldFormat.update((format) => (format === "hexa" ? "hsl" : "hexa"));
  }

  protected toggleAlphaFormat(): void {
    this.alphaFormat.update((format) => (format === "hexa" ? "hex" : "hexa"));
  }

  protected setField(color: OrigamiColor | null): void {
    this.fieldForm.color().value.set(color);
  }

  protected setSwatches(color: OrigamiColor | null): void {
    this.swatchForm.color().value.set(color);
  }

  protected kinds(field: FieldTree<OrigamiColor | null>): string {
    return field()
      .errors()
      .map((error) => error.kind)
      .join(" ");
  }

  /** Logs, a microtask after an Enter's dispatch, whether its default was prevented. */
  protected noteEnter(event: KeyboardEvent): void {
    if (event.key !== "Enter") {
      return;
    }

    queueMicrotask(() => {
      this.enterDefaults.update((entries) => [...entries, String(event.defaultPrevented)]);
    });
  }

  /** Logs a native submit attempt as it starts: the value, the error kinds and the commit count. */
  #attempt(
    name: Log,
    model: OrigamiColor | null,
    form: FieldTree<OrigamiColor | null>,
    commits: Log,
  ): void {
    this.#append(
      name,
      `${describeColor(model)}|${this.kinds(form)}|${this.logs[commits]().length}`,
    );
  }

  protected submitField(event: Event): void {
    event.preventDefault();
    this.#attempt("fieldAttempts", this.fieldModel().color, this.fieldForm.color, "field");
    void submit(this.fieldForm, async () => {
      this.#append("fieldSaves", describeColor(this.fieldModel().color));
    });
  }

  protected submitPicker(event: Event): void {
    event.preventDefault();
    void submit(this.pickerForm, async () => {
      this.pickerSaves.update((entries) => [...entries, describeColor(this.pickerModel().color)]);
    });
  }

  protected submitTheme(event: Event): void {
    event.preventDefault();
    this.#attempt("themeAttempts", this.themeModel().color, this.themeForm.color, "theme");
    void submit(this.themeForm, async () => {
      this.#append("themeSaves", describeColor(this.themeModel().color));
    });
  }

  /** Armed, the picker's next change restores its colour through its own model, or blurs the field. */
  protected pickerChanged(): void {
    if (this.flags.restoreOnChange()) {
      this.flags.restoreOnChange.set(false);
      this.picker().value.set(initial);
    }

    if (this.flags.blurOnChange()) {
      this.flags.blurOnChange.set(false);
      this.#element.querySelector<HTMLInputElement>('[data-testid="picker-input"]')?.blur();
    }

    // Structural changes render at once, inside the write, as a synchronous handler's would.
    let render = false;

    if (this.flags.removeFieldOnChange()) {
      this.flags.removeFieldOnChange.set(false);
      this.flags.pickerFieldShown.set(false);
      render = true;
    }

    if (this.flags.removeInputOnChange()) {
      this.flags.removeInputOnChange.set(false);
      this.flags.pickerInputShown.set(false);
      render = true;
    }

    if (this.flags.swapOnChange()) {
      this.flags.swapOnChange.set(false);
      this.flags.pickerInputShown.set(false);
      this.flags.pickerSecondField.set(true);
      render = true;
    }

    if (this.flags.removeSwatchesOnChange()) {
      this.flags.removeSwatchesOnChange.set(false);
      this.flags.pickerSwatchesShown.set(false);
      render = true;
    }

    if (render) {
      this.#changeDetector.detectChanges();
    }
  }

  /**
   * Logs a picker commit and samples, as it emits, the picker field's State text and the mounted
   * field Input's live text (`-` with none); armed, then blurs the picker field's Input.
   */
  protected pickerCommitted(payload: OrigamiColor | null): void {
    this.log("picker", payload, this.pickerModel().color);

    const input = this.#element.querySelector<HTMLInputElement>(
      '[data-testid="picker-input"], [data-testid="picker-second-input"]',
    );
    const text = this.pickerColorField()?.state.text() ?? "-";

    this.#append("pickerSamples", `${text}|${input?.value ?? "-"}`);

    if (this.flags.blurOnCommit()) {
      this.flags.blurOnCommit.set(false);
      this.#element.querySelector<HTMLInputElement>('[data-testid="picker-input"]')?.blur();
    }
  }

  /** Logs the picker field's State `valueCommit`, and its completion, once per mounted field. */
  protected watchPickerField(field: OrigamiColorField): string {
    if (!this.#watchedField.has(field)) {
      this.#watchedField.add(field);
      field.state.valueCommit.subscribe({
        next: (value) => this.#append("pickerFieldState", describeColor(value)),
        complete: () => this.#append("pickerFieldState", "complete"),
      });
    }

    return "";
  }

  /** Logs the picker swatch group's State `valueCommit`, and its completion, once per mounted group. */
  protected watchPickerSwatches(group: OrigamiColorSwatchGroup): string {
    if (!this.#watchedSwatches.has(group)) {
      this.#watchedSwatches.add(group);
      group.state.valueCommit.subscribe({
        next: (value) => this.#append("pickerSwatchesState", describeColor(value)),
        complete: () => this.#append("pickerSwatchesState", "complete"),
      });
    }

    return "";
  }

  protected changed(name: Log, value: OrigamiColor | null): void {
    this.#append(name, describeColor(value));
  }

  protected log(name: Log, payload: OrigamiColor | null, value: OrigamiColor | null): void {
    this.#append(name, `${describeColor(payload)}/${describeColor(value)}`);
  }

  /** Renders now, for a test that needs an update between two steps of one task. */
  detectChanges(): void {
    this.#changeDetector.detectChanges();
  }

  #append(name: Log, entry: string): void {
    this.logs[name].update((entries) => [...entries, entry]);
  }
}
