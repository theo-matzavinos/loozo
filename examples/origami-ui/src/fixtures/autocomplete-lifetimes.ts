import { isPlatformBrowser } from "@angular/common";
import { Component, PLATFORM_ID, inject, signal, viewChild } from "@angular/core";
import {
  OrigamiAutocomplete,
  OrigamiAutocompleteInput,
  OrigamiAutocompleteItem,
  OrigamiAutocompleteList,
} from "@loozo/origami-ui/autocomplete";

function append<T>(item: T): (items: readonly T[]) => readonly T[] {
  return (items) => [...items, item];
}

// AC16, AC21 and AC27. `mixed` holds items from a static row, `@if`, `@defer` and `@for`.
// `letters` rejects an edit with a non-letter by writing back the text it had, a write the
// `value` binding alone doesn't show. The errors stage mounts misplaced parts on demand. In the
// browser, `window.autocompleteLifetimes` is this component, so a case can reveal the conditional
// item and write the letters root's model.
@Component({
  selector: "acceptance-autocomplete-lifetimes",
  imports: [
    OrigamiAutocomplete,
    OrigamiAutocompleteInput,
    OrigamiAutocompleteList,
    OrigamiAutocompleteItem,
  ],
  template: `
    <section>
      <h2>Items by control flow</h2>
      <div ogAutocomplete autoHighlight [(value)]="mixedQuery">
        <input ogAutocompleteInput aria-label="Mixed items" data-testid="mixed-input" />
        <div ogAutocompleteList data-testid="mixed-list">
          <div ogAutocompleteItem>Static first</div>
          @if (mixedConditional()) {
            <div ogAutocompleteItem>Conditional</div>
          }
          @defer (on immediate) {
            <div ogAutocompleteItem>Deferred</div>
          }
          @for (entry of mixedEntries(); track entry) {
            <div ogAutocompleteItem>{{ entry }}</div>
          }
        </div>
      </div>
    </section>

    <section>
      <h2>Letters only</h2>
      <div ogAutocomplete #lettersAc="ogAutocomplete" value="ab" (valueChange)="letters($event)">
        <input ogAutocompleteInput aria-label="Letters only" data-testid="letters-input" />
      </div>
      <output data-testid="letters-text">{{ lettersAc.state.value() }}</output>
      <output data-testid="letters-changes">{{ lettersChanges().join(", ") }}</output>
    </section>

    <section>
      <h2>Misplaced parts</h2>
      <button type="button" data-testid="mount-second-list" (click)="secondList.set(true)">
        Mount a second list
      </button>
      <div ogAutocomplete>
        <input ogAutocompleteInput aria-label="Two lists" data-testid="two-lists-input" />
        <div ogAutocompleteList aria-label="First" data-testid="first-list"></div>
        @if (secondList()) {
          <div ogAutocompleteList aria-label="Second"></div>
        }
      </div>
      <button type="button" data-testid="mount-loose-item" (click)="looseItem.set(true)">
        Mount an item outside its root's list
      </button>
      @if (looseItem()) {
        <div ogAutocomplete>
          <input ogAutocompleteInput aria-label="Loose" />
          <div ogAutocompleteItem>Loose</div>
        </div>
      }
      <button type="button" data-testid="mount-rootless-item" (click)="rootlessItem.set(true)">
        Mount an item without a root
      </button>
      @if (rootlessItem()) {
        <div ogAutocompleteItem>Rootless</div>
      }
      <button type="button" data-testid="mount-foreign-item" (click)="foreignItem.set(true)">
        Mount an item inside another root's list
      </button>
      @if (foreignItem()) {
        <div ogAutocomplete>
          <input ogAutocompleteInput aria-label="Outer" />
          <div ogAutocompleteList aria-label="Outer list">
            <div ogAutocomplete>
              <input ogAutocompleteInput aria-label="Inner" />
              <div ogAutocompleteItem>Foreign</div>
            </div>
          </div>
        </div>
      }
      <button type="button" data-testid="mount-same-host" (click)="sameHost.set(true)">
        Mount an item on its list's element
      </button>
      @if (sameHost()) {
        <div ogAutocomplete>
          <input ogAutocompleteInput aria-label="Same host" />
          <div ogAutocompleteList ogAutocompleteItem>Same host</div>
        </div>
      }
      <div ogAutocomplete data-testid="nested-valid">
        <input ogAutocompleteInput aria-label="Valid outer" data-testid="valid-outer-input" />
        <div ogAutocompleteList aria-label="Valid outer list">
          <div ogAutocompleteItem data-testid="valid-outer-item">Outer item</div>
          <input type="button" value="Pin" data-testid="valid-outer-button" />
          <div ogAutocomplete>
            <input ogAutocompleteInput aria-label="Valid inner" data-testid="valid-inner-input" />
            <div ogAutocompleteList aria-label="Valid inner list">
              <div><div ogAutocompleteItem data-testid="valid-inner-item">Inner item</div></div>
            </div>
          </div>
        </div>
      </div>
    </section>
  `,
})
export class AutocompleteLifetimes {
  readonly mixedQuery = signal("");
  readonly mixedConditional = signal(false);
  readonly mixedEntries = signal<readonly string[]>(["Repeated one", "Repeated two"]);
  /** The letters root, whose model a rejected edit is written back into. */
  readonly lettersRoot = viewChild.required("lettersAc", { read: OrigamiAutocomplete });
  #letters = "ab";
  readonly lettersChanges = signal<readonly string[]>([]);
  readonly secondList = signal(false);
  readonly looseItem = signal(false);
  readonly rootlessItem = signal(false);
  readonly foreignItem = signal(false);
  readonly sameHost = signal(false);

  constructor() {
    if (isPlatformBrowser(inject(PLATFORM_ID))) {
      (
        window as unknown as { autocompleteLifetimes: AutocompleteLifetimes }
      ).autocompleteLifetimes = this;
    }
  }

  /**
   * Keeps the text when it is letters only; otherwise writes the text it had back into the root's
   * model, the same text the input's `value` binding last wrote.
   */
  letters(value: string): void {
    this.lettersChanges.update(append(value));

    if (/^\p{L}*$/u.test(value)) {
      this.#letters = value;
    } else {
      this.lettersRoot().value.set(this.#letters);
    }
  }
}
