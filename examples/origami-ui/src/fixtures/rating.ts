import { isPlatformBrowser } from "@angular/common";
import { Component, PLATFORM_ID, PendingTasks, inject, signal } from "@angular/core";
import type { WritableSignal } from "@angular/core";
import {
  FormField,
  disabled,
  form,
  readonly as readonlyRule,
  required,
} from "@angular/forms/signals";
import {
  OrigamiField,
  OrigamiFieldDescription,
  OrigamiFieldError,
  OrigamiFieldLabel,
} from "@loozo/origami-ui/field";
import { OrigamiRadioGroup } from "@loozo/origami-ui/radio-group";
import { OrigamiRating, OrigamiRatingItem } from "@loozo/origami-ui/rating";
import { OrigamiToolbar, OrigamiToolbarItem } from "@loozo/origami-ui/toolbar";
import {
  AliasingRating,
  ReplacedRating,
  ReplacementRating,
  describeRating,
} from "./rating-composer.js";

// RT1–RT17. `stars` is five whole stars bound `[(value)]` from 2, outside a Field, with a
// toggled `disabled`, static `aria-describedby` and `aria-required`, and steps from a keyed
// `@for` the cases rewrite (to remove a hovered step or rebind its value), with State probes. `halves` is the README's
// half-star recipe, clearable, from 2.5, ten steps in five 48 × 44 px stars of two 24 px halves,
// with a toggled `dir="rtl"`. `review` is a Field naming a clearable root bound with
// `[formField]` to 2 under `required()` and flagged `readonly()` and `disabled()` rules, its Error
// under `@if`, and a State `preview()` probe read before the bound root renders. `locked` is
// disabled from the start at 2. `toolbar` puts step 1 directly in its root, steps 2 and 3 in a
// nested `ogToolbar` and steps 4 and 5 in a nested `ogRadioGroup`, each providing its own roving
// focus between the Rating and those steps. `foreign` is a Rating from 2 inside an `ogToolbar`,
// with an `ogToolbarItem` after its steps inside the Rating's element: a foreign roving part that
// joins the Rating's arrow sequence. `strings` has authored string values, one malformed. `outer` holds an `inner`
// Rating after its own steps. The composers are rating-composer.ts's. Steps are 44 × 44 px with
// 8 px gaps, so the pointer can rest between them inside the root. In the browser,
// `window.ratingFixture` is this fixture, so a case can seed values and switch flags without
// extra buttons. With `?hold-stability` in the URL, a browser-only pending task keeps the
// application unstable until `window.ratingReleaseStability()`, so eager hydration attaches
// listeners but holds its replay.

type Flag = "starsDisabled" | "rtl" | "locked" | "frozen" | "foreignDisabled" | "foreignEmpty";

type Section = "stars" | "halves" | "review" | "strings" | "outer" | "inner" | "aliasing";

type Seeded = "stars" | "halves" | "strings" | "outer" | "inner" | "toolbar" | "foreign";

/** One step of the `stars` Rating, tracked by `key`. */
interface Step {
  readonly key: string;
  readonly value: number;
}

function wholeSteps(): Step[] {
  const steps: Step[] = [];

  for (let value = 1; value <= 5; value += 1) {
    steps.push({ key: String(value), value });
  }

  return steps;
}

@Component({
  selector: "acceptance-rating-fixture",
  host: { "[attr.data-client-rendered]": "clientRendered" },
  imports: [
    FormField,
    OrigamiField,
    OrigamiFieldDescription,
    OrigamiFieldError,
    OrigamiFieldLabel,
    OrigamiRadioGroup,
    OrigamiRating,
    OrigamiRatingItem,
    OrigamiToolbar,
    OrigamiToolbarItem,
    AliasingRating,
    ReplacedRating,
  ],
  providers: [{ provide: ReplacementRating, useExisting: RatingFixture }],
  styles: `
    :host {
      display: block;
      color-scheme: dark;
      background: #151820;
      color: #eef0f6;
      font:
        1rem/1.45 system-ui,
        sans-serif;
      padding: 1rem;
    }
    [ogRating],
    .row {
      display: flex;
      gap: 8px;
      inline-size: max-content;
    }
    /* Wider than its five steps, so removing the last leaves the pointer inside the root. */
    .stars {
      inline-size: 300px;
    }
    .star {
      inline-size: 44px;
      block-size: 44px;
      padding: 0;
      border: 1px solid #9ba7be;
      border-radius: 6px;
      background: #2b3240;
    }
    .star[data-filled] {
      background: #ffce63;
    }
    [data-previewing] .star[data-filled] {
      background: #b39042;
    }
    .star[data-disabled] {
      opacity: 0.55;
    }
    /* The README's half-star recipe: 48 px stars, each half a 24 px button clipping one glyph. */
    .half-star {
      position: relative;
      display: block;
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
      stroke: #9ba7be;
    }
    .fill {
      visibility: hidden;
      fill: #ffce63;
    }
    .half {
      position: absolute;
      inset-block: 0;
      inline-size: 50%;
      overflow: hidden;
      padding: 0;
      border: 0;
      background: transparent;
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
    output {
      display: block;
    }
  `,
  template: `
    <h1>Rating</h1>
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach rating behavior
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>

    <section>
      <h2>Stars</h2>
      <button type="button" data-testid="stars-before">Before the stars</button>
      <div
        ogRating
        #starsRating="ogRating"
        [(value)]="values.stars"
        [disabled]="flags.starsDisabled()"
        aria-label="Stars"
        aria-describedby="stars-note"
        aria-required="false"
        class="stars"
        data-testid="stars"
        (valueChange)="record('stars', $event)"
        (touch)="touch('stars')"
      >
        @for (step of steps(); track step.key) {
          <button
            ogRatingItem
            [value]="step.value"
            [attr.aria-label]="step.key + ' stars'"
            [attr.data-testid]="'stars-' + step.key"
            class="star"
          ></button>
        }
      </div>
      <p id="stars-note">Five is best.</p>
      <button type="button" data-testid="stars-after">After the stars</button>
      <output data-testid="stars-value">{{ describe(values.stars()) }}</output>
      <output data-testid="stars-writes">{{ writes.stars() }}</output>
      <output data-testid="stars-history">{{ history.stars().join(",") }}</output>
      <output data-testid="stars-touches">{{ touches.stars() }}</output>
      <output data-testid="stars-preview">{{ describe(starsRating.state.preview()) }}</output>
      <output data-testid="stars-state"
        >{{ describe(starsRating.state.value()) }}|{{ starsRating.state.disabled() }}</output
      >
      <button type="button" data-testid="stars-focus" (click)="starsRating.focus()">
        Focus the stars
      </button>
    </section>

    <section>
      <h2>Half stars</h2>
      <div
        ogRating
        #halvesRating="ogRating"
        [(value)]="values.halves"
        clearable
        [attr.dir]="direction()"
        aria-label="Your rating"
        data-testid="halves"
        (valueChange)="record('halves', $event)"
      >
        @for (n of stars; track n) {
          <span class="half-star" [attr.data-testid]="'halves-star-' + n">
            <svg class="outline" viewBox="0 0 24 24" aria-hidden="true">
              <path [attr.d]="glyph" />
            </svg>
            <button
              ogRatingItem
              [value]="n - 0.5"
              [attr.aria-label]="n - 0.5 + ' stars'"
              [attr.data-testid]="'halves-' + (n - 0.5)"
              class="half start"
            >
              <svg class="fill" viewBox="0 0 24 24" aria-hidden="true">
                <path [attr.d]="glyph" />
              </svg>
            </button>
            <button
              ogRatingItem
              [value]="n"
              [attr.aria-label]="n + ' stars'"
              [attr.data-testid]="'halves-' + n"
              class="half end"
            >
              <svg class="fill" viewBox="0 0 24 24" aria-hidden="true">
                <path [attr.d]="glyph" />
              </svg>
            </button>
          </span>
        }
      </div>
      <output data-testid="halves-value">{{ describe(values.halves()) }}</output>
      <output data-testid="halves-writes">{{ writes.halves() }}</output>
      <output data-testid="halves-history">{{ history.halves().join(",") }}</output>
      <output data-testid="halves-preview">{{ describe(halvesRating.state.preview()) }}</output>
    </section>

    <section>
      <h2>Review</h2>
      <output data-testid="review-early-preview">{{
        describe(reviewRating.state.preview())
      }}</output>
      <div ogField #field="ogField">
        <span ogFieldLabel data-testid="review-label">How was your stay?</span>
        <p ogFieldDescription data-testid="review-description">Five is best.</p>
        <div
          ogRating
          #reviewRating="ogRating"
          [formField]="reviewForm.stars"
          clearable
          data-testid="review"
          (valueChange)="record('review', $event)"
        >
          @for (n of stars; track n) {
            <button
              ogRatingItem
              [value]="n"
              [attr.aria-label]="n + ' review stars'"
              [attr.data-testid]="'review-' + n"
              class="star"
            ></button>
          }
        </div>
        @if (field.state.errorsShown()) {
          <p ogFieldError data-testid="review-error">Pick a rating.</p>
        }
      </div>
      <button type="button" data-testid="review-outside">Outside the review</button>
      <button
        type="button"
        data-testid="review-focus"
        (click)="reviewForm.stars().focusBoundControl()"
      >
        Focus the review
      </button>
      <button type="button" data-testid="review-reset" (click)="reviewForm.stars().reset(4)">
        Reset the review to 4
      </button>
      <output data-testid="review-value">{{ describe(reviewModel().stars) }}</output>
      <output data-testid="review-writes">{{ writes.review() }}</output>
      <output data-testid="review-history">{{ history.review().join(",") }}</output>
      <output data-testid="review-state"
        >{{ reviewForm.stars().touched() }}|{{ reviewForm.stars().invalid() }}</output
      >
      <output data-testid="review-preview">{{ describe(reviewRating.state.preview()) }}</output>
    </section>

    <section>
      <h2>Locked</h2>
      <div ogRating [value]="2" disabled aria-label="Locked stars" data-testid="locked">
        @for (n of stars; track n) {
          <button
            ogRatingItem
            [value]="n"
            [attr.aria-label]="n + ' locked stars'"
            [attr.data-testid]="'locked-' + n"
            class="star"
          ></button>
        }
      </div>
    </section>

    <section>
      <h2>Intervening widgets</h2>
      <button type="button" data-testid="toolbar-before">Before the toolbar stars</button>
      <div
        ogRating
        #toolbarRating="ogRating"
        [(value)]="values.toolbar"
        aria-label="Toolbar stars"
        data-testid="toolbar"
      >
        <button
          ogRatingItem
          [value]="1"
          aria-label="1 toolbar star"
          data-testid="toolbar-1"
          class="star"
        ></button>
        <div ogToolbar aria-label="Inner toolbar" class="row" data-testid="toolbar-inner">
          @for (n of [2, 3]; track n) {
            <button
              ogRatingItem
              [value]="n"
              [attr.aria-label]="n + ' toolbar stars'"
              [attr.data-testid]="'toolbar-' + n"
              class="star"
            ></button>
          }
        </div>
        <div ogRadioGroup aria-label="Inner radio group" class="row" data-testid="toolbar-radio">
          @for (n of [4, 5]; track n) {
            <button
              ogRatingItem
              [value]="n"
              [attr.aria-label]="n + ' toolbar stars'"
              [attr.data-testid]="'toolbar-' + n"
              class="star"
            ></button>
          }
        </div>
      </div>
      <button type="button" data-testid="toolbar-after">After the toolbar stars</button>
      <button type="button" data-testid="toolbar-focus" (click)="toolbarRating.focus()">
        Focus the toolbar stars
      </button>
      <output data-testid="toolbar-value">{{ describe(values.toolbar()) }}</output>
    </section>

    <section>
      <h2>Inside a fieldset</h2>
      <fieldset data-testid="fenced-set">
        <legend>Fenced stars</legend>
        <div
          ogRating
          [(value)]="fenced"
          clearable
          aria-label="Fenced stars"
          class="row"
          data-testid="fenced"
          (valueChange)="fencedWrites.update(increment)"
        >
          @for (n of [1, 2, 3]; track n) {
            <button
              ogRatingItem
              [value]="n"
              [attr.aria-label]="n + ' fenced stars'"
              [attr.data-testid]="'fenced-' + n"
              class="star"
            ></button>
          }
        </div>
      </fieldset>
      <output data-testid="fenced-value">{{ describe(fenced()) }}</output>
      <output data-testid="fenced-writes">{{ fencedWrites() }}</output>
    </section>

    <section>
      <h2>A foreign roving part</h2>
      <button type="button" data-testid="foreign-before">Before the foreign stars</button>
      <div ogToolbar aria-label="Outer toolbar" data-testid="foreign-toolbar">
        <div
          ogRating
          #foreignRating="ogRating"
          [(value)]="values.foreign"
          [disabled]="flags.foreignDisabled()"
          aria-label="Foreign stars"
          class="row"
          data-testid="foreign"
          (valueChange)="foreignWrites.update(increment)"
        >
          @for (n of flags.foreignEmpty() ? [] : [1, 2, 3]; track n) {
            <button
              ogRatingItem
              [value]="n"
              [attr.aria-label]="n + ' foreign stars'"
              [attr.data-testid]="'foreign-' + n"
              class="star"
            ></button>
          }
          <button ogToolbarItem data-testid="foreign-control">Toolbar control</button>
        </div>
      </div>
      <button type="button" data-testid="foreign-focus" (click)="foreignRating.focus()">
        Focus the foreign stars
      </button>
      <output data-testid="foreign-value">{{ describe(values.foreign()) }}</output>
      <output data-testid="foreign-writes">{{ foreignWrites() }}</output>
    </section>

    <section>
      <h2>Strings</h2>
      <div
        ogRating
        [(value)]="values.strings"
        aria-label="Strings"
        data-testid="strings"
        (valueChange)="record('strings', $event)"
      >
        <button
          ogRatingItem
          value="1"
          aria-label="One"
          data-testid="strings-1"
          class="star"
        ></button>
        <button
          ogRatingItem
          value="2"
          aria-label="Two"
          data-testid="strings-2"
          class="star"
        ></button>
        <button
          ogRatingItem
          value="three"
          aria-label="Three"
          data-testid="strings-three"
          class="star"
        ></button>
      </div>
      <output data-testid="strings-value">{{ describe(values.strings()) }}</output>
      <output data-testid="strings-writes">{{ writes.strings() }}</output>
    </section>

    <section>
      <h2>Nested</h2>
      <div
        ogRating
        #outerRating="ogRating"
        [(value)]="values.outer"
        aria-label="Outer"
        data-testid="outer"
        (valueChange)="record('outer', $event)"
      >
        @for (n of [1, 2, 3]; track n) {
          <button
            ogRatingItem
            [value]="n"
            [attr.aria-label]="n + ' outer stars'"
            [attr.data-testid]="'outer-' + n"
            class="star"
          ></button>
        }
        <div
          ogRating
          #innerRating="ogRating"
          [(value)]="values.inner"
          aria-label="Inner"
          data-testid="inner"
          (valueChange)="record('inner', $event)"
        >
          @for (n of [1, 2, 3]; track n) {
            <button
              ogRatingItem
              [value]="n"
              [attr.aria-label]="n + ' inner stars'"
              [attr.data-testid]="'inner-' + n"
              class="star"
            ></button>
          }
        </div>
      </div>
      <output data-testid="outer-value">{{ describe(values.outer()) }}</output>
      <output data-testid="outer-preview">{{ describe(outerRating.state.preview()) }}</output>
      <output data-testid="inner-value">{{ describe(values.inner()) }}</output>
      <output data-testid="inner-preview">{{ describe(innerRating.state.preview()) }}</output>
    </section>

    <section>
      <h2>Aliasing composer</h2>
      <acceptance-aliasing-rating
        #aliasing
        [formField]="aliasForm.stars"
        aria-label="Aliasing stars"
        data-testid="aliasing"
        (valueChange)="record('aliasing', $event)"
      />
      <button type="button" data-testid="aliasing-outside">Outside the aliasing stars</button>
      <button
        type="button"
        data-testid="aliasing-focus"
        (click)="aliasForm.stars().focusBoundControl()"
      >
        Focus the aliasing stars
      </button>
      <output data-testid="aliasing-value">{{ describe(aliasModel().stars) }}</output>
      <output data-testid="aliasing-writes">{{ writes.aliasing() }}</output>
      <output data-testid="aliasing-touched">{{ aliasForm.stars().touched() }}</output>
    </section>

    <section>
      <h2>Replaced Options</h2>
      <acceptance-replaced-rating
        [value]="5"
        [disabled]="true"
        [clearable]="false"
        (valueChange)="decoyWrites.update(increment)"
        aria-label="Replaced stars"
        data-testid="replaced"
      />
      <output data-testid="replaced-value">{{ describe(value()) }}</output>
      <output data-testid="replaced-decoy-writes">{{ decoyWrites() }}</output>
    </section>
  `,
})
export class RatingFixture implements ReplacementRating {
  readonly clientRendered = isPlatformBrowser(inject(PLATFORM_ID)) || null;
  readonly #pendingTasks = inject(PendingTasks);
  readonly attached = signal(false);
  protected readonly describe = describeRating;
  protected readonly increment = (count: number): number => count + 1;
  protected readonly stars = [1, 2, 3, 4, 5];
  protected readonly glyph =
    "M12 2l2.9 6.9 7.1.6-5.4 4.7 1.6 7-6.2-3.8-6.2 3.8 1.6-7L2 9.5l7.1-.6z";

  readonly flags: Record<Flag, WritableSignal<boolean>> = {
    starsDisabled: signal(false),
    rtl: signal(false),
    locked: signal(false),
    frozen: signal(false),
    foreignDisabled: signal(false),
    foreignEmpty: signal(false),
  };
  readonly values: Record<Seeded, WritableSignal<number | null>> = {
    stars: signal(2),
    halves: signal(2.5),
    strings: signal(null),
    outer: signal(1),
    inner: signal(1),
    toolbar: signal(1),
    foreign: signal(2),
  };
  readonly writes: Record<Section, WritableSignal<number>> = {
    stars: signal(0),
    halves: signal(0),
    review: signal(0),
    strings: signal(0),
    outer: signal(0),
    inner: signal(0),
    aliasing: signal(0),
  };
  /** Every user write, in order, as `describe` prints it. */
  readonly history: Record<Section, WritableSignal<readonly string[]>> = {
    stars: signal([]),
    halves: signal([]),
    review: signal([]),
    strings: signal([]),
    outer: signal([]),
    inner: signal([]),
    aliasing: signal([]),
  };
  readonly touches = { stars: signal(0) };
  readonly foreignWrites = signal(0);
  /** Inside a plain `<fieldset>` Angular never binds, so a case can disable it before hydration. */
  readonly fenced = signal<number | null>(2);
  readonly fencedWrites = signal(0);
  readonly steps = signal<readonly Step[]>(wholeSteps());

  readonly reviewModel = signal<{ stars: number | null }>({ stars: 2 });
  readonly reviewForm = form(this.reviewModel, (path) => {
    required(path.stars);
    readonlyRule(path.stars, () => this.flags.locked());
    disabled(path.stars, () => this.flags.frozen());
  });

  readonly aliasModel = signal<{ stars: number | null }>({ stars: 1 });
  readonly aliasForm = form(this.aliasModel);

  // The replacement: the decoys are what the exposed own `value`, `disabled` and `clearable` say.
  readonly value = signal<number | null>(2);
  readonly disabled = signal(false);
  readonly clearable = signal(true);
  readonly decoyWrites = signal(0);

  constructor() {
    if (!this.clientRendered) {
      return;
    }

    (window as unknown as { ratingFixture: RatingFixture }).ratingFixture = this;

    const holdsStability = new URLSearchParams(location.search).has("hold-stability");

    if (holdsStability) {
      const release = this.#pendingTasks.add();

      (window as unknown as { ratingReleaseStability: () => void }).ratingReleaseStability =
        release;
    }
  }

  protected direction(): string | null {
    if (this.flags.rtl()) {
      return "rtl";
    }

    return null;
  }

  protected record(section: Section, value: number | null): void {
    this.writes[section].update(this.increment);
    this.history[section].update((history) => [...history, describeRating(value)]);
  }

  protected touch(section: "stars"): void {
    this.touches[section].update(this.increment);
  }

  /** An external write, never counted as a user write. */
  seed(section: Seeded, value: number | null): void {
    this.values[section].set(value);
  }

  /** Rewrites the `stars` steps; each entry's `key` keeps its view. */
  setSteps(steps: readonly Step[]): void {
    this.steps.set(steps);
  }

  /** Disables and re-enables the replaced Rating in one task. */
  blinkReplaced(): void {
    this.disabled.set(true);
    this.disabled.set(false);
  }
}
