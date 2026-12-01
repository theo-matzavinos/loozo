import { Component, Directive, Service, computed, inject, signal } from "@angular/core";
import type { Signal, WritableSignal } from "@angular/core";
import {
  OrigamiCombobox,
  OrigamiComboboxChip,
  OrigamiComboboxChips,
  OrigamiComboboxContent,
  OrigamiComboboxInput,
  OrigamiComboboxMultiple,
  OrigamiComboboxMultipleOptions,
  OrigamiComboboxOption,
  OrigamiComboboxOptions,
  OrigamiComboboxTrigger,
} from "@loozo/origami-ui/combobox";

// Combobox case CB42: replacement root Options whose properties are getters over the active one of
// two records, each with its own signals, so switching records changes which signals the root uses.

type Record<V> = {
  readonly value: WritableSignal<V>;
  readonly query: WritableSignal<string>;
  readonly open: WritableSignal<boolean>;
  readonly disabled: WritableSignal<boolean>;
};

function record<V>(value: V, disabled: boolean): Record<V> {
  return {
    value: signal(value),
    query: signal(""),
    open: signal(false),
    disabled: signal(disabled),
  };
}

/** Two records, A and B (B starts disabled), and which one the root uses. */
@Service({ autoProvided: false })
export class ComboboxRecordsSettings {
  readonly active = signal<"a" | "b">("a");
  readonly single = { a: record<string | null>(null, false), b: record<string | null>(null, true) };
  readonly multiple = {
    a: record<readonly string[]>([], false),
    b: record<readonly string[]>([], true),
  };
}

@Directive({
  selector: "[recordsCombobox]",
  exportAs: "recordsCombobox",
  hostDirectives: [OrigamiCombobox],
  providers: [OrigamiComboboxOptions.provideExisting(() => RecordsCombobox)],
})
export class RecordsCombobox implements OrigamiComboboxOptions<string> {
  readonly #settings = inject(ComboboxRecordsSettings);
  readonly #record = computed(() => this.#settings.single[this.#settings.active()]);

  get value(): WritableSignal<string | null> {
    return this.#record().value;
  }

  get query(): WritableSignal<string> {
    return this.#record().query;
  }

  get open(): WritableSignal<boolean> {
    return this.#record().open;
  }

  get disabled(): Signal<boolean> {
    return this.#record().disabled;
  }
}

@Directive({
  selector: "[recordsComboboxMultiple]",
  exportAs: "recordsComboboxMultiple",
  hostDirectives: [OrigamiComboboxMultiple],
  providers: [OrigamiComboboxMultipleOptions.provideExisting(() => RecordsComboboxMultiple)],
})
export class RecordsComboboxMultiple implements OrigamiComboboxMultipleOptions<string> {
  readonly #settings = inject(ComboboxRecordsSettings);
  readonly #record = computed(() => this.#settings.multiple[this.#settings.active()]);
  readonly state = inject(OrigamiComboboxMultiple).state;

  get value(): WritableSignal<readonly string[]> {
    return this.#record().value;
  }

  get query(): WritableSignal<string> {
    return this.#record().query;
  }

  get open(): WritableSignal<boolean> {
    return this.#record().open;
  }

  get disabled(): Signal<boolean> {
    return this.#record().disabled;
  }
}

const fruits: readonly string[] = ["Apple", "Banana", "Cherry"];

@Component({
  selector: "combobox-records",
  imports: [
    RecordsCombobox,
    RecordsComboboxMultiple,
    OrigamiComboboxInput,
    OrigamiComboboxContent,
    OrigamiComboboxOption,
    OrigamiComboboxChips,
    OrigamiComboboxChip,
    OrigamiComboboxTrigger,
  ],
  providers: [ComboboxRecordsSettings],
  template: `
    <section>
      <h2>Records</h2>
      <div recordsCombobox>
        <input ogComboboxInput aria-label="Record fruit" data-testid="record-input" />
        <button ogComboboxTrigger aria-label="All fruits" data-testid="record-trigger">▾</button>
        <div ogComboboxContent class="list" data-testid="record-list">
          @for (fruit of fruits; track fruit) {
            <div ogComboboxOption [value]="fruit">{{ fruit }}</div>
          }
        </div>
      </div>
      <div recordsComboboxMultiple #many="recordsComboboxMultiple">
        <div ogComboboxChips aria-label="Record fruits">
          @for (fruit of many.state.value(); track fruit) {
            <span ogComboboxChip [value]="fruit" [attr.data-testid]="'record-chip-' + fruit">{{
              fruit
            }}</span>
          }
          <input ogComboboxInput aria-label="Record fruits" data-testid="records-input" />
        </div>
        <button ogComboboxTrigger aria-label="All record fruits" data-testid="records-trigger">
          ▾
        </button>
        <div ogComboboxContent class="list" data-testid="records-list">
          @for (fruit of fruits; track fruit) {
            <div ogComboboxOption [value]="fruit" [attr.data-testid]="'records-' + fruit">
              {{ fruit }}
            </div>
          }
        </div>
      </div>
      <output data-testid="record-state">{{ describe() }}</output>
      <button type="button" data-testid="record-switch" (click)="switch()">Switch records</button>
      <button type="button" data-testid="record-enable" (click)="enableB()">Enable B</button>
    </section>
  `,
})
export class ComboboxRecords {
  readonly settings = inject(ComboboxRecordsSettings);
  readonly fruits = fruits;

  /** Each record's query, value and open, as `a:query/value/open b:…`, single then multiple. */
  describe(): string {
    const { single, multiple } = this.settings;
    const parts: string[] = [`active:${this.settings.active()}`];

    for (const name of ["a", "b"] as const) {
      parts.push(
        `${name}:${single[name].query()}/${single[name].value() ?? ""}/${single[name].open()}`,
      );
    }

    for (const name of ["a", "b"] as const) {
      parts.push(`m${name}:${multiple[name].query()}/${multiple[name].value().join("+")}`);
    }

    return parts.join(" ");
  }

  switch(): void {
    if (this.settings.active() === "a") {
      this.settings.active.set("b");

      return;
    }

    this.settings.active.set("a");
  }

  enableB(): void {
    this.settings.single.b.disabled.set(false);
    this.settings.multiple.b.disabled.set(false);
  }
}
