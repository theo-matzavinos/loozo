import { Service, inject } from "@angular/core";
import type { Signal } from "@angular/core";
import type { Observable } from "rxjs";
import type { OrigamiColor } from "./color";
import { ColorSwatchGroupContext } from "./color-swatch-group-context";

/**
 * Locally provided readonly facade over the nearest Color swatch group. Groups in one picker
 * share its colour; each standalone group owns its own.
 */
@Service({ autoProvided: false })
export class OrigamiColorSwatchGroupState {
  readonly #context = inject(ColorSwatchGroupContext);

  /** The colour it edits, as it is, or null: the picker's inside a picker. No writable alias. */
  readonly value: Signal<OrigamiColor | null> = this.#context.owner.color;
  /** Effective disabled: the picker's or its own. */
  readonly disabled: Signal<boolean> = this.#context.disabled;
  /**
   * The group's `valueCommit` commits: the colour once a swatch activation wrote it. Silent
   * inside a picker, whose `valueCommit` commits instead. Completes when the group is destroyed,
   * also inside a picker.
   */
  readonly valueCommit: Observable<OrigamiColor | null> = this.#context.commits;
}
