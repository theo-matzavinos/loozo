import { Component, computed, input, signal } from "@angular/core";
import {
  OrigamiAutocomplete,
  OrigamiAutocompleteContent,
  OrigamiAutocompleteInput,
  OrigamiAutocompleteItem,
} from "@loozo/origami-ui/autocomplete";

const fruits: readonly string[] = [
  "Apple",
  "Apricot",
  "Banana",
  "Blackberry",
  "Blueberry",
  "Cherry",
  "Grape",
  "Lemon",
  "Mango",
  "Peach",
];

// The text is the value: typing writes `text`, a suggestion fills it in, and nothing reverts it.
// Content stays mounted, so the Popover's exit runs; Enter with nothing highlighted searches.
@Component({
  selector: "app-fruit-search",
  imports: [
    OrigamiAutocomplete,
    OrigamiAutocompleteInput,
    OrigamiAutocompleteContent,
    OrigamiAutocompleteItem,
  ],
  template: `
    <div
      ogAutocomplete
      [(value)]="text"
      [autoHighlight]="autoHighlight()"
      [disabled]="disabled()"
      (submitted)="searched.set($event)"
    >
      <input ogAutocompleteInput aria-label="Search fruit" placeholder="Search fruit" />
      <div ogAutocompleteContent class="list" [gap]="4">
        @for (fruit of matches(); track fruit) {
          <div ogAutocompleteItem [value]="fruit">{{ fruit }}</div>
        } @empty {
          <p class="empty">No fruit contains “{{ text() }}”.</p>
        }
      </div>
    </div>
    <p>Searched for: {{ searched() ?? "nothing yet" }}</p>
  `,
  styles: `
    .list {
      min-inline-size: var(--og-anchor-width);
      max-block-size: min(15rem, var(--og-available-height));
      overflow-y: auto;
      padding: 0.25rem;
      border: 1px solid currentColor;
      color: inherit;
      background: var(--surface, Canvas);
    }

    [ogAutocompleteItem] {
      padding: 0.25rem 0.5rem;
      cursor: default;
    }

    [ogAutocompleteItem][data-active] {
      background: color-mix(in srgb, currentColor 15%, transparent);
    }

    .empty {
      margin: 0;
      padding: 0.25rem 0.5rem;
    }
  `,
})
export class FruitSearch {
  readonly autoHighlight = input(false);
  readonly disabled = input(false);
  readonly text = signal("");
  readonly searched = signal<string | null>(null);

  /** You filter: only the fruit containing the text is rendered. */
  readonly matches = computed(() => {
    const text = this.text().trim().toLowerCase();

    return fruits.filter((fruit) => fruit.toLowerCase().includes(text));
  });
}
