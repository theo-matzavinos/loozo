import { Component, booleanAttribute, computed, inject, input, model, signal } from "@angular/core";
import { FormField, FormRoot, disabled, form, minLength } from "@angular/forms/signals";
import type { WritableSignal } from "@angular/core";
import type { FormValueControl } from "@angular/forms/signals";
import {
  OrigamiCheckboxGroup,
  OrigamiCheckboxGroupItem,
  OrigamiCheckboxGroupOptions,
  OrigamiCheckboxGroupParent,
} from "@loozo/origami-ui/checkbox-group";

// CG11. Three consumer components composing the root through `hostDirectives`:
// - `own-model` declares its own `value` model and `disabled` input and provides itself as the
//   root's Options, so `[formField]` binds the composer's model, which is the effective value;
// - `alias` exposes the root's own `value`/`valueChange`, `disabled` and `touch`, keeps the default
//   Options and forwards `focus()`;
// - `replaced` takes its effective value and disabled from a factory over the section's signals
//   while its exposed own `value` is a decoy, without Signal Forms.

/** Lists checked values, or `none`. */
export function describeValues(value: readonly string[]): string {
  if (value.length === 0) {
    return "none";
  }

  return value.join(",");
}

/** A composer that is its own root Options under `[formField]`. */
@Component({
  selector: "acceptance-own-model-toppings",
  imports: [OrigamiCheckboxGroupItem, OrigamiCheckboxGroupParent],
  hostDirectives: [{ directive: OrigamiCheckboxGroup, outputs: ["touch"] }],
  providers: [OrigamiCheckboxGroupOptions.provideExisting(() => OwnModelToppings)],
  template: `
    <label><button ogCheckboxGroupParent data-testid="own-parent"></button> All own toppings</label>
    <label><button ogCheckboxGroupItem value="olive" data-testid="own-olive"></button> Olive</label>
    <label
      ><button ogCheckboxGroupItem value="mushroom" data-testid="own-mushroom"></button>
      Mushroom</label
    >
  `,
})
export class OwnModelToppings
  implements OrigamiCheckboxGroupOptions, FormValueControl<readonly string[]>
{
  readonly value = model<readonly string[]>([]);
  readonly disabled = input(false, { transform: booleanAttribute });
  readonly #group = inject(OrigamiCheckboxGroup);

  focus(options?: FocusOptions): void {
    this.#group.focus(options);
  }
}

/** A composer exposing the root's own model, `disabled` and `touch`, with the default Options. */
@Component({
  selector: "acceptance-alias-toppings",
  imports: [OrigamiCheckboxGroupItem, OrigamiCheckboxGroupParent],
  hostDirectives: [
    {
      directive: OrigamiCheckboxGroup,
      inputs: ["value", "disabled"],
      outputs: ["valueChange", "touch"],
    },
  ],
  template: `
    <label
      ><button ogCheckboxGroupParent data-testid="aliasing-parent"></button> All alias picks</label
    >
    <label><button ogCheckboxGroupItem value="ham" data-testid="aliasing-ham"></button> Ham</label>
    <label><button ogCheckboxGroupItem value="egg" data-testid="aliasing-egg"></button> Egg</label>
  `,
})
export class AliasToppings {
  readonly #group = inject(OrigamiCheckboxGroup);

  focus(options?: FocusOptions): void {
    this.#group.focus(options);
  }
}

/** The section's effective replacement value and disabled policy. */
export abstract class ReplacementPicks {
  abstract readonly value: WritableSignal<readonly string[]>;
  abstract readonly disabled: WritableSignal<boolean>;
}

/** A composer whose effective Options come from a factory, its exposed own `value` a decoy. */
@Component({
  selector: "acceptance-replaced-toppings",
  imports: [OrigamiCheckboxGroupItem, OrigamiCheckboxGroupParent],
  hostDirectives: [
    { directive: OrigamiCheckboxGroup, inputs: ["value", "disabled"], outputs: ["valueChange"] },
  ],
  providers: [
    OrigamiCheckboxGroupOptions.provideFactory(() => {
      const picks = inject(ReplacementPicks);

      return { value: picks.value, disabled: computed(() => picks.disabled()) };
    }),
  ],
  template: `
    <label
      ><button ogCheckboxGroupParent data-testid="replaced-parent"></button> All replaced</label
    >
    <label><button ogCheckboxGroupItem value="tea" data-testid="replaced-tea"></button> Tea</label>
    <label
      ><button ogCheckboxGroupItem value="coffee" data-testid="replaced-coffee"></button>
      Coffee</label
    >
  `,
})
export class ReplacedToppings {}

@Component({
  selector: "acceptance-checkbox-group-composers",
  imports: [FormField, FormRoot, OwnModelToppings, AliasToppings, ReplacedToppings],
  providers: [{ provide: ReplacementPicks, useExisting: CheckboxGroupComposers }],
  template: `
    <section>
      <h2>Own-model composer</h2>
      <form [formRoot]="ownForm">
        <acceptance-own-model-toppings
          [formField]="ownForm.toppings"
          aria-label="Own-model toppings"
          data-testid="own"
        />
        <button type="submit" data-testid="own-submit">Order own toppings</button>
      </form>
      <button type="button" data-testid="own-outside">Own outside</button>
      <button type="button" data-testid="own-toggle-disabled" (click)="ownLocked.update(flip)">
        Toggle own disabled
      </button>
      <button
        type="button"
        data-testid="own-reset"
        (click)="ownForm.toppings().reset(['mushroom'])"
      >
        Reset own to mushroom
      </button>
      <button type="button" data-testid="own-clear" (click)="ownForm.toppings().reset([])">
        Clear own toppings
      </button>
      <button type="button" data-testid="own-set" (click)="ownForm.toppings().value.set(['olive'])">
        Set own to olive
      </button>
      <button
        type="button"
        data-testid="own-focus"
        (click)="ownForm.toppings().focusBoundControl()"
      >
        Focus own toppings
      </button>
      <output data-testid="own-value">{{ describe(ownModel().toppings) }}</output>
      <output data-testid="own-touched">{{ ownForm.toppings().touched() }}</output>
      <output data-testid="own-invalid">{{ ownForm.toppings().invalid() }}</output>
      <output data-testid="own-submissions"
        >{{ ownBlocked() }} blocked / {{ ownOrdered() }} ordered</output
      >
    </section>

    <section>
      <h2>Alias composer</h2>
      <acceptance-alias-toppings
        [formField]="aliasForm.picks"
        aria-label="Alias picks"
        data-testid="aliasing"
      />
      <button type="button" data-testid="aliasing-outside">Alias outside</button>
      <button
        type="button"
        data-testid="aliasing-toggle-disabled"
        (click)="aliasLocked.update(flip)"
      >
        Toggle alias disabled
      </button>
      <button
        type="button"
        data-testid="aliasing-focus"
        (click)="aliasForm.picks().focusBoundControl()"
      >
        Focus alias picks
      </button>
      <output data-testid="aliasing-value">{{ describe(aliasModel().picks) }}</output>
      <output data-testid="aliasing-touched">{{ aliasForm.picks().touched() }}</output>
    </section>

    <section>
      <h2>Replaced Options</h2>
      <acceptance-replaced-toppings
        [value]="decoy"
        [disabled]="true"
        (valueChange)="decoyWrites.update(increment)"
        aria-label="Replaced drinks"
        data-testid="replaced"
      />
      <button type="button" data-testid="replaced-toggle-disabled" (click)="disabled.update(flip)">
        Toggle replaced disabled
      </button>
      <button type="button" data-testid="replaced-set" (click)="value.set(['coffee'])">
        Set replaced to coffee
      </button>
      <output data-testid="replaced-value">{{ describe(value()) }}</output>
      <output data-testid="replaced-decoy-writes">{{ decoyWrites() }}</output>
    </section>
  `,
})
export class CheckboxGroupComposers implements ReplacementPicks {
  protected readonly describe = describeValues;
  protected readonly flip = (value: boolean): boolean => !value;
  protected readonly increment = (count: number): number => count + 1;

  readonly ownLocked = signal(false);
  readonly ownBlocked = signal(0);
  readonly ownOrdered = signal(0);
  readonly ownModel = signal<{ toppings: readonly string[] }>({ toppings: ["olive"] });
  readonly ownForm = form(
    this.ownModel,
    (path) => {
      minLength(path.toppings, 1);
      disabled(path.toppings, () => this.ownLocked());
    },
    {
      submission: {
        action: async () => {
          this.ownOrdered.update(this.increment);
        },
        onInvalid: () => {
          this.ownBlocked.update(this.increment);
        },
      },
    },
  );

  readonly aliasLocked = signal(false);
  readonly aliasModel = signal<{ picks: readonly string[] }>({ picks: ["ham"] });
  readonly aliasForm = form(this.aliasModel, (path) => {
    disabled(path.picks, () => this.aliasLocked());
  });

  // The replacement: the decoy is what the exposed own `value` and `disabled` say.
  readonly value = signal<readonly string[]>(["tea"]);
  readonly disabled = signal(false);
  protected readonly decoy: readonly string[] = ["coffee"];
  readonly decoyWrites = signal(0);
}
