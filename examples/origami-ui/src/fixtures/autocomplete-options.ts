import {
  Component,
  Directive,
  InjectionToken,
  Service,
  computed,
  inject,
  signal,
} from "@angular/core";
import {
  OrigamiAutocomplete,
  OrigamiAutocompleteContent,
  OrigamiAutocompleteContentOptions,
  OrigamiAutocompleteInput,
  OrigamiAutocompleteInputOptions,
  OrigamiAutocompleteItem,
  OrigamiAutocompleteItemOptions,
  OrigamiAutocompleteOptions,
  OrigamiAutocompleteState,
} from "@loozo/origami-ui/autocomplete";
import type { OrigamiPopoverAlign, OrigamiPopoverSide } from "@loozo/origami-ui/popover";

// Replaced Options (brief-4 F3): consumers compose the root, Input, Content and Item through
// `hostDirectives`, exposing their own inputs with contradicting values, and replace their
// Options with ordinary signals: by factories in one case and by existing providers in the other.
// IDs derive from the case, so server and client agree.

const CaseLabel = new InjectionToken<string>("autocomplete options case label");

/** Ordinary replacement signals shared by one consumer root's parts. */
@Service({ autoProvided: false })
export class AutocompleteOptionsSettings {
  readonly label = inject(CaseLabel);
  readonly value = signal("Ap");
  readonly disabled = signal(false);
  readonly autoHighlight = signal(true);
  readonly inputId = signal(`${this.label}-input`);
  readonly contentId = signal(`${this.label}-content`);
  readonly side = signal<OrigamiPopoverSide>("block-start");
  readonly align = signal<OrigamiPopoverAlign>("start");
  readonly gap = signal(9);
  readonly outputs = signal(0);
}

const rootComposition = {
  directive: OrigamiAutocomplete,
  inputs: ["value", "disabled", "autoHighlight"],
  outputs: ["valueChange"],
};
const inputComposition = { directive: OrigamiAutocompleteInput };
const contentComposition = { directive: OrigamiAutocompleteContent };
const itemComposition = { directive: OrigamiAutocompleteItem, outputs: ["chosen"] };

function itemOptions(value: string): OrigamiAutocompleteItemOptions {
  const label = inject(CaseLabel);

  return {
    value: computed(() => value),
    disabled: computed(() => false),
    id: computed(() => `${label}-item-${value.toLowerCase()}`),
  };
}

// ---- Factory providers ----

@Directive({
  selector: "[factoryAutocomplete]",
  exportAs: "factoryAutocomplete",
  hostDirectives: [rootComposition],
  providers: [
    { provide: CaseLabel, useValue: "factory" },
    AutocompleteOptionsSettings,
    OrigamiAutocompleteOptions.provideFactory(() => inject(AutocompleteOptionsSettings)),
  ],
})
export class FactoryAutocomplete {
  readonly settings = inject(AutocompleteOptionsSettings);
  readonly state = inject(OrigamiAutocompleteState);
}

@Directive({
  selector: "input[factoryAutocompleteInput]",
  hostDirectives: [inputComposition],
  providers: [
    OrigamiAutocompleteInputOptions.provideFactory(() => ({
      id: inject(AutocompleteOptionsSettings).inputId,
    })),
  ],
})
export class FactoryAutocompleteInput {}

@Directive({
  selector: "[factoryAutocompleteContent]",
  hostDirectives: [contentComposition],
  providers: [
    OrigamiAutocompleteContentOptions.provideFactory(() => {
      const settings = inject(AutocompleteOptionsSettings);

      return {
        id: settings.contentId,
        side: settings.side,
        align: settings.align,
        gap: settings.gap,
      };
    }),
  ],
})
export class FactoryAutocompleteContent {}

@Directive({
  selector: "[factoryAutocompleteApple]",
  hostDirectives: [itemComposition],
  providers: [OrigamiAutocompleteItemOptions.provideFactory(() => itemOptions("Apple"))],
})
export class FactoryAutocompleteApple {}

@Directive({
  selector: "[factoryAutocompleteApricot]",
  hostDirectives: [itemComposition],
  providers: [OrigamiAutocompleteItemOptions.provideFactory(() => itemOptions("Apricot"))],
})
export class FactoryAutocompleteApricot {}

// ---- Existing providers ----

@Directive({
  selector: "[existingAutocomplete]",
  exportAs: "existingAutocomplete",
  hostDirectives: [rootComposition],
  providers: [
    { provide: CaseLabel, useValue: "existing" },
    AutocompleteOptionsSettings,
    OrigamiAutocompleteOptions.provideExisting(() => ExistingAutocomplete),
  ],
})
export class ExistingAutocomplete implements OrigamiAutocompleteOptions {
  readonly settings = inject(AutocompleteOptionsSettings);
  readonly state = inject(OrigamiAutocompleteState);
  readonly value = this.settings.value;
  readonly disabled = this.settings.disabled;
  readonly autoHighlight = this.settings.autoHighlight;
}

@Directive({
  selector: "input[existingAutocompleteInput]",
  hostDirectives: [inputComposition],
  providers: [OrigamiAutocompleteInputOptions.provideExisting(() => ExistingAutocompleteInput)],
})
export class ExistingAutocompleteInput implements OrigamiAutocompleteInputOptions {
  readonly id = inject(AutocompleteOptionsSettings).inputId;
}

@Directive({
  selector: "[existingAutocompleteContent]",
  hostDirectives: [contentComposition],
  providers: [OrigamiAutocompleteContentOptions.provideExisting(() => ExistingAutocompleteContent)],
})
export class ExistingAutocompleteContent implements OrigamiAutocompleteContentOptions {
  readonly #settings = inject(AutocompleteOptionsSettings);
  readonly id = this.#settings.contentId;
  readonly side = this.#settings.side;
  readonly align = this.#settings.align;
  readonly gap = this.#settings.gap;
}

@Component({
  selector: "acceptance-autocomplete-options",
  imports: [
    FactoryAutocomplete,
    FactoryAutocompleteInput,
    FactoryAutocompleteContent,
    FactoryAutocompleteApple,
    FactoryAutocompleteApricot,
    ExistingAutocomplete,
    ExistingAutocompleteInput,
    ExistingAutocompleteContent,
    OrigamiAutocompleteItem,
  ],
  template: `
    <section>
      <h2>Factory Options</h2>
      <div
        factoryAutocomplete
        #factory="factoryAutocomplete"
        [value]="'ignored'"
        [disabled]="true"
        (valueChange)="factory.settings.outputs.set(factory.settings.outputs() + 1)"
      >
        <input factoryAutocompleteInput aria-label="Factory fruit" data-testid="factory-input" />
        @if (factory.state.open()) {
          <div factoryAutocompleteContent aria-label="Fruit" data-testid="factory-list">
            <div factoryAutocompleteApple data-testid="factory-apple">Apple</div>
            <div factoryAutocompleteApricot data-testid="factory-apricot">Apricot</div>
          </div>
        }
        <output data-testid="factory-state"
          >{{ factory.settings.value() }}|{{ factory.state.open() }}|{{
            factory.settings.outputs()
          }}</output
        >
      </div>
    </section>

    <section>
      <h2>Existing Options</h2>
      <div
        existingAutocomplete
        #existing="existingAutocomplete"
        [value]="'ignored'"
        [disabled]="true"
        (valueChange)="existing.settings.outputs.set(existing.settings.outputs() + 1)"
      >
        <input existingAutocompleteInput aria-label="Existing fruit" data-testid="existing-input" />
        @if (existing.state.open()) {
          <div existingAutocompleteContent aria-label="Fruit" data-testid="existing-list">
            <div ogAutocompleteItem value="Apple">Apple</div>
          </div>
        }
        <output data-testid="existing-state"
          >{{ existing.settings.value() }}|{{ existing.state.open() }}|{{
            existing.settings.outputs()
          }}</output
        >
      </div>
    </section>
  `,
  styles: `
    [factoryAutocompleteContent],
    [existingAutocompleteContent] {
      margin: 0;
      padding: 4px;
      border: 1px solid;
      background: Canvas;
      color: CanvasText;
    }
  `,
})
export class AutocompleteOptionsCases {}
