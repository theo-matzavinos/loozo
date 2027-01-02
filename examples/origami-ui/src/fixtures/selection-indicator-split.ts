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
  OrigamiToggleGroupSingle,
  OrigamiToggleGroupIndicator,
  OrigamiToggleGroupItem,
} from "@loozo/origami-ui/toggle-group";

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
// blocks inside the same frame, woken by buttons outside them: the ToggleGroup wakes its Indicator first,
// the RadioGroup its selected item first. Without incremental hydration the server renders the
// blocks' placeholders and the browser renders the blocks on idle.
@Component({
  selector: "acceptance-selection-indicator-split-fixture",
  encapsulation: ViewEncapsulation.None,
  host: { "[attr.data-client-rendered]": "clientRendered" },
  imports: [
    OrigamiToggleGroupSingle,
    OrigamiToggleGroupItem,
    OrigamiToggleGroupIndicator,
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

    <button type="button" data-testid="wake-single-mark" (click)="singleMark.set(true)">
      Wake the ToggleGroup Indicator
    </button>
    <button type="button" data-testid="wake-single-item" (click)="singleItem.set(true)">
      Wake the pressed item
    </button>
    <button type="button" data-testid="wake-radio-mark" (click)="radioMark.set(true)">
      Wake the RadioGroup Indicator
    </button>
    <button type="button" data-testid="wake-radio-item" (click)="radioItem.set(true)">
      Wake the checked radio
    </button>

    <div
      ogToggleGroupSingle
      value="b"
      aria-label="Split toggles"
      class="split-frame"
      data-testid="split-single-frame"
    >
      <button ogToggleGroupItem value="a" data-testid="split-single-a">Item a</button>
      @defer (hydrate when singleItem()) {
        <button ogToggleGroupItem value="b" splitAttached data-testid="split-single-b">
          Item b
        </button>
      } @placeholder {
        <span>Item b</span>
      }
      @defer (hydrate when singleMark()) {
        <span
          ogToggleGroupIndicator
          class="split-mark"
          splitAttached
          data-testid="split-single-mark"
        ></span>
      } @placeholder {
        <span></span>
      }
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
  readonly singleMark = signal(false);
  readonly singleItem = signal(false);
  readonly radioMark = signal(false);
  readonly radioItem = signal(false);
}
