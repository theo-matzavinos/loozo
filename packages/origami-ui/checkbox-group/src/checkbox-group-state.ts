import { Service, inject } from "@angular/core";
import type { Signal } from "@angular/core";
import { CheckboxGroupContext } from "./checkbox-group-context";

/** Locally provided readonly facade over the nearest Checkbox group; nested groups have independent owners. */
@Service({ autoProvided: false })
export class OrigamiCheckboxGroupState {
  readonly #context = inject(CheckboxGroupContext);

  /** Effective checked values, in the group's own order. No writable mutation alias is exposed. */
  readonly value: Signal<readonly string[]> = this.#context.value;
  /** Effective root disabled policy. External Options/model writes remain authoritative while disabled. */
  readonly disabled: Signal<boolean> = this.#context.disabled;
}
