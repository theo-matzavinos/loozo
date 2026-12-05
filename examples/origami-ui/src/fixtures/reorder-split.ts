import { isPlatformBrowser } from "@angular/common";
import { Component, PLATFORM_ID, inject, signal } from "@angular/core";
import {
  OrigamiReorderGrip,
  OrigamiReorderInstructions,
  OrigamiReorderItem,
  OrigamiReorderList,
  OrigamiReorderStatus,
} from "@loozo/origami-ui/reorder";

// DN11: a Reorder list whose row C sits across a hydrate boundary. Each row renders from the
// list's own order, keyed by value; C's row is its own `@defer (on immediate; hydrate when
// hydrateC())` block, so under incremental hydration C stays dehydrated, unregistered, until the
// page sets `hydrateC`. Without incremental hydration the server renders C's placeholder and the
// browser renders the block at once. In the browser, `window.reorderSplitFixture` is this fixture.

@Component({
  selector: "acceptance-reorder-split-fixture",
  host: { "[attr.data-client-rendered]": "clientRendered" },
  imports: [
    OrigamiReorderGrip,
    OrigamiReorderInstructions,
    OrigamiReorderItem,
    OrigamiReorderList,
    OrigamiReorderStatus,
  ],
  styles: `
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      align-items: center;
      gap: 6px;
      block-size: 44px;
    }
    [ogReorderGrip] {
      touch-action: none;
    }
    [ogReorderItem][data-dragging] {
      position: relative;
      translate: 0 var(--og-reorder-offset);
    }
  `,
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach split reorder behavior
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>

    <div
      ogReorderList
      #split="ogReorderList"
      [(value)]="value"
      data-testid="split"
      (valueChange)="history.set([...history(), $event.join(',')])"
    >
      <ul>
        @for (id of split.state.value(); track id) {
          @if (id === "c") {
            @defer (on immediate; hydrate when hydrateC()) {
              <li
                ogReorderItem
                value="c"
                label="C"
                data-testid="row-c"
                [attr.data-client-rendered]="clientRendered"
              >
                <button ogReorderGrip aria-label="Reorder C" data-testid="c-grip">⠿</button>
                <span>C</span>
              </li>
            } @placeholder {
              <li data-testid="row-c-placeholder">Deferred C</li>
            }
          } @else {
            <li
              ogReorderItem
              [value]="id"
              [label]="id.toUpperCase()"
              [attr.data-testid]="'row-' + id"
            >
              <button
                ogReorderGrip
                [attr.aria-label]="'Reorder ' + id.toUpperCase()"
                [attr.data-testid]="id + '-grip'"
              >
                ⠿
              </button>
              <span>{{ id.toUpperCase() }}</span>
            </li>
          }
        }
      </ul>
      <p ogReorderInstructions hidden></p>
      <div ogReorderStatus data-testid="split-status"></div>
    </div>
    <output data-testid="split-value">{{ value().join(",") }}</output>
    <output data-testid="split-history">{{ history().join("|") }}</output>
    <output data-testid="split-active">{{ split.state.active() }}</output>
  `,
})
export class ReorderSplitFixture {
  readonly clientRendered = isPlatformBrowser(inject(PLATFORM_ID)) || null;
  readonly attached = signal(false);
  readonly value = signal<readonly string[]>(["a", "b", "c", "d"]);
  /** Every write, in order. */
  readonly history = signal<readonly string[]>([]);
  /** Hydrates C's block under incremental hydration. */
  readonly hydrateC = signal(false);

  constructor() {
    if (this.clientRendered) {
      (window as unknown as { reorderSplitFixture: ReorderSplitFixture }).reorderSplitFixture =
        this;
    }
  }
}
