import { Component, afterNextRender, signal } from "@angular/core";
import {
  OrigamiHoverCard,
  OrigamiHoverCardContent,
  OrigamiHoverCardTrigger,
} from "@loozo/origami-ui/hover-card";

// HC server rendering and hydration: a card that starts open through its model, and a card whose
// Trigger is focused and blurred before hydration so its focus and blur are replayed.
@Component({
  selector: "acceptance-hover-card-server-fixture",
  imports: [OrigamiHoverCard, OrigamiHoverCardContent, OrigamiHoverCardTrigger],
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach hover card server fixture
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>
    <output data-testid="server-hydrated">{{ hydrated() }}</output>

    <p class="text">
      Started by
      <span ogHoverCard [open]="startOpen()" (openChange)="startOpen.set($event)">
        <a ogHoverCardTrigger href="#start" data-testid="start-trigger">&#64;start</a>
        <span
          ogHoverCardContent
          class="card"
          role="group"
          aria-label="Start"
          data-testid="start-content"
          >Open from the server</span
        >
      </span>
    </p>
    <output data-testid="start-state">{{ startOpen() }}</output>

    <p class="text">
      <button type="button" data-testid="replay-before">Before</button>
      Replayed by
      <span
        ogHoverCard
        [openDelay]="80"
        [closeDelay]="80"
        (openChange)="
          replayOpen.set($event); replayChanges.set(replayChanges() + ($event ? '+' : '-'))
        "
      >
        <a
          ogHoverCardTrigger
          href="#replay"
          data-testid="replay-trigger"
          (click)="$event.preventDefault()"
          >&#64;replay</a
        >
        <span
          ogHoverCardContent
          class="card"
          role="group"
          aria-label="Replay"
          data-testid="replay-content"
          ><button type="button" data-testid="replay-inside">Inside</button></span
        >
      </span>
      <button type="button" data-testid="replay-after">After</button>
    </p>
    <output data-testid="replay-state">{{ replayOpen() }}</output>
    <output data-testid="replay-changes">{{ replayChanges() }}</output>
  `,
  styles: `
    .text {
      margin: 24px 32px 160px;
    }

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
export class HoverCardServerFixture {
  readonly attached = signal(false);
  readonly startOpen = signal(true);
  readonly replayOpen = signal(false);
  readonly replayChanges = signal("");
  /** True once this component rendered in the browser, after its hydration. */
  readonly hydrated = signal(false);

  constructor() {
    afterNextRender(() => this.hydrated.set(true));
  }
}
