import { Service, inject } from "@angular/core";
import type { Signal } from "@angular/core";
import type { Observable } from "rxjs";
import type { OrigamiColor } from "./color";
import { ColorAreaContext } from "./color-area-context";

/**
 * Locally provided readonly facade over the nearest Color area. Areas in one picker share its
 * colour; each standalone area owns its own.
 */
@Service({ autoProvided: false })
export class OrigamiColorAreaState {
  readonly #context = inject(ColorAreaContext);

  /** The colour it edits, as it is, or null: the picker's inside a picker. No writable alias. */
  readonly value: Signal<OrigamiColor | null> = this.#context.owner.color;
  /**
   * Saturation, 0–100, in the area's space: the x slider's value. A value converted from another
   * space is on its nearest whole value when within 1e-9 of it; the null base's while null.
   */
  readonly x: Signal<number> = this.#context.x;
  /** Brightness (HSB) or lightness (HSL), 0–100: the y slider's value, read as `x` is. */
  readonly y: Signal<number> = this.#context.y;
  /** Effective disabled: the picker's or its own. */
  readonly disabled: Signal<boolean> = this.#context.disabled;
  /** Whether a pointer drag is live and user writes apply; false on the server and for a replayed press. */
  readonly dragging: Signal<boolean> = this.#context.dragging;
  /**
   * The area's `valueCommit` commits: the colour once a user edit is finished. Silent inside a
   * picker, whose `valueCommit` commits instead. Completes when the area is destroyed, also
   * inside a picker.
   */
  readonly valueCommit: Observable<OrigamiColor | null> = this.#context.commits;
}
