import { Component, computed, signal } from "@angular/core";
import {
  OrigamiComboboxChip,
  OrigamiComboboxChipRemove,
  OrigamiComboboxChips,
  OrigamiComboboxContent,
  OrigamiComboboxInput,
  OrigamiComboboxMultiple,
  OrigamiComboboxOption,
  OrigamiComboboxTrigger,
} from "@loozo/origami-ui/combobox";
import { OrigamiField, OrigamiFieldDescription, OrigamiFieldLabel } from "@loozo/origami-ui/field";

type Country = { readonly code: string; readonly name: string };

const countries: readonly Country[] = [
  { code: "at", name: "Austria" },
  { code: "be", name: "Belgium" },
  { code: "cy", name: "Cyprus" },
  { code: "fr", name: "France" },
  { code: "de", name: "Germany" },
  { code: "gr", name: "Greece" },
  { code: "it", name: "Italy" },
  { code: "nl", name: "Netherlands" },
  { code: "pt", name: "Portugal" },
  { code: "es", name: "Spain" },
];

const names = new Map(countries.map((country) => [country.code, country.name]));

// Chosen values are chips: Backspace or ← in the empty input reaches them, Backspace removes one.
@Component({
  selector: "app-countries-search",
  imports: [
    OrigamiField,
    OrigamiFieldLabel,
    OrigamiFieldDescription,
    OrigamiComboboxMultiple,
    OrigamiComboboxChips,
    OrigamiComboboxChip,
    OrigamiComboboxChipRemove,
    OrigamiComboboxInput,
    OrigamiComboboxTrigger,
    OrigamiComboboxContent,
    OrigamiComboboxOption,
  ],
  template: `
    <div ogField>
      <label ogFieldLabel>Countries</label>
      <div
        ogComboboxMultiple
        [(value)]="chosen"
        [(query)]="query"
        #box="ogComboboxMultiple"
        class="field"
      >
        <div ogComboboxChips aria-label="Chosen countries" class="chips">
          @for (code of box.state.value(); track code) {
            <span ogComboboxChip [value]="code" class="chip">
              {{ nameOf(code) }}
              <button ogComboboxChipRemove [attr.aria-label]="'Remove ' + nameOf(code)">×</button>
            </span>
          }
          <input ogComboboxInput placeholder="Search countries" />
        </div>
        <button ogComboboxTrigger aria-label="All countries">▾</button>
        <div ogComboboxContent class="list" [gap]="4">
          @for (option of matches(); track option.code) {
            <div ogComboboxOption [value]="option.code">{{ option.name }}</div>
          } @empty {
            <p class="empty">No country contains “{{ query() }}”.</p>
          }
        </div>
      </div>
      <p ogFieldDescription>Backspace or ← reaches chosen countries; Backspace removes one.</p>
      <p aria-live="polite">{{ box.state.value().length }} selected</p>
    </div>
  `,
  styles: `
    .field {
      display: inline-flex;
      gap: 0.25rem;
      align-items: start;
    }

    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem;
      align-items: center;
      max-inline-size: 24rem;
      padding: 0.25rem;
      border: 1px solid currentColor;
    }

    .chip {
      display: inline-flex;
      gap: 0.25rem;
      align-items: center;
      padding: 0 0.25rem 0 0.5rem;
      border-radius: 0.25rem;
      background: color-mix(in srgb, currentColor 15%, transparent);
    }

    .chip:focus-visible {
      outline: 2px solid currentColor;
      outline-offset: 1px;
    }

    .list {
      min-inline-size: var(--og-anchor-width);
      max-block-size: min(15rem, var(--og-available-height));
      overflow-y: auto;
      padding: 0.25rem;
      border: 1px solid currentColor;
      color: inherit;
      background: var(--surface, Canvas);
    }

    [ogComboboxOption] {
      padding: 0.25rem 0.5rem;
      cursor: default;
    }

    [ogComboboxOption][data-active] {
      background: color-mix(in srgb, currentColor 15%, transparent);
    }

    [ogComboboxOption][data-selected] {
      font-weight: 600;
    }

    .empty {
      margin: 0;
      padding: 0.25rem 0.5rem;
    }
  `,
})
export class CountriesSearch {
  readonly chosen = signal<readonly string[]>(["gr", "it"]);
  readonly query = signal("");

  /** The countries whose name contains the query. */
  readonly matches = computed(() => {
    const query = this.query().trim().toLowerCase();
    const found: Country[] = [];

    for (const country of countries) {
      if (country.name.toLowerCase().includes(query)) {
        found.push(country);
      }
    }

    return found;
  });

  /** A chip's text comes from your data: the Combobox never looks labels up. */
  nameOf(code: string): string {
    return names.get(code) ?? code;
  }
}
