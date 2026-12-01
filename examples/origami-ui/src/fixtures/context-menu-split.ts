import { Component, PLATFORM_ID, inject, signal } from "@angular/core";
import { isPlatformBrowser } from "@angular/common";
import {
  OrigamiContextMenuTrigger,
  OrigamiMenu,
  OrigamiMenuContent,
  OrigamiMenuItem,
} from "@loozo/origami-ui/menu";

// CM split boundaries: a Menu whose area and Content are each in their own hydrate boundary. Without
// incremental hydration the server renders the blocks' placeholders, so the case runs under
// incremental hydration only.
@Component({
  selector: "acceptance-context-menu-split-area",
  imports: [OrigamiContextMenuTrigger],
  host: { style: "display: contents" },
  template: ` <div ogContextMenuTrigger class="area" data-testid="split-area">Split area</div> `,
  styles: `
    .area {
      box-sizing: border-box;
      width: 300px;
      height: 120px;
      border: 1px solid;
    }
  `,
})
export class ContextMenuSplitArea {}

@Component({
  selector: "acceptance-context-menu-split-content",
  imports: [OrigamiMenuContent, OrigamiMenuItem],
  host: { style: "display: contents" },
  template: `
    <div ogMenuContent class="menu" data-testid="split-content" aria-label="Split actions">
      <button ogMenuItem data-testid="split-item">Split action</button>
    </div>
  `,
  styles: `
    .menu:not(:popover-open) {
      display: none;
    }
  `,
})
export class ContextMenuSplitContent {}

@Component({
  selector: "acceptance-context-menu-split-fixture",
  imports: [OrigamiMenu, ContextMenuSplitArea, ContextMenuSplitContent],
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach split context menu
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>
    <button type="button" data-testid="split-hydrate-area" (click)="areaHydrated.set(true)">
      Hydrate the area
    </button>
    <button type="button" data-testid="split-hydrate-content" (click)="contentHydrated.set(true)">
      Hydrate the Content
    </button>
    <div ogMenu (openChange)="opens.set(opens() + ($event ? '+' : '-'))">
      @defer (hydrate when areaHydrated()) {
        <acceptance-context-menu-split-area />
      } @placeholder {
        <span>Split area</span>
      }
      @defer (hydrate when contentHydrated()) {
        <acceptance-context-menu-split-content />
      } @placeholder {
        <span>Split content</span>
      }
    </div>
    <output data-testid="split-opens">{{ opens() }}</output>
  `,
})
export class ContextMenuSplitFixture {
  readonly attached = signal(false);
  readonly areaHydrated = signal(false);
  readonly contentHydrated = signal(false);
  readonly opens = signal("");

  constructor() {
    // Hydrates Content from script, with no press that could count as an outside gesture.
    if (isPlatformBrowser(inject(PLATFORM_ID))) {
      (window as unknown as { contextMenuSplit: { hydrateContent(): void } }).contextMenuSplit = {
        hydrateContent: () => this.contentHydrated.set(true),
      };
    }
  }
}
