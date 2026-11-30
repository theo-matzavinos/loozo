import { isPlatformBrowser } from "@angular/common";
import {
  Component,
  Directive,
  ElementRef,
  PLATFORM_ID,
  ViewEncapsulation,
  inject,
  signal,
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
  OrigamiTabsTrigger,
} from "@loozo/origami-ui/tabs";

/** Marks its host `data-attached` once a browser creates it: a block's client attachment. */
@Directive({ selector: "[splitAttached]" })
export class SplitAttached {
  constructor() {
    if (isPlatformBrowser(inject(PLATFORM_ID))) {
      inject<ElementRef<HTMLElement>>(ElementRef).nativeElement.setAttribute("data-attached", "");
    }
  }
}

// SI2. Two groups whose Indicator and selected item sit in different `@defer (hydrate when …)`
// blocks inside the same frame, woken by buttons outside them: the Tabs wakes its Indicator first,
// the RadioGroup its selected item first. Without incremental hydration the server renders the
// blocks' placeholders and the browser renders the blocks on idle.
@Component({
  selector: "acceptance-selection-indicator-split-fixture",
  encapsulation: ViewEncapsulation.None,
  host: { "[attr.data-client-rendered]": "clientRendered" },
  imports: [
    OrigamiTabs,
    OrigamiTabsList,
    OrigamiTabsTrigger,
    OrigamiTabsIndicator,
    OrigamiRadioGroup,
    OrigamiRadioGroupItem,
    OrigamiRadioGroupIndicator,
    SplitAttached,
  ],
  styles: `
    acceptance-selection-indicator-split-fixture .split-frame {
      position: relative;
      display: flex;
      gap: 7px;
      inline-size: 420px;
      padding: 5px;
      border: 3px solid #777;
    }
    acceptance-selection-indicator-split-fixture .split-mark {
      position: absolute;
      left: var(--og-indicator-left);
      top: var(--og-indicator-top);
      width: var(--og-indicator-width);
      height: var(--og-indicator-height);
      box-sizing: border-box;
      outline: 1px solid rgb(64 160 255);
    }
  `,
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach split selection indicator behavior
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>

    <button type="button" data-testid="wake-tabs-mark" (click)="tabsMark.set(true)">
      Wake the Tabs Indicator
    </button>
    <button type="button" data-testid="wake-tabs-item" (click)="tabsItem.set(true)">
      Wake the selected Tab
    </button>
    <button type="button" data-testid="wake-radio-mark" (click)="radioMark.set(true)">
      Wake the RadioGroup Indicator
    </button>
    <button type="button" data-testid="wake-radio-item" (click)="radioItem.set(true)">
      Wake the checked radio
    </button>

    <div ogTabs value="b" data-testid="split-tabs">
      <div ogTabsList aria-label="Split tabs" class="split-frame" data-testid="split-tabs-frame">
        <button ogTabsTrigger value="a" data-testid="split-tab-a">Tab a</button>
        @defer (hydrate when tabsItem()) {
          <button ogTabsTrigger value="b" splitAttached data-testid="split-tab-b">Tab b</button>
        } @placeholder {
          <span>Tab b</span>
        }
        @defer (hydrate when tabsMark()) {
          <span
            ogTabsIndicator
            class="split-mark"
            splitAttached
            data-testid="split-tabs-mark"
          ></span>
        } @placeholder {
          <span></span>
        }
      </div>
    </div>

    <div
      ogRadioGroup
      aria-label="Split radios"
      value="b"
      class="split-frame"
      data-testid="split-radio-frame"
    >
      <button ogRadioGroupItem value="a" data-testid="split-radio-a">Radio a</button>
      @defer (hydrate when radioItem()) {
        <button ogRadioGroupItem value="b" splitAttached data-testid="split-radio-b">
          Radio b
        </button>
      } @placeholder {
        <span>Radio b</span>
      }
      @defer (hydrate when radioMark()) {
        <span
          ogRadioGroupIndicator
          class="split-mark"
          splitAttached
          data-testid="split-radio-mark"
        ></span>
      } @placeholder {
        <span></span>
      }
    </div>
  `,
})
export class SelectionIndicatorSplitFixture {
  readonly clientRendered = isPlatformBrowser(inject(PLATFORM_ID)) || null;
  readonly attached = signal(false);
  readonly tabsMark = signal(false);
  readonly tabsItem = signal(false);
  readonly radioMark = signal(false);
  readonly radioItem = signal(false);
}
