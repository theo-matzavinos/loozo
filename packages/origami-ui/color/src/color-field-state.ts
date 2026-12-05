import { Service, inject } from "@angular/core";
import type { Signal } from "@angular/core";
import type { Observable } from "rxjs";
import type { OrigamiColor } from "./color";
import { ColorFieldContext } from "./color-field-context";

/**
 * Locally provided readonly facade over the nearest Color field. Fields in one picker share its
 * colour; each standalone field owns its own.
 */
@Service({ autoProvided: false })
export class OrigamiColorFieldState {
  readonly #context = inject(ColorFieldContext);

  /** The colour it edits, as it is, or null: the picker's inside a picker. No writable alias. */
  readonly value: Signal<OrigamiColor | null> = this.#context.owner.color;
  /**
   * The text the Input shows once a commit published it: the colour's in the attached Input's
   * format, or the invalid text a commit kept. Text being typed isn't in it until a commit. Before
   * an Input first attaches it is the colour's in the field's format; after the field's Input is
   * removed, the owner's draft shows it in `hexa` until an Input attaches again.
   */
  readonly text: Signal<string> = this.#context.text;
  /**
   * Whether a commit kept unparseable text, the parse error the owner's `[formField]` reports,
   * until a write, a refresh or a valid commit replaces it. Not the Field's shown errors.
   */
  readonly invalid: Signal<boolean> = this.#context.invalid;
  /** Effective disabled: the picker's or its own. */
  readonly disabled: Signal<boolean> = this.#context.disabled;
  /** The owner's bound field's `readonly()`: the picker's inside a picker; false without `[formField]`. */
  readonly readonly: Signal<boolean> = this.#context.readonly;
  /**
   * The field's `valueCommit` commits: the colour once a commit of edited text wrote it. Silent
   * inside a picker, whose `valueCommit` commits instead. Completes when the field is destroyed,
   * also inside a picker.
   */
  readonly valueCommit: Observable<OrigamiColor | null> = this.#context.commits;
}
