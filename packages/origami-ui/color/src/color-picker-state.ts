import { Service, inject } from "@angular/core";
import type { Signal } from "@angular/core";
import type { Observable } from "rxjs";
import type { OrigamiColor } from "./color";
import { ColorPickerContext } from "./color-picker-context";

/** Locally provided readonly facade over the nearest Color picker; nested pickers have independent owners. */
@Service({ autoProvided: false })
export class OrigamiColorPickerState {
  readonly #context = inject(ColorPickerContext);

  /** Effective colour, as it is, or null. No writable alias is exposed. */
  readonly value: Signal<OrigamiColor | null> = this.#context.owner.color;
  /** Effective disabled policy. External Options/model writes remain authoritative while disabled. */
  readonly disabled: Signal<boolean> = this.#context.owner.disabled;
  /** The bound field's `readonly()`; false without `[formField]` on the picker. */
  readonly readonly: Signal<boolean> = this.#context.owner.readonly;
  /** Whether its Field shows errors while the picker is the Field's control. */
  readonly invalid: Signal<boolean> = this.#context.invalid;
  /**
   * The picker's `valueCommit` commits: the colour, or null, once a part's user edit is
   * finished; never for external writes. Completes when the picker is destroyed.
   */
  readonly valueCommit: Observable<OrigamiColor | null> = this.#context.owner.commits;
}
