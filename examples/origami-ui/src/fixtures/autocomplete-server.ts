import { Component, afterNextRender, computed, signal } from "@angular/core";
import { FormField, form } from "@angular/forms/signals";
import {
  OrigamiAutocomplete,
  OrigamiAutocompleteContent,
  OrigamiAutocompleteInput,
  OrigamiAutocompleteItem,
  OrigamiAutocompleteList,
} from "@loozo/origami-ui/autocomplete";

const fruits: readonly string[] = ["Apple", "Apricot", "Banana", "Cherry"];
const commands: readonly { readonly id: string; readonly title: string }[] = [
  { id: "create", title: "Create report" },
  { id: "settings", title: "Open settings" },
  { id: "workspace", title: "Open workspace" },
];

function append<T>(item: T): (items: readonly T[]) => readonly T[] {
  return (items) => [...items, item];
}

// AC4, AC13, AC28 and AC29: server rendering and hydration. `search` is the README's search recipe,
// a native `<form action="/search">` around a root bound by `[formField]`, a `required` input and
// gated popup Content. `palette` is an always-mounted inline List with `autoHighlight`, `gated` a
// gated inline List.
@Component({
  selector: "acceptance-autocomplete-server-fixture",
  imports: [
    FormField,
    OrigamiAutocomplete,
    OrigamiAutocompleteInput,
    OrigamiAutocompleteContent,
    OrigamiAutocompleteList,
    OrigamiAutocompleteItem,
  ],
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach autocomplete server fixture
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>
    <output data-testid="server-hydrated">{{ hydrated() }}</output>

    <section>
      <h2>Search</h2>
      <form action="/search" role="search">
        <div
          ogAutocomplete
          #searchAc="ogAutocomplete"
          [formField]="search.q"
          (submitted)="submissions.update(append($event))"
        >
          <input
            ogAutocompleteInput
            name="q"
            required
            aria-label="Search fruit"
            data-testid="server-search-input"
          />
          @if (searchAc.state.open()) {
            <div ogAutocompleteContent aria-label="Fruit" data-testid="server-search-list">
              @for (f of fruitMatches(); track f) {
                <div ogAutocompleteItem [value]="f" (chosen)="chosen.update(append(f))">
                  {{ f }}
                </div>
              }
            </div>
          }
        </div>
        <button type="submit" data-testid="server-search-submit">Search</button>
      </form>
      <output data-testid="server-search-text">{{ searchModel().q }}</output>
      <output data-testid="server-search-request">{{ searchAc.state.open() }}</output>
      <output data-testid="server-search-submissions">{{ submissions().join(", ") }}</output>
      <output data-testid="server-search-submission-count">{{ submissions().length }}</output>
      <output data-testid="server-search-chosen">{{ chosen().join(", ") }}</output>
    </section>

    <section>
      <h2>Palette</h2>
      <div ogAutocomplete autoHighlight #paletteAc="ogAutocomplete" [(value)]="paletteQuery">
        <input ogAutocompleteInput aria-label="Run a command" data-testid="server-palette-input" />
        <div ogAutocompleteList aria-label="Commands" data-testid="server-palette-list">
          @for (c of paletteMatches(); track c.id) {
            <div
              ogAutocompleteItem
              [attr.data-testid]="'server-palette-' + c.id"
              (chosen)="ran.update(append(c.title))"
            >
              {{ c.title }}
            </div>
          }
        </div>
      </div>
      <output data-testid="server-palette-text">{{ paletteQuery() }}</output>
      <output data-testid="server-palette-ran">{{ ran().join(", ") }}</output>
    </section>

    <section>
      <h2>Gated</h2>
      <div ogAutocomplete #gatedAc="ogAutocomplete" [(value)]="gatedQuery">
        <input ogAutocompleteInput aria-label="Search commands" data-testid="server-gated-input" />
        @if (gatedAc.state.open()) {
          <div ogAutocompleteList aria-label="Commands" data-testid="server-gated-list">
            @for (c of gatedMatches(); track c.id) {
              <div ogAutocompleteItem>{{ c.title }}</div>
            }
          </div>
        }
      </div>
      <output data-testid="server-gated-request">{{ gatedAc.state.open() }}</output>
    </section>
  `,
  styles: `
    [ogAutocompleteContent] {
      margin: 0;
      padding: 4px;
      border: 1px solid;
      background: Canvas;
      color: CanvasText;
    }
  `,
})
export class AutocompleteServerFixture {
  readonly append = append;
  readonly attached = signal(false);
  /** True once this component rendered in the browser, after its hydration. */
  readonly hydrated = signal(false);
  readonly searchModel = signal({ q: "" });
  readonly search = form(this.searchModel);
  readonly paletteQuery = signal("");
  readonly gatedQuery = signal("");
  readonly submissions = signal<readonly string[]>([]);
  readonly chosen = signal<readonly string[]>([]);
  readonly ran = signal<readonly string[]>([]);

  readonly fruitMatches = computed(() => {
    const text = this.searchModel().q.toLowerCase();

    return fruits.filter((f) => f.toLowerCase().startsWith(text));
  });
  readonly paletteMatches = computed(() => matching(this.paletteQuery()));
  readonly gatedMatches = computed(() => matching(this.gatedQuery()));

  constructor() {
    afterNextRender(() => this.hydrated.set(true));
  }
}

function matching(query: string): readonly { readonly id: string; readonly title: string }[] {
  const text = query.trim().toLowerCase();

  return commands.filter((c) => c.title.toLowerCase().includes(text));
}
