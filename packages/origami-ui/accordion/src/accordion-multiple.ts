import { Directive, Service, booleanAttribute, inject, input, model } from "@angular/core";
import type { Provider, Signal, WritableSignal } from "@angular/core";
import { ɵrequestMultipleSelection } from "@loozo/origami-ui/collection";
import { injectDeferred, ɵReplaceableOptions } from "@loozo/origami-ui/utils";
import {
  OrigamiAccordionOptions,
  OrigamiAccordionState,
  Selection,
  ɵOrigamiAccordionRoot,
} from "./accordion";

/**
 * Effective Multiple configuration; it does not contain Single's collapsible property.
 * Helper providers replace configuration locally; it is resolved after construction.
 */
export abstract class OrigamiAccordionMultipleOptions extends ɵReplaceableOptions {
  /** Writable readonly-array selection, default empty. Unknown values/order persist; user toggles allocate new arrays. */
  abstract readonly value: WritableSignal<readonly string[]>;
  /** Root user-request disabled policy, default false; external selection writes remain authoritative. */
  abstract readonly disabled: Signal<boolean>;

  /**
   * Replaces all Multiple configuration without merging unused defaults.
   * @param factory - Injection-context factory supplying value and disabled signals.
   * @returns A local provider. Ordinary writable signals do not emit an unused root model output.
   */
  static provideFactory(factory: () => OrigamiAccordionMultipleOptions): Provider {
    return { provide: OrigamiAccordionMultipleOptions, useFactory: factory };
  }
}

@Service({ autoProvided: false })
class MultipleSelection implements Selection {
  readonly #options = injectDeferred(OrigamiAccordionMultipleOptions);

  selected(value: string): boolean {
    return this.#options().value().includes(value);
  }

  locked(): boolean {
    return false;
  }

  request(value: string, expanded: boolean): void {
    ɵrequestMultipleSelection(this.#options().value, value, expanded);
  }
}

/**
 * Multiple-selection root. User toggles create new arrays, preserve other values/order and
 * never mutate the caller's array. Unmounted selections persist. No roles, headings, arrow
 * navigation or roving tabindex are supplied; consumers own those domain semantics.
 */
@Directive({
  selector: "[ogAccordionMultiple]",
  exportAs: "ogAccordionMultiple",
  hostDirectives: [ɵOrigamiAccordionRoot],
  providers: [
    MultipleSelection,
    { provide: Selection, useExisting: MultipleSelection },
    OrigamiAccordionMultipleOptions.provideExisting(() => OrigamiAccordionMultiple),
    OrigamiAccordionOptions.provideExisting(() => OrigamiAccordionMultipleOptions),
  ],
})
export class OrigamiAccordionMultiple implements OrigamiAccordionMultipleOptions {
  /** Own readonly-array model, default empty; valueChange emits accepted writes once. Substituted writable signals supply effective selection instead. */
  readonly value = model<readonly string[]>([]);
  /** Own root disabled input, default false with boolean-attribute coercion. Does not block authoritative external selection writes. */
  readonly disabled = input(false, { transform: booleanAttribute });
  /** Shared readonly nearest-root item order and effective disabled observation. */
  readonly state = inject(OrigamiAccordionState);
}
