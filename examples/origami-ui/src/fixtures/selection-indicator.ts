import { isPlatformBrowser } from "@angular/common";
import type { ElementRef } from "@angular/core";
import {
  ApplicationRef,
  Component,
  Directive,
  Injector,
  PLATFORM_ID,
  ViewEncapsulation,
  afterEveryRender,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from "@angular/core";
import {
  OrigamiRadioGroup,
  OrigamiRadioGroupIndicator,
  OrigamiRadioGroupItem,
} from "@loozo/origami-ui/radio-group";
import {
  OrigamiTabs,
  OrigamiTabsIndicator,
  OrigamiTabsList,
  OrigamiTabsPanel,
  OrigamiTabsTrigger,
} from "@loozo/origami-ui/tabs";
import type { OrigamiTabsActivation, OrigamiTabsOrientation } from "@loozo/origami-ui/tabs";
import {
  OrigamiToggleGroupIndicator,
  OrigamiToggleGroupItem,
  OrigamiToggleGroupMultiple,
  OrigamiToggleGroupSingle,
} from "@loozo/origami-ui/toggle-group";
import {
  OrigamiToolbar,
  OrigamiToolbarRadioGroup,
  OrigamiToolbarToggleGroupMultiple,
  OrigamiToolbarToggleGroupSingle,
} from "@loozo/origami-ui/toolbar";
import type { OrigamiToolbarOrientation } from "@loozo/origami-ui/toolbar";

// Selection indicator (SPEC sections 13, 14 and 16, SI). Every frame is `position: relative`, a
// fixed size and bordered; every mark fills the measured box exactly (`.si-mark`), so a case
// compares the mark's rect with its item's. `layout` restyles the three single-selection frames
// (Tabs, ToggleGroup Single, RadioGroup) together, and `dir` and `orientation` apply to all three.

/** A consumer pill composing the ToggleGroup Indicator. */
@Directive({ selector: "[appTogglePill]", hostDirectives: [OrigamiToggleGroupIndicator] })
export class AppTogglePill {}

/** A consumer pill composing the RadioGroup Indicator. */
@Directive({ selector: "[appRadioPill]", hostDirectives: [OrigamiRadioGroupIndicator] })
export class AppRadioPill {}

type Layout =
  | "plain"
  | "scaled-parent"
  | "scaled-ancestor"
  | "scroller"
  | "scaled-scroller"
  | "gutter"
  | "gutter-border-box"
  | "gutter-scaled"
  | "gutter-both-edges"
  | "gutter-vertical-rl"
  | "gutter-vertical-lr"
  | "gutter-fractional"
  | "gutter-scaled-fractional"
  | "gutter-important"
  | "scroller-1004"
  | "sideways-scaled"
  | "writing-scaled"
  | "writing-scaled-vertical"
  | "resize-scaled"
  | "inline"
  | "zero-height";

type TeardownPart = "item" | "indicator" | "root";

/** A live change that resizes no frame and no item. */
type LiveChange = "dir" | "dir-later" | "orientation" | "toolbar" | "reorder";

interface Item {
  readonly key: string;
  readonly value: string;
}

interface SelectionIndicatorHooks {
  /** Ends (or, with `present`, mounts again) a teardown part and renders synchronously. */
  siTeardown?: (part: TeardownPart, present?: boolean) => void;
  /** Makes a live change and renders synchronously, in the caller's task. */
  siLive?: (change: LiveChange) => void;
  /** How many application renders have run in the browser. */
  siRenders?: () => number;
  /**
   * Sets the three single-selection frames' `inline-size`, selects `value` and renders
   * synchronously, in the caller's task: a resize in the same render as the selection.
   */
  siResize?: (inlineSize: string, value: string) => void;
}

const keys = ["a", "b", "c", "d", "e", "f", "g", "h"];

@Component({
  selector: "acceptance-selection-indicator-fixture",
  encapsulation: ViewEncapsulation.None,
  imports: [
    OrigamiTabs,
    OrigamiTabsList,
    OrigamiTabsTrigger,
    OrigamiTabsPanel,
    OrigamiTabsIndicator,
    OrigamiToggleGroupSingle,
    OrigamiToggleGroupMultiple,
    OrigamiToggleGroupItem,
    OrigamiToggleGroupIndicator,
    OrigamiRadioGroup,
    OrigamiRadioGroupItem,
    OrigamiRadioGroupIndicator,
    OrigamiToolbar,
    OrigamiToolbarToggleGroupSingle,
    OrigamiToolbarToggleGroupMultiple,
    OrigamiToolbarRadioGroup,
    AppTogglePill,
    AppRadioPill,
  ],
  host: {
    "[attr.data-client-rendered]": "clientRendered",
    "[class.si-motion]": "motion()",
  },
  styles: `
    acceptance-selection-indicator-fixture {
      display: block;
    }
    acceptance-selection-indicator-fixture section {
      margin-block: 12px;
    }
    acceptance-selection-indicator-fixture .si-frame {
      position: relative;
      display: flex;
      align-items: flex-start;
      gap: 7px;
      inline-size: 420px;
      block-size: 150px;
      padding: 5px;
      border: 3px solid #777;
      box-sizing: content-box;
    }
    acceptance-selection-indicator-fixture
      .si-frame:is([aria-orientation="vertical"], [data-orientation="vertical"]) {
      flex-direction: column;
    }
    acceptance-selection-indicator-fixture .si-frame > button {
      flex: none;
      padding: 6px 12px;
      font:
        14px/1.2 system-ui,
        sans-serif;
    }
    acceptance-selection-indicator-fixture .si-mark {
      position: absolute;
      left: var(--og-indicator-left);
      top: var(--og-indicator-top);
      width: var(--og-indicator-width);
      height: var(--og-indicator-height);
      box-sizing: border-box;
      background: rgb(64 160 255 / 0.3);
      outline: 1px solid rgb(64 160 255);
    }
    acceptance-selection-indicator-fixture.si-motion .si-mark {
      transition:
        left 600ms linear,
        top 600ms linear,
        width 600ms linear,
        height 600ms linear;
    }
    [data-layout="scaled-parent"] .si-frame {
      transform: scale(1.5, 0.75);
      transform-origin: 0 0;
    }
    [data-layout="scaled-ancestor"] {
      transform: scale(1.5, 0.75) translate(13px, 7px);
      transform-origin: 0 0;
      block-size: 200px;
    }
    [data-layout="scroller"] .si-frame {
      inline-size: 200px;
      overflow-x: auto;
    }
    [data-layout="scaled-scroller"] .si-frame {
      inline-size: 200.4px;
      overflow-x: auto;
      transform: scale(1.5, 0.75);
      transform-origin: 0 0;
    }
    [data-layout="scaled-scroller"] .si-frame > button {
      padding-inline: 11.3px;
    }
    /* Scrollbar gutters where the engine can lay one out: \`scrollbar-gutter\` keeps an inline
       one even under Chromium's hidden test scrollbars, \`::-webkit-scrollbar\` both in WebKit. */
    [data-layout^="gutter"] .si-frame {
      overflow: scroll;
      scrollbar-gutter: stable;
    }
    [data-layout^="gutter"] .si-frame::-webkit-scrollbar {
      width: 17px;
      height: 13px;
    }
    [data-layout^="gutter"] .si-frame::-webkit-scrollbar-thumb {
      background: #888;
    }
    [data-layout="gutter-both-edges"] .si-frame {
      scrollbar-gutter: stable both-edges;
    }
    [data-layout="gutter-vertical-rl"] .si-frame {
      writing-mode: vertical-rl;
    }
    [data-layout="gutter-vertical-lr"] .si-frame {
      writing-mode: vertical-lr;
    }
    [data-layout="gutter-fractional"] .si-frame {
      inline-size: 200.4px;
    }
    [data-layout="gutter-fractional"] .si-frame > button {
      padding-inline: 11.3px;
    }
    /* A long, fractional-width, guttered scroller under an unequal ancestor scale. */
    [data-layout="gutter-scaled-fractional"] {
      transform: scale(1.5, 0.75);
      transform-origin: 0 0;
      block-size: 200px;
    }
    [data-layout="gutter-scaled-fractional"] .si-frame {
      inline-size: 200.4px;
    }
    [data-layout="gutter-scaled-fractional"] .si-frame > button,
    [data-layout="scroller-1004"] .si-frame > button {
      min-inline-size: 180px;
    }
    /* A consumer's hidden rule that wins the cascade. */
    [data-layout="gutter-important"] .si-mark[hidden] {
      display: none !important;
    }
    /* A scale a rendered size alone can't tell from device-pixel snapping. */
    [data-layout="scroller-1004"] {
      transform: scale(1.004);
      transform-origin: 0 0;
    }
    [data-layout="scroller-1004"] .si-frame {
      inline-size: 200px;
      overflow-x: auto;
    }
    /* Long scrollers with fractional logical sizes under an unequal ancestor scale: a sideways
       writing mode; a writing-mode switch that keeps every logical size; a frame resized in the
       same render as a far selection. */
    :is(
      [data-layout="sideways-scaled"],
      [data-layout^="writing-scaled"],
      [data-layout="resize-scaled"]
    ) {
      transform: scale(1.5, 0.75);
      transform-origin: 0 0;
    }
    :is([data-layout="sideways-scaled"], [data-layout^="writing-scaled"]) .si-frame {
      inline-size: 200.4px;
      block-size: 130.4px;
      overflow: auto;
    }
    [data-layout="sideways-scaled"] .si-frame {
      writing-mode: sideways-lr;
    }
    [data-layout="writing-scaled-vertical"] .si-frame {
      writing-mode: vertical-lr;
    }
    [data-layout="resize-scaled"] .si-frame {
      inline-size: 200px;
      overflow-x: auto;
    }
    :is(
        [data-layout="sideways-scaled"],
        [data-layout^="writing-scaled"],
        [data-layout="resize-scaled"]
      )
      .si-frame
      > button {
      min-inline-size: 180px;
    }
    [data-layout="gutter-border-box"] .si-frame {
      box-sizing: border-box;
    }
    [data-layout="gutter-scaled"] {
      transform: scale(1.5, 0.75) translate(13px, 7px);
      transform-origin: 0 0;
      block-size: 200px;
    }
    [data-layout="inline"] .si-frame {
      display: inline;
    }
    [data-layout="zero-height"] .si-frame {
      block-size: 0;
      padding: 0;
      border: 0;
      overflow: visible;
    }
    [data-layout="zero-height"] {
      block-size: 60px;
    }
    acceptance-selection-indicator-fixture .si-wrap-frame {
      position: relative;
      display: flex;
      flex-wrap: wrap;
      gap: 7px;
      inline-size: 360px;
      padding: 5px;
      border: 3px solid #777;
    }
    acceptance-selection-indicator-fixture .si-media {
      justify-content: flex-start;
    }
    @media (min-width: 1100px) {
      acceptance-selection-indicator-fixture .si-media {
        justify-content: flex-end;
      }
    }
    acceptance-selection-indicator-fixture .si-feedback {
      position: relative;
      display: block;
      inline-size: 240px;
      /* Fixed, so the reveal resizes only items: a deeper element's resize would be delivered. */
      block-size: 70px;
      border: 3px solid #777;
    }
    acceptance-selection-indicator-fixture .si-feedback > button {
      display: block;
      inline-size: 100%;
      block-size: 30px;
      box-sizing: border-box;
    }
    /* Layout feedback: showing the mark narrows the item it measures. */
    acceptance-selection-indicator-fixture
      .si-feedback:has(> [data-testid="feedback-mark"]:not([hidden]))
      > button {
      inline-size: 80%;
    }
    acceptance-selection-indicator-fixture .si-toolbar {
      display: flex;
      gap: 12px;
    }
    acceptance-selection-indicator-fixture .si-toolbar[data-orientation="vertical"] {
      flex-direction: column;
    }
    /* A fractional-width frame with no scale: its whole-px offset width differs from its
       rendered width by its rounding alone. */
    acceptance-selection-indicator-fixture .si-frame.si-fractional {
      inline-size: 260.4px;
    }
    /* A positioned 150 px tall frame fragmented across two columns of 100 px: its observed
       border box (one column wide, 150 px) never matches its offset size (both columns). */
    acceptance-selection-indicator-fixture .si-columns {
      inline-size: 420px;
      block-size: 100px;
      columns: 2;
      column-gap: 20px;
      column-fill: auto;
    }
    acceptance-selection-indicator-fixture .si-columns-frame {
      position: relative;
      block-size: 150px;
    }
    acceptance-selection-indicator-fixture .si-columns-frame > button {
      display: block;
      inline-size: 100%;
      block-size: 30px;
      padding: 0;
      border: 0;
    }
    /* A 200 px frame under a scale a whole-px size can't tell from rounding. */
    acceptance-selection-indicator-fixture .si-small-scale {
      transform: scaleX(1.004);
      transform-origin: 0 0;
    }
    acceptance-selection-indicator-fixture .si-frame.si-small-scale-frame {
      inline-size: 200px;
    }
    acceptance-selection-indicator-fixture .si-toolbar .si-frame {
      flex: none;
      inline-size: 300px;
    }
    acceptance-selection-indicator-fixture
      .si-toolbar[data-orientation="vertical"]
      .si-frame[ogToolbarRadioGroup] {
      flex-direction: column;
    }
    acceptance-selection-indicator-fixture .si-host {
      display: block;
      padding: 8px;
    }
  `,
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach selection indicator behavior
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>

    <section data-testid="controls">
      @for (key of keys; track key) {
        <button type="button" [attr.data-testid]="'select-' + key" (click)="select(key)">
          Select {{ key }}
        </button>
      }
      <button type="button" data-testid="select-null" (click)="select(null)">Select none</button>
      <button type="button" data-testid="select-missing" (click)="select('missing')">
        Select a value no item has
      </button>
      <button type="button" data-testid="duplicate" (click)="duplicate.set(!duplicate())">
        Duplicate b
      </button>
      <button type="button" data-testid="remove-b" (click)="removed.set(!removed())">
        Remove b
      </button>
      <button type="button" data-testid="reorder" (click)="reverse()">Reverse the items</button>
      <button type="button" data-testid="flip-dir" (click)="flipDir()">Flip dir</button>
      <button type="button" data-testid="flip-dir-later" (click)="flipDirAfterRender()">
        Flip the outer dir from a write render hook
      </button>
      <button type="button" data-testid="flip-orientation" (click)="flipOrientation()">
        Flip orientation
      </button>
      <button type="button" data-testid="flip-toolbar" (click)="flipToolbar()">
        Flip the Toolbar's orientation
      </button>
      <button type="button" data-testid="manual" (click)="activation.set('manual')">
        Manual activation
      </button>
      <button type="button" data-testid="motion" (click)="motion.set(!motion())">
        Toggle motion
      </button>
      @for (entry of layouts; track entry) {
        <button type="button" [attr.data-testid]="'layout-' + entry" (click)="layout.set(entry)">
          {{ entry }}
        </button>
      }
      <output data-testid="tabs-value">{{ tab() ?? "null" }}</output>
      <output data-testid="tabs-outputs">{{ tabOutputs() }}</output>
      <output data-testid="single-value">{{ mark() ?? "null" }}</output>
      <output data-testid="radio-value">{{ radio() ?? "null" }}</output>
      <output data-testid="multiple-value">{{ marks().join(",") }}</output>
    </section>

    <div #outer data-testid="outer">
      <div
        class="si-layout"
        data-testid="layout"
        [attr.data-layout]="layout()"
        [attr.dir]="dirAttribute()"
      >
        <section
          ogTabs
          data-testid="tabs"
          [(value)]="tab"
          (valueChange)="tabOutputs.set(tabOutputs() + 1)"
          [orientation]="orientation()"
          [activation]="activation()"
        >
          <div ogTabsList aria-label="Tabs" class="si-frame" data-testid="tabs-frame">
            @for (item of items(); track item.key) {
              <button ogTabsTrigger [value]="item.value" [attr.data-testid]="'tab-' + item.key">
                Tab {{ label(item.key) }}
              </button>
            }
            <span ogTabsIndicator class="si-mark" data-testid="tabs-mark"></span>
          </div>
        </section>

        <section>
          <div
            ogToggleGroupSingle
            aria-label="Single"
            class="si-frame"
            data-testid="single-frame"
            [(value)]="mark"
            [orientation]="orientation()"
          >
            @for (item of items(); track item.key) {
              <button
                ogToggleGroupItem
                [value]="item.value"
                [attr.data-testid]="'single-' + item.key"
              >
                Mark {{ label(item.key) }}
              </button>
            }
            <span ogToggleGroupIndicator class="si-mark" data-testid="single-mark"></span>
          </div>
        </section>

        <section>
          <div
            ogRadioGroup
            aria-label="Radio"
            class="si-frame"
            data-testid="radio-frame"
            [(value)]="radio"
          >
            @for (item of items(); track item.key) {
              <button
                ogRadioGroupItem
                [value]="item.value"
                [attr.data-testid]="'radio-' + item.key"
              >
                Radio {{ label(item.key) }}
              </button>
            }
            <span ogRadioGroupIndicator class="si-mark" data-testid="radio-mark"></span>
          </div>
        </section>
      </div>
    </div>

    <section>
      <div
        ogToggleGroupMultiple
        aria-label="Multiple"
        class="si-frame"
        data-testid="multiple-frame"
        [(value)]="marks"
      >
        @for (key of ["a", "b", "c"]; track key) {
          <button ogToggleGroupItem [value]="key" [attr.data-testid]="'multiple-' + key">
            Many {{ key }}
          </button>
        }
        <span ogToggleGroupIndicator class="si-mark" data-testid="multiple-mark"></span>
      </div>
    </section>

    <section>
      <div
        ogToggleGroupSingle
        aria-label="Resize"
        class="si-wrap-frame"
        data-testid="resize-frame"
        [(value)]="resized"
      >
        @for (key of ["a", "b", "c", "d"]; track key) {
          <button ogToggleGroupItem [value]="key" [attr.data-testid]="'resize-' + key">
            Size {{ key }}
          </button>
        }
        <span ogToggleGroupIndicator class="si-mark" data-testid="resize-mark"></span>
      </div>
    </section>

    <section>
      <div
        ogRadioGroup
        aria-label="Media"
        class="si-frame si-media"
        data-testid="media-frame"
        value="b"
      >
        @for (key of ["a", "b"]; track key) {
          <button ogRadioGroupItem [value]="key" [attr.data-testid]="'media-' + key">
            Media {{ key }}
          </button>
        }
        <span ogRadioGroupIndicator class="si-mark" data-testid="media-mark"></span>
      </div>
    </section>

    <section>
      <div
        ogToggleGroupSingle
        aria-label="Feedback"
        class="si-feedback"
        data-testid="feedback-frame"
        value="b"
      >
        <button ogToggleGroupItem value="a" data-testid="feedback-a">Feedback a</button>
        <button ogToggleGroupItem value="b" data-testid="feedback-b" style="display: none">
          Feedback b
        </button>
        <span ogToggleGroupIndicator class="si-mark" data-testid="feedback-mark"></span>
      </div>
    </section>

    <section>
      <div
        ogToolbar
        aria-label="Formatting"
        class="si-toolbar"
        data-testid="toolbar"
        [orientation]="toolbarOrientation()"
      >
        <div
          ogToolbarToggleGroupSingle
          aria-label="Toolbar single"
          class="si-frame"
          data-testid="toolbar-single-frame"
          [(value)]="toolbarMark"
        >
          @for (key of ["a", "b", "c"]; track key) {
            <button ogToggleGroupItem [value]="key" [attr.data-testid]="'toolbar-single-' + key">
              Bar {{ key }}
            </button>
          }
          <span ogToggleGroupIndicator class="si-mark" data-testid="toolbar-single-mark"></span>
        </div>
        <div
          ogToolbarToggleGroupMultiple
          aria-label="Toolbar multiple"
          class="si-frame"
          data-testid="toolbar-multiple-frame"
          [(value)]="toolbarMarks"
        >
          @for (key of ["a", "b", "c"]; track key) {
            <button ogToggleGroupItem [value]="key" [attr.data-testid]="'toolbar-multiple-' + key">
              Many {{ key }}
            </button>
          }
          <span ogToggleGroupIndicator class="si-mark" data-testid="toolbar-multiple-mark"></span>
        </div>
        <div
          ogToolbarRadioGroup
          aria-label="Toolbar radio"
          class="si-frame"
          data-testid="toolbar-radio-frame"
          [(value)]="toolbarRadio"
        >
          @for (key of ["a", "b", "c"]; track key) {
            <button ogRadioGroupItem [value]="key" [attr.data-testid]="'toolbar-radio-' + key">
              Pick {{ key }}
            </button>
          }
          <span ogRadioGroupIndicator class="si-mark" data-testid="toolbar-radio-mark"></span>
        </div>
      </div>
    </section>

    <section ogTabs value="nested" data-testid="outer-tabs">
      <div ogTabsList aria-label="Outer" class="si-frame" data-testid="outer-tabs-frame">
        <button ogTabsTrigger value="first" data-testid="outer-tab-first">First</button>
        <button ogTabsTrigger value="nested" data-testid="outer-tab-nested">Nested</button>
        <span ogTabsIndicator class="si-mark" data-testid="outer-tabs-mark"></span>
      </div>
      <div ogTabsPanel value="first">First panel</div>
      <div ogTabsPanel value="nested">
        <div ogTabs value="three" data-testid="inner-tabs">
          <div ogTabsList aria-label="Inner" class="si-frame" data-testid="inner-tabs-frame">
            <button ogTabsTrigger value="one" data-testid="inner-tab-one">One</button>
            <button ogTabsTrigger value="two" data-testid="inner-tab-two">Two</button>
            <button ogTabsTrigger value="three" data-testid="inner-tab-three">Three</button>
            <span ogTabsIndicator class="si-mark" data-testid="inner-tabs-mark"></span>
          </div>
        </div>
      </div>
    </section>

    <section>
      <div
        ogToggleGroupSingle
        aria-label="Outer marks"
        class="si-frame"
        data-testid="mixed-toggle-frame"
        value="a"
      >
        <button ogToggleGroupItem value="a" data-testid="mixed-toggle-a">Toggle a</button>
        <button ogToggleGroupItem value="b" data-testid="mixed-toggle-b">Toggle b</button>
        <span ogToggleGroupIndicator class="si-mark" data-testid="mixed-toggle-mark"></span>
        <div class="si-host">
          <div
            ogRadioGroup
            aria-label="Inner radios"
            class="si-frame"
            data-testid="mixed-radio-frame"
            value="d"
          >
            <button ogRadioGroupItem value="c" data-testid="mixed-radio-c">Radio c</button>
            <button ogRadioGroupItem value="d" data-testid="mixed-radio-d">Radio d</button>
            <span ogRadioGroupIndicator class="si-mark" data-testid="mixed-radio-mark"></span>
          </div>
        </div>
      </div>
    </section>

    <section>
      <div
        ogRadioGroup
        aria-label="Outer radios"
        class="si-frame"
        data-testid="composed-radio-frame"
        value="b"
      >
        <button ogRadioGroupItem value="a" data-testid="composed-radio-a">Radio a</button>
        <button ogRadioGroupItem value="b" data-testid="composed-radio-b">Radio b</button>
        <span appRadioPill class="si-mark" data-testid="composed-radio-mark"></span>
        <div class="si-host">
          <div
            ogToggleGroupSingle
            aria-label="Inner marks"
            class="si-frame"
            data-testid="composed-toggle-frame"
            value="c"
          >
            <button ogToggleGroupItem value="c" data-testid="composed-toggle-c">Toggle c</button>
            <button ogToggleGroupItem value="d" data-testid="composed-toggle-d">Toggle d</button>
            <span appTogglePill class="si-mark" data-testid="composed-toggle-mark"></span>
          </div>
        </div>
      </div>
    </section>

    <section>
      <div
        ogToggleGroupSingle
        aria-label="Bare"
        class="si-frame"
        data-testid="bare-frame"
        value="a"
      >
        <button ogToggleGroupItem value="a" data-testid="bare-a">Bare a</button>
        <button ogToggleGroupItem value="b" data-testid="bare-b">Bare b</button>
      </div>
    </section>

    <section>
      @if (teardownRoot()) {
        <div ogTabs value="b" data-testid="teardown-tabs">
          <div ogTabsList aria-label="Teardown" class="si-frame" data-testid="teardown-frame">
            <button ogTabsTrigger value="a" data-testid="teardown-a">Teardown a</button>
            <button ogTabsTrigger value="b" data-testid="teardown-b">Teardown b</button>
            @if (teardownItem()) {
              <button ogTabsTrigger value="c" data-testid="teardown-c">Teardown c</button>
            }
            @if (teardownIndicator()) {
              <span ogTabsIndicator class="si-mark" data-testid="teardown-mark"></span>
            }
          </div>
        </div>
      }
    </section>

    <section>
      <button type="button" data-testid="mount-fractional" (click)="fractionalMark.set(true)">
        Mount the fractional frame's Indicator
      </button>
      <div ogTabs value="d" data-testid="fractional-tabs">
        <div
          ogTabsList
          aria-label="Fractional"
          class="si-frame si-fractional"
          data-testid="fractional-frame"
        >
          @for (key of fractionalKeys; track key) {
            <button ogTabsTrigger [value]="key" [attr.data-testid]="'fractional-' + key">
              Fractional {{ key }}
            </button>
          }
          @if (fractionalMark()) {
            <span ogTabsIndicator class="si-mark" data-testid="fractional-mark"></span>
          }
        </div>
      </div>
    </section>

    <section>
      <div class="si-columns" data-testid="columns">
        <div ogTabs value="b" data-testid="columns-tabs">
          <div ogTabsList aria-label="Columns" class="si-columns-frame" data-testid="columns-frame">
            @for (key of fractionalKeys; track key) {
              <button ogTabsTrigger [value]="key" [attr.data-testid]="'columns-' + key">
                Column {{ key }}
              </button>
            }
            <span ogTabsIndicator class="si-mark" data-testid="columns-mark"></span>
          </div>
        </div>
      </div>
    </section>

    <section>
      <button type="button" data-testid="show-hidden-frame" (click)="hiddenFrameShown.set(true)">
        Show the hidden frame
      </button>
      <div class="si-small-scale">
        <div ogTabs value="d" data-testid="hidden-frame-tabs">
          <div
            ogTabsList
            aria-label="Hidden frame"
            class="si-frame si-small-scale-frame"
            data-testid="hidden-frame-frame"
            [style.display]="hiddenFrameShown() ? null : 'none'"
          >
            @for (key of fractionalKeys; track key) {
              <button ogTabsTrigger [value]="key" [attr.data-testid]="'hidden-frame-' + key">
                Hidden {{ key }}
              </button>
            }
            <span ogTabsIndicator class="si-mark" data-testid="hidden-frame-mark"></span>
          </div>
        </div>
      </div>
    </section>

    <section>
      <button type="button" data-testid="mount-small-scale" (click)="smallScaleMark.set(true)">
        Mount the small-scale frame's Indicator
      </button>
      <div class="si-small-scale">
        <div ogTabs value="d" data-testid="small-scale-tabs">
          <div
            ogTabsList
            aria-label="Small scale"
            class="si-frame si-small-scale-frame"
            data-testid="small-scale-frame"
          >
            @for (key of fractionalKeys; track key) {
              <button ogTabsTrigger [value]="key" [attr.data-testid]="'small-scale-' + key">
                Small {{ key }}
              </button>
            }
            @if (smallScaleMark()) {
              <span ogTabsIndicator class="si-mark" data-testid="small-scale-mark"></span>
            }
          </div>
        </div>
      </div>
    </section>
  `,
})
export class SelectionIndicatorFixture {
  readonly clientRendered = isPlatformBrowser(inject(PLATFORM_ID)) || null;
  readonly attached = signal(false);
  readonly keys = keys;
  readonly layouts: readonly Layout[] = [
    "plain",
    "scaled-parent",
    "scaled-ancestor",
    "scroller",
    "scaled-scroller",
    "gutter",
    "gutter-border-box",
    "gutter-scaled",
    "gutter-both-edges",
    "gutter-vertical-rl",
    "gutter-vertical-lr",
    "gutter-fractional",
    "gutter-scaled-fractional",
    "gutter-important",
    "scroller-1004",
    "sideways-scaled",
    "writing-scaled",
    "writing-scaled-vertical",
    "resize-scaled",
    "inline",
    "zero-height",
  ];

  readonly layout = signal<Layout>("plain");
  readonly dir = signal<"ltr" | "rtl">("ltr");
  readonly orientation = signal<OrigamiTabsOrientation>("horizontal");
  readonly activation = signal<OrigamiTabsActivation>("automatic");
  readonly toolbarOrientation = signal<OrigamiToolbarOrientation>("horizontal");
  readonly motion = signal(false);
  readonly order = signal(keys);
  readonly duplicate = signal(false);
  readonly removed = signal(false);

  readonly tab = signal<string | null>("b");
  readonly tabOutputs = signal(0);
  readonly mark = signal<string | null>("b");
  readonly radio = signal<string | null>("b");
  readonly marks = signal<readonly string[]>([]);
  readonly resized = signal<string | null>("b");
  readonly toolbarMark = signal<string | null>("b");
  readonly toolbarMarks = signal<readonly string[]>(["c"]);
  // Not the first radio, whose place in the group stays put when the Toolbar switches axis.
  readonly toolbarRadio = signal<string | null>("b");

  readonly teardownRoot = signal(true);
  readonly teardownItem = signal(true);
  readonly teardownIndicator = signal(true);

  /** The fractional frame's Indicator, mounted only on demand: its first measurement is a reveal. */
  readonly fractionalMark = signal(false);
  /** The same under `scaleX(1.004)`, in a 200 px frame. */
  readonly smallScaleMark = signal(false);
  /** A frame under the same scale that starts `display: none`, its Indicator mounted with it. */
  readonly hiddenFrameShown = signal(false);
  readonly fractionalKeys = ["a", "b", "c", "d"];

  /** Only `rtl` is written, so a `dir` on the outer wrapper reaches the groups while this is `ltr`. */
  readonly dirAttribute = computed(() => {
    if (this.dir() === "rtl") {
      return "rtl";
    }

    return null;
  });

  readonly items = computed(() => {
    const items: Item[] = [];

    for (const key of this.order()) {
      const isRemoved = key === "b" && this.removed();

      if (!isRemoved) {
        items.push({ key, value: key });
      }

      if (key === "b" && this.duplicate()) {
        items.push({ key: "b2", value: "b" });
      }
    }

    return items;
  });

  private readonly outer = viewChild.required<ElementRef<HTMLElement>>("outer");
  readonly #injector = inject(Injector);

  constructor() {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) {
      return;
    }

    const application = inject(ApplicationRef);
    const hooks = window as unknown as SelectionIndicatorHooks;
    let renders = 0;

    afterEveryRender(() => {
      renders += 1;
    });
    hooks.siRenders = () => renders;
    hooks.siTeardown = (part, present = false) => {
      if (part === "item") {
        this.teardownItem.set(present);
      }

      if (part === "indicator") {
        this.teardownIndicator.set(present);
      }

      if (part === "root") {
        this.teardownRoot.set(present);
      }

      application.tick();
    };
    hooks.siResize = (inlineSize, value) => {
      for (const frame of ["tabs-frame", "single-frame", "radio-frame"]) {
        this.outer()
          .nativeElement.querySelector<HTMLElement>(`[data-testid="${frame}"]`)!
          .style.setProperty("inline-size", inlineSize);
      }

      this.select(value);
      application.tick();
    };
    hooks.siLive = (change) => {
      if (change === "dir") {
        this.flipDir();
      }

      if (change === "dir-later") {
        this.flipDirAfterRender();
      }

      if (change === "orientation") {
        this.flipOrientation();
      }

      if (change === "toolbar") {
        this.flipToolbar();
      }

      if (change === "reorder") {
        this.reverse();
      }

      application.tick();
    };
  }

  /** Item d's label is longer, so a move onto it changes the mark's width too. */
  label(key: string): string {
    if (key === "d") {
      return "d, details";
    }

    return key;
  }

  select(value: string | null): void {
    this.tab.set(value);
    this.mark.set(value);
    this.radio.set(value);
  }

  reverse(): void {
    this.order.set([...this.order()].reverse());
  }

  flipDir(): void {
    if (this.dir() === "ltr") {
      this.dir.set("rtl");

      return;
    }

    this.dir.set("ltr");
  }

  /** Writes `dir` on the outer wrapper from another hook's write phase in the next render. */
  flipDirAfterRender(): void {
    afterNextRender(
      {
        write: () => {
          const outer = this.outer().nativeElement;

          if (outer.dir === "rtl") {
            outer.dir = "ltr";

            return;
          }

          outer.dir = "rtl";
        },
      },
      { injector: this.#injector },
    );
  }

  flipOrientation(): void {
    if (this.orientation() === "horizontal") {
      this.orientation.set("vertical");

      return;
    }

    this.orientation.set("horizontal");
  }

  flipToolbar(): void {
    if (this.toolbarOrientation() === "horizontal") {
      this.toolbarOrientation.set("vertical");

      return;
    }

    this.toolbarOrientation.set("horizontal");
  }
}
