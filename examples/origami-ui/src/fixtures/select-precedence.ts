import { Component, Directive, Service, computed, inject, input, signal } from "@angular/core";
import {
  OrigamiSelect,
  OrigamiSelectContent,
  OrigamiSelectContentOptions,
  OrigamiSelectOption,
  OrigamiSelectOptionOptions,
  OrigamiSelectOptions,
  OrigamiSelectState,
  OrigamiSelectTrigger,
  OrigamiSelectTriggerOptions,
} from "@loozo/origami-ui/select";
import type { OrigamiPopoverAlign, OrigamiPopoverSide } from "@loozo/origami-ui/popover";

// Z12 (O1, O3): consumers compose every Select part through `hostDirectives`, exposing its own
// inputs with contradicting values, and replace its Options with ordinary signals through
// `provideExisting`. Trigger and Content replace only the Select's Options, never the Popover's
// they compose.

const caseLabel = "select-existing";

type Size = { readonly code: number; readonly name: string; readonly disabled: boolean };

const sizes: readonly Size[] = [
  { code: 1, name: "One", disabled: false },
  { code: 2, name: "Two", disabled: false },
  { code: 3, name: "Three", disabled: true },
];

/** Ordinary non-model replacement signals shared only by one consumer root. */
@Service({ autoProvided: false })
export class SelectPrecedenceSettings {
  readonly label = caseLabel;
  readonly value = signal<number | null>(2);
  readonly open = signal(false);
  readonly disabled = signal(true);
  // Element IDs that match between server and client: derived from the case, not allocated.
  readonly triggerId = signal(`${this.label}-trigger`);
  readonly triggerDisabled = signal(false);
  readonly focusableWhenDisabled = signal(false);
  readonly contentId = signal(`${this.label}-content`);
  readonly side = signal<OrigamiPopoverSide>("inline-end");
  readonly align = signal<OrigamiPopoverAlign>("center");
  readonly gap = signal(11);
  readonly unusedOutputs = signal(0);
  readonly increment = (value: number): number => value + 1;

  changeIds(): void {
    this.triggerId.set(`${this.triggerId()}-changed`);
    this.contentId.set(`${this.contentId()}-changed`);
  }
}

const rootComposition = {
  directive: OrigamiSelect,
  inputs: ["value", "open", "disabled"],
  outputs: ["valueChange", "openChange"],
};
const triggerComposition = {
  directive: OrigamiSelectTrigger,
  inputs: ["id", "disabled", "focusableWhenDisabled"],
};
const contentComposition = {
  directive: OrigamiSelectContent,
  inputs: ["id", "side", "align", "gap"],
};
const optionComposition = {
  directive: OrigamiSelectOption,
  inputs: ["value", "label", "disabled", "id"],
};

@Directive({
  selector: "[precedenceExistingSelect]",
  exportAs: "precedenceSelect",
  hostDirectives: [rootComposition],
  providers: [
    SelectPrecedenceSettings,
    OrigamiSelectOptions.provideExisting(() => PrecedenceExistingSelect),
  ],
})
export class PrecedenceExistingSelect implements OrigamiSelectOptions<number> {
  readonly settings = inject(SelectPrecedenceSettings);
  readonly value = this.settings.value;
  readonly open = this.settings.open;
  readonly disabled = this.settings.disabled;
  readonly state = inject<OrigamiSelectState<number>>(OrigamiSelectState);
}

@Directive({
  selector: "button[precedenceExistingSelectTrigger]",
  hostDirectives: [triggerComposition],
  providers: [OrigamiSelectTriggerOptions.provideExisting(() => PrecedenceExistingSelectTrigger)],
})
export class PrecedenceExistingSelectTrigger implements OrigamiSelectTriggerOptions {
  readonly #settings = inject(SelectPrecedenceSettings);
  readonly id = this.#settings.triggerId;
  readonly disabled = this.#settings.triggerDisabled;
  readonly focusableWhenDisabled = this.#settings.focusableWhenDisabled;
}

@Directive({
  selector: "[precedenceExistingSelectContent]",
  hostDirectives: [contentComposition],
  providers: [OrigamiSelectContentOptions.provideExisting(() => PrecedenceExistingSelectContent)],
})
export class PrecedenceExistingSelectContent implements OrigamiSelectContentOptions {
  readonly #settings = inject(SelectPrecedenceSettings);
  readonly id = this.#settings.contentId;
  readonly side = this.#settings.side;
  readonly align = this.#settings.align;
  readonly gap = this.#settings.gap;
}

/** An option whose effective Options come from its own required `size` input. */
@Directive({
  selector: "[precedenceExistingSelectOption]",
  hostDirectives: [optionComposition],
  providers: [OrigamiSelectOptionOptions.provideExisting(() => PrecedenceExistingSelectOption)],
})
export class PrecedenceExistingSelectOption implements OrigamiSelectOptionOptions<number> {
  readonly size = input.required<Size>();
  readonly value = computed(() => this.size().code);
  readonly label = computed(() => this.size().name);
  readonly disabled = computed(() => this.size().disabled);
  readonly id = computed(() => `${caseLabel}-option-${this.size().code}`);
}

// Every part exposes the composed directive's own inputs with values that contradict the
// replacement. Those inputs must remain unused while a replacement is present.
const selectTemplate = `
  <div precedenceExistingSelect #root="precedenceSelect" [value]="1" [open]="true" [disabled]="false"
    (valueChange)="root.settings.unusedOutputs.update(root.settings.increment)"
    (openChange)="root.settings.unusedOutputs.update(root.settings.increment)">
    <button precedenceExistingSelectTrigger id="unused-direct-trigger" [disabled]="true" [focusableWhenDisabled]="true"
      class="anchor" aria-label="Size" data-co="trigger" [attr.data-testid]="root.settings.label + '-trigger'">
      {{ root.state.selectedOption()?.label ?? "Choose" }}
    </button>
    <div precedenceExistingSelectContent id="unused-direct-content" side="block-start" align="end" [gap]="99"
      class="surface" data-co="content" [attr.data-testid]="root.settings.label + '-content'">
      @for (size of sizes; track size.code) {
        <div precedenceExistingSelectOption [size]="size" [value]="99" label="Unused" [disabled]="!size.disabled"
          id="unused-direct-option" [attr.data-co]="'option-' + size.code">{{ size.name }}</div>
      }
    </div>
  </div>
  <output data-co="value">{{ describe(root.state.value()) }}</output>
  <output data-co="open">{{ root.settings.open() }} {{ root.state.open() }}</output>
  <output data-co="disabled">{{ root.state.disabled() }}</output>
  <output data-co="selected">{{ record(root.state.selectedOption()) }}</output>
  <output data-co="unused-outputs">{{ root.settings.unusedOutputs() }}</output>
  <button type="button" data-co="enable" (click)="root.settings.disabled.set(false)">Enable</button>
  <button type="button" data-co="trigger-disable"
    (click)="root.settings.triggerDisabled.set(!root.settings.triggerDisabled())">
    Disable the Trigger
  </button>
  <button type="button" data-co="ids" (click)="root.settings.changeIds()">IDs</button>
`;

const selectStyles = `
  :host { display: block; padding-block: 24px; }
  output { display: block; }
  .anchor { inline-size: 90px; block-size: 30px; margin-inline-start: 20px; }
  .surface { inline-size: 160px; block-size: 90px; box-sizing: border-box; margin: 0; padding: 4px;
    background: #242424; color: #eee; border: 1px solid #888; }
`;

@Component({
  selector: "select-precedence-existing",
  imports: [
    PrecedenceExistingSelect,
    PrecedenceExistingSelectTrigger,
    PrecedenceExistingSelectContent,
    PrecedenceExistingSelectOption,
  ],
  host: { "data-case": caseLabel },
  template: selectTemplate,
  styles: selectStyles,
})
export class SelectPrecedenceExisting {
  readonly sizes = sizes;

  /** A value with its runtime type. */
  describe(value: number | null): string {
    if (value === null) {
      return "null";
    }

    return `${typeof value}:${String(value)}`;
  }

  record(value: unknown): string {
    return JSON.stringify(value);
  }
}
