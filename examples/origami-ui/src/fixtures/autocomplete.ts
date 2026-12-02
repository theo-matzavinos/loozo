import { isPlatformBrowser } from "@angular/common";
import { Component, PLATFORM_ID, computed, inject, signal } from "@angular/core";
import {
  OrigamiAutocomplete,
  OrigamiAutocompleteContent,
  OrigamiAutocompleteInput,
  OrigamiAutocompleteItem,
  OrigamiAutocompleteList,
} from "@loozo/origami-ui/autocomplete";
import { AutocompleteField } from "./autocomplete-field.js";
import { AutocompleteLayers } from "./autocomplete-layers.js";
import { AutocompleteLifetimes } from "./autocomplete-lifetimes.js";
import { AutocompleteOptionsCases } from "./autocomplete-options.js";

/** One command of the inline lists, tracked by `id`; a command with a `value` fills the text. */
export interface Command {
  readonly id: string;
  readonly title: string;
  readonly disabled?: boolean;
  readonly value?: string;
}

/** The gated list's commands: a disabled row at each end, so landing on an edge skips it. */
const commands: readonly Command[] = [
  { id: "archive", title: "Archive old reports", disabled: true },
  { id: "create", title: "Create report" },
  { id: "settings", title: "Open settings" },
  { id: "workspace", title: "Open workspace" },
  { id: "export", title: "Export data" },
  { id: "delete", title: "Delete everything", disabled: true },
];

/** The palette's starting commands: the four above, a valued one and a long tail that scrolls. */
export function paletteCommands(): Command[] {
  const list: Command[] = [
    { id: "create", title: "Create report" },
    { id: "settings", title: "Open settings" },
    { id: "workspace", title: "Open workspace" },
    { id: "docs", title: "Search docs" },
    { id: "fill", title: "Fill search", value: "search" },
  ];

  for (let index = 1; index <= 30; index++) {
    list.push({ id: `extra-${index}`, title: `Extra command ${index}` });
  }

  return list;
}

/** The search's fruit, with a disabled one last. */
const fruits: readonly { readonly name: string; readonly disabled?: boolean }[] = [
  { name: "Apple" },
  { name: "Apricot" },
  { name: "Banana" },
  { name: "Blueberry" },
  { name: "Cherry" },
  { name: "Damson", disabled: true },
];

// AC1–AC34; the layers, Field, lifetimes and replaced-Options cases are in their own files.
// `commands` is the README's inline recipe: an inline List mounted by
// `@if (commandsAc.state.open())`, items without values whose `chosen` records the command, a
// toggled `autoHighlight`. `search` is a native `<form action="/search">` holding popup Content
// mounted by `@if (searchAc.state.open())`, with valued items and a submit button; its toggle makes
// `chosen` submit the form. `palette` is an always-mounted inline List with `autoHighlight`.
// `naming` holds two always-mounted inline Lists named by `aria-labelledby`, one beside an input
// named the same way, one beside an `aria-label`. In the browser, `window.autocompleteFixture` is
// this fixture, so a case can seed and read state without extra buttons.
@Component({
  selector: "acceptance-autocomplete-fixture",
  imports: [
    OrigamiAutocomplete,
    OrigamiAutocompleteInput,
    OrigamiAutocompleteContent,
    OrigamiAutocompleteList,
    OrigamiAutocompleteItem,
    AutocompleteField,
    AutocompleteLayers,
    AutocompleteLifetimes,
    AutocompleteOptionsCases,
  ],
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach fixture
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>

    <section>
      <h2>Commands</h2>
      <div
        ogAutocomplete
        #commandsAc="ogAutocomplete"
        [autoHighlight]="commandsAutoHighlight()"
        [(value)]="commandsQuery"
        (submitted)="commandSubmissions.update(append($event))"
      >
        <input ogAutocompleteInput aria-label="Search commands" data-testid="commands-input" />
        @if (commandsAc.state.open()) {
          <div ogAutocompleteList data-testid="commands-list">
            @for (c of commandMatches(); track c.id) {
              <div
                ogAutocompleteItem
                [disabled]="c.disabled ?? false"
                (chosen)="ran.update(append(c.title))"
              >
                {{ c.title }}
              </div>
            }
          </div>
        }
      </div>
      <output data-testid="commands-open">{{ commandsAc.state.open() }}</output>
      <output data-testid="commands-ran">{{ ran().join(", ") }}</output>
      <output data-testid="commands-submissions">{{ commandSubmissions().join(", ") }}</output>
    </section>

    <section>
      <h2>Search</h2>
      <form action="/search" role="search" #searchForm>
        <div
          ogAutocomplete
          #searchAc="ogAutocomplete"
          [(value)]="searchText"
          (submitted)="submissions.update(append($event))"
        >
          <input
            ogAutocompleteInput
            name="q"
            aria-label="Search fruit"
            data-testid="search-input"
          />
          @if (searchAc.state.open()) {
            <div ogAutocompleteContent data-testid="search-list">
              @for (f of fruitMatches(); track f.name) {
                <div
                  ogAutocompleteItem
                  [value]="f.name"
                  [disabled]="f.disabled ?? false"
                  (chosen)="
                    chosenFruits.update(append(f.name));
                    submitOnChoose() && searchForm.requestSubmit()
                  "
                >
                  {{ f.name }}
                </div>
              }
            </div>
          }
        </div>
        <button type="submit" data-testid="search-submit">Search</button>
      </form>
      <button
        type="button"
        data-testid="search-submit-on-choose"
        (click)="submitOnChoose.set(true)"
      >
        Submit on choose
      </button>
      <output data-testid="search-open">{{ searchAc.state.open() }}</output>
      <output data-testid="search-text">{{ searchText() }}</output>
      <output data-testid="search-chosen">{{ chosenFruits().join(", ") }}</output>
      <output data-testid="search-submissions">{{ submissions().join(", ") }}</output>
      <p data-testid="outside">Outside the lists</p>
    </section>

    <section>
      <h2>Palette</h2>
      <div
        ogAutocomplete
        #paletteAc="ogAutocomplete"
        [autoHighlight]="paletteAutoHighlight()"
        [(value)]="paletteQuery"
      >
        <input ogAutocompleteInput aria-label="Run a command" data-testid="palette-input" />
        <div
          ogAutocompleteList
          data-testid="palette-list"
          style="display: block; max-block-size: 10rem; overflow-y: auto"
        >
          @for (c of paletteMatches(); track c.id) {
            <div
              ogAutocompleteItem
              [value]="c.value ?? null"
              [disabled]="c.disabled ?? false"
              (chosen)="ran.update(append(c.title))"
            >
              {{ c.title }}
            </div>
          }
        </div>
      </div>
      <output data-testid="palette-open">{{ paletteAc.state.open() }}</output>
      <output data-testid="palette-renders">{{ renders() }}</output>
    </section>

    <section>
      <h2>Naming</h2>
      <span id="naming-destination">Destination</span>
      <span id="naming-suggested">Suggested</span>
      <div ogAutocomplete>
        <input
          ogAutocompleteInput
          aria-labelledby="naming-destination"
          data-testid="naming-labelled-input"
        />
        <div
          ogAutocompleteList
          aria-labelledby="naming-suggested"
          data-testid="naming-labelled-list"
        ></div>
      </div>
      <div ogAutocomplete>
        <input
          ogAutocompleteInput
          aria-label="Origin"
          data-testid="naming-labelled-by-list-input"
        />
        <div
          ogAutocompleteList
          aria-labelledby="naming-suggested"
          data-testid="naming-labelled-by-list"
        ></div>
      </div>
    </section>

    <acceptance-autocomplete-layers />
    <acceptance-autocomplete-field />
    <acceptance-autocomplete-lifetimes />
    <acceptance-autocomplete-options />
  `,
})
export class AutocompleteFixture {
  readonly attached = signal(false);
  readonly commandsAutoHighlight = signal(true);
  readonly commandsQuery = signal("");
  readonly searchText = signal("");
  /** Whether choosing a fruit submits the search form from `chosen`. */
  readonly submitOnChoose = signal(false);
  readonly paletteQuery = signal("");
  readonly paletteAutoHighlight = signal(true);
  /** The palette's commands, which the cases reorder, insert into, disable and replace. */
  readonly palette = signal<readonly Command[]>(paletteCommands());
  /** Bumped by a case for a render that changes nothing the Autocomplete reads. */
  readonly renders = signal(0);
  readonly ran = signal<readonly string[]>([]);
  readonly commandSubmissions = signal<readonly string[]>([]);
  readonly chosenFruits = signal<readonly string[]>([]);
  readonly submissions = signal<readonly string[]>([]);

  readonly commandMatches = computed(() => matching(commands, this.commandsQuery()));
  readonly paletteMatches = computed(() => matching(this.palette(), this.paletteQuery()));
  readonly fruitMatches = computed(() => {
    const text = this.searchText().toLowerCase();

    return fruits.filter((fruit) => fruit.name.toLowerCase().startsWith(text));
  });

  constructor() {
    if (isPlatformBrowser(inject(PLATFORM_ID))) {
      (window as unknown as { autocompleteFixture: AutocompleteFixture }).autocompleteFixture =
        this;
    }
  }

  protected append<T>(item: T): (items: readonly T[]) => readonly T[] {
    return (items) => [...items, item];
  }
}

function matching(list: readonly Command[], query: string): readonly Command[] {
  const text = query.trim().toLowerCase();

  return list.filter((command) => command.title.toLowerCase().includes(text));
}
