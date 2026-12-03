import { Component, afterNextRender, signal } from "@angular/core";
import {
  OrigamiNavigationMenu,
  OrigamiNavigationMenuItem,
  OrigamiNavigationMenuPanel,
  OrigamiNavigationMenuTrigger,
} from "@loozo/origami-ui/navigation-menu";

// NV split boundary: an item whose Panel is in its own hydrate boundary, and an item that is
// itself in one, both closed in server HTML.
// Without incremental hydration the server renders the block's placeholder, so the boundary case
// runs under incremental hydration only.
@Component({
  selector: "acceptance-navigation-menu-split-panel",
  imports: [OrigamiNavigationMenuPanel],
  host: { style: "display: contents", "[attr.data-client-rendered]": "rendered()" },
  template: `
    <button type="button" data-testid="split-hydrate">Hydrate the Panel</button>
    <div ogNavigationMenuPanel id="split-panel" class="panel" data-testid="split-panel">
      <a href="#split" data-testid="split-link">Deferred link</a>
    </div>
  `,
  styles: `
    .panel {
      display: block;
      width: 400px;
      height: 80px;
      border: 1px solid;
    }

    .panel[hidden] {
      display: none;
    }
  `,
})
export class NavigationMenuSplitPanel {
  /** "true" once this component rendered in the browser, after its hydration. */
  readonly rendered = signal<string | null>(null);

  constructor() {
    afterNextRender(() => this.rendered.set("true"));
  }
}

/** A whole Item, Trigger and Panel included, for its own hydrate boundary. */
@Component({
  selector: "acceptance-navigation-menu-split-item",
  imports: [OrigamiNavigationMenuItem, OrigamiNavigationMenuPanel, OrigamiNavigationMenuTrigger],
  host: { style: "display: contents", "[attr.data-client-rendered]": "rendered()" },
  template: `
    <div ogNavigationMenuItem value="split-item">
      <button type="button" ogNavigationMenuTrigger id="split-item-trigger">Deferred item</button>
      <div ogNavigationMenuPanel id="split-item-panel" class="panel" data-testid="split-item-panel">
        <a href="#split-item" data-testid="split-item-link">Deferred item link</a>
      </div>
      <button type="button" data-testid="split-item-wake">Hydrate the Item</button>
    </div>
  `,
  styles: `
    .panel {
      display: block;
      width: 400px;
      height: 80px;
      border: 1px solid;
    }

    .panel[hidden] {
      display: none;
    }
  `,
})
export class NavigationMenuSplitItem {
  /** "true" once this component rendered in the browser, after its hydration. */
  readonly rendered = signal<string | null>(null);

  constructor() {
    afterNextRender(() => this.rendered.set("true"));
  }
}

@Component({
  selector: "acceptance-navigation-menu-split-fixture",
  imports: [
    NavigationMenuSplitItem,
    NavigationMenuSplitPanel,
    OrigamiNavigationMenu,
    OrigamiNavigationMenuItem,
    OrigamiNavigationMenuTrigger,
  ],
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach split navigation menu
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>
    <nav
      ogNavigationMenu
      aria-label="Split"
      data-testid="split-root"
      [(value)]="value"
      (valueChange)="changes.set(changes() + ($event ?? '-'))"
    >
      <div ogNavigationMenuItem value="split">
        <!-- No test ID: the retention check would flag aria-controls, which drops while the Panel is dehydrated. -->
        <button type="button" ogNavigationMenuTrigger id="split-trigger">Deferred</button>
        @defer (hydrate on interaction) {
          <acceptance-navigation-menu-split-panel data-testid="split-boundary" />
        } @placeholder {
          <span>Deferred panel</span>
        }
      </div>
      @defer (hydrate on interaction) {
        <acceptance-navigation-menu-split-item data-testid="split-item-boundary" />
      } @placeholder {
        <span>Deferred item</span>
      }
    </nav>
    <button type="button" data-testid="split-close" (click)="value.set(null)">
      Close by the application
    </button>
    <button type="button" data-testid="split-request-item" (click)="value.set('split-item')">
      Request the deferred item
    </button>
    <output data-testid="split-changes">{{ changes() }}</output>
  `,
})
export class NavigationMenuSplitFixture {
  readonly attached = signal(false);
  readonly value = signal<string | null>(null);
  readonly changes = signal("");
}
