import { isPlatformBrowser } from "@angular/common";
import { Component, PLATFORM_ID, computed, inject, signal } from "@angular/core";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import {
  ActivatedRoute,
  NavigationCancel,
  NavigationEnd,
  NavigationSkipped,
  NavigationStart,
  Router,
  RouterLink,
} from "@angular/router";
import { OrigamiSort, OrigamiSortHeader } from "@loozo/origami-ui/sort";
import type { OrigamiSortDescriptor } from "@loozo/origami-ui/sort";
import { SortNavigationGate } from "./sort-gate.js";
import { SortStateProbe, format } from "./sort.js";

const keys = ["name", "submitted"];

/** The route's `-name` / `name` query value as a descriptor; anything else is no sort. */
export function parseRouteSort(value: string | null): OrigamiSortDescriptor | null {
  if (value === null) {
    return null;
  }

  const descending = value.startsWith("-");
  const column = descending ? value.slice(1) : value;

  if (!keys.includes(column)) {
    return null;
  }

  return { column, direction: descending ? "descending" : "ascending" };
}

/** A header's next sort as query parameters: the clear step drops `sort`, every step `page`. */
export function sortParams(sort: OrigamiSortDescriptor | null, name = "sort") {
  if (sort === null) {
    return { [name]: null, page: null };
  }

  const prefix = sort.direction === "descending" ? "-" : "";

  return { [name]: prefix + sort.column, page: null };
}

// SH8: a route-bound root whose headers hold the consumer's RouterLinks, built from header State.
@Component({
  selector: "acceptance-sort-links",
  imports: [OrigamiSort, OrigamiSortHeader, RouterLink, SortStateProbe],
  host: { "[attr.data-client-rendered]": "clientRendered" },
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach sort links
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>
    <button type="button" data-testid="links-block" (click)="gate.blocked.set(true)">
      Refuse navigations
    </button>
    <button type="button" data-testid="links-unblock" (click)="gate.blocked.set(false)">
      Allow navigations
    </button>

    <table
      ogSort
      clearable
      data-testid="links"
      [sort]="routeSort()"
      (sortChange)="writes.set(writes() + 1)"
    >
      <caption sortStateProbe data-testid="links-probe">
        Applications (use the column links to sort)
      </caption>
      <thead>
        <tr>
          @for (column of columns; track column.key) {
            <th
              ogSortHeader
              scope="col"
              #header="ogSortHeader"
              [column]="column.key"
              [attr.data-testid]="'links-' + column.key + '-header'"
            >
              <a
                routerLink="."
                queryParamsHandling="merge"
                [queryParams]="sortParams(header.state.next())"
                [attr.data-testid]="'links-' + column.key"
                (click)="clicks.set(clicks() + 1)"
              >
                {{ column.label }}
              </a>
            </th>
          }
          <th scope="col" data-testid="links-actions-header">Actions</th>
        </tr>
      </thead>
    </table>
    <output data-testid="links-route-sort">{{ format(routeSort()) }}</output>
    <output data-testid="links-writes">{{ writes() }}</output>
    <output data-testid="links-clicks">{{ clicks() }}</output>
    <output data-testid="links-requests">{{ requests() }}</output>
    <output data-testid="links-navigations">{{ navigations() }}</output>
    <output data-testid="links-cancels">{{ cancels() }}</output>
  `,
})
export class SortLinksFixture {
  protected readonly clientRendered = isPlatformBrowser(inject(PLATFORM_ID)) || null;
  protected readonly format = format;
  protected readonly sortParams = sortParams;
  protected readonly gate = inject(SortNavigationGate);
  readonly attached = signal(false);

  readonly columns = [
    { key: "name", label: "Name" },
    { key: "submitted", label: "Submitted" },
  ];
  readonly #params = toSignal(inject(ActivatedRoute).queryParamMap, { requireSync: true });
  readonly routeSort = computed(() => parseRouteSort(this.#params().get("sort")));
  readonly writes = signal(0);
  readonly clicks = signal(0);
  readonly requests = signal(0);
  readonly navigations = signal(0);
  readonly cancels = signal(0);

  constructor() {
    inject(Router)
      .events.pipe(takeUntilDestroyed())
      .subscribe((event) => {
        if (event instanceof NavigationStart || event instanceof NavigationSkipped) {
          this.requests.update((count) => count + 1);
        }

        if (event instanceof NavigationEnd) {
          this.navigations.update((count) => count + 1);
        }

        if (event instanceof NavigationCancel) {
          this.cancels.update((count) => count + 1);
        }
      });
  }
}
