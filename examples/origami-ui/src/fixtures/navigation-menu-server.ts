import { Component, PLATFORM_ID, afterNextRender, inject, signal } from "@angular/core";
import { isPlatformBrowser } from "@angular/common";
import {
  OrigamiNavigationMenu,
  OrigamiNavigationMenuItem,
  OrigamiNavigationMenuPanel,
  OrigamiNavigationMenuTrigger,
} from "@loozo/origami-ui/navigation-menu";

declare global {
  interface Window {
    /** Closes the started menu by an application write, without moving focus. */
    navigationMenuServerFixture?: { close(): void };
  }
}

// NV server rendering and hydration: a menu whose `value` opens an item in server HTML, and a menu
// whose Trigger is clicked before hydration so the click is replayed.
@Component({
  selector: "acceptance-navigation-menu-server-fixture",
  imports: [
    OrigamiNavigationMenu,
    OrigamiNavigationMenuItem,
    OrigamiNavigationMenuPanel,
    OrigamiNavigationMenuTrigger,
  ],
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach navigation menu server fixture
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>
    <output data-testid="server-hydrated">{{ hydrated() }}</output>

    <nav ogNavigationMenu aria-label="Started" data-testid="start-root" [(value)]="startValue">
      <ul class="items">
        <li ogNavigationMenuItem value="open">
          <button type="button" ogNavigationMenuTrigger class="trigger" data-testid="start-trigger">
            Open
          </button>
          <div ogNavigationMenuPanel class="panel" data-testid="start-panel">
            <a href="#start" data-testid="start-link">Started link</a>
          </div>
        </li>
        <li ogNavigationMenuItem value="closed">
          <button type="button" ogNavigationMenuTrigger class="trigger" data-testid="start-other">
            Closed
          </button>
          <div ogNavigationMenuPanel class="panel" data-testid="start-other-panel">
            Closed panel
          </div>
        </li>
      </ul>
    </nav>
    <output data-testid="start-value">{{ startValue() ?? "none" }}</output>

    <nav
      ogNavigationMenu
      aria-label="Replayed"
      data-testid="replay-root"
      (valueChange)="replayChanges.set(replayChanges() + ($event ?? '-'))"
    >
      <ul class="items">
        <li ogNavigationMenuItem value="replay">
          <button
            type="button"
            ogNavigationMenuTrigger
            class="trigger"
            data-testid="replay-trigger"
          >
            Replay
          </button>
          <div ogNavigationMenuPanel class="panel" data-testid="replay-panel">
            <a href="#replay" data-testid="replay-link">Replayed link</a>
          </div>
        </li>
      </ul>
    </nav>
    <output data-testid="replay-changes">{{ replayChanges() }}</output>
  `,
  styles: `
    nav {
      position: relative;
      display: block;
      width: 480px;
      min-height: 180px;
    }

    .items {
      display: flex;
      gap: 4px;
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .trigger {
      width: 110px;
      height: 44px;
    }

    .panel {
      position: absolute;
      top: 52px;
      inset-inline-start: 0;
      width: 440px;
      height: 100px;
      border: 1px solid;
    }
  `,
})
export class NavigationMenuServerFixture {
  readonly attached = signal(false);
  readonly startValue = signal<string | null>("open");
  readonly replayChanges = signal("");
  /** True once this component rendered in the browser, after its hydration. */
  readonly hydrated = signal(false);

  constructor() {
    afterNextRender(() => this.hydrated.set(true));

    if (isPlatformBrowser(inject(PLATFORM_ID))) {
      window.navigationMenuServerFixture = {
        close: () => this.startValue.set(null),
      };
    }
  }
}
