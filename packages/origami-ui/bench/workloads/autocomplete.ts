import { Component, computed, signal } from "@angular/core";
import {
  OrigamiAutocomplete,
  OrigamiAutocompleteContent,
  OrigamiAutocompleteInput,
  OrigamiAutocompleteItem,
} from "@loozo/origami-ui/autocomplete";

const fruits: readonly string[] = ["Apple", "Apricot", "Banana", "Cherry"];

@Component({
  selector: "bench-root, bench-autocomplete",
  imports: [
    OrigamiAutocomplete,
    OrigamiAutocompleteInput,
    OrigamiAutocompleteContent,
    OrigamiAutocompleteItem,
  ],
  template: `
    <form action="/search" role="search">
      <div ogAutocomplete #ac="ogAutocomplete" [(value)]="query">
        <input ogAutocompleteInput name="q" aria-label="Search fruit" />
        @if (ac.state.open()) {
          <div ogAutocompleteContent aria-label="Fruit">
            @for (fruit of matches(); track fruit) {
              <div ogAutocompleteItem [value]="fruit">{{ fruit }}</div>
            }
          </div>
        }
      </div>
      <button type="submit">Search</button>
    </form>
  `,
})
export class Workload {
  readonly query = signal("");
  readonly matches = computed(() => {
    const text = this.query().toLowerCase();

    return fruits.filter((fruit) => fruit.toLowerCase().includes(text));
  });
}
