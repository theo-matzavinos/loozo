import { isPlatformBrowser } from "@angular/common";
import { Component, PLATFORM_ID, afterNextRender, inject, input, signal } from "@angular/core";
import {
  OrigamiAutocomplete,
  OrigamiAutocompleteContent,
  OrigamiAutocompleteInput,
  OrigamiAutocompleteItem,
  OrigamiAutocompleteList,
} from "@loozo/origami-ui/autocomplete";

const fruits: readonly string[] = ["Apple", "Apricot", "Banana"];

/** Each side's component marks its host once it rendered in the browser, after its hydration. */
@Component({
  selector: "acceptance-autocomplete-split-input",
  imports: [OrigamiAutocompleteInput],
  host: { style: "display: contents", "[attr.data-client-rendered]": "rendered()" },
  template: `
    <input ogAutocompleteInput [attr.aria-label]="label()" [attr.data-testid]="name() + '-input'" />
  `,
})
export class AutocompleteSplitInput {
  readonly name = input.required<string>();
  readonly label = input.required<string>();
  readonly rendered = signal<string | null>(null);

  constructor() {
    afterNextRender(() => this.rendered.set("true"));
  }
}

@Component({
  selector: "acceptance-autocomplete-split-content",
  imports: [OrigamiAutocompleteContent, OrigamiAutocompleteItem],
  host: { style: "display: contents", "[attr.data-client-rendered]": "rendered()" },
  template: `
    <div ogAutocompleteContent aria-label="Fruit" data-testid="split-popup-list" class="list">
      @for (f of fruits; track f) {
        <div ogAutocompleteItem [value]="f" [attr.data-testid]="'split-popup-' + f">{{ f }}</div>
      }
    </div>
  `,
  styles: `
    .list {
      margin: 0;
      padding: 4px;
      border: 1px solid;
      background: Canvas;
      color: CanvasText;
    }
  `,
})
export class AutocompleteSplitContent {
  readonly fruits = fruits;
  readonly rendered = signal<string | null>(null);

  constructor() {
    afterNextRender(() => this.rendered.set("true"));
  }
}

@Component({
  selector: "acceptance-autocomplete-split-list",
  imports: [OrigamiAutocompleteList, OrigamiAutocompleteItem],
  host: { style: "display: contents", "[attr.data-client-rendered]": "rendered()" },
  template: `
    <div ogAutocompleteList aria-label="Fruit" data-testid="split-inline-list">
      @for (f of fruits; track f) {
        <div ogAutocompleteItem [value]="f" [attr.data-testid]="'split-inline-' + f">{{ f }}</div>
      }
    </div>
  `,
})
export class AutocompleteSplitList {
  readonly fruits = fruits;
  readonly rendered = signal<string | null>(null);

  constructor() {
    afterNextRender(() => this.rendered.set("true"));
  }
}

/** Which split side a case hydrates. */
export type SplitSide = "popup-input" | "popup-list" | "inline-input" | "inline-list";

// AC31: a popup root and an inline root, each with its input and its list in their own hydrate
// boundaries. Cases hydrate the sides from script, in either order, with no press that could count
// as an outside gesture. Without incremental hydration the server renders the blocks'
// placeholders, so the boundary cases run under incremental hydration only.
@Component({
  selector: "acceptance-autocomplete-split-fixture",
  imports: [
    OrigamiAutocomplete,
    AutocompleteSplitInput,
    AutocompleteSplitContent,
    AutocompleteSplitList,
  ],
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach split autocomplete
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>

    <section>
      <h2>Popup</h2>
      <div ogAutocomplete #popupAc="ogAutocomplete" [(value)]="popupText">
        @defer (hydrate when hydrated()["popup-input"]) {
          <acceptance-autocomplete-split-input name="split-popup" label="Search fruit" />
        } @placeholder {
          <span>Popup input</span>
        }
        @defer (hydrate when hydrated()["popup-list"]) {
          <acceptance-autocomplete-split-content />
        } @placeholder {
          <span>Popup list</span>
        }
      </div>
      <output data-testid="split-popup-text">{{ popupText() }}</output>
      <output data-testid="split-popup-request">{{ popupAc.state.open() }}</output>
    </section>

    <section>
      <h2>Inline</h2>
      <div ogAutocomplete autoHighlight #inlineAc="ogAutocomplete" [(value)]="inlineText">
        @defer (hydrate when hydrated()["inline-input"]) {
          <acceptance-autocomplete-split-input name="split-inline" label="Filter fruit" />
        } @placeholder {
          <span>Inline input</span>
        }
        @defer (hydrate when hydrated()["inline-list"]) {
          <acceptance-autocomplete-split-list />
        } @placeholder {
          <span>Inline list</span>
        }
      </div>
      <output data-testid="split-inline-text">{{ inlineText() }}</output>
      <output data-testid="split-inline-request">{{ inlineAc.state.open() }}</output>
    </section>
  `,
})
export class AutocompleteSplitFixture {
  readonly attached = signal(false);
  readonly popupText = signal("");
  readonly inlineText = signal("");
  readonly hydrated = signal<Readonly<Record<SplitSide, boolean>>>({
    "popup-input": false,
    "popup-list": false,
    "inline-input": false,
    "inline-list": false,
  });

  constructor() {
    if (isPlatformBrowser(inject(PLATFORM_ID))) {
      (
        window as unknown as { autocompleteSplit: { hydrate(side: SplitSide): void } }
      ).autocompleteSplit = {
        hydrate: (side) => this.hydrated.update((sides) => ({ ...sides, [side]: true })),
      };
    }
  }
}
