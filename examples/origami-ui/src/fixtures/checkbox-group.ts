import { isPlatformBrowser } from "@angular/common";
import { Component, PLATFORM_ID, inject, signal } from "@angular/core";
import type { WritableSignal } from "@angular/core";
import {
  FormField,
  FormRoot,
  disabled,
  form,
  minLength,
  readonly as readonlyRule,
} from "@angular/forms/signals";
import {
  OrigamiCheckboxGroup,
  OrigamiCheckboxGroupItem,
  OrigamiCheckboxGroupParent,
} from "@loozo/origami-ui/checkbox-group";
import {
  OrigamiField,
  OrigamiFieldDescription,
  OrigamiFieldError,
  OrigamiFieldLabel,
} from "@loozo/origami-ui/field";
import { OrigamiCheckbox } from "@loozo/origami-ui/checkbox";
import { CheckboxGroupComposers, describeValues } from "./checkbox-group-composer.js";

// CG1–CG9, CG11. `toppings` is the consumers' layout: a Field naming a group bound with
// `[formField]` to a `string[]` with `minLength(1)`, `readonly()` and `disabled()` rules, a Parent
// before three members (Pepper disabled), each named by a wrapping `<label>`, and the Error under
// `@if`; Olive has an authored `aria-invalid="spelling"` and `aria-readonly="false"`, which the
// managed group replaces, and Mushroom keeps a static `aria-describedby`. `plain` has no Field and
// no Forms: `[(value)]`, a Parent and a member named with `<label for>`, the rest wrapped, one
// disabled and one disabled but focusable, with static `aria-invalid`/`aria-readonly` on Choice A.
// `bare` is bound outside a Field with a `[formField]` that is touched and invalid from the start
// and readonly on a flag. `locks` (X, Y, Z) and `alias` (two members sharing
// `olive`, one disabled, and a mounted `basil`) cover the Parent over disabled members; `dynamic`
// is a keyed `@for` the cases rewrite. `later` puts Mushroom in a child component after Olive and
// the Parent. `second`, mounted on a flag, is a Field whose control is a standalone Checkbox,
// with a readonly-bound group beside it that the Field ignores as a second control; its member
// has authored `aria-invalid`/`aria-readonly`. `far` sits below the fold for `FocusOptions`. Every `valueChange` array is frozen,
// so a later in-place mutation would throw. In the browser, `window.checkboxGroupFixture` is this
// fixture, so a case can seed values and switch flags without extra buttons.

type Flag =
  | "secondLabel"
  | "locked"
  | "frozen"
  | "hideOlive"
  | "redirectOlive"
  | "returnOlive"
  | "pepperFocusable"
  | "plainDisabled"
  | "bareLocked"
  | "lockX"
  | "lockY"
  | "lockZ"
  | "locksDisabled"
  | "basil"
  | "misuse"
  | "secondControl";

type Section =
  | "toppings"
  | "plain"
  | "bare"
  | "locks"
  | "alias"
  | "dynamic"
  | "later"
  | "second"
  | "far";

/** One member of the `dynamic` group, tracked by `key`. */
interface DynamicItem {
  readonly key: string;
  readonly value: string;
  readonly id: string;
  readonly disabled: boolean;
}

function dynamicItems(keys: readonly string[]): DynamicItem[] {
  const items: DynamicItem[] = [];

  for (const key of keys) {
    items.push({ key, value: key, id: `dynamic-${key}`, disabled: false });
  }

  return items;
}

/** Mushroom in its own component view, which registers after the Parent's first binding pass. */
@Component({
  selector: "acceptance-later-mushroom",
  imports: [OrigamiCheckboxGroupItem],
  template: `<label
    ><button ogCheckboxGroupItem value="mushroom" data-testid="later-mushroom"></button>
    Mushroom</label
  >`,
})
export class LaterMushroom {}

@Component({
  selector: "acceptance-checkbox-group-fixture",
  host: { "[attr.data-client-rendered]": "clientRendered" },
  imports: [
    FormField,
    FormRoot,
    OrigamiCheckbox,
    OrigamiCheckboxGroup,
    OrigamiCheckboxGroupItem,
    OrigamiCheckboxGroupParent,
    OrigamiField,
    OrigamiFieldDescription,
    OrigamiFieldError,
    OrigamiFieldLabel,
    LaterMushroom,
    CheckboxGroupComposers,
  ],
  styles: `
    :host {
      display: block;
      color-scheme: dark;
      background: #151820;
      color: #eef0f6;
      font:
        1rem/1.45 system-ui,
        sans-serif;
      padding: 1rem;
    }
    [role="checkbox"] {
      inline-size: 1.25rem;
      block-size: 1.25rem;
      padding: 0;
      border: 1px solid #9ba7be;
      border-radius: 0.25rem;
      background: #2b3240;
      vertical-align: middle;
    }
    [role="checkbox"][data-checked],
    [role="checkbox"][data-mixed] {
      background: #b9caff;
    }
    [role="checkbox"][data-disabled] {
      opacity: 0.55;
    }
    .message {
      min-block-size: 1.6lh;
    }
    .fold {
      block-size: 150vh;
    }
    output {
      display: block;
    }
  `,
  template: `
    <h1>Checkbox group</h1>
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach checkbox group behavior
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>
    <button type="button" data-testid="far-focus-quiet" (click)="focusFar(true)">
      Focus far without scrolling
    </button>
    <button type="button" data-testid="far-focus" (click)="focusFar(false)">Focus far</button>

    <section>
      <h2>Toppings</h2>
      <form [formRoot]="toppingsForm">
        <div ogField #field="ogField">
          <span ogFieldLabel data-testid="toppings-label">Toppings</span>
          @if (flags.secondLabel()) {
            <span ogFieldLabel data-testid="toppings-label-second">for the pizza</span>
          }
          <p ogFieldDescription data-testid="toppings-description">Pick at least one.</p>
          <div
            ogCheckboxGroup
            [formField]="toppingsForm.toppings"
            data-testid="toppings"
            (valueChange)="record('toppings', $event)"
          >
            <label
              ><button ogCheckboxGroupParent data-testid="toppings-parent"></button> All available
              toppings</label
            >
            <label
              ><button
                ogCheckboxGroupItem
                value="olive"
                aria-invalid="spelling"
                aria-readonly="false"
                data-testid="toppings-olive"
                [hidden]="flags.hideOlive()"
                (focus)="redirect($event)"
              ></button>
              Olives</label
            >
            <label
              ><button
                ogCheckboxGroupItem
                value="mushroom"
                aria-describedby="mushroom-note"
                data-testid="toppings-mushroom"
              ></button>
              Mushrooms</label
            >
            <label
              ><button
                ogCheckboxGroupItem
                value="pepper"
                disabled
                [focusableWhenDisabled]="flags.pepperFocusable()"
                data-testid="toppings-pepper"
              ></button>
              Peppers</label
            >
          </div>
          <p id="mushroom-note">Foraged this morning.</p>
          <div class="message">
            @if (field.state.errorsShown()) {
              <p ogFieldError data-testid="toppings-error">Pick at least one topping.</p>
            }
          </div>
        </div>
        <button type="submit" data-testid="toppings-submit">Order</button>
      </form>
      <button type="button" data-testid="toppings-outside">Outside toppings</button>
      <button
        type="button"
        data-testid="toppings-focus"
        (click)="toppingsForm.toppings().focusBoundControl()"
      >
        Focus toppings
      </button>
      <output data-testid="toppings-value">{{ describe(toppingsModel().toppings) }}</output>
      <output data-testid="toppings-writes">{{ writes.toppings() }}</output>
      <output data-testid="toppings-touched">{{ toppingsForm.toppings().touched() }}</output>
      <output data-testid="toppings-submissions"
        >{{ blocked() }} blocked / {{ ordered() }} ordered</output
      >
    </section>

    <section>
      <h2>Plain choices</h2>
      <div
        ogCheckboxGroup
        [(value)]="values.plain"
        [disabled]="flags.plainDisabled()"
        aria-label="Plain choices"
        data-testid="plain"
        (valueChange)="record('plain', $event)"
      >
        <button ogCheckboxGroupParent id="plain-parent" data-testid="plain-parent"></button>
        <label for="plain-parent">Every plain choice</label>
        <label
          ><button
            ogCheckboxGroupItem
            value="a"
            aria-invalid="spelling"
            aria-readonly="false"
            data-testid="plain-a"
          ></button>
          Choice A</label
        >
        <button ogCheckboxGroupItem value="b" id="plain-b" data-testid="plain-b"></button>
        <label for="plain-b" data-testid="plain-b-label">Choice B</label>
        <label
          ><button ogCheckboxGroupItem value="e" data-testid="plain-e"></button> Choice E</label
        >
        <label
          ><button ogCheckboxGroupItem value="c" disabled data-testid="plain-c"></button> Choice
          C</label
        >
        <label
          ><button
            ogCheckboxGroupItem
            value="d"
            disabled
            focusableWhenDisabled
            data-testid="plain-d"
            (click)="plainClicks.update(increment)"
          ></button>
          Choice D</label
        >
      </div>
      <output data-testid="plain-value">{{ describe(values.plain()) }}</output>
      <output data-testid="plain-writes">{{ writes.plain() }}</output>
      <output data-testid="plain-d-clicks">{{ plainClicks() }}</output>
    </section>

    <section>
      <h2>Bare picks</h2>
      <div
        ogCheckboxGroup
        [formField]="bareForm.picks"
        aria-label="Bare picks"
        data-testid="bare"
        (valueChange)="record('bare', $event)"
      >
        <label
          ><button
            ogCheckboxGroupItem
            value="p"
            aria-invalid="spelling"
            data-testid="bare-p"
          ></button>
          Pick P</label
        >
        <label><button ogCheckboxGroupParent data-testid="bare-parent"></button> All picks</label>
        <label><button ogCheckboxGroupItem value="q" data-testid="bare-q"></button> Pick Q</label>
      </div>
      <output data-testid="bare-value">{{ describe(bareModel().picks) }}</output>
      <output data-testid="bare-writes">{{ writes.bare() }}</output>
      <output data-testid="bare-state"
        >{{ bareForm.picks().readonly() }}|{{ bareForm.picks().invalid() }}|{{
          bareForm.picks().touched()
        }}</output
      >
    </section>

    <section>
      <h2>Locks</h2>
      <div
        ogCheckboxGroup
        [(value)]="values.locks"
        [disabled]="flags.locksDisabled()"
        aria-label="Locks"
        data-testid="locks"
        (valueChange)="record('locks', $event)"
      >
        <label
          ><button ogCheckboxGroupParent focusableWhenDisabled data-testid="locks-parent"></button>
          All available locks</label
        >
        <label
          ><button
            ogCheckboxGroupItem
            value="x"
            [disabled]="flags.lockX()"
            data-testid="locks-x"
          ></button>
          X</label
        >
        <label
          ><button
            ogCheckboxGroupItem
            value="y"
            [disabled]="flags.lockY()"
            data-testid="locks-y"
          ></button>
          Y</label
        >
        <label
          ><button
            ogCheckboxGroupItem
            value="z"
            [disabled]="flags.lockZ()"
            data-testid="locks-z"
          ></button>
          Z</label
        >
      </div>
      <output data-testid="locks-value">{{ describe(values.locks()) }}</output>
      <output data-testid="locks-writes">{{ writes.locks() }}</output>
    </section>

    <section>
      <h2>Aliases</h2>
      <div
        ogCheckboxGroup
        [(value)]="values.alias"
        aria-label="Herbs"
        data-testid="alias"
        (valueChange)="record('alias', $event)"
      >
        <label
          ><button ogCheckboxGroupParent focusableWhenDisabled data-testid="alias-parent"></button>
          All available herbs</label
        >
        <label
          ><button ogCheckboxGroupItem value="olive" data-testid="alias-olive"></button>
          Olive</label
        >
        <label
          ><button
            ogCheckboxGroupItem
            value="olive"
            disabled
            data-testid="alias-olive-locked"
          ></button>
          Olive, locked</label
        >
        @if (flags.basil()) {
          <label
            ><button ogCheckboxGroupItem value="basil" data-testid="alias-basil"></button>
            Basil</label
          >
        }
      </div>
      <output data-testid="alias-value">{{ describe(values.alias()) }}</output>
      <output data-testid="alias-writes">{{ writes.alias() }}</output>
    </section>

    <section>
      <h2>Dynamic</h2>
      <div
        ogCheckboxGroup
        [(value)]="values.dynamic"
        aria-label="Dynamic"
        data-testid="dynamic"
        (valueChange)="record('dynamic', $event)"
      >
        <label
          ><button ogCheckboxGroupParent data-testid="dynamic-parent"></button> All dynamic</label
        >
        @for (item of items(); track item.key) {
          <label
            ><button
              ogCheckboxGroupItem
              [value]="item.value"
              [id]="item.id"
              [disabled]="item.disabled"
              [attr.data-testid]="'dynamic-' + item.key"
            ></button>
            {{ item.key }}</label
          >
        }
      </div>
      <output data-testid="dynamic-value">{{ describe(values.dynamic()) }}</output>
      <output data-testid="dynamic-writes">{{ writes.dynamic() }}</output>
    </section>

    <section>
      <h2>Later toppings</h2>
      <div
        ogCheckboxGroup
        [(value)]="values.later"
        aria-label="Later toppings"
        data-testid="later"
        (valueChange)="record('later', $event)"
      >
        <label
          ><button ogCheckboxGroupParent data-testid="later-parent"></button> All later
          toppings</label
        >
        <label
          ><button ogCheckboxGroupItem value="olive" data-testid="later-olive"></button>
          Olive</label
        >
        <acceptance-later-mushroom />
      </div>
      <output data-testid="later-value">{{ describe(values.later()) }}</output>
      <output data-testid="later-writes">{{ writes.later() }}</output>
    </section>

    <acceptance-checkbox-group-composers />

    @if (flags.misuse()) {
      <div ogCheckboxGroup aria-label="Misused">
        <button ogCheckboxGroupItem value="apple" [formField]="misusedForm.apple"></button>
      </div>
    }

    <!-- Mounted on demand: the Field reports the second control through ErrorHandler. -->
    @if (flags.secondControl()) {
      <section>
        <h2>Second control</h2>
        <div ogField>
          <label ogFieldLabel data-testid="second-label">Terms</label>
          <button ogCheckbox [formField]="secondForm.terms" data-testid="second-checkbox"></button>
          <div
            ogCheckboxGroup
            [formField]="secondForm.picks"
            aria-label="Second picks"
            data-testid="second-group"
            (valueChange)="record('second', $event)"
          >
            <label
              ><button ogCheckboxGroupParent data-testid="second-parent"></button> All second
              picks</label
            >
            <label
              ><button
                ogCheckboxGroupItem
                value="s"
                aria-invalid="spelling"
                aria-readonly="false"
                data-testid="second-s"
              ></button>
              Pick S</label
            >
          </div>
        </div>
        <output data-testid="second-value">{{ describe(secondModel().picks) }}</output>
        <output data-testid="second-writes">{{ writes.second() }}</output>
      </section>
    }

    <div class="fold"></div>
    <section>
      <h2>Far</h2>
      <div ogCheckboxGroup [formField]="farForm.picks" aria-label="Far picks" data-testid="far">
        <label><button ogCheckboxGroupItem value="f" data-testid="far-f"></button> Far F</label>
      </div>
    </section>
  `,
})
export class CheckboxGroupFixture {
  readonly clientRendered = isPlatformBrowser(inject(PLATFORM_ID)) || null;
  readonly attached = signal(false);
  protected readonly describe = describeValues;
  protected readonly increment = (count: number): number => count + 1;

  readonly flags: Record<Flag, WritableSignal<boolean>> = {
    secondLabel: signal(false),
    locked: signal(false),
    frozen: signal(false),
    hideOlive: signal(false),
    redirectOlive: signal(false),
    returnOlive: signal(false),
    pepperFocusable: signal(false),
    plainDisabled: signal(false),
    bareLocked: signal(false),
    lockX: signal(false),
    lockY: signal(false),
    lockZ: signal(true),
    locksDisabled: signal(false),
    basil: signal(false),
    misuse: signal(false),
    secondControl: signal(false),
  };
  readonly values = {
    plain: signal<readonly string[]>(Object.freeze(["a"])),
    locks: signal<readonly string[]>(Object.freeze([])),
    alias: signal<readonly string[]>(Object.freeze([])),
    dynamic: signal<readonly string[]>(Object.freeze([])),
    later: signal<readonly string[]>(Object.freeze(["olive"])),
  };
  readonly writes: Record<Section, WritableSignal<number>> = {
    toppings: signal(0),
    plain: signal(0),
    bare: signal(0),
    locks: signal(0),
    alias: signal(0),
    dynamic: signal(0),
    later: signal(0),
    second: signal(0),
    far: signal(0),
  };
  readonly plainClicks = signal(0);
  readonly items = signal<readonly DynamicItem[]>(dynamicItems(["p", "q", "r"]));

  readonly blocked = signal(0);
  readonly ordered = signal(0);
  readonly toppingsModel = signal<{ toppings: readonly string[] }>({
    toppings: Object.freeze(["olive"]),
  });
  readonly toppingsForm = form(
    this.toppingsModel,
    (path) => {
      minLength(path.toppings, 1);
      readonlyRule(path.toppings, () => this.flags.locked());
      disabled(path.toppings, () => this.flags.frozen());
    },
    {
      submission: {
        action: async () => {
          this.ordered.update(this.increment);
        },
        onInvalid: () => {
          this.blocked.update(this.increment);
        },
      },
    },
  );

  readonly bareModel = signal<{ picks: readonly string[] }>({ picks: Object.freeze([]) });
  readonly bareForm = form(this.bareModel, (path) => {
    minLength(path.picks, 1);
    readonlyRule(path.picks, () => this.flags.bareLocked());
  });

  readonly farForm = form(signal<{ picks: readonly string[] }>({ picks: [] }));
  readonly misusedForm = form(signal({ apple: false }));
  readonly secondModel = signal<{ terms: boolean; picks: readonly string[] }>({
    terms: false,
    picks: Object.freeze([]),
  });
  readonly secondForm = form(this.secondModel, (path) => {
    readonlyRule(path.picks, () => true);
  });

  constructor() {
    // Touched and invalid before the first render: a Field would show the error; there is none.
    // Signal Forms neither validates nor touches a readonly field, so the lock waits for a flag.
    this.bareForm.picks().markAsTouched();

    if (this.clientRendered) {
      (window as unknown as { checkboxGroupFixture: CheckboxGroupFixture }).checkboxGroupFixture =
        this;
    }
  }

  /** Counts a user write and freezes its array, so any later in-place mutation throws. */
  protected record(section: Section, value: readonly string[]): void {
    Object.freeze(value);
    this.writes[section].update(this.increment);
  }

  /** An external write of a frozen copy of `value`, never counted as a user write. */
  seed(section: keyof CheckboxGroupFixture["values"], value: readonly string[]): void {
    this.values[section].set(Object.freeze([...value]));
  }

  /** An external Signal Forms write to the toppings field. */
  seedToppings(value: readonly string[]): void {
    this.toppingsForm.toppings().value.set(Object.freeze([...value]));
  }

  /** Rewrites the `dynamic` group's members; each entry's `key` keeps its view. */
  setItems(items: readonly DynamicItem[]): void {
    this.items.set(items);
  }

  /**
   * Olive's focus handler: while armed, hands focus to the outside button, or returns it to the
   * element that had it before, so the active element ends where it started.
   */
  protected redirect(event: FocusEvent): void {
    if (this.flags.redirectOlive()) {
      document.querySelector<HTMLElement>('[data-testid="toppings-outside"]')?.focus();

      return;
    }

    const origin = event.relatedTarget;

    if (this.flags.returnOlive() && origin instanceof HTMLElement) {
      origin.focus();
    }
  }

  protected focusFar(preventScroll: boolean): void {
    this.farForm.picks().focusBoundControl({ preventScroll });
  }
}
