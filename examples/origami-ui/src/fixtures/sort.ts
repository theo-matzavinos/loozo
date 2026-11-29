import { isPlatformBrowser } from "@angular/common";
import {
  Component,
  DestroyRef,
  Directive,
  ElementRef,
  PLATFORM_ID,
  computed,
  inject,
  input,
  signal,
} from "@angular/core";
import type { WritableSignal } from "@angular/core";
import {
  OrigamiSort,
  OrigamiSortButton,
  OrigamiSortHeader,
  OrigamiSortHeaderOptions,
  OrigamiSortHeaderState,
  OrigamiSortOptions,
  OrigamiSortState,
} from "@loozo/origami-ui/sort";
import type { OrigamiSortDescriptor, OrigamiSortDirection } from "@loozo/origami-ui/sort";

/** A sort as text: `name ascending`, or `none`. */
export function format(sort: OrigamiSortDescriptor | null | undefined): string {
  if (sort === null || sort === undefined) {
    return "none";
  }

  return `${sort.column} ${sort.direction}`;
}

/** A writable sort signal that logs every `set`, the one write a Sort Button makes. */
function recorded(
  initial: OrigamiSortDescriptor | null,
  log: WritableSignal<string[]>,
): WritableSignal<OrigamiSortDescriptor | null> {
  const value = signal(initial);
  const set = value.set.bind(value);

  value.set = (next) => {
    log.update((writes) => [...writes, format(next)]);
    set(next);
  };

  return value;
}

/** A descendant reading its nearest Sort State through DI: `<sort> | enabled|disabled`. */
@Directive({
  selector: "[sortStateProbe]",
  host: { "[attr.data-state]": "describe()" },
})
export class SortStateProbe {
  readonly #state = inject(OrigamiSortState);

  protected describe(): string {
    const availability = this.#state.disabled() ? "disabled" : "enabled";

    return `${format(this.#state.sort())} | ${availability}`;
  }
}

/** A Sort Button in a consumer component's own view, under the nearest header outside it. */
@Component({
  selector: "sort-column-button",
  imports: [OrigamiSortButton],
  template: `
    <button ogSortButton [attr.data-testid]="testId()" (click)="delivered($event)">
      {{ label() }}
    </button>
    <output hidden [attr.data-testid]="testId() + '-delivered'">{{
      deliveries().join(",")
    }}</output>
  `,
})
export class SortColumnButton {
  readonly label = input.required<string>();
  readonly testId = input.required<string>();
  /** Each delivered click's `aria-disabled` at delivery. */
  readonly deliveries = signal<string[]>([]);

  protected delivered(event: MouseEvent): void {
    const button = event.currentTarget as HTMLButtonElement;

    this.deliveries.update((values) => [...values, String(button.getAttribute("aria-disabled"))]);
  }
}

/** A header composer exposing `column` as `sortColumn`; its button lives in a child view. */
@Component({
  selector: "th[sortAppColumn]",
  imports: [SortColumnButton],
  hostDirectives: [{ directive: OrigamiSortHeader, inputs: ["column: sortColumn"] }],
  template: `<sort-column-button [label]="label()" [testId]="testId()" />`,
})
export class SortAppColumn {
  readonly label = input.required<string>();
  readonly testId = input.required<string>();
}

/**
 * A root composer replacing the Options with plain signals it owns over decoy inputs: the sort a
 * logging writable signal, `start` descending, `clearable` and its own `disabled`.
 */
@Component({
  selector: "table[sortAppTable]",
  exportAs: "sortAppTable",
  imports: [SortAppColumn, SortStateProbe],
  hostDirectives: [
    {
      directive: OrigamiSort,
      inputs: [
        "sort: decoySort",
        "start: decoyStart",
        "clearable: decoyClearable",
        "disabled: decoyDisabled",
      ],
      outputs: ["sortChange: decoySortChange"],
    },
  ],
  providers: [
    OrigamiSortOptions.provideFactory(() => {
      const table = inject(SortAppTable);

      return {
        sort: table.sort,
        start: signal<OrigamiSortDirection>("descending").asReadonly(),
        clearable: signal(true).asReadonly(),
        disabled: table.disabled,
      };
    }),
  ],
  template: `
    <caption sortStateProbe data-testid="composer-probe">
      Composed applications
    </caption>
    <thead>
      <tr>
        <th
          sortAppColumn
          [sortColumn]="'name'"
          label="Name"
          testId="composer-name"
          scope="col"
          data-testid="composer-name-header"
        ></th>
        <th
          sortAppColumn
          [sortColumn]="'submitted'"
          label="Submitted"
          testId="composer-submitted"
          scope="col"
          data-testid="composer-submitted-header"
        ></th>
      </tr>
    </thead>
  `,
})
export class SortAppTable {
  readonly #element = inject<ElementRef<HTMLTableElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);

  /** Every write to the replacement sort. */
  readonly writes = signal<string[]>([]);
  /** What each armed capture listener saw: `<effective disabled>/<aria-disabled at capture>`. */
  readonly captures = signal<string[]>([]);
  readonly sort = recorded({ column: "submitted", direction: "ascending" }, this.writes);
  readonly disabled = signal(false);

  /**
   * Arms a capture listener that sets this table's replacement `disabled` on the next button click,
   * in the same task and before the Sort Button's own listener reads it.
   */
  armCapture(): void {
    const disable = (event: MouseEvent) => {
      const target = event.target;

      if (!(target instanceof HTMLButtonElement)) {
        return;
      }

      this.disabled.set(true);
      this.captures.update((values) => [
        ...values,
        `${this.disabled()}/${String(target.getAttribute("aria-disabled"))}`,
      ]);
      this.#element.removeEventListener("click", disable, { capture: true });
    };

    this.#element.addEventListener("click", disable, { capture: true });
    this.#destroyRef.onDestroy(() =>
      this.#element.removeEventListener("click", disable, { capture: true }),
    );
  }
}

/** An application column record, the object a header composer binds as its own `column`. */
interface ApplicationColumn {
  readonly key: string;
  readonly label: string;
}

/**
 * A header composer whose required object-valued `column` supplies the key through replaced header
 * Options, while its exposed `sortColumn` is bound to a decoy.
 */
@Component({
  selector: "th[sortRecordColumn]",
  imports: [SortColumnButton],
  hostDirectives: [{ directive: OrigamiSortHeader, inputs: ["column: sortColumn"] }],
  providers: [
    OrigamiSortHeaderOptions.provideFactory(() => {
      const host = inject(SortRecordColumn);

      return { column: computed(() => host.column().key) };
    }),
  ],
  template: `
    <sort-column-button [label]="column().label" [testId]="testId()" />
    <output hidden [attr.data-testid]="testId() + '-next'">{{ next() }}</output>
  `,
})
export class SortRecordColumn {
  readonly column = input.required<ApplicationColumn>();
  readonly testId = input.required<string>();
  readonly #state = inject(OrigamiSortHeaderState);

  protected readonly next = computed(() => format(this.#state.next()));
}

const rows = [
  { name: "Beck", submitted: "2026-11-14" },
  { name: "Adler", submitted: "2026-11-20" },
  { name: "Okafor", submitted: "2026-11-02" },
];

// SH1–SH7, SH10, SH11: button tables with view-owned sorts, composers and nested tables.
@Component({
  selector: "acceptance-sort-fixture",
  imports: [
    OrigamiSort,
    OrigamiSortHeader,
    OrigamiSortButton,
    SortStateProbe,
    SortAppTable,
    SortRecordColumn,
  ],
  host: { "[attr.data-client-rendered]": "clientRendered" },
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach sort behavior
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>

    <section>
      <h2>Default</h2>
      <form data-testid="default-form" (submit)="submitted($event)">
        <table
          ogSort
          data-testid="default"
          [(sort)]="sort"
          [disabled]="disabled()"
          (sortChange)="changed($event)"
        >
          <caption sortStateProbe data-testid="default-probe">
            Applications (column headers with buttons are sortable)
          </caption>
          <thead>
            <tr>
              @for (column of columns; track column.key) {
                <th
                  ogSortHeader
                  scope="col"
                  [column]="column.key"
                  [attr.data-testid]="'default-' + column.key + '-header'"
                >
                  <button
                    ogSortButton
                    [attr.data-testid]="'default-' + column.key"
                    (click)="clicked(column.key)"
                  >
                    {{ column.label }}
                  </button>
                </th>
              }
              <th scope="col" data-testid="default-actions-header">Actions</th>
            </tr>
          </thead>
          <tbody>
            @for (row of sortedRows(); track row.name) {
              <tr>
                <td>{{ row.name }}</td>
                <td>{{ row.submitted }}</td>
                <td>View</td>
              </tr>
            }
          </tbody>
        </table>
      </form>
      <output data-testid="default-sort">{{ format(sort()) }}</output>
      <output data-testid="default-changes">{{ changes().join(",") }}</output>
      <output data-testid="default-clicks">{{ clicks().join(",") }}</output>
      <output data-testid="default-submits">{{ submits() }}</output>
      <button
        type="button"
        data-testid="default-disable-on-change"
        (click)="disableOnChange.set(true)"
      >
        Disable sorting on the next change
      </button>
      <button type="button" data-testid="default-enable" (click)="disabled.set(false)">
        Enable sorting
      </button>
    </section>

    <section>
      <h2>Seeded</h2>
      <table
        ogSort
        data-testid="seeded"
        [(sort)]="seeded"
        [disabled]="seededDisabled()"
        (sortChange)="log(seededChanges, $event)"
      >
        <caption sortStateProbe data-testid="seeded-probe">
          Seeded, disabled
        </caption>
        <thead>
          <tr>
            <th ogSortHeader column="name" scope="col" data-testid="seeded-name-header">
              <button ogSortButton data-testid="seeded-name">Name</button>
            </th>
            <th ogSortHeader column="submitted" scope="col" data-testid="seeded-submitted-header">
              <button
                ogSortButton
                data-testid="seeded-submitted"
                (click)="seededClicks.set(seededClicks() + 1)"
              >
                Submitted
              </button>
            </th>
          </tr>
        </thead>
      </table>
      <output data-testid="seeded-changes">{{ seededChanges().join(",") }}</output>
      <output data-testid="seeded-clicks">{{ seededClicks() }}</output>
      <button type="button" data-testid="seeded-enable" (click)="seededDisabled.set(false)">
        Enable seeded sorting
      </button>
    </section>

    <section>
      <h2>Clearable</h2>
      <table
        ogSort
        data-testid="clearable"
        clearable
        [(sort)]="clearableSort"
        (sortChange)="log(clearableChanges, $event)"
      >
        <caption>
          Clearable
        </caption>
        <thead>
          <tr>
            <th ogSortHeader column="name" scope="col" data-testid="clearable-name-header">
              <button ogSortButton data-testid="clearable-name">Name</button>
            </th>
            <th
              ogSortHeader
              column="submitted"
              scope="col"
              data-testid="clearable-submitted-header"
            >
              <button ogSortButton data-testid="clearable-submitted">Submitted</button>
            </th>
          </tr>
        </thead>
      </table>
      <output data-testid="clearable-changes">{{ clearableChanges().join(",") }}</output>
    </section>

    <section>
      <h2>Descending first</h2>
      <table
        ogSort
        data-testid="descending"
        start="descending"
        clearable
        [(sort)]="descendingSort"
        (sortChange)="log(descendingChanges, $event)"
      >
        <caption>
          Descending first, clearable
        </caption>
        <thead>
          <tr>
            <th ogSortHeader column="name" scope="col" data-testid="descending-name-header">
              <button ogSortButton data-testid="descending-name">Name</button>
            </th>
            <th
              ogSortHeader
              column="submitted"
              scope="col"
              data-testid="descending-submitted-header"
            >
              <button ogSortButton data-testid="descending-submitted">Submitted</button>
            </th>
          </tr>
        </thead>
      </table>
      <output data-testid="descending-changes">{{ descendingChanges().join(",") }}</output>
      <button
        type="button"
        data-testid="descending-set-name-ascending"
        (click)="descendingSort.set({ column: 'name', direction: 'ascending' })"
      >
        Set Name ascending
      </button>
    </section>

    <section>
      <h2>Invalid values</h2>
      <table
        ogSort
        data-testid="invalid"
        [(sort)]="invalid"
        (sortChange)="log(invalidChanges, $event)"
      >
        <caption sortStateProbe data-testid="invalid-probe">
          Invalid values
        </caption>
        <thead>
          <tr>
            <th ogSortHeader column="name" scope="col" data-testid="invalid-name-header">
              <button ogSortButton data-testid="invalid-name">Name</button>
            </th>
            <th
              ogSortHeader
              scope="col"
              data-testid="invalid-moving-header"
              [column]="movingKey()"
              #moving="ogSortHeader"
            >
              <button ogSortButton data-testid="invalid-moving">Moving</button>
            </th>
          </tr>
        </thead>
      </table>
      <output data-testid="invalid-changes">{{ invalidChanges().join(",") }}</output>
      <output data-testid="invalid-moving-next">{{ format(moving.state.next()) }}</output>
      <button type="button" data-testid="invalid-set-asc" (click)="setInvalid('asc')">
        Set an asc direction
      </button>
      <button type="button" data-testid="invalid-set-string" (click)="setInvalid('string')">
        Set a string
      </button>
      <button type="button" data-testid="invalid-set-number" (click)="setInvalid('number')">
        Set a number column
      </button>
      <button type="button" data-testid="invalid-move-to-name" (click)="movingKey.set('name')">
        Move the header to name
      </button>
      <button type="button" data-testid="invalid-move-to-status" (click)="movingKey.set('status')">
        Move the header to status
      </button>
    </section>

    <section>
      <h2>Composer</h2>
      <table
        sortAppTable
        #composer="sortAppTable"
        data-testid="composer"
        [decoySort]="decoy"
        decoyStart="ascending"
        [decoyClearable]="false"
        [decoyDisabled]="true"
        (decoySortChange)="decoyChanges.set(decoyChanges() + 1)"
      ></table>
      <output data-testid="composer-sort">{{ format(composer.sort()) }}</output>
      <output data-testid="composer-writes">{{ composer.writes().join(",") }}</output>
      <output data-testid="composer-captures">{{ composer.captures().join(",") }}</output>
      <output data-testid="composer-decoy-changes">{{ decoyChanges() }}</output>
      <button type="button" data-testid="composer-arm" (click)="composer.armCapture()">
        Disable on the next click's capture
      </button>
    </section>

    <section>
      <h2>Record columns</h2>
      <table
        ogSort
        data-testid="record"
        [(sort)]="recordSort"
        (sortChange)="log(recordChanges, $event)"
      >
        <caption>
          Record columns
        </caption>
        <thead>
          <tr>
            <th
              sortRecordColumn
              scope="col"
              data-testid="record-name-header"
              testId="record-name"
              sortColumn="decoy"
              [column]="nameColumn"
            ></th>
            <th
              sortRecordColumn
              scope="col"
              data-testid="record-submitted-header"
              testId="record-submitted"
              sortColumn="name"
              [column]="submittedColumn"
            ></th>
          </tr>
        </thead>
      </table>
      <output data-testid="record-changes">{{ recordChanges().join(",") }}</output>
    </section>

    <section>
      <h2>Nested</h2>
      <table
        ogSort
        data-testid="outer"
        [(sort)]="outerSort"
        (sortChange)="log(outerChanges, $event)"
      >
        <caption>
          Outer
        </caption>
        <thead>
          <tr>
            <th ogSortHeader column="name" scope="col" data-testid="outer-name-header">
              <button ogSortButton data-testid="outer-name">Name</button>
            </th>
            <th scope="col" data-testid="outer-inner-cell">
              <table
                ogSort
                data-testid="inner"
                [(sort)]="innerSort"
                (sortChange)="log(innerChanges, $event)"
              >
                <caption>
                  Inner
                </caption>
                <thead>
                  <tr>
                    <th ogSortHeader column="name" scope="col" data-testid="inner-name-header">
                      <button ogSortButton data-testid="inner-name">Name</button>
                    </th>
                  </tr>
                </thead>
              </table>
            </th>
          </tr>
        </thead>
      </table>
      <output data-testid="outer-changes">{{ outerChanges().join(",") }}</output>
      <output data-testid="inner-changes">{{ innerChanges().join(",") }}</output>
    </section>
  `,
})
export class SortFixture {
  protected readonly clientRendered = isPlatformBrowser(inject(PLATFORM_ID)) || null;
  protected readonly format = format;
  readonly attached = signal(false);

  readonly columns = [
    { key: "name", label: "Name" },
    { key: "submitted", label: "Submitted" },
  ] as const;
  readonly sort = signal<OrigamiSortDescriptor | null>(null);
  readonly disabled = signal(false);
  readonly disableOnChange = signal(false);
  readonly changes = signal<string[]>([]);
  readonly clicks = signal<string[]>([]);
  readonly submits = signal(0);
  readonly sortedRows = computed(() => {
    const sort = this.sort();

    if (sort === null || (sort.column !== "name" && sort.column !== "submitted")) {
      return rows;
    }

    const column = sort.column;
    const factor = sort.direction === "ascending" ? 1 : -1;

    return [...rows].sort((left, right) => factor * left[column].localeCompare(right[column]));
  });

  readonly seeded = signal<OrigamiSortDescriptor | null>({
    column: "submitted",
    direction: "descending",
  });
  readonly seededDisabled = signal(true);
  readonly seededChanges = signal<string[]>([]);
  readonly seededClicks = signal(0);

  readonly clearableSort = signal<OrigamiSortDescriptor | null>(null);
  readonly clearableChanges = signal<string[]>([]);
  readonly descendingSort = signal<OrigamiSortDescriptor | null>(null);
  readonly descendingChanges = signal<string[]>([]);

  readonly invalid = signal<OrigamiSortDescriptor | null>(null);
  readonly invalidChanges = signal<string[]>([]);
  readonly movingKey = signal("status");

  readonly decoy: OrigamiSortDescriptor = { column: "name", direction: "ascending" };
  readonly decoyChanges = signal(0);

  readonly nameColumn: ApplicationColumn = { key: "name", label: "Name" };
  readonly submittedColumn: ApplicationColumn = { key: "submitted", label: "Submitted" };
  readonly recordSort = signal<OrigamiSortDescriptor | null>({
    column: "name",
    direction: "ascending",
  });
  readonly recordChanges = signal<string[]>([]);

  readonly outerSort = signal<OrigamiSortDescriptor | null>(null);
  readonly outerChanges = signal<string[]>([]);
  readonly innerSort = signal<OrigamiSortDescriptor | null>({
    column: "name",
    direction: "descending",
  });
  readonly innerChanges = signal<string[]>([]);

  log(target: WritableSignal<string[]>, sort: OrigamiSortDescriptor | null): void {
    target.update((values) => [...values, format(sort)]);
  }

  changed(sort: OrigamiSortDescriptor | null): void {
    this.log(this.changes, sort);

    if (this.disableOnChange()) {
      this.disabled.set(true);
    }
  }

  clicked(column: string): void {
    this.clicks.update((values) => [...values, column]);
  }

  submitted(event: Event): void {
    event.preventDefault();
    this.submits.update((count) => count + 1);
  }

  /** Writes a value that isn't a descriptor, as an unchecked URL parse would. */
  setInvalid(kind: "asc" | "string" | "number"): void {
    const values: Record<typeof kind, unknown> = {
      asc: { column: "name", direction: "asc" },
      string: "name",
      number: { column: 1, direction: "ascending" },
    };

    this.invalid.set(values[kind] as OrigamiSortDescriptor);
  }
}
