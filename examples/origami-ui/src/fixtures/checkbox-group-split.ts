import { isPlatformBrowser } from "@angular/common";
import { Component, PLATFORM_ID, inject, signal } from "@angular/core";
import {
  OrigamiCheckboxGroup,
  OrigamiCheckboxGroupItem,
  OrigamiCheckboxGroupParent,
} from "@loozo/origami-ui/checkbox-group";
import { describeValues } from "./checkbox-group-composer.js";

// CG10. Two groups whose root and Parent hydrate with the fixture while members sit in their own
// `@defer (hydrate on interaction)`: `some` keeps member A beside the Parent and member B in the
// nested block; `none` has every member in it. Each nested block starts with a button that
// hydrates it. Without incremental hydration the server renders each nested block's placeholder
// and the browser renders the block once it loads. The Parents have IDs, not test IDs:
// their `aria-controls` changes on purpose, so they aren't among the retained references.

@Component({
  selector: "acceptance-checkbox-group-split-fixture",
  host: { "[attr.data-client-rendered]": "clientRendered" },
  imports: [OrigamiCheckboxGroup, OrigamiCheckboxGroupItem, OrigamiCheckboxGroupParent],
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach split checkbox group behavior
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>

    <div
      ogCheckboxGroup
      [(value)]="some"
      aria-label="Split toppings"
      data-testid="some"
      (valueChange)="someWrites.update(increment)"
    >
      <label><button ogCheckboxGroupParent id="some-parent"></button> All split</label>
      <label><button ogCheckboxGroupItem value="a" data-testid="some-a"></button> A</label>
      @defer (hydrate on interaction) {
        <div data-testid="some-block" [attr.data-client-rendered]="clientRendered">
          <button type="button" data-testid="some-hydrate">Hydrate B</button>
          <label><button ogCheckboxGroupItem value="b" data-testid="some-b"></button> B</label>
        </div>
      } @placeholder {
        <p>Remaining split topping</p>
      }
    </div>
    <output data-testid="some-value">{{ describe(some()) }}</output>
    <output data-testid="some-writes">{{ someWrites() }}</output>

    <div
      ogCheckboxGroup
      [(value)]="none"
      aria-label="Split drinks"
      data-testid="none"
      (valueChange)="noneWrites.update(increment)"
    >
      <label
        ><button ogCheckboxGroupParent focusableWhenDisabled id="none-parent"></button> All split
        drinks</label
      >
      @defer (hydrate on interaction) {
        <div data-testid="none-block" [attr.data-client-rendered]="clientRendered">
          <button type="button" data-testid="none-hydrate">Hydrate drinks</button>
          <label
            ><button ogCheckboxGroupItem value="tea" data-testid="none-tea"></button> Tea</label
          >
          <label
            ><button ogCheckboxGroupItem value="milk" data-testid="none-milk"></button> Milk</label
          >
        </div>
      } @placeholder {
        <p>Split drinks</p>
      }
    </div>
    <output data-testid="none-value">{{ describe(none()) }}</output>
    <output data-testid="none-writes">{{ noneWrites() }}</output>
  `,
})
export class CheckboxGroupSplitFixture {
  readonly clientRendered = isPlatformBrowser(inject(PLATFORM_ID)) || null;
  readonly attached = signal(false);
  protected readonly describe = describeValues;
  protected readonly increment = (count: number): number => count + 1;
  readonly some = signal<readonly string[]>(["a"]);
  readonly someWrites = signal(0);
  readonly none = signal<readonly string[]>(["tea"]);
  readonly noneWrites = signal(0);
}
