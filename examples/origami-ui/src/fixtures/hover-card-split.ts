import { Component, PLATFORM_ID, afterNextRender, inject, signal } from "@angular/core";
import { isPlatformBrowser } from "@angular/common";
import {
  OrigamiHoverCard,
  OrigamiHoverCardContent,
  OrigamiHoverCardTrigger,
} from "@loozo/origami-ui/hover-card";

// HC split boundary: a card whose Trigger and Content are each in their own hydrate boundary, the
// Trigger's hydrating first. Without incremental hydration the server renders the blocks'
// placeholders, so the boundary case runs under incremental hydration only.
@Component({
  selector: "acceptance-hover-card-split-trigger",
  imports: [OrigamiHoverCardTrigger],
  host: { style: "display: contents" },
  template: `
    <a
      ogHoverCardTrigger
      href="#split"
      data-testid="split-trigger"
      (click)="$event.preventDefault()"
      >&#64;split</a
    >
  `,
})
export class HoverCardSplitTrigger {}

@Component({
  selector: "acceptance-hover-card-split-content",
  imports: [OrigamiHoverCardContent],
  host: { style: "display: contents", "[attr.data-client-rendered]": "rendered()" },
  template: `
    <span
      ogHoverCardContent
      class="card"
      role="group"
      aria-label="Split"
      data-testid="split-content"
      [gap]="8"
      ><button type="button" data-testid="split-inside">Inside</button></span
    >
  `,
  styles: `
    .card {
      box-sizing: border-box;
      width: 200px;
      padding: 8px;
      border: 1px solid;
      background: Canvas;
    }

    .card:popover-open {
      display: block;
    }
  `,
})
export class HoverCardSplitContent {
  /** "true" once this component rendered in the browser, after its hydration. */
  readonly rendered = signal<string | null>(null);

  constructor() {
    afterNextRender(() => this.rendered.set("true"));
  }
}

@Component({
  selector: "acceptance-hover-card-split-fixture",
  imports: [OrigamiHoverCard, HoverCardSplitTrigger, HoverCardSplitContent],
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach split hover card
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>
    <button type="button" data-testid="split-hydrate-trigger" (click)="triggerHydrated.set(true)">
      Hydrate the Trigger
    </button>
    <p>
      <button type="button" data-testid="split-before">Before</button>
      Split
      <span ogHoverCard [openDelay]="80" [closeDelay]="80" (openChange)="changed($event)">
        @defer (hydrate when triggerHydrated()) {
          <acceptance-hover-card-split-trigger />
        } @placeholder {
          <span>Split trigger</span>
        }
        @defer (hydrate when contentHydrated()) {
          <acceptance-hover-card-split-content />
        } @placeholder {
          <span>Split content</span>
        }
      </span>
      <button type="button" data-testid="split-after">After</button>
    </p>
    <output data-testid="split-opens">{{ opens() }}</output>
  `,
})
export class HoverCardSplitFixture {
  readonly attached = signal(false);
  readonly triggerHydrated = signal(false);
  readonly contentHydrated = signal(false);
  readonly opens = signal("");
  /** Each `openChange` with its time, for interval checks. */
  readonly #log: { open: boolean; at: number }[] = [];

  constructor() {
    // Hydrates Content from script, with no press that could count as an outside gesture.
    if (isPlatformBrowser(inject(PLATFORM_ID))) {
      (
        window as unknown as {
          hoverCardSplit: { hydrateContent(): void; log: { open: boolean; at: number }[] };
        }
      ).hoverCardSplit = {
        hydrateContent: () => this.contentHydrated.set(true),
        log: this.#log,
      };
    }
  }

  protected changed(open: boolean): void {
    this.opens.set(this.opens() + (open ? "+" : "-"));
    this.#log.push({ open, at: performance.now() });
  }
}
