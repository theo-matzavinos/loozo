import { isPlatformBrowser } from "@angular/common";
import { Component, PLATFORM_ID, inject, signal } from "@angular/core";
import { OrigamiRating, OrigamiRatingItem } from "@loozo/origami-ui/rating";
import { describeRating } from "./rating-composer.js";

// RT14. A root whose steps 1 and 2 hydrate with the fixture while steps 3–5 sit in their own
// `@defer (hydrate on interaction)`, which starts with a button that hydrates it; the value 4 is
// a dormant step's. Without incremental hydration the server renders the block's placeholder and
// the browser renders the block once it loads.

@Component({
  selector: "acceptance-rating-split-fixture",
  host: { "[attr.data-client-rendered]": "clientRendered" },
  imports: [OrigamiRating, OrigamiRatingItem],
  styles: `
    [ogRating] {
      display: flex;
      gap: 8px;
      inline-size: max-content;
    }
    .star {
      inline-size: 44px;
      block-size: 44px;
    }
  `,
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach split rating behavior
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>

    <div
      ogRating
      [(value)]="split"
      aria-label="Split stars"
      data-testid="split"
      (valueChange)="writes.update(increment)"
    >
      <button
        ogRatingItem
        [value]="1"
        aria-label="1 star"
        data-testid="split-1"
        class="star"
      ></button>
      <button
        ogRatingItem
        [value]="2"
        aria-label="2 stars"
        data-testid="split-2"
        class="star"
      ></button>
      @defer (hydrate on interaction) {
        <div data-testid="split-block" [attr.data-client-rendered]="clientRendered">
          <button type="button" data-testid="split-hydrate">Hydrate the other stars</button>
          @for (n of [3, 4, 5]; track n) {
            <button
              ogRatingItem
              [value]="n"
              [attr.aria-label]="n + ' stars'"
              [attr.data-testid]="'split-' + n"
              class="star"
            ></button>
          }
        </div>
      } @placeholder {
        <p>Remaining stars</p>
      }
    </div>
    <output data-testid="split-value">{{ describe(split()) }}</output>
    <output data-testid="split-writes">{{ writes() }}</output>
  `,
})
export class RatingSplitFixture {
  readonly clientRendered = isPlatformBrowser(inject(PLATFORM_ID)) || null;
  readonly attached = signal(false);
  protected readonly describe = describeRating;
  protected readonly increment = (count: number): number => count + 1;
  readonly split = signal<number | null>(4);
  readonly writes = signal(0);
}
