import { Component, DOCUMENT, Directive, inject, signal } from "@angular/core";
import {
  OrigamiMenu,
  OrigamiMenuCheckboxItem,
  OrigamiMenuCheckboxItemOptions,
  OrigamiMenuContent,
  OrigamiMenuGroup,
  OrigamiMenuGroupLabel,
  OrigamiMenuItem,
  OrigamiMenuRadioGroup,
  OrigamiMenuRadioGroupOptions,
  OrigamiMenuRadioItem,
  OrigamiMenuSeparator,
  OrigamiMenuTrigger,
} from "@loozo/origami-ui/menu";

// Menu cases MN23–MN31: checkbox and radio items in a table's "View" menu, and a consumer's
// checkbox item and radio group composing the parts through `hostDirectives` with factory Options.
// Controls the tests use as script actions are buttons.

/** A consumer checkbox item whose `checked` is its own ordinary signal, not the composed model. */
@Directive({
  selector: "button[appViewPin]",
  exportAs: "appViewPin",
  hostDirectives: [OrigamiMenuCheckboxItem],
  providers: [
    OrigamiMenuCheckboxItemOptions.provideFactory(() => {
      const pin = inject(AppViewPin);

      return { checked: pin.pinned, disabled: signal(false), label: signal("Pin") };
    }),
  ],
})
export class AppViewPin {
  readonly pinned = signal(true);
}

/** A consumer radio group whose `value` is its own ordinary signal, not the composed model. */
@Directive({
  selector: "[appViewSort]",
  exportAs: "appViewSort",
  hostDirectives: [OrigamiMenuRadioGroup],
  providers: [
    OrigamiMenuRadioGroupOptions.provideFactory(() => ({ value: inject(AppViewSort).sort })),
  ],
})
export class AppViewSort {
  readonly sort = signal<string | null>("name");
}

/** A consumer checkbox item whose `checked` is its component's `shared` signal. */
@Directive({
  selector: "button[appViewShared]",
  hostDirectives: [{ directive: OrigamiMenuCheckboxItem, outputs: ["select"] }],
  providers: [
    OrigamiMenuCheckboxItemOptions.provideFactory(() => ({
      checked: inject(MenuCheckable).shared,
      disabled: signal(false),
      label: signal(null),
    })),
  ],
})
export class AppViewShared {}

function increment(value: number): number {
  return value + 1;
}

@Component({
  selector: "acceptance-menu-checkable",
  imports: [
    OrigamiMenu,
    OrigamiMenuTrigger,
    OrigamiMenuContent,
    OrigamiMenuItem,
    OrigamiMenuCheckboxItem,
    OrigamiMenuRadioGroup,
    OrigamiMenuRadioItem,
    OrigamiMenuGroup,
    OrigamiMenuGroupLabel,
    OrigamiMenuSeparator,
    AppViewPin,
    AppViewSort,
    AppViewShared,
  ],
  template: `
    <section>
      <h2>View</h2>
      <div ogMenu #view="ogMenu" [(open)]="viewOpen">
        <button ogMenuTrigger data-testid="view-trigger">View</button>
        <div ogMenuContent data-testid="view-content" class="menu">
          <div ogMenuGroup data-testid="view-columns">
            <span ogMenuGroupLabel data-testid="view-columns-label">Columns</span>
            <button
              ogMenuCheckboxItem
              #owner="ogMenuCheckboxItem"
              label="Owner"
              data-testid="view-owner"
              [(checked)]="showOwner"
              (checkedChange)="change('owner')"
              (select)="selected('owner', showOwner())"
            >
              <span data-testid="view-owner-mark" aria-hidden="true">{{
                owner.state.checked() ? "✓" : "·"
              }}</span>
              Owner
            </button>
            <button
              ogMenuCheckboxItem
              data-testid="view-due"
              [(checked)]="showDue"
              (checkedChange)="change('due')"
              (select)="selected('due', showDue())"
            >
              Due date
            </button>
            <button
              ogMenuCheckboxItem
              disabled
              data-testid="view-archived"
              [(checked)]="showArchived"
              (checkedChange)="change('archived')"
              (select)="selected('archived', showArchived())"
              (click)="archivedClicks.update(increment)"
            >
              Archived
            </button>
          </div>
          <div ogMenuSeparator></div>
          <div
            ogMenuRadioGroup
            data-testid="view-density"
            [(value)]="density"
            (valueChange)="change('density')"
          >
            <span ogMenuGroupLabel data-testid="view-density-label">Density</span>
            <button
              ogMenuRadioItem
              #compact="ogMenuRadioItem"
              value="compact"
              label="Compact"
              data-testid="view-compact"
              (select)="selected('compact', density())"
            >
              <span data-testid="view-compact-mark" aria-hidden="true">{{
                compact.state.checked() ? "●" : "○"
              }}</span>
              Compact
            </button>
            <button
              ogMenuRadioItem
              value="comfortable"
              data-testid="view-comfortable"
              (select)="selected('comfortable', density())"
            >
              Comfortable
            </button>
            <button
              ogMenuRadioItem
              value="spacious"
              disabled
              data-testid="view-spacious"
              (select)="selected('spacious', density())"
              (click)="spaciousClicks.update(increment)"
            >
              Spacious
            </button>
          </div>
          <div ogMenuSeparator></div>
          <button ogMenuItem data-testid="view-reset" (select)="record('reset')">Reset</button>
        </div>
      </div>
      <button type="button" data-testid="view-after">After view</button>
      <output data-testid="view-values"
        >{{ showOwner() }} {{ showDue() }} {{ showArchived() }} {{ density() }}</output
      >
      <output data-testid="view-open">{{ viewOpen() }} {{ view.state.open() }}</output>
      <output data-testid="view-selected">{{ selections().join(",") }}</output>
      <output data-testid="view-changes">{{ changes().join(",") }}</output>
      <output data-testid="view-order">{{ order().join(",") }}</output>
      <output data-testid="archived-clicks">{{ archivedClicks() }}</output>
      <output data-testid="spacious-clicks">{{ spaciousClicks() }}</output>
      <button type="button" data-testid="view-write" (click)="write()">Write values</button>
    </section>

    <section>
      <h2>Wrapped checkables</h2>
      <div ogMenu>
        <button ogMenuTrigger data-testid="wrapped-trigger">Wrapped</button>
        <div ogMenuContent data-testid="wrapped-content" class="menu">
          <button appViewPin #pin="appViewPin" data-testid="wrapped-pin">Pinned</button>
          <div appViewSort #sort="appViewSort" data-testid="wrapped-sort">
            <span ogMenuGroupLabel>Sort</span>
            <button ogMenuRadioItem value="name" data-testid="wrapped-name">Name</button>
            <button ogMenuRadioItem value="date" data-testid="wrapped-date">Date</button>
          </div>
        </div>
      </div>
      <output data-testid="wrapped-values">{{ pin.pinned() }} {{ sort.sort() }}</output>
    </section>

    <section>
      <h2>Composed checkables</h2>
      <div ogMenu>
        <button ogMenuTrigger data-testid="composed-trigger">Composed</button>
        <div ogMenuContent data-testid="composed-content" class="menu">
          <button appViewShared data-testid="composed-shared" (select)="composed('shared')">
            Shared
          </button>
          <div ogMenuRadioGroup [(value)]="layout" (valueChange)="composed('layout')">
            <span ogMenuGroupLabel>Layout</span>
            <button ogMenuRadioItem value="list" data-testid="composed-list">List</button>
            <button
              ogMenuRadioItem
              value="grid"
              data-testid="composed-grid"
              (select)="composed('grid')"
            >
              Grid
            </button>
          </div>
        </div>
      </div>
      <output data-testid="composed-values">{{ shared() }} {{ layout() }}</output>
      <output data-testid="composed-log">{{ compositions().join(",") }}</output>
    </section>
  `,
  styles: `
    .menu {
      color: inherit;
      background: #222222;
      border: 1px solid #555555;
      padding: 4px;
      min-inline-size: 120px;
    }
    .menu:popover-open {
      display: flex;
      flex-direction: column;
    }
    .menu [role^="menuitem"]:focus {
      background: #444466;
      outline: none;
    }
    .menu [role^="menuitem"][data-disabled] {
      opacity: 0.5;
    }
  `,
})
export class MenuCheckable {
  protected readonly increment = increment;

  readonly viewOpen = signal(false);
  readonly showOwner = signal(true);
  readonly showDue = signal(false);
  readonly showArchived = signal(false);
  readonly density = signal<string | null>("compact");
  readonly archivedClicks = signal(0);
  readonly spaciousClicks = signal(0);
  /** `name@testid@open`: each `(select)`, what was focused and the root's `open` while it ran. */
  readonly selections = signal<readonly string[]>([]);
  /** The same for each `checkedChange` and `valueChange`. */
  readonly changes = signal<readonly string[]>([]);
  /**
   * Both in the order they ran: `name.change`, and `name.select=state` with the checked state or
   * group value `(select)` read.
   */
  readonly order = signal<readonly string[]>([]);

  /** Composed's Shared item reads and writes this. */
  readonly shared = signal(false);
  readonly layout = signal<string | null>("list");
  /** Composed's `(select)` and `valueChange` runs, by name. */
  readonly compositions = signal<readonly string[]>([]);

  readonly #document = inject(DOCUMENT);
  protected record(name: string): void {
    this.selections.update((entries) => [...entries, this.#observe(name)]);
  }

  protected selected(name: string, state: boolean | string | null): void {
    this.record(name);
    this.order.update((entries) => [...entries, `${name}.select=${state}`]);
  }

  protected change(name: string): void {
    this.changes.update((entries) => [...entries, this.#observe(name)]);
    this.order.update((entries) => [...entries, `${name}.change`]);
  }

  protected composed(name: string): void {
    this.compositions.update((entries) => [...entries, name]);
  }

  /** External writes: the bound state the items reflect. */
  protected write(): void {
    this.showOwner.set(false);
    this.showDue.set(true);
    this.density.set("comfortable");
  }

  #observe(name: string): string {
    const focused = this.#document.activeElement?.getAttribute("data-testid") ?? "none";

    return `${name}@${focused}@${this.viewOpen()}`;
  }
}
