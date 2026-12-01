import { Component, signal } from "@angular/core";
import { OrigamiField, OrigamiFieldDescription, OrigamiFieldLabel } from "@loozo/origami-ui/field";
import { OrigamiRating, OrigamiRatingItem } from "@loozo/origami-ui/rating";

// SSR-only consumer rendered by tests/acceptance/ssr-checks.mjs (RT1); never imported by browser
// routes. `field` is a `@for` of five steps inside a Field at 3; `later` puts steps 2 and 3 in a
// child component after step 1, at 3, so they register after step 1's first binding pass;
// `unmatched` is at 3.5, `empty` at null, `locked` disabled at 2 and `bare` has no steps.

@Component({
  selector: "server-rating-later",
  imports: [OrigamiRatingItem],
  template: `
    <button ogRatingItem [value]="2" aria-label="2 stars" data-testid="server-later-2"></button>
    <button ogRatingItem [value]="3" aria-label="3 stars" data-testid="server-later-3"></button>
  `,
})
export class ServerRatingLater {}

@Component({
  selector: "server-rating-app",
  imports: [
    OrigamiField,
    OrigamiFieldDescription,
    OrigamiFieldLabel,
    OrigamiRating,
    OrigamiRatingItem,
    ServerRatingLater,
  ],
  template: `
    <div ogField>
      <span ogFieldLabel data-testid="server-field-label">How was your stay?</span>
      <p ogFieldDescription data-testid="server-field-description">Five is best.</p>
      <div ogRating [(value)]="field" data-testid="server-field">
        @for (n of steps; track n) {
          <button
            ogRatingItem
            [value]="n"
            [attr.aria-label]="n + ' stars'"
            [attr.data-testid]="'server-field-' + n"
          ></button>
        }
      </div>
    </div>

    <div ogRating [(value)]="later" aria-label="Later" data-testid="server-later">
      <button ogRatingItem [value]="1" aria-label="1 star" data-testid="server-later-1"></button>
      <server-rating-later />
    </div>

    @for (section of sections; track section.name) {
      <div
        ogRating
        [value]="section.value"
        [disabled]="section.disabled"
        [attr.aria-label]="section.name"
        [attr.data-testid]="'server-' + section.name"
      >
        @for (n of [1, 2, 3, 4, 5]; track n) {
          <button
            ogRatingItem
            [value]="n"
            [attr.aria-label]="n + ' stars'"
            [attr.data-testid]="'server-' + section.name + '-' + n"
          ></button>
        }
      </div>
    }

    <div ogRating aria-label="Bare" data-testid="server-bare"></div>
  `,
})
export class ServerRatingConsumer {
  protected readonly steps = [1, 2, 3, 4, 5];
  protected readonly sections = [
    { name: "unmatched", value: 3.5, disabled: false },
    { name: "empty", value: null, disabled: false },
    { name: "locked", value: 2, disabled: true },
  ];
  readonly field = signal<number | null>(3);
  readonly later = signal<number | null>(3);
}
