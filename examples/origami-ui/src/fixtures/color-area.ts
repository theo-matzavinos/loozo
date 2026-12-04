import { isPlatformBrowser } from "@angular/common";
import {
  ChangeDetectorRef,
  Component,
  ElementRef,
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
  OrigamiColorArea,
  OrigamiColorAreaSlider,
  OrigamiColorAreaThumb,
  OrigamiColorPicker,
  OrigamiColorSlider,
  OrigamiColorSliderThumb,
  OrigamiColorSliderTrack,
} from "@loozo/origami-ui/color";
import {
  OrigamiField,
  OrigamiFieldDescription,
  OrigamiFieldError,
  OrigamiFieldLabel,
} from "@loozo/origami-ui/field";
import {
  ColorExistingAxis,
  ColorFactoryArea,
  ColorLiveArea,
  ReplacementArea,
} from "./color-area-composer.js";
import { describeColor } from "./color-composer.js";

// CP25–CP38. Every area is 400 × 400 CSS px, so one unit is four pixels, with a 16 px Thumb centred
// on the colour's position and both axis sliders filling it, styled with the README recipe: a
// ring on the Thumb and a guide line along the focused axis. `standalone` is a Field "Accent" with
// a Description, an Error shown while the Field shows errors and a second Label mounted on demand,
// whose `ogColorArea` has `[formField]` on a field holding `hsb(210 70% 40%)` under `required()`
// and toggled `readonly()` and `disabled()` rules; its commits log State `dragging` read inside
// the handler, and its `pointerdown` and axis sliders' `keydown` log, a microtask after dispatch,
// whether each event was replayed and had its default prevented. `picker` is a Field "Brand"
// whose `ogColorPicker` has `[formField]` on such a required field, holding an area (removable,
// with its own toggled `disabled`, its own outputs and State `valueCommit` logged) and a hue
// slider; armed, the picker's `valueChange` removes the area, or disables it, renders and then
// removes it. `hsl` is a standalone HSL area over `hsl(210 80% 50%)`; `rtl` an area in a
// `dir="rtl"` section over `hsb(210 40% 60%)`; `nullable` an area over null whose Thumb ignores the
// pointer, so a press at the colour's position reaches the surface. `zero` has no width, with a
// 100 px press target inside it. `life` is a standalone area over `hsb(210 70% 40%)` whose root and
// Thumb can be removed and which can be disabled, with handlers armed to disable (and destroy) on
// its first change, restore the previous colour, or remove the Thumb when x takes focus inside a
// press; it logs `change:`, `handled:` and `commit:` entries in order. `live` is
// color-area-composer.ts's live-Options area: armed, its commit handler disables it through its
// live signal without rendering, and x's focus inside a press disables it so, narrows it to
// 200 px or takes it out of the document until it is reset. `only-y` has only a y slider. `order` is a picker holding an area with no sliders, an
// area disabled on demand and a hue slider. `server` is an area on a field readonly only while the
// server renders; `authored` an unbound area whose x slider authors `aria-readonly` and
// `aria-invalid`. `factory` is color-area-composer.ts's factory area (HSL over an RGB replacement
// colour, with a value text naming channel, value and space) and `existing` an area with an x
// slider and the existing-Options composer exposed as `axis="x"`, which is always y. `dup` mounts
// a second x slider on demand, which its area rejects. In the browser `window.colorAreaFixture`
// is this fixture. With `?hold-stability`, a browser-only pending task holds eager replay until
// `window.colorAreaReleaseStability()`.

type Flag =
  | "standaloneReadonly"
  | "standaloneDisabled"
  | "secondLabel"
  | "pickerReadonly"
  | "pickerDisabled"
  | "pickerAreaShown"
  | "pickerAreaDisabled"
  | "disableRemoveAreaOnChange"
  | "dupShown"
  | "removeAreaOnChange"
  | "orderDisabled";

type Log =
  | "standalone"
  | "standaloneChanges"
  | "standaloneDragging"
  | "picker"
  | "pickerAreaOwn"
  | "pickerAreaEvents"
  | "hsl"
  | "rtl"
  | "nullable"
  | "zero"
  | "life"
  | "live"
  | "onlyY"
  | "factory"
  | "existing"
  | "defaults";

const initial = OrigamiColor.hsb(210, 70, 40);

@Component({
  selector: "acceptance-color-area-fixture",
  host: { "[attr.data-client-rendered]": "clientRendered" },
  imports: [
    ColorExistingAxis,
    ColorFactoryArea,
    ColorLiveArea,
    FormField,
    OrigamiColorArea,
    OrigamiColorAreaSlider,
    OrigamiColorAreaThumb,
    OrigamiColorPicker,
    OrigamiColorSlider,
    OrigamiColorSliderThumb,
    OrigamiColorSliderTrack,
    OrigamiField,
    OrigamiFieldDescription,
    OrigamiFieldError,
    OrigamiFieldLabel,
  ],
  providers: [{ provide: ReplacementArea, useExisting: ColorAreaFixture }],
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
    /* Whole-pixel metrics keep every area on whole CSS pixels, so its edge rows are pressable. */
    h1 {
      font-size: 32px;
      line-height: 40px;
      margin-block: 20px;
    }
    h2 {
      font-size: 20px;
      line-height: 28px;
      margin-block: 16px;
    }
    button,
    input,
    output {
      font: inherit;
    }
    .area {
      position: relative;
      inline-size: 400px;
      block-size: 400px;
      margin-block: 12px;
      background: var(--og-color-area-background);
      touch-action: none;
      forced-color-adjust: none;
    }
    .dot {
      position: absolute;
      inline-size: 16px;
      block-size: 16px;
      box-sizing: border-box;
      border: 2px solid #fff;
      border-radius: 50%;
      left: var(--og-color-area-x);
      bottom: var(--og-color-area-y);
      translate: -50% 50%;
      background: var(--og-color);
    }
    .dot > span {
      position: absolute;
      inset: 0;
      border-radius: 50%;
      outline: none;
    }
    .dot:has(> :focus-visible) {
      outline: 2px solid white;
      outline-offset: 2px;
      box-shadow: 0 0 0 5px black;
    }
    .area::before {
      content: "";
      position: absolute;
      display: none;
      pointer-events: none;
      background: white;
      box-shadow: 0 0 0 1px black;
    }
    .area:has(> .dot > .sat:focus-visible)::before {
      display: block;
      inset-inline: 0;
      block-size: 1px;
      bottom: var(--og-color-area-y);
    }
    .area:has(> .dot > .bri:focus-visible)::before {
      display: block;
      inset-block: 0;
      inline-size: 1px;
      left: var(--og-color-area-x);
    }
    .ghost .dot {
      pointer-events: none;
    }
    .zero {
      inline-size: 0;
    }
    .hit {
      position: absolute;
      inset-block: 0;
      inset-inline-start: 0;
      inline-size: 100px;
      background: #3a4152;
    }
    [ogColorSliderTrack] {
      position: relative;
      inline-size: 360px;
      block-size: 24px;
      background: linear-gradient(to right in srgb, var(--og-color-slider-stops));
      forced-color-adjust: none;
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
    output {
      display: block;
    }
  `,
  template: `
    <h1>Color area</h1>
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach colour area behavior
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>

    <section>
      <h2>Standalone</h2>
      <button type="button" data-testid="standalone-before">Before the area</button>
      <div ogField #standaloneField="ogField">
        <span ogFieldLabel id="standalone-label">Accent</span>
        @if (flags.secondLabel()) {
          <span ogFieldLabel id="standalone-second-label">Brand accent</span>
        }
        <p ogFieldDescription id="standalone-description">Pick an accent.</p>
        <div
          ogColorArea
          #standalone="ogColorArea"
          class="area"
          [formField]="standaloneForm.color"
          data-testid="standalone"
          (valueChange)="changed('standaloneChanges', $event)"
          (valueCommit)="committed($event)"
          (touch)="standaloneTouches.update(increment)"
          (pointerdown)="noteDefault('press', $event)"
        >
          <div ogColorAreaThumb class="dot" data-testid="standalone-thumb">
            <span
              ogColorAreaSlider
              axis="x"
              class="sat"
              aria-label="Saturation"
              data-testid="standalone-x"
              (keydown)="noteDefault('key', $event)"
            ></span>
            <span
              ogColorAreaSlider
              axis="y"
              class="bri"
              aria-label="Brightness"
              data-testid="standalone-y"
              (keydown)="noteDefault('key', $event)"
            ></span>
          </div>
        </div>
        @if (standaloneField.state.errorsShown()) {
          <span ogFieldError id="standalone-error">Pick a colour.</span>
        }
      </div>
      <button type="button" data-testid="standalone-after">After the area</button>
      <output data-testid="standalone-value">{{ describe(standaloneModel().color) }}</output>
      <output data-testid="standalone-commits">{{ logs.standalone().join(" ") }}</output>
      <output data-testid="standalone-changes">{{ logs.standaloneChanges().join(" ") }}</output>
      <output data-testid="standalone-dragging-at-commit">{{
        logs.standaloneDragging().join(" ")
      }}</output>
      <output data-testid="standalone-touches">{{ standaloneTouches() }}</output>
      <output data-testid="standalone-touched">{{ standaloneForm.color().touched() }}</output>
      <output data-testid="defaults">{{ logs.defaults().join(" ") }}</output>
      <output
        data-testid="standalone-state"
        [attr.data-value]="describe(standalone.state.value())"
        [attr.data-x]="standalone.state.x()"
        [attr.data-y]="standalone.state.y()"
        [attr.data-disabled]="standalone.state.disabled()"
        [attr.data-dragging]="standalone.state.dragging()"
      ></output>
      <button
        type="button"
        data-testid="standalone-toggle-readonly"
        (click)="toggle('standaloneReadonly')"
      >
        Toggle readonly
      </button>
      <button
        type="button"
        data-testid="standalone-toggle-disabled"
        (click)="toggle('standaloneDisabled')"
      >
        Toggle disabled
      </button>
      <button type="button" data-testid="standalone-second-label" (click)="toggle('secondLabel')">
        Toggle a second Label
      </button>
      <button type="button" data-testid="standalone-reset" (click)="resetStandalone()">
        Reset
      </button>
      <button
        type="button"
        data-testid="standalone-focus"
        (click)="standaloneForm.color().focusBoundControl()"
      >
        Focus the bound control
      </button>
      <button type="button" data-testid="standalone-null" (click)="setStandalone(null)">
        Write null
      </button>
      <button type="button" data-testid="standalone-off-grid" (click)="setStandalone(offGrid)">
        Write saturation 35.4
      </button>
      <button type="button" data-testid="standalone-half" (click)="setStandalone(half)">
        Write saturation 35.5
      </button>
      <button type="button" data-testid="standalone-converted" (click)="setStandalone(converted)">
        Write rgb(204 51 51)
      </button>
      <button type="button" data-testid="standalone-dim" (click)="setStandalone(dim)">
        Write rgb(30.6 0 0)
      </button>
      <button type="button" data-testid="standalone-alpha" (click)="setStandalone(translucent)">
        Write an alpha of 0.3
      </button>
    </section>

    <section>
      <h2>In a picker</h2>
      <div ogField>
        <span ogFieldLabel id="picker-label">Brand</span>
        <p ogFieldDescription id="picker-description">Pick a brand colour.</p>
        <div
          ogColorPicker
          #picker="ogColorPicker"
          [formField]="pickerForm.color"
          data-testid="picker"
          (valueChange)="pickerChanged()"
          (valueCommit)="log('picker', $event, pickerModel().color)"
          (touch)="pickerTouches.update(increment)"
        >
          @if (flags.pickerAreaShown()) {
            <div
              ogColorArea
              #pickerArea="ogColorArea"
              class="area"
              [disabled]="flags.pickerAreaDisabled()"
              data-testid="picker-area"
              (valueCommit)="log('pickerAreaOwn', $event, null)"
              (touch)="pickerAreaOwnTouches.update(increment)"
            >
              <div ogColorAreaThumb class="dot" data-testid="picker-thumb">
                <span
                  ogColorAreaSlider
                  axis="x"
                  class="sat"
                  aria-label="Saturation"
                  data-testid="picker-x"
                  (focus)="pickerXFocuses.update(increment)"
                ></span>
                <span
                  ogColorAreaSlider
                  axis="y"
                  class="bri"
                  aria-label="Brightness"
                  data-testid="picker-y"
                ></span>
              </div>
            </div>
          }
          <div ogColorSlider channel="hue" data-testid="picker-hue">
            <div ogColorSliderTrack>
              <div ogColorSliderThumb aria-label="Hue" data-testid="picker-hue-thumb"></div>
            </div>
          </div>
        </div>
      </div>
      <button type="button" data-testid="picker-after">After the picker</button>
      <output data-testid="picker-value">{{ describe(pickerModel().color) }}</output>
      <output data-testid="picker-commits">{{ logs.picker().join(" ") }}</output>
      <output data-testid="picker-area-own-commits">{{ logs.pickerAreaOwn().join(" ") }}</output>
      <output data-testid="picker-area-events">{{ logs.pickerAreaEvents().join(" ") }}</output>
      <output data-testid="picker-touches">{{ pickerTouches() }}</output>
      <output data-testid="picker-area-own-touches">{{ pickerAreaOwnTouches() }}</output>
      <output data-testid="picker-x-focuses">{{ pickerXFocuses() }}</output>
      <button type="button" data-testid="picker-toggle-readonly" (click)="toggle('pickerReadonly')">
        Toggle readonly
      </button>
      <button type="button" data-testid="picker-toggle-disabled" (click)="toggle('pickerDisabled')">
        Toggle disabled
      </button>
      <button type="button" data-testid="picker-toggle-area" (click)="toggle('pickerAreaShown')">
        Toggle the area
      </button>
      <button
        type="button"
        data-testid="picker-toggle-area-disabled"
        (click)="toggle('pickerAreaDisabled')"
      >
        Toggle the area's own disabled
      </button>
      <button
        type="button"
        data-testid="picker-arm-remove"
        (click)="flags.removeAreaOnChange.set(true)"
      >
        Remove the area on its next change
      </button>
      <button
        type="button"
        data-testid="picker-arm-disable-remove"
        (click)="flags.disableRemoveAreaOnChange.set(true)"
      >
        Disable, then remove, the area on its next change
      </button>
      <button type="button" data-testid="picker-null" (click)="pickerForm.color().value.set(null)">
        Write null
      </button>
      <button type="button" data-testid="picker-reset" (click)="resetPicker()">Reset</button>
      <button
        type="button"
        data-testid="picker-focus"
        (click)="pickerForm.color().focusBoundControl()"
      >
        Focus the bound control
      </button>
    </section>

    <section>
      <h2>HSL</h2>
      <div
        ogColorArea
        space="hsl"
        class="area"
        [(value)]="values.hsl"
        data-testid="hsl"
        (valueCommit)="log('hsl', $event, values.hsl())"
      >
        <div ogColorAreaThumb class="dot">
          <span
            ogColorAreaSlider
            axis="x"
            class="sat"
            aria-label="Saturation"
            data-testid="hsl-x"
          ></span>
          <span
            ogColorAreaSlider
            axis="y"
            class="bri"
            aria-label="Lightness"
            data-testid="hsl-y"
          ></span>
        </div>
      </div>
      <output data-testid="hsl-value">{{ describe(values.hsl()) }}</output>
      <output data-testid="hsl-commits">{{ logs.hsl().join(" ") }}</output>
    </section>

    <section dir="rtl">
      <h2>Right to left</h2>
      <div
        ogColorArea
        class="area"
        [(value)]="values.rtl"
        data-testid="rtl"
        (valueCommit)="log('rtl', $event, values.rtl())"
      >
        <div ogColorAreaThumb class="dot">
          <span
            ogColorAreaSlider
            axis="x"
            class="sat"
            aria-label="Saturation"
            data-testid="rtl-x"
          ></span>
          <span ogColorAreaSlider axis="y" class="bri" aria-label="Brightness"></span>
        </div>
      </div>
      <output data-testid="rtl-value">{{ describe(values.rtl()) }}</output>
      <output data-testid="rtl-commits">{{ logs.rtl().join(" ") }}</output>
    </section>

    <section>
      <h2>Null</h2>
      <div
        ogColorArea
        class="area ghost"
        [(value)]="values.nullable"
        data-testid="nullable"
        (valueCommit)="log('nullable', $event, values.nullable())"
      >
        <div ogColorAreaThumb class="dot">
          <span
            ogColorAreaSlider
            axis="x"
            class="sat"
            aria-label="Saturation"
            data-testid="nullable-x"
          ></span>
          <span
            ogColorAreaSlider
            axis="y"
            class="bri"
            aria-label="Brightness"
            data-testid="nullable-y"
          ></span>
        </div>
      </div>
      <output data-testid="nullable-value">{{ describe(values.nullable()) }}</output>
      <output data-testid="nullable-commits">{{ logs.nullable().join(" ") }}</output>
      <button
        type="button"
        data-testid="nullable-converted"
        (click)="values.nullable.set(converted)"
      >
        Write rgb(204 51 51)
      </button>
    </section>

    <section>
      <h2>No width</h2>
      <div
        ogColorArea
        class="area zero"
        [(value)]="values.zero"
        data-testid="zero"
        (valueCommit)="log('zero', $event, values.zero())"
      >
        <div class="hit" data-testid="zero-hit"></div>
        <div ogColorAreaThumb class="dot">
          <span ogColorAreaSlider axis="x" class="sat" aria-label="Saturation"></span>
          <span ogColorAreaSlider axis="y" class="bri" aria-label="Brightness"></span>
        </div>
      </div>
      <output data-testid="zero-value">{{ describe(values.zero()) }}</output>
      <output data-testid="zero-commits">{{ logs.zero().join(" ") }}</output>
    </section>

    <section>
      <h2>Lifetimes</h2>
      <button type="button" data-testid="life-outside">Outside the area</button>
      @if (lifeShown()) {
        <div
          ogColorArea
          #lifeArea="ogColorArea"
          class="area"
          [(value)]="lifeValue"
          [disabled]="lifeDisabled()"
          data-testid="life"
          (valueChange)="lifeChanged($event)"
          (valueCommit)="lifeCommitted($event)"
        >
          @if (lifeThumbShown()) {
            <div ogColorAreaThumb class="dot" data-testid="life-thumb">
              <span
                ogColorAreaSlider
                axis="x"
                class="sat"
                aria-label="Saturation"
                data-testid="life-x"
                (focus)="lifeFocused()"
              ></span>
              <span ogColorAreaSlider axis="y" class="bri" aria-label="Brightness"></span>
            </div>
          }
        </div>
      }
      <output data-testid="life-value">{{ describe(lifeValue()) }}</output>
      <output data-testid="life-log">{{ logs.life().join(" ") }}</output>
      <div
        colorLiveArea
        #liveArea="colorLiveArea"
        class="area"
        data-testid="live"
        (valueCommit)="liveCommitted($event)"
      >
        <div ogColorAreaThumb class="dot">
          <span
            ogColorAreaSlider
            axis="x"
            class="sat"
            aria-label="Saturation"
            data-testid="live-x"
            (focus)="liveFocused()"
          ></span>
          <span ogColorAreaSlider axis="y" class="bri" aria-label="Brightness"></span>
        </div>
      </div>
      <output data-testid="live-value">{{ describe(liveArea.value()) }}</output>
      <output data-testid="live-commits">{{ logs.live().join(" ") }}</output>
    </section>

    <section>
      <h2>Only a y slider</h2>
      <div
        ogColorArea
        #onlyY="ogColorArea"
        class="area"
        [(value)]="values.onlyY"
        data-testid="only-y"
        (valueCommit)="log('onlyY', $event, values.onlyY())"
      >
        <div ogColorAreaThumb class="dot">
          <span
            ogColorAreaSlider
            axis="y"
            class="bri"
            aria-label="Brightness"
            data-testid="only-y-y"
          ></span>
        </div>
      </div>
      <button type="button" data-testid="only-y-focus" (click)="onlyY.focus()">
        Focus the area
      </button>
      <output data-testid="only-y-value">{{ describe(values.onlyY()) }}</output>
    </section>

    <section>
      <h2>Focus order</h2>
      <div ogColorPicker #order="ogColorPicker" [(value)]="values.order">
        <div ogColorArea class="area" data-testid="order-bare">
          <div ogColorAreaThumb class="dot"></div>
        </div>
        <div ogColorArea class="area" [disabled]="flags.orderDisabled()">
          <div ogColorAreaThumb class="dot">
            <span
              ogColorAreaSlider
              axis="x"
              class="sat"
              aria-label="Saturation"
              data-testid="order-x"
            ></span>
          </div>
        </div>
        <div ogColorSlider channel="hue">
          <div ogColorSliderTrack>
            <div ogColorSliderThumb aria-label="Hue" data-testid="order-hue-thumb"></div>
          </div>
        </div>
      </div>
      <button type="button" data-testid="order-focus" (click)="order.focus()">
        Focus the picker
      </button>
      <button type="button" data-testid="order-toggle" (click)="toggle('orderDisabled')">
        Toggle the second area's disabled
      </button>
    </section>

    <section>
      <h2>Server readonly</h2>
      <div ogColorArea class="area" [formField]="serverForm.color" data-testid="server">
        <div ogColorAreaThumb class="dot">
          <span
            ogColorAreaSlider
            axis="x"
            class="sat"
            aria-label="Saturation"
            data-testid="server-x"
          ></span>
          <span
            ogColorAreaSlider
            axis="y"
            class="bri"
            aria-label="Brightness"
            data-testid="server-y"
          ></span>
        </div>
      </div>
      <output data-testid="server-value">{{ describe(serverModel().color) }}</output>
      <div ogColorArea class="area" [(value)]="values.authored" data-testid="authored">
        <div ogColorAreaThumb class="dot">
          <span
            ogColorAreaSlider
            axis="x"
            class="sat"
            aria-label="Saturation"
            aria-readonly="true"
            aria-invalid="true"
            data-testid="authored-x"
          ></span>
        </div>
      </div>
    </section>

    <section>
      <h2>Replaced Options</h2>
      <div
        colorFactoryArea
        class="area"
        [value]="decoy"
        [disabled]="false"
        data-testid="factory"
        (valueCommit)="log('factory', $event, areaValue())"
      >
        <div ogColorAreaThumb class="dot">
          <span
            ogColorAreaSlider
            axis="x"
            class="sat"
            aria-label="Saturation"
            data-testid="factory-x"
          ></span>
          <span
            ogColorAreaSlider
            axis="y"
            class="bri"
            aria-label="Lightness"
            data-testid="factory-y"
          ></span>
        </div>
      </div>
      <output data-testid="factory-value">{{ describe(areaValue()) }}</output>
      <output data-testid="factory-commits">{{ logs.factory().join(" ") }}</output>
      <button type="button" data-testid="factory-toggle-disabled" (click)="toggleFactory()">
        Toggle disabled
      </button>
      <div
        ogColorArea
        class="area"
        [(value)]="values.existing"
        data-testid="existing"
        (valueCommit)="log('existing', $event, values.existing())"
      >
        <div ogColorAreaThumb class="dot">
          <span
            ogColorAreaSlider
            axis="x"
            class="sat"
            aria-label="Saturation"
            data-testid="existing-x"
          ></span>
          <span
            colorExistingAxis
            axis="x"
            class="bri"
            aria-label="Brightness"
            data-testid="existing-axis"
          ></span>
        </div>
      </div>
      <output data-testid="existing-value">{{ describe(values.existing()) }}</output>
      <output data-testid="existing-commits">{{ logs.existing().join(" ") }}</output>
    </section>

    <section>
      <h2>A duplicate axis</h2>
      <button type="button" data-testid="dup-show" (click)="toggle('dupShown')">
        Mount a second x slider
      </button>
      <div ogColorArea class="area" [(value)]="values.dup" data-testid="dup">
        <div ogColorAreaThumb class="dot">
          <span ogColorAreaSlider axis="x" class="sat" aria-label="Saturation"></span>
          @if (flags.dupShown()) {
            <span
              ogColorAreaSlider
              axis="x"
              class="sat"
              aria-label="Saturation again"
              data-testid="dup-x"
            ></span>
          }
        </div>
      </div>
      <output data-testid="dup-value">{{ describe(values.dup()) }}</output>
    </section>
  `,
})
export class ColorAreaFixture implements ReplacementArea {
  readonly clientRendered = isPlatformBrowser(inject(PLATFORM_ID)) || null;
  readonly #pendingTasks = inject(PendingTasks);
  readonly #changeDetector = inject(ChangeDetectorRef);
  readonly attached = signal(false);
  protected readonly describe = describeColor;
  protected readonly increment = (count: number): number => count + 1;
  protected readonly decoy = OrigamiColor.rgb(0, 0, 0);
  /** Saturation off the whole-value grid in the area's own space. */
  protected readonly offGrid = OrigamiColor.hsb(210, 35.4, 40);
  /** Saturation on a half step, where Page keys round up. */
  protected readonly half = OrigamiColor.hsb(210, 35.5, 40);
  /** An RGB colour whose HSB saturation converts to 75.00000000000001 and brightness to 80. */
  protected readonly converted = OrigamiColor.rgb(204, 51, 51);
  /** Brightness 12.000000000000002 in HSB: a converted y off the grid by floating error. */
  protected readonly dim = OrigamiColor.rgb(30.6, 0, 0);
  protected readonly translucent = OrigamiColor.hsb(210, 70, 40, 0.3);

  readonly flags: Record<Flag, WritableSignal<boolean>> = {
    standaloneReadonly: signal(false),
    standaloneDisabled: signal(false),
    secondLabel: signal(false),
    pickerReadonly: signal(false),
    pickerDisabled: signal(false),
    pickerAreaShown: signal(true),
    pickerAreaDisabled: signal(false),
    disableRemoveAreaOnChange: signal(false),
    dupShown: signal(false),
    removeAreaOnChange: signal(false),
    orderDisabled: signal(true),
  };
  readonly values = {
    hsl: signal<OrigamiColor | null>(OrigamiColor.hsl(210, 80, 50)),
    rtl: signal<OrigamiColor | null>(OrigamiColor.hsb(210, 40, 60)),
    nullable: signal<OrigamiColor | null>(null),
    zero: signal<OrigamiColor | null>(initial),
    onlyY: signal<OrigamiColor | null>(initial),
    order: signal<OrigamiColor | null>(initial),
    authored: signal<OrigamiColor | null>(initial),
    existing: signal<OrigamiColor | null>(initial),
    dup: signal<OrigamiColor | null>(initial),
  };
  readonly logs: Record<Log, WritableSignal<readonly string[]>> = {
    standalone: signal([]),
    standaloneChanges: signal([]),
    standaloneDragging: signal([]),
    picker: signal([]),
    pickerAreaOwn: signal([]),
    pickerAreaEvents: signal([]),
    hsl: signal([]),
    rtl: signal([]),
    nullable: signal([]),
    zero: signal([]),
    life: signal([]),
    live: signal([]),
    onlyY: signal([]),
    factory: signal([]),
    existing: signal([]),
    defaults: signal([]),
  };
  readonly standaloneTouches = signal(0);
  readonly pickerTouches = signal(0);
  readonly pickerAreaOwnTouches = signal(0);
  readonly pickerXFocuses = signal(0);
  /** The pointer ID of the standalone area's latest press, for capture checks. */
  lastPointerId: number | null = null;

  readonly standalone = viewChild.required<OrigamiColorArea>("standalone");
  readonly pickerArea = viewChild<OrigamiColorArea>("pickerArea");
  readonly lifeArea = viewChild<OrigamiColorArea>("lifeArea");
  readonly liveArea = viewChild.required<ColorLiveArea>("liveArea");

  readonly standaloneModel = signal<{ color: OrigamiColor | null }>({ color: initial });
  readonly standaloneForm = form(this.standaloneModel, (path) => {
    required(path.color);
    readonlyRule(path.color, () => this.flags.standaloneReadonly());
    disabled(path.color, () => this.flags.standaloneDisabled());
  });

  readonly pickerModel = signal<{ color: OrigamiColor | null }>({ color: initial });
  readonly pickerForm = form(this.pickerModel, (path) => {
    required(path.color);
    readonlyRule(path.color, () => this.flags.pickerReadonly());
    disabled(path.color, () => this.flags.pickerDisabled());
  });

  // Readonly only while the server renders, so hydration must remove the server's aria-readonly.
  readonly serverModel = signal<{ color: OrigamiColor | null }>({ color: initial });
  readonly serverForm = form(this.serverModel, (path) => {
    readonlyRule(path.color, () => !this.clientRendered);
  });

  // CP34: the lifetime area, its parts and its armed handlers.
  readonly lifeShown = signal(true);
  readonly lifeThumbShown = signal(true);
  readonly lifeDisabled = signal(false);
  readonly lifeValue = signal<OrigamiColor | null>(initial);
  readonly disableOnChange = signal(false);
  readonly disableDestroyOnChange = signal(false);
  readonly restoreOnChange = signal(false);
  /** Armed, the live area's next commit disables it through its live signal, without rendering. */
  readonly disableLiveOnCommit = signal(false);
  /** Armed, the lifetime x slider's next focus removes the Thumb and renders, inside a press. */
  readonly removeThumbOnFocus = signal(false);
  /**
   * Armed, the live x slider's next focus, inside a press, disables the area through its live
   * signal without rendering, narrows it to 200 px, or takes its element out of the document, as a
   * detached view's is, until `resetLive()` puts it back.
   */
  readonly liveFocusArm = signal<"disable" | "resize" | "detach" | null>(null);
  readonly liveElement = viewChild.required("liveArea", { read: ElementRef<HTMLElement> });
  #changing = false;
  #liveDetached: { parent: Node; next: Node | null } | null = null;

  // The factory composer's replacement Options.
  // RGB, so the HSL area's value text receives a converted colour.
  readonly areaValue = signal<OrigamiColor | null>(OrigamiColor.rgb(255, 0, 0));
  readonly areaDisabled = signal(false);

  constructor() {
    if (!this.clientRendered) {
      return;
    }

    (window as unknown as { colorAreaFixture: ColorAreaFixture }).colorAreaFixture = this;

    effect(() => {
      const area = this.pickerArea();

      if (area === undefined) {
        return;
      }

      untracked(() => {
        area.state.valueCommit.subscribe({
          next: (color) => this.#append("pickerAreaEvents", `next:${describeColor(color)}`),
          complete: () => this.#append("pickerAreaEvents", "complete"),
        });
      });
    });

    const holdsStability = new URLSearchParams(location.search).has("hold-stability");

    if (holdsStability) {
      const release = this.#pendingTasks.add();

      (window as unknown as { colorAreaReleaseStability: () => void }).colorAreaReleaseStability =
        release;
    }
  }

  protected toggle(flag: Flag): void {
    this.flags[flag].update((value) => !value);
  }

  protected toggleFactory(): void {
    this.areaDisabled.update((value) => !value);
  }

  protected setStandalone(color: OrigamiColor | null): void {
    this.standaloneForm.color().value.set(color);
  }

  protected resetPicker(): void {
    this.pickerForm.color().reset(initial);
  }

  protected resetStandalone(): void {
    this.standaloneForm.color().reset(initial);
  }

  protected changed(name: Log, value: OrigamiColor | null): void {
    this.#append(name, describeColor(value));
  }

  protected committed(payload: OrigamiColor | null): void {
    this.log("standalone", payload, this.standaloneModel().color);
    this.#append("standaloneDragging", String(this.standalone().state.dragging()));
  }

  /**
   * Logs, a microtask after the event's dispatch, whether it was replayed from before hydration and
   * whether the area prevented its default.
   */
  protected noteDefault(kind: string, event: Event): void {
    const isReplayed = event.eventPhase === Event.NONE || event.eventPhase > Event.BUBBLING_PHASE;

    if (event instanceof PointerEvent) {
      this.lastPointerId = event.pointerId;
    }

    queueMicrotask(() => {
      const phase = isReplayed ? "replayed" : "live";

      this.#append("defaults", `${kind}:${phase}:${event.defaultPrevented}`);
    });
  }

  /** Armed, the picker's first change removes its area and renders, inside the write. */
  protected pickerChanged(): void {
    if (this.flags.removeAreaOnChange()) {
      this.flags.removeAreaOnChange.set(false);
      this.flags.pickerAreaShown.set(false);
      this.#changeDetector.detectChanges();
    }

    // The disable ends the area's drag inside this write, queueing its commit; the removal then
    // destroys the area while the picker lives on.
    if (this.flags.disableRemoveAreaOnChange()) {
      this.flags.disableRemoveAreaOnChange.set(false);
      this.flags.pickerAreaDisabled.set(true);
      this.#changeDetector.detectChanges();
      this.flags.pickerAreaShown.set(false);
      this.#changeDetector.detectChanges();
      this.flags.pickerAreaDisabled.set(false);
    }
  }

  protected lifeChanged(value: OrigamiColor | null): void {
    this.#append("life", `change:${describeColor(value)}`);

    if (this.#changing) {
      return;
    }

    this.#changing = true;

    try {
      if (this.restoreOnChange()) {
        this.restoreOnChange.set(false);
        this.lifeArea()?.value.set(initial);
        this.#append("life", `handled:${describeColor(value)}`);
      }

      if (this.disableOnChange()) {
        this.disableOnChange.set(false);
        this.lifeDisabled.set(true);
        this.#changeDetector.detectChanges();
        this.#append("life", `handled:${describeColor(value)}`);
      }

      if (this.disableDestroyOnChange()) {
        this.disableDestroyOnChange.set(false);
        this.lifeDisabled.set(true);
        this.#changeDetector.detectChanges();
        this.lifeShown.set(false);
        this.#changeDetector.detectChanges();
        this.#append("life", `handled:${describeColor(value)}`);
      }
    } finally {
      this.#changing = false;
    }
  }

  protected lifeFocused(): void {
    if (this.removeThumbOnFocus()) {
      this.removeThumbOnFocus.set(false);
      this.lifeThumbShown.set(false);
      this.#changeDetector.detectChanges();
    }
  }

  protected liveFocused(): void {
    const arm = this.liveFocusArm();

    this.liveFocusArm.set(null);

    if (arm === "disable") {
      this.liveArea().disabled.set(true);
    } else if (arm === "resize") {
      this.liveElement().nativeElement.style.inlineSize = "200px";
    } else if (arm === "detach") {
      const element = this.liveElement().nativeElement;

      this.#liveDetached = { parent: element.parentNode!, next: element.nextSibling };
      element.remove();
    }
  }

  /**
   * Restores the live area: in the document, `hsb(210 70% 40%)`, enabled, 400 px, nothing armed,
   * no log.
   */
  resetLive(): void {
    if (this.#liveDetached !== null) {
      this.#liveDetached.parent.insertBefore(
        this.liveElement().nativeElement,
        this.#liveDetached.next,
      );
      this.#liveDetached = null;
    }

    this.liveArea().value.set(initial);
    this.liveArea().disabled.set(false);
    this.liveElement().nativeElement.style.inlineSize = "";
    this.liveFocusArm.set(null);
    this.disableLiveOnCommit.set(false);
    this.logs.live.set([]);
  }

  protected lifeCommitted(payload: OrigamiColor | null): void {
    this.#append("life", `commit:${describeColor(payload)}`);
  }

  protected liveCommitted(payload: OrigamiColor | null): void {
    this.log("live", payload, this.liveArea().value());

    if (this.disableLiveOnCommit()) {
      this.disableLiveOnCommit.set(false);
      this.liveArea().disabled.set(true);
    }
  }

  /** Restores the lifetime area: mounted, enabled, `hsb(210 70% 40%)`, nothing armed, no log. */
  resetLife(): void {
    this.lifeShown.set(true);
    this.lifeThumbShown.set(true);
    this.lifeDisabled.set(false);
    this.lifeValue.set(initial);
    this.disableOnChange.set(false);
    this.disableDestroyOnChange.set(false);
    this.restoreOnChange.set(false);
    this.removeThumbOnFocus.set(false);
    this.logs.life.set([]);
  }

  protected log(name: Log, payload: OrigamiColor | null, value: OrigamiColor | null): void {
    this.#append(name, `${describeColor(payload)}/${describeColor(value)}`);
  }

  #append(name: Log, entry: string): void {
    this.logs[name].update((entries) => [...entries, entry]);
  }
}
