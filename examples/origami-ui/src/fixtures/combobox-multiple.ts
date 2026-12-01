import { ChangeDetectorRef, Component, computed, inject, signal } from "@angular/core";
import { FormField, disabled, form, minLength, readonly } from "@angular/forms/signals";
import {
  OrigamiCombobox,
  OrigamiComboboxChip,
  OrigamiComboboxChipRemove,
  OrigamiComboboxChips,
  OrigamiComboboxContent,
  OrigamiComboboxInput,
  OrigamiComboboxMultiple,
  OrigamiComboboxOption,
  OrigamiComboboxTrigger,
} from "@loozo/origami-ui/combobox";
import {
  OrigamiField,
  OrigamiFieldDescription,
  OrigamiFieldError,
  OrigamiFieldLabel,
} from "@loozo/origami-ui/field";
import { ComboboxRecords } from "./combobox-records.js";

// Combobox cases CB24 onward: the multiple root and its chips. Controls the tests use as script
// actions are buttons. The consumer filters the options by the query and renders the chips from
// the root's value, keyed by value.

function increment(value: number): number {
  return value + 1;
}

type Country = { readonly code: string; readonly name: string; readonly disabled: boolean };

/** Sixty countries, "Country 01" to "Country 60", coded c01 to c60; Country 01 is disabled. */
const countries: readonly Country[] = Array.from({ length: 60 }, (_, index) => {
  const number = String(index + 1).padStart(2, "0");

  return { code: `c${number}`, name: `Country ${number}`, disabled: index === 0 };
});

const names = new Map(countries.map((country) => [country.code, country.name]));

/** The letters a Letters chip shows; Italy is the option a seeded pick chooses. */
const letters: readonly string[] = ["A", "B", "C", "Italy"];

/** A consumer's reaction to a value change, chosen by a page control. */
type Reaction =
  | "none"
  | "root-value"
  | "focus-outside"
  | "nested"
  | "unregister-option"
  | "write-query";

@Component({
  selector: "acceptance-combobox-multiple",
  imports: [
    ComboboxRecords,
    FormField,
    OrigamiField,
    OrigamiFieldLabel,
    OrigamiFieldDescription,
    OrigamiFieldError,
    OrigamiCombobox,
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
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach combobox behavior
    </button>
    <output data-testid="fixture-attached" data-combobox-multiple-fixture-chunk>{{
      attached()
    }}</output>

    <section>
      <h2>Countries</h2>
      <div ogField #field="ogField">
        <label ogFieldLabel>Countries</label>
        <div
          ogComboboxMultiple
          #box="ogComboboxMultiple"
          [formField]="trip.countries"
          [(query)]="query"
          (queryChange)="queryEvents.update(record($event))"
          (valueChange)="valueChanged($event)"
          (touch)="touches.update(increment)"
        >
          <div ogComboboxChips class="chips" aria-label="Chosen countries" data-testid="chips">
            @for (code of box.state.value(); track code) {
              <span ogComboboxChip class="chip" [value]="code" [attr.data-testid]="'chip-' + code">
                {{ nameOf(code) }}
                <button
                  ogComboboxChipRemove
                  [attr.aria-label]="'Remove ' + nameOf(code)"
                  [attr.data-testid]="'remove-' + code"
                  (mousedown)="recordPhase($event)"
                  (click)="recordPhase($event)"
                >
                  ×
                </button>
              </span>
            }
            <input ogComboboxInput data-testid="input" />
          </div>
          <button ogComboboxTrigger aria-label="All countries" data-testid="trigger">▾</button>
          <div ogComboboxContent class="list" data-testid="list">
            @for (country of matches(); track country.code) {
              <div
                ogComboboxOption
                [value]="country.code"
                [disabled]="country.disabled || lockedCodes().includes(country.code)"
                [attr.data-testid]="'option-' + country.code"
              >
                {{ country.name }}
              </div>
            }
          </div>
        </div>
        <p ogFieldDescription>Backspace or ← reaches chosen countries; Backspace removes one.</p>
        @if (field.state.errorsShown()) {
          <p ogFieldError data-testid="error">{{ field.state.errors()[0]?.message }}</p>
        }
      </div>
      <button type="button" data-testid="outside">Outside</button>
      <output data-testid="value">{{ model().countries.join(",") }}</output>
      <output data-testid="state-value">{{ box.state.value().join(",") }}</output>
      <output data-testid="query" [textContent]="query()"></output>
      <output data-testid="query-events">{{ queryEvents().join(",") }}</output>
      <output data-testid="value-outputs">{{ valueOutputs() }}</output>
      <output data-testid="open">{{ box.state.open() }}</output>
      <output data-testid="touches">{{ touches() }}</output>
      <output data-testid="touched">{{ trip.countries().touched() }}</output>
      <output data-testid="phases">{{ phases().join(",") }}</output>
      <button type="button" data-testid="focus" (click)="trip.countries().focusBoundControl()">
        Focus the bound control
      </button>
      <button type="button" data-testid="write-query" (click)="query.set('Saved search')">
        Write the query
      </button>
      <button type="button" data-testid="write-value" (click)="writeValue(['c10', 'c03'])">
        Write the value
      </button>
      <button type="button" data-testid="clear-value" (click)="writeValue([])">
        Clear the value
      </button>
      <button type="button" data-testid="readonly" (click)="frozen.set(!frozen())">Readonly</button>
      <button type="button" data-testid="disabled" (click)="locked.set(!locked())">Disabled</button>
      <button type="button" data-testid="reverse" (click)="reversed.set(!reversed())">
        Reverse the options
      </button>
      <button type="button" data-testid="lock-on-choose" (click)="lockOnChoose.set(true)">
        Disable chosen options
      </button>
      <button type="button" data-testid="unmount-on-choose" (click)="unmountOnChoose.set(true)">
        Unmount chosen options
      </button>
    </section>

    <section>
      <h2>Letters</h2>
      <div
        ogComboboxMultiple
        #letters="ogComboboxMultiple"
        [(value)]="letterValue"
        [(query)]="letterQuery"
        [disabled]="lettersLocked()"
        (valueChange)="react(letters, outside)"
        (queryChange)="letterQueryEvents.update(record($event))"
        (touch)="letterTouches.update(increment)"
      >
        @if (alternate()) {
          <aside ogComboboxChips aria-label="Alternate letters" data-testid="alternate-chips">
            @for (letter of letters.state.value(); track letter) {
              <span ogComboboxChip [value]="letter" [attr.data-testid]="'alternate-' + letter">
                {{ letter }}
              </span>
            }
          </aside>
        } @else {
          <div
            ogComboboxChips
            aria-label="Chosen letters"
            data-testid="letter-chips"
            [attr.dir]="rtl() ? 'rtl' : null"
          >
            @for (letter of letters.state.value(); track letter) {
              <span ogComboboxChip [value]="letter" [attr.data-testid]="'letter-' + letter">
                {{ letter }}
                <button
                  ogComboboxChipRemove
                  [attr.aria-label]="'Remove ' + letter"
                  [attr.data-testid]="'remove-letter-' + letter"
                >
                  ×
                </button>
                @if (letter === "B" && reaction() === "nested") {
                  <span ogCombobox query="abc">
                    <input ogComboboxInput aria-label="Nested" data-testid="nested-input" />
                  </span>
                }
              </span>
            }
          </div>
        }
        @if (letterInput()) {
          <input ogComboboxInput aria-label="Letters" data-testid="letter-input" />
        }
        <div ogComboboxContent class="list" data-testid="letter-list">
          @for (letter of letterMatches(); track letter) {
            <div ogComboboxOption [value]="letter" [attr.data-testid]="'letter-option-' + letter">
              {{ letter }}
            </div>
          }
        </div>
      </div>
      <button #outside type="button" data-testid="letter-outside">After the letters</button>
      <div ogCombobox>
        <input ogComboboxInput aria-label="Single" data-testid="single-input" />
        <div ogComboboxContent class="list" data-testid="single-list"></div>
      </div>
      <input aria-label="Outside input" data-testid="outside-input" />
      <output data-testid="letter-value">{{ letters.state.value().join(",") }}</output>
      <output data-testid="letter-query" [textContent]="letterQuery()"></output>
      <output data-testid="letter-query-events">{{ letterQueryEvents().join(",") }}</output>
      <output data-testid="letter-touches">{{ letterTouches() }}</output>
      <label>
        Reaction to a value change
        <select data-testid="reaction" (change)="choose($event)">
          <option value="none">None</option>
          <option value="root-value">Rewrite the root's value model</option>
          <option value="focus-outside">Rewrite it and focus the button after</option>
          <option value="nested">Render a nested Combobox in B</option>
          <option value="unregister-option">Unmount the options</option>
          <option value="write-query">Write the root's query model</option>
        </select>
      </label>
      <button type="button" data-testid="letter-seed" (click)="letterQuery.set('seed')">
        Write the query
      </button>
      <button type="button" data-testid="swap" (click)="alternate.set(!alternate())">
        Swap the chips
      </button>
      <button type="button" data-testid="rtl" (click)="rtl.set(!rtl())">Right to left</button>
      <button type="button" data-testid="letter-lock" (click)="lettersLocked.set(!lettersLocked())">
        Disable
      </button>
      <button type="button" data-testid="letter-hide-input" (click)="letterInput.set(false)">
        Unmount the input
      </button>
    </section>

    <combobox-records />
  `,
  styles: `
    section {
      padding: 12px;
    }
    .chips {
      display: inline-flex;
      flex-wrap: wrap;
      gap: 6px;
      align-items: center;
      padding: 6px;
      border: 1px solid #6b819a;
      border-radius: 6px;
    }
    .chip {
      display: inline-flex;
      gap: 4px;
      padding: 2px 6px;
      align-items: center;
      border-radius: 4px;
      background: #344760;
      color: #e7edf5;
      white-space: nowrap;
    }
    input {
      max-inline-size: 130px;
    }
    .list {
      margin: 0;
      padding: 0;
      inline-size: 180px;
      block-size: 160px;
      overflow: auto;
      color: #e7edf5;
      background: #25364a;
      border: 1px solid #6b819a;
      box-sizing: border-box;
    }
    [ogComboboxOption] {
      block-size: 28px;
      padding-inline: 8px;
      line-height: 28px;
    }
    [ogComboboxOption][data-active] {
      background: #4a678b;
    }
    [ogComboboxOption][aria-selected="true"]::after {
      content: " ✓";
    }
    output {
      display: block;
      min-block-size: 1em;
    }
  `,
})
export class ComboboxMultipleFixture {
  readonly #changeDetector = inject(ChangeDetectorRef);
  readonly attached = signal(false);

  readonly query = signal("");
  readonly queryEvents = signal<readonly string[]>([]);
  readonly valueOutputs = signal(0);
  readonly touches = signal(0);
  readonly phases = signal<readonly string[]>([]);
  readonly frozen = signal(false);
  readonly locked = signal(false);
  readonly reversed = signal(false);
  readonly lockOnChoose = signal(false);
  readonly lockedCodes = signal<readonly string[]>([]);
  readonly unmountOnChoose = signal(false);
  readonly hiddenCodes = signal<readonly string[]>([]);
  readonly model = signal<{ countries: string[] }>({ countries: ["c03", "c02", "c01"] });
  readonly trip = form(this.model, (path) => {
    minLength(path.countries, 1, { message: "Choose a country" });
    readonly(path.countries, () => this.frozen());
    disabled(path.countries, () => this.locked());
  });
  readonly matches = computed(() => {
    const query = this.query().trim().toLowerCase();
    const found: Country[] = [];

    for (const country of countries) {
      const isHidden = this.hiddenCodes().includes(country.code);

      if (country.name.toLowerCase().includes(query) && !isHidden) {
        found.push(country);
      }
    }

    // Keyed, so reversing moves the same option elements: DOM order differs from registration.
    if (this.reversed()) {
      found.reverse();
    }

    return found;
  });

  readonly letterValue = signal<readonly string[]>(["A", "B", "C"]);
  readonly letterQuery = signal("");
  readonly letterQueryEvents = signal<readonly string[]>([]);
  readonly letterTouches = signal(0);
  readonly lettersLocked = signal(false);
  readonly letterInput = signal(true);
  readonly alternate = signal(false);
  readonly rtl = signal(false);
  readonly reaction = signal<Reaction>("none");
  readonly letterOptions = signal(true);
  readonly letterMatches = computed(() => {
    if (!this.letterOptions()) {
      return [];
    }

    const query = this.letterQuery().trim().toLowerCase();
    const found: string[] = [];

    for (const letter of letters) {
      if (letter.toLowerCase().includes(query)) {
        found.push(letter);
      }
    }

    return found;
  });

  protected readonly increment = increment;

  nameOf(code: string): string {
    return names.get(code) ?? code;
  }

  /** An outside value write, as a form reset or a server load does. */
  writeValue(countries: string[]): void {
    this.model.set({ countries });
  }

  record(text: string): (events: readonly string[]) => readonly string[] {
    return (events) => [...events, JSON.stringify(text)];
  }

  recordPhase(event: Event): void {
    this.phases.update((phases) => [...phases, `${event.type}:${event.eventPhase}`]);
  }

  choose(event: Event): void {
    const select = event.target;

    if (select instanceof HTMLSelectElement) {
      this.reaction.set(select.value as Reaction);
    }
  }

  /**
   * The consumer's reaction to a Letters value change, synchronously inside `valueChange`: a
   * direct write to the root's value model that also removes C, optionally moving focus to the
   * button after the Combobox, or unmounting every option at once.
   */
  react(box: OrigamiComboboxMultiple<string>, outside: HTMLElement): void {
    const reaction = this.reaction();

    if (reaction === "root-value" || reaction === "focus-outside") {
      const remaining: string[] = [];

      for (const letter of box.state.value()) {
        if (letter !== "C") {
          remaining.push(letter);
        }
      }

      // Only while C is there: the rewrite emits `valueChange` again.
      const hasC = remaining.length < box.state.value().length;

      if (hasC) {
        box.value.set(remaining);
      }

      if (reaction === "focus-outside") {
        outside.focus();
      }

      return;
    }

    if (reaction === "unregister-option") {
      this.letterOptions.set(false);
      this.#changeDetector.detectChanges();

      return;
    }

    if (reaction === "write-query") {
      box.query.set("custom");
    }
  }

  /** Counts Countries' value outputs and, once asked, disables every chosen option at once. */
  valueChanged(value: readonly string[]): void {
    this.valueOutputs.update(increment);

    if (this.unmountOnChoose()) {
      // Only the chosen options' views go, at once; every other option stays mounted.
      this.hiddenCodes.set(value);
      this.#changeDetector.detectChanges();
    }

    if (this.lockOnChoose()) {
      // Rendered at once, so the options' disabled inputs change before the Combobox finishes.
      this.lockedCodes.set(value);
      this.#changeDetector.detectChanges();
    }
  }
}
