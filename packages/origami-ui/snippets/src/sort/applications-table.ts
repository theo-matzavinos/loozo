import { Component, computed, input, signal } from "@angular/core";
import { OrigamiSort, OrigamiSortButton, OrigamiSortHeader } from "@loozo/origami-ui/sort";
import type { OrigamiSortDescriptor, OrigamiSortDirection } from "@loozo/origami-ui/sort";

interface Application {
  readonly name: string;
  readonly submitted: string;
  readonly status: string;
}

const applications: readonly Application[] = [
  { name: "Okafor", submitted: "2026-11-02", status: "Approved" },
  { name: "Adler", submitted: "2026-11-20", status: "Pending" },
  { name: "Nakamura", submitted: "2026-10-28", status: "Pending" },
  { name: "Beck", submitted: "2026-11-14", status: "Rejected" },
];

const labels: Record<string, string> = { name: "Name", submitted: "Submitted" };

// A table whose rows the component sorts itself: Name and Submitted are sortable with a button in
// each header, Status isn't. The active header gets `aria-sort`, the buttons show the direction
// through `data-sort`, and a polite status, kept mounted from the start, announces each applied
// sort, because most screen readers don't speak an `aria-sort` change while focus stays on the
// button. The table, the caption's instruction, every name and the status text are the consumer's.
@Component({
  selector: "app-applications-table",
  imports: [OrigamiSort, OrigamiSortHeader, OrigamiSortButton],
  template: `
    <table
      ogSort
      [(sort)]="sort"
      [start]="start()"
      [clearable]="clearable()"
      (sortChange)="announce($event)"
    >
      <caption>
        Applications
        <span class="visually-hidden">(column headers with buttons are sortable)</span>
      </caption>
      <thead>
        <tr>
          <th ogSortHeader column="name" scope="col">
            <button ogSortButton>Name <span class="arrow" aria-hidden="true"></span></button>
          </th>
          <th ogSortHeader column="submitted" scope="col">
            <button ogSortButton>Submitted <span class="arrow" aria-hidden="true"></span></button>
          </th>
          <th scope="col">Status</th>
        </tr>
      </thead>
      <tbody>
        @for (application of rows(); track application.name) {
          <tr>
            <td>{{ application.name }}</td>
            <td>{{ application.submitted }}</td>
            <td>{{ application.status }}</td>
          </tr>
        }
      </tbody>
    </table>
    <p class="visually-hidden" role="status">{{ message() }}</p>
  `,
  styles: `
    table {
      border-collapse: collapse;
      inline-size: 100%;
    }

    caption {
      padding-block-end: 0.5rem;
      text-align: start;
      font-weight: 700;
    }

    th,
    td {
      padding: 0.375rem 0.5rem;
      border-block-end: 1px solid color-mix(in srgb, currentColor 20%, transparent);
      text-align: start;
    }

    th[data-sort] {
      background: color-mix(in srgb, #60a5fa 15%, transparent);
    }

    button {
      display: inline-flex;
      align-items: center;
      gap: 0.25rem;
      padding: 0.125rem 0.25rem;
      border: 0;
      background: transparent;
      color: inherit;
      font: inherit;
      font-weight: 700;
    }

    .arrow::after {
      content: "↕";
      opacity: 0.4;
    }

    [data-sort="ascending"] .arrow::after {
      content: "▲";
      opacity: 1;
    }

    [data-sort="descending"] .arrow::after {
      content: "▼";
      opacity: 1;
    }

    .visually-hidden {
      position: absolute;
      inline-size: 1px;
      block-size: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
  `,
})
export class ApplicationsTable {
  /** The direction a column starts at when first pressed. */
  readonly start = input<OrigamiSortDirection>("ascending");
  /** Whether a third press on the active column clears the sort. */
  readonly clearable = input(false);

  /** The active sort; the rows below follow it. */
  readonly sort = signal<OrigamiSortDescriptor | null>(null);

  readonly rows = computed(() => {
    const sort = this.sort();

    if (sort === null || (sort.column !== "name" && sort.column !== "submitted")) {
      return applications;
    }

    const column = sort.column;
    const factor = sort.direction === "ascending" ? 1 : -1;

    return [...applications].sort((a, b) => factor * a[column].localeCompare(b[column]));
  });

  /** The polite status: empty until the first press, then the sort the rows show. */
  readonly message = signal("");

  /** Rows here sort synchronously; a table fetching rows sets this once they arrive. */
  announce(sort: OrigamiSortDescriptor | null): void {
    if (sort === null) {
      this.message.set("Sort cleared");

      return;
    }

    this.message.set(`Sorted by ${labels[sort.column]}, ${sort.direction}`);
  }
}
