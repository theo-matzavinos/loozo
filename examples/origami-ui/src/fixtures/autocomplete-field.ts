import { Component, computed, inject, signal } from "@angular/core";
import { FormField, disabled, form, readonly, required } from "@angular/forms/signals";
import {
  OrigamiAutocomplete,
  OrigamiAutocompleteContent,
  OrigamiAutocompleteInput,
  OrigamiAutocompleteItem,
} from "@loozo/origami-ui/autocomplete";
import {
  OrigamiField,
  OrigamiFieldDescription,
  OrigamiFieldError,
  OrigamiFieldLabel,
} from "@loozo/origami-ui/field";

const cities: readonly string[] = ["Athens", "Berlin", "Lisbon", "London", "Paris"];

function matching(query: string): readonly string[] {
  const text = query.trim().toLowerCase();

  return cities.filter((city) => city.toLowerCase().startsWith(text));
}

/**
 * A consumer component that is the Autocomplete through `hostDirectives`, exposing its value
 * model, `disabled` and `touch`, so `[formField]` on it finds them. Signal Forms calls `focus()`
 * on the control it found, this component, so it forwards to the Autocomplete.
 */
@Component({
  selector: "[citySearch]",
  hostDirectives: [
    {
      directive: OrigamiAutocomplete,
      inputs: ["value", "disabled", "autoHighlight"],
      outputs: ["valueChange", "touch", "submitted"],
    },
  ],
  imports: [OrigamiAutocompleteInput, OrigamiAutocompleteContent, OrigamiAutocompleteItem],
  template: `
    <input ogAutocompleteInput aria-label="Wrapped city" data-testid="wrapped-input" />
    @if (autocomplete.state.open()) {
      <div ogAutocompleteContent aria-label="Cities" data-testid="wrapped-list">
        @for (city of found(); track city) {
          <div ogAutocompleteItem [value]="city">{{ city }}</div>
        }
      </div>
    }
  `,
})
export class CitySearch {
  readonly autocomplete = inject(OrigamiAutocomplete);
  readonly found = computed(() => matching(this.autocomplete.state.value()));

  focus(options?: FocusOptions): void {
    this.autocomplete.focus(options);
  }
}

// AC9, AC26: Field naming and Signal Forms. Controls the cases use as script actions are buttons.
@Component({
  selector: "acceptance-autocomplete-field",
  imports: [
    FormField,
    OrigamiField,
    OrigamiFieldLabel,
    OrigamiFieldDescription,
    OrigamiFieldError,
    OrigamiAutocomplete,
    OrigamiAutocompleteInput,
    OrigamiAutocompleteContent,
    OrigamiAutocompleteItem,
    CitySearch,
  ],
  template: `
    <section>
      <h2>Signal Forms</h2>
      <div ogField #cityField="ogField" data-testid="city-field">
        <label ogFieldLabel data-testid="city-label">City</label>
        <div
          ogAutocomplete
          #cityAc="ogAutocomplete"
          [formField]="trip.city"
          (submitted)="citySubmits.set(citySubmits() + 1)"
        >
          <input ogAutocompleteInput data-testid="city-input" />
          @if (cityAc.state.open()) {
            <div ogAutocompleteContent data-testid="city-list">
              @for (city of cityMatches(); track city) {
                <div ogAutocompleteItem [value]="city">{{ city }}</div>
              }
            </div>
          }
        </div>
        <p ogFieldDescription data-testid="city-description">Where to?</p>
        @if (cityField.state.errorsShown()) {
          <p ogFieldError data-testid="city-error">{{ cityField.state.errors()[0]?.message }}</p>
        }
      </div>
      <button type="button" data-testid="city-after">After the city</button>
      <output data-testid="city-submits">{{ citySubmits() }}</output>
      <output data-testid="city-request">{{ cityAc.state.open() }}</output>
      <output data-testid="city-state"
        >{{ model().city }}|{{ trip.city().touched() }}|{{ trip.city().dirty() }}</output
      >
      <button type="button" data-testid="city-write" (click)="writeParis()">Write Paris</button>
      <button type="button" data-testid="city-focus" (click)="trip.city().focusBoundControl()">
        Focus the bound control
      </button>
      <button type="button" data-testid="city-reset-empty" (click)="trip.city().reset('')">
        Reset to empty
      </button>
      <button type="button" data-testid="city-reset" (click)="trip.city().reset()">Reset</button>
      <button type="button" data-testid="city-readonly" (click)="cityFrozen.set(!cityFrozen())">
        Readonly
      </button>
      <button type="button" data-testid="city-disabled" (click)="cityLocked.set(!cityLocked())">
        Disabled
      </button>
    </section>

    <section>
      <h2>Composed</h2>
      <div ogField>
        <label ogFieldLabel data-testid="wrapped-label">Wrapped city</label>
        <div citySearch [formField]="trip.wrapped"></div>
      </div>
      <output data-testid="wrapped-state"
        >{{ model().wrapped }}|{{ trip.wrapped().touched() }}</output
      >
      <button
        type="button"
        data-testid="wrapped-focus"
        (click)="trip.wrapped().focusBoundControl()"
      >
        Focus the wrapped control
      </button>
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
export class AutocompleteField {
  readonly cityFrozen = signal(false);
  readonly cityLocked = signal(false);
  readonly citySubmits = signal(0);
  readonly model = signal({ city: "", wrapped: "" });
  readonly trip = form(this.model, (path) => {
    required(path.city, { message: "Enter a city" });
    readonly(path.city, () => this.cityFrozen());
    disabled(path.city, () => this.cityLocked());
  });
  readonly cityMatches = computed(() => matching(this.model().city));

  /** An external write: the input shows it. */
  writeParis(): void {
    this.model.update((value) => ({ ...value, city: "Paris" }));
  }
}
