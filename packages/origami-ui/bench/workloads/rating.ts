import { Component, signal } from "@angular/core";
import { OrigamiRating, OrigamiRatingItem } from "@loozo/origami-ui/rating";

@Component({
  selector: "bench-root, bench-rating",
  imports: [OrigamiRating, OrigamiRatingItem],
  template: `
    <div ogRating [(value)]="stars" clearable aria-label="Your rating">
      @for (n of steps; track n) {
        <button ogRatingItem [value]="n" [attr.aria-label]="n + ' stars'"></button>
      }
    </div>
  `,
})
export class Workload {
  protected readonly steps = [1, 2, 3, 4, 5];
  readonly stars = signal<number | null>(null);
}
