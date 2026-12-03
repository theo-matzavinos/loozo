import { isPlatformBrowser } from "@angular/common";
import {
  ApplicationRef,
  Component,
  PLATFORM_ID,
  computed,
  inject,
  signal,
  viewChild,
} from "@angular/core";
import {
  OrigamiAutocomplete,
  OrigamiAutocompleteContent,
  OrigamiAutocompleteInput,
  OrigamiAutocompleteItem,
  OrigamiAutocompleteList,
} from "@loozo/origami-ui/autocomplete";

const fruits: readonly string[] = ["Apple", "Apricot", "Banana", "Cherry"];

function append<T>(item: T): (items: readonly T[]) => readonly T[] {
  return (items) => [...items, item];
}

/** What the order root's `valueChange` listener does with the value it's given. */
export type OrderMode =
  | "none"
  | "destroy-root"
  | "destroy-input"
  | "destroy-item"
  | "newer"
  | "advance"
  | "layer-close";

// AC6, AC16, AC21 and AC27. `mixed` holds items from a static row, `@if`, `@defer` and `@for`.
// `letters` rejects an edit with a non-letter by writing back the text it had, a write the
// `value` binding alone doesn't show. `order` is a root whose `valueChange` listener, by `mode`, destroys the root, its
// input or the chosen item at once, chooses another item, moves focus to the next button, or closes the
// popup by its layer's Escape. The errors
// stage mounts misplaced parts on demand. In the browser, `window.autocompleteLifetimes` is this
// component, so a case can set the mode and read the logs.
@Component({
  selector: "acceptance-autocomplete-lifetimes",
  imports: [
    OrigamiAutocomplete,
    OrigamiAutocompleteInput,
    OrigamiAutocompleteContent,
    OrigamiAutocompleteList,
    OrigamiAutocompleteItem,
  ],
  template: `
    <section>
      <h2>Listener order</h2>
      @if (orderShown()) {
        <div
          ogAutocomplete
          #orderAc="ogAutocomplete"
          [value]="orderQuery()"
          (valueChange)="orderChanged($event)"
          (touch)="touches.update((count) => count + 1)"
        >
          @if (orderInputShown()) {
            <input ogAutocompleteInput aria-label="Order fruit" data-testid="order-input" />
          }
          @if (orderAc.state.open()) {
            <div ogAutocompleteContent aria-label="Fruit" data-testid="order-list">
              @for (f of orderMatches(); track f) {
                <div
                  ogAutocompleteItem
                  [value]="f"
                  [attr.data-testid]="'order-' + f"
                  (chosen)="chosen.update(append(f))"
                >
                  {{ f }}
                </div>
              }
            </div>
          }
          <output data-testid="order-request">{{ orderAc.state.open() }}</output>
        </div>
      }
      <button type="button" data-testid="order-after">After the order input</button>
      <output data-testid="order-query">{{ orderQuery() }}</output>
      <output data-testid="order-chosen">{{ chosen().join(", ") }}</output>
      <output data-testid="order-touches">{{ touches() }}</output>
    </section>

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
  readonly append = append;
  readonly mode = signal<OrderMode>("none");
  readonly orderShown = signal(true);
  readonly orderInputShown = signal(true);
  readonly orderQuery = signal("");
  readonly hidden = signal<string | null>(null);
  readonly chosen = signal<readonly string[]>([]);
  readonly touches = signal(0);
  readonly orderMatches = computed(() => {
    const text = this.orderQuery().toLowerCase();

    return fruits.filter((f) => f.toLowerCase().includes(text) && f !== this.hidden());
  });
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
  readonly #application = inject(ApplicationRef);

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

  /**
   * The listener under test. It runs inside the root's write, from an event handler, so
   * `tick()` destroys a view before the write returns.
   */
  orderChanged(value: string): void {
    this.orderQuery.set(value);

    const mode = this.mode();

    if (mode === "destroy-root") {
      this.orderShown.set(false);
      this.#application.tick();
    } else if (mode === "destroy-input") {
      this.orderInputShown.set(false);
      this.#application.tick();
    } else if (mode === "destroy-item" && fruits.includes(value)) {
      this.hidden.set(value);
      this.#application.tick();
    } else if (mode === "newer" && value === "Apple") {
      document.querySelector<HTMLElement>('[data-testid="order-Banana"]')?.click();
    } else if (mode === "advance") {
      document.querySelector<HTMLElement>('[data-testid="order-after"]')?.focus();
    } else if (mode === "layer-close" && !fruits.includes(value)) {
      // The popup's layer takes Escape and closes it, inside the edit's write.
      document
        .querySelector('[data-testid="order-list"]')
        ?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    }
  }
}
