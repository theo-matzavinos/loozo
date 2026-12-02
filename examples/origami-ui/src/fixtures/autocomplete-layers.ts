import { isPlatformBrowser } from "@angular/common";
import { Component, PLATFORM_ID, computed, inject, signal } from "@angular/core";
import {
  OrigamiAutocomplete,
  OrigamiAutocompleteContent,
  OrigamiAutocompleteInput,
  OrigamiAutocompleteItem,
  OrigamiAutocompleteList,
} from "@loozo/origami-ui/autocomplete";
import {
  OrigamiDialog,
  OrigamiDialogContent,
  OrigamiDialogTrigger,
} from "@loozo/origami-ui/dialog";
import {
  OrigamiContextMenuTrigger,
  OrigamiMenu,
  OrigamiMenuContent,
  OrigamiMenuItem,
} from "@loozo/origami-ui/menu";
import {
  OrigamiPopover,
  OrigamiPopoverAnchor,
  OrigamiPopoverContent,
  OrigamiPopoverTrigger,
} from "@loozo/origami-ui/popover";

const commands: readonly string[] = ["Create report", "Open settings", "Open workspace"];
const fruits: readonly string[] = ["Apple", "Apricot", "Banana", "Blueberry", "Cherry"];

function matching(list: readonly string[], query: string): readonly string[] {
  const text = query.trim().toLowerCase();

  return list.filter((entry) => entry.toLowerCase().includes(text));
}

function append<T>(item: T): (items: readonly T[]) => readonly T[] {
  return (items) => [...items, item];
}

/** How the Dialog's popup mounts its Content: by the request, never, or after a deferred load. */
export type PopupMode = "mounted" | "suppressed" | "deferred";

// AC8, AC11, AC12, AC14, AC15, AC32, AC34: Autocomplete in layers. `palette` is the README's
// command palette: a Dialog holding, while its Content is open, an Autocomplete with an inline
// List under `autoHighlight` and a filter Popover beside the input (D5); opening the Dialog clears
// the query, and a choice runs the command and closes the Dialog. `mounted` fades in and out unless motion is reduced.
// `gated` is a Dialog with a gated inline List. `layered` is a Dialog whose popup Content mounts
// by the request, is suppressed or waits for a deferred block. `nested` is popup Content inside a
// Popover's Content. `mounted` is popup Content kept mounted. `area` is an Autocomplete inside a
// context-menu area. In the browser, `window.autocompleteLayers` is this component.
@Component({
  selector: "acceptance-autocomplete-layers",
  imports: [
    OrigamiAutocomplete,
    OrigamiAutocompleteInput,
    OrigamiAutocompleteContent,
    OrigamiAutocompleteList,
    OrigamiAutocompleteItem,
    OrigamiDialog,
    OrigamiDialogContent,
    OrigamiDialogTrigger,
    OrigamiContextMenuTrigger,
    OrigamiMenu,
    OrigamiMenuContent,
    OrigamiMenuItem,
    OrigamiPopover,
    OrigamiPopoverAnchor,
    OrigamiPopoverContent,
    OrigamiPopoverTrigger,
  ],
  template: `
    <section>
      <h2>Command palette</h2>
      <div ogDialog [(open)]="paletteOpen" (openChange)="paletteOpened($event)">
        <button ogDialogTrigger data-testid="palette-dialog-trigger">Open command palette</button>
        <dialog
          ogDialogContent
          #paletteContent="ogDialogContent"
          aria-label="Command palette"
          data-testid="palette-dialog"
        >
          <!-- Mounted with the Dialog, so each opening starts a new session. -->
          @if (paletteContent.state.open()) {
            <div ogAutocomplete autoHighlight [(value)]="paletteQuery">
              <input
                ogAutocompleteInput
                aria-label="Run a command"
                data-testid="palette-dialog-input"
              />
              <div ogPopover (openChange)="filterChanges.update(append($event))">
                <button
                  type="button"
                  ogPopoverTrigger
                  ogPopoverAnchor
                  data-testid="palette-filter-trigger"
                >
                  Filters
                </button>
                <div ogPopoverContent aria-label="Filters" data-testid="palette-filter">
                  <button type="button" data-testid="palette-filter-inside">Only recent</button>
                </div>
              </div>
              <div ogAutocompleteList data-testid="palette-dialog-list">
                @for (c of paletteMatches(); track c) {
                  <div ogAutocompleteItem (chosen)="run(c)">{{ c }}</div>
                }
              </div>
            </div>
          }
        </dialog>
      </div>
      <output data-testid="palette-dialog-open">{{ paletteOpen() }}</output>
      <output data-testid="palette-dialog-ran">{{ ran().join(", ") }}</output>
      <output data-testid="palette-filter-changes">{{ filterChanges().join(", ") }}</output>
    </section>

    <section>
      <h2>Gated palette</h2>
      <div ogDialog [(open)]="gatedOpen">
        <button ogDialogTrigger data-testid="gated-dialog-trigger">Open gated palette</button>
        <dialog ogDialogContent aria-label="Gated palette" data-testid="gated-dialog">
          <div ogAutocomplete #gatedAc="ogAutocomplete" [(value)]="gatedQuery">
            <input
              ogAutocompleteInput
              aria-label="Search commands"
              data-testid="gated-dialog-input"
            />
            @if (gatedAc.state.open()) {
              <div ogAutocompleteList data-testid="gated-dialog-list">
                @for (c of gatedMatches(); track c) {
                  <div ogAutocompleteItem (chosen)="ran.update(append(c))">{{ c }}</div>
                }
              </div>
            }
          </div>
        </dialog>
      </div>
      <output data-testid="gated-dialog-open">{{ gatedOpen() }}</output>
      <output data-testid="gated-dialog-request">{{ gatedAc.state.open() }}</output>
    </section>

    <section>
      <h2>Popup in a Dialog</h2>
      <div ogDialog [(open)]="layeredOpen">
        <button ogDialogTrigger data-testid="layered-dialog-trigger">Open search dialog</button>
        <dialog ogDialogContent aria-label="Search dialog" data-testid="layered-dialog">
          <div ogAutocomplete #layeredAc="ogAutocomplete" [(value)]="layeredQuery">
            <input ogAutocompleteInput aria-label="Search fruit" data-testid="layered-input" />
            @if (layeredAc.state.open() && layeredMode() !== "suppressed") {
              @defer (when layeredMode() === "mounted") {
                <div ogAutocompleteContent aria-label="Fruit" data-testid="layered-list">
                  @for (f of layeredMatches(); track f) {
                    <div ogAutocompleteItem [value]="f">{{ f }}</div>
                  }
                </div>
              } @placeholder {
                <p data-testid="layered-placeholder">Loading suggestions</p>
              }
            }
          </div>
          <!-- A press here keeps focus where it is, in the input. -->
          <p data-testid="layered-note" (mousedown)="$event.preventDefault()">Type to search</p>
          <button type="button" data-testid="layered-inside">Inside the dialog</button>
        </dialog>
      </div>
      <output data-testid="layered-dialog-open">{{ layeredOpen() }}</output>
      <output data-testid="layered-request">{{ layeredAc.state.open() }}</output>
    </section>

    <section>
      <h2>Popup in a Popover</h2>
      <div ogPopover [(open)]="nestedOpen">
        <button type="button" ogPopoverTrigger ogPopoverAnchor data-testid="nested-trigger">
          Open search
        </button>
        <div ogPopoverContent aria-label="Search" data-testid="nested-popover">
          <div ogAutocomplete #nestedAc="ogAutocomplete" [(value)]="nestedQuery">
            <input ogAutocompleteInput aria-label="Search fruit" data-testid="nested-input" />
            @if (nestedAc.state.open()) {
              <div ogAutocompleteContent aria-label="Fruit" data-testid="nested-list">
                @for (f of nestedMatches(); track f) {
                  <div ogAutocompleteItem [value]="f">{{ f }}</div>
                }
              </div>
            }
          </div>
          <button type="button" data-testid="nested-inside">Inside the popover</button>
        </div>
      </div>
      <output data-testid="nested-open">{{ nestedOpen() }}</output>
      <output data-testid="nested-request">{{ nestedAc.state.open() }}</output>
    </section>

    <section>
      <h2>Mounted popup</h2>
      <div ogAutocomplete #mountedAc="ogAutocomplete" [(value)]="mountedQuery">
        <input ogAutocompleteInput aria-label="Pick a fruit" data-testid="mounted-input" />
        <div ogAutocompleteContent aria-label="Fruit" data-testid="mounted-list" class="fading">
          @for (f of mountedMatches(); track f) {
            <div ogAutocompleteItem [value]="f" (chosen)="mountedChosen.update(append(f))">
              {{ f }}
            </div>
          }
          <div ogAutocompleteItem (chosen)="mountedChosen.update(append('all'))">
            Show all fruit
          </div>
        </div>
      </div>
      <output data-testid="mounted-request">{{ mountedAc.state.open() }}</output>
      <output data-testid="mounted-text">{{ mountedQuery() }}</output>
      <output data-testid="mounted-chosen">{{ mountedChosen().join(", ") }}</output>
      <button type="button" data-testid="mounted-outside">Outside the popup</button>
    </section>

    <section>
      <h2>Context-menu area</h2>
      <div ogMenu>
        <div ogContextMenuTrigger data-testid="area">
          <div ogAutocomplete #areaAc="ogAutocomplete" [(value)]="areaQuery">
            <input ogAutocompleteInput aria-label="Search documents" data-testid="area-input" />
            @if (areaAc.state.open()) {
              <div ogAutocompleteContent aria-label="Documents" data-testid="area-list">
                <div ogAutocompleteItem value="Quarterly report">Quarterly report</div>
              </div>
            }
          </div>
        </div>
        <div ogMenuContent aria-label="Document actions" data-testid="area-menu">
          <button type="button" ogMenuItem>New document</button>
        </div>
      </div>
      <output data-testid="area-text">{{ areaQuery() }}</output>
    </section>
  `,
  styles: `
    [ogAutocompleteContent],
    [ogPopoverContent],
    [ogMenuContent] {
      margin: 0;
      padding: 4px;
      border: 1px solid;
      background: Canvas;
      color: CanvasText;
    }

    [ogAutocompleteItem][data-active] {
      outline: 2px solid Highlight;
    }

    @media (prefers-reduced-motion: no-preference) {
      .fading[data-entering] {
        animation: autocomplete-fade 200ms linear;
      }

      .fading[data-leaving] {
        animation: autocomplete-fade 200ms linear reverse;
      }
    }

    @keyframes autocomplete-fade {
      from {
        opacity: 0;
      }
    }
  `,
})
export class AutocompleteLayers {
  readonly append = append;
  readonly paletteOpen = signal(false);
  readonly paletteQuery = signal("");
  readonly gatedOpen = signal(false);
  readonly gatedQuery = signal("");
  readonly layeredOpen = signal(false);
  readonly layeredQuery = signal("");
  readonly layeredMode = signal<PopupMode>("mounted");
  readonly nestedOpen = signal(false);
  readonly nestedQuery = signal("");
  readonly mountedQuery = signal("");
  readonly mountedChosen = signal<readonly string[]>([]);
  readonly areaQuery = signal("");
  readonly ran = signal<readonly string[]>([]);
  readonly filterChanges = signal<readonly boolean[]>([]);

  readonly paletteMatches = computed(() => matching(commands, this.paletteQuery()));
  readonly gatedMatches = computed(() => matching(commands, this.gatedQuery()));
  readonly layeredMatches = computed(() => matching(fruits, this.layeredQuery()));
  readonly nestedMatches = computed(() => matching(fruits, this.nestedQuery()));
  readonly mountedMatches = computed(() => matching(fruits, this.mountedQuery()));

  constructor() {
    if (isPlatformBrowser(inject(PLATFORM_ID))) {
      (window as unknown as { autocompleteLayers: AutocompleteLayers }).autocompleteLayers = this;
    }
  }

  /** Each opening of the palette's Dialog starts from an empty query. */
  paletteOpened(open: boolean): void {
    if (open) {
      this.paletteQuery.set("");
    }
  }

  /** The palette's action: records the command, then closes the Dialog. */
  run(command: string): void {
    this.ran.update(append(command));
    this.paletteOpen.set(false);
  }
}
