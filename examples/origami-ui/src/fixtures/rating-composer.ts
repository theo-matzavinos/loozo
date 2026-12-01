import { Component, Directive, inject, input } from "@angular/core";
import type { WritableSignal } from "@angular/core";
import {
  OrigamiRating,
  OrigamiRatingItem,
  OrigamiRatingItemOptions,
  OrigamiRatingOptions,
} from "@loozo/origami-ui/rating";

// RT10. Two consumer components composing the root through `hostDirectives`:
// - `aliasing` exposes the root's own `value`/`valueChange`, `disabled` and `touch`, keeps the
//   default Options and forwards `focus()`; the fixture binds it with `[formField]`;
// - `replaced` takes its effective value, disabled and clearable from a factory over the
//   section's signals while its exposed own inputs are decoys, and its steps take their value
//   from a required `step` input through replacement item Options, their exposed own `value` a
//   decoy too.

/** Prints a rating value, or `none` for null. */
export function describeRating(value: number | null): string {
  if (value === null) {
    return "none";
  }

  return String(value);
}

/** A composer exposing the root's own model, `disabled` and `touch`, with the default Options. */
@Component({
  selector: "acceptance-aliasing-rating",
  imports: [OrigamiRatingItem],
  hostDirectives: [
    {
      directive: OrigamiRating,
      inputs: ["value", "disabled"],
      outputs: ["valueChange", "touch"],
    },
  ],
  styles: `
    :host {
      display: flex;
      gap: 8px;
      inline-size: max-content;
    }
  `,
  template: `
    @for (n of steps; track n) {
      <button
        ogRatingItem
        [value]="n"
        [attr.aria-label]="n + ' aliasing stars'"
        [attr.data-testid]="'aliasing-' + n"
        class="star"
      ></button>
    }
  `,
})
export class AliasingRating {
  protected readonly steps = [1, 2, 3];
  readonly #rating = inject(OrigamiRating);

  focus(options?: FocusOptions): void {
    this.#rating.focus(options);
  }
}

/** The section's effective replacement root Options. */
export abstract class ReplacementRating {
  abstract readonly value: WritableSignal<number | null>;
  abstract readonly disabled: WritableSignal<boolean>;
  abstract readonly clearable: WritableSignal<boolean>;
}

/** A step whose effective value is its required `step` input; its exposed own `value` is a decoy. */
@Directive({
  selector: "button[acceptanceRatingStep]",
  hostDirectives: [{ directive: OrigamiRatingItem, inputs: ["value: decoyValue"] }],
  providers: [
    OrigamiRatingItemOptions.provideFactory(() => {
      const step = inject(RatingStep);

      return { value: step.step };
    }),
  ],
})
export class RatingStep {
  readonly step = input.required<number>();
}

/** A composer whose effective Options come from a factory, its exposed own inputs decoys. */
@Component({
  selector: "acceptance-replaced-rating",
  imports: [RatingStep],
  hostDirectives: [
    {
      directive: OrigamiRating,
      inputs: ["value", "disabled", "clearable"],
      outputs: ["valueChange"],
    },
  ],
  providers: [
    OrigamiRatingOptions.provideFactory(() => {
      const replacement = inject(ReplacementRating);

      return {
        value: replacement.value,
        disabled: replacement.disabled.asReadonly(),
        clearable: replacement.clearable.asReadonly(),
      };
    }),
  ],
  styles: `
    :host {
      display: flex;
      gap: 8px;
      inline-size: max-content;
    }
  `,
  template: `
    @for (n of steps; track n) {
      <button
        acceptanceRatingStep
        [step]="n"
        [decoyValue]="9"
        [attr.aria-label]="n + ' replaced stars'"
        [attr.data-testid]="'replaced-' + n"
        class="star"
      ></button>
    }
  `,
})
export class ReplacedRating {
  protected readonly steps = [1, 2, 3];
}
