import { isPlatformBrowser } from "@angular/common";
import { Component, PLATFORM_ID, inject, signal } from "@angular/core";
import { OrigamiFieldset, OrigamiFieldsetLegend } from "@loozo/origami-ui/fieldset";

// FS4. A Fieldset in the fixture's view whose only Legend sits in its own
// `@defer (hydrate on viewport)` below the fold, so it stays dehydrated until it's scrolled into
// view: the root has no registered Legend meanwhile. Without incremental hydration the server
// renders the boundary's placeholder. The fieldset has an ID, not a test ID: its
// `aria-labelledby` changes on purpose, so it isn't one of the retained references.

@Component({
  selector: "acceptance-fieldset-split-fixture",
  host: { "[attr.data-client-rendered]": "clientRendered" },
  imports: [OrigamiFieldset, OrigamiFieldsetLegend],
  styles: `
    .fold {
      block-size: 150vh;
    }
  `,
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach split fieldset behavior
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>

    <fieldset ogFieldset id="split">
      <label><input type="checkbox" /> Morning</label>
      <div class="fold"></div>
      @defer (hydrate on viewport) {
        <div ogFieldsetLegend id="split-legend" data-testid="split-legend">Delivery slot</div>
      } @placeholder {
        <span>Delivery slot</span>
      }
    </fieldset>
  `,
})
export class FieldsetSplitFixture {
  readonly clientRendered = isPlatformBrowser(inject(PLATFORM_ID)) || null;
  readonly attached = signal(false);
}
