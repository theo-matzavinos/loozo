import { Component, input, signal } from "@angular/core";
import { OrigamiRating, OrigamiRatingItem } from "@loozo/origami-ui/rating";

// Half stars: two radios per star, in ascending DOM order. Each star is 48 px wide, so each half
// is a 24 px button that clips its half of one full-size SVG glyph; logical insets put the start
// half on the right in right-to-left text. Hovering previews a score without changing it.
@Component({
  selector: "app-stay-review",
  imports: [OrigamiRating, OrigamiRatingItem],
  template: `
    <div
      ogRating
      [(value)]="score"
      [clearable]="clearable()"
      [disabled]="disabled()"
      aria-label="How was your stay?"
      class="stars"
    >
      @for (n of [1, 2, 3, 4, 5]; track n) {
        <span class="star">
          <svg class="outline" viewBox="0 0 24 24" aria-hidden="true">
            <path [attr.d]="glyph" />
          </svg>
          <button
            ogRatingItem
            [value]="n - 0.5"
            [attr.aria-label]="n - 0.5 + ' stars'"
            class="half start"
          >
            <svg class="fill" viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="glyph" /></svg>
          </button>
          <button ogRatingItem [value]="n" [attr.aria-label]="n + ' stars'" class="half end">
            <svg class="fill" viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="glyph" /></svg>
          </button>
        </span>
      }
    </div>
    <output>{{ score() ?? "No rating" }}</output>
  `,
  styles: `
    .stars {
      display: flex;
      gap: 4px;
      inline-size: max-content;
    }

    .star {
      position: relative;
      inline-size: 48px;
      block-size: 44px;
    }

    .outline,
    .fill {
      position: absolute;
      inset-block: 0;
      inline-size: 48px;
      block-size: 44px;
      pointer-events: none;
    }

    .outline {
      inset-inline-start: 0;
      fill: none;
      stroke: currentColor;
    }

    .fill {
      visibility: hidden;
      fill: #f5b301;
    }

    .half {
      position: absolute;
      inset-block: 0;
      inline-size: 50%;
      overflow: hidden;
      padding: 0;
      border: 0;
      background: transparent;
      cursor: pointer;
    }

    .start,
    .start .fill {
      inset-inline-start: 0;
    }

    .end,
    .end .fill {
      inset-inline-end: 0;
    }

    .half[data-filled] .fill {
      visibility: visible;
    }

    /* A preview that differs from the value. */
    .stars[data-previewing] .fill {
      opacity: 0.7;
    }

    .half:focus-visible {
      outline: 2px solid currentColor;
      outline-offset: -2px;
    }

    .half:disabled {
      cursor: default;
      opacity: 0.5;
    }

    @media (forced-colors: active) {
      .outline,
      .fill {
        forced-color-adjust: none;
      }

      .outline {
        stroke: CanvasText;
      }

      .fill {
        fill: Highlight;
      }
    }
  `,
})
export class StayReview {
  readonly clearable = input(false);
  readonly disabled = input(false);
  protected readonly score = signal<number | null>(3.5);
  protected readonly glyph =
    "M12 2l2.9 6.9 7.1.6-5.4 4.7 1.6 7-6.2-3.8-6.2 3.8 1.6-7L2 9.5l7.1-.6z";
}
