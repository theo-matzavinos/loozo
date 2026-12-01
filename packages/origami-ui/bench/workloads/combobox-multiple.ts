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

// The combobox entry's multiple root with chips, which only `all` renders: an entry has one
// scenario, the single root's.
const countries = [
  { id: 250, name: "France" },
  { id: 300, name: "Greece" },
  { id: 380, name: "Italy" },
];

const names = new Map(countries.map((country) => [country.id, country.name]));

@Component({
  selector: "bench-root, bench-combobox-multiple",
  imports: [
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
    <div ogComboboxMultiple [(value)]="chosen" [(query)]="query" #box="ogComboboxMultiple">
      <div ogComboboxChips aria-label="Chosen countries">
        @for (id of box.state.value(); track id) {
          <span ogComboboxChip [value]="id">
            {{ nameOf(id) }}
            <button ogComboboxChipRemove [attr.aria-label]="'Remove ' + nameOf(id)">×</button>
          </span>
        }
        <input ogComboboxInput aria-label="Countries" />
      </div>
      <button ogComboboxTrigger aria-label="All countries">▾</button>
      <div ogComboboxContent>
        @for (option of matches(); track option.id) {
          <div ogComboboxOption [value]="option.id">{{ option.name }}</div>
        }
      </div>
    </div>
  `,
})
export class Workload {
  readonly chosen = signal<readonly number[]>([300, 380]);
  readonly query = signal("");
  readonly matches = computed(() => {
    const query = this.query().trim().toLowerCase();
    const found = [];

    for (const country of countries) {
      if (country.name.toLowerCase().includes(query)) {
        found.push(country);
      }
    }

    return found;
  });

  nameOf(id: number): string {
    return names.get(id) ?? String(id);
  }
}
