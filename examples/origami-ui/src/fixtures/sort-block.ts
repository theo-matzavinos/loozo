import { isPlatformBrowser } from "@angular/common";
import {
  Component,
  PLATFORM_ID,
  computed,
  inject,
  input,
  output,
  signal,
} from "@angular/core";
import type { WritableSignal } from "@angular/core";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import {
  ActivatedRoute,
  NavigationEnd,
  NavigationSkipped,
  NavigationStart,
  Router,
  RouterLink,
} from "@angular/router";
import { OrigamiSort, OrigamiSortButton, OrigamiSortHeader } from "@loozo/origami-ui/sort";
import type { OrigamiSortDescriptor } from "@loozo/origami-ui/sort";
import { parseRouteSort, sortParams } from "./sort-links.js";
import { SortStateProbe, format } from "./sort.js";

/** A header row of button headers, one per column, for a root outside its block. */
@Component({
  selector: "tr[sortHeaderRow]",
  imports: [OrigamiSortHeader, OrigamiSortButton],
  template: `
    @for (column of columns(); track column) {
      <th
        ogSortHeader
        scope="col"
        [column]="column"
        [attr.data-testid]="prefix() + '-' + column + '-header'"
      >
        <button
          ogSortButton
          [attr.data-block-hydrated]="hydrated"
          [attr.data-testid]="prefix() + '-' + column"
          (click)="pressed.emit(column)"
        >
          {{ column }}
        </button>
      </th>
    }
  `,
})
export class SortHeaderRow {
  /** `data-block-hydrated`: absent in server HTML and in a still-dehydrated block. */
  protected readonly hydrated = isPlatformBrowser(inject(PLATFORM_ID)) || null;
  readonly columns = input.required<readonly string[]>();
  readonly prefix = input.required<string>();
  /** Each click the consumer's own listener receives, by column. */
  readonly pressed = output<string>();
}

/** A header row holding the consumer's RouterLink, for a route-bound root outside its block. */
@Component({
  selector: "tr[sortLinkHeaderRow]",
  imports: [OrigamiSortHeader, RouterLink],
  template: `
    <th
      ogSortHeader
      column="name"
      scope="col"
      #header="ogSortHeader"
      data-testid="link-name-header"
    >
      <a
        routerLink="."
        queryParamsHandling="merge"
        [attr.data-block-hydrated]="hydrated"
        data-testid="link-name"
        [queryParams]="sortParams(header.state.next(), 'linkSort')"
        (click)="pressed.emit()"
      >
        Name
      </a>
    </th>
  `,
})
export class SortLinkHeaderRow {
  /** `data-block-hydrated`: absent in server HTML and in a still-dehydrated block. */
  protected readonly hydrated = isPlatformBrowser(inject(PLATFORM_ID)) || null;
  protected readonly sortParams = sortParams;
  readonly pressed = output<void>();
}

// SH9, SH10: roots in the hydrated route component whose headers, or whole tables, sit in their
// own `@defer (hydrate on interaction)` blocks, with the controls that change a root outside them.
@Component({
  selector: "acceptance-sort-block-fixture",
  imports: [
    RouterLink,
    OrigamiSort,
    OrigamiSortHeader,
    OrigamiSortButton,
    SortHeaderRow,
    SortLinkHeaderRow,
    SortStateProbe,
  ],
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach sort behavior
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>

    <section>
      <h2>Replayed press</h2>
      <button
        type="button"
        data-testid="replay-set-name-descending"
        (click)="replaySort.set({ column: 'name', direction: 'descending' })"
      >
        Set Name descending
      </button>
      <table
        ogSort
        clearable
        data-testid="replay"
        [(sort)]="replaySort"
        (sortChange)="log(replayChanges, $event)"
      >
        <caption>
          Replayed press
        </caption>
        <thead>
          @defer (hydrate on interaction) {
            <tr
              sortHeaderRow
              prefix="replay"
              [columns]="columns"
              (pressed)="log(replayPresses, $event)"
            ></tr>
          } @placeholder {
            <tr>
              <th scope="col">Deferred headers</th>
            </tr>
          }
        </thead>
      </table>
      <output data-testid="replay-sort">{{ format(replaySort()) }}</output>
      <output data-testid="replay-changes">{{ replayChanges().join(",") }}</output>
      <output data-testid="replay-presses">{{ replayPresses().join(",") }}</output>
    </section>

    <section>
      <h2>Disabled before hydration</h2>
      <button type="button" data-testid="disabled-disable" (click)="disabledRoot.set(true)">
        Disable sorting
      </button>
      <table
        ogSort
        data-testid="disabled"
        [(sort)]="disabledSort"
        [disabled]="disabledRoot()"
        (sortChange)="log(disabledChanges, $event)"
      >
        <caption sortStateProbe data-testid="disabled-probe">
          Disabled before hydration
        </caption>
        <thead>
          @defer (hydrate on interaction) {
            <tr
              sortHeaderRow
              prefix="disabled"
              [columns]="columns"
              (pressed)="log(disabledPresses, $event)"
            ></tr>
          } @placeholder {
            <tr>
              <th scope="col">Deferred headers</th>
            </tr>
          }
        </thead>
      </table>
      <output data-testid="disabled-sort">{{ format(disabledSort()) }}</output>
      <output data-testid="disabled-changes">{{ disabledChanges().join(",") }}</output>
      <output data-testid="disabled-presses">{{ disabledPresses().join(",") }}</output>
    </section>

    <section>
      <h2>Removed column</h2>
      <button
        type="button"
        data-testid="removed-drop-status"
        (click)="removedColumns.set(['name', 'submitted'])"
      >
        Drop the Status column
      </button>
      <table
        ogSort
        data-testid="removed"
        [(sort)]="removedSort"
        (sortChange)="log(removedChanges, $event)"
      >
        <caption>
          Removed column
        </caption>
        <thead>
          @defer (hydrate on interaction) {
            <tr
              sortHeaderRow
              prefix="removed"
              [columns]="removedColumns()"
              (pressed)="log(removedPresses, $event)"
            ></tr>
          } @placeholder {
            <tr>
              <th scope="col">Deferred headers</th>
            </tr>
          }
        </thead>
      </table>
      <output data-testid="removed-sort">{{ format(removedSort()) }}</output>
      <output data-testid="removed-changes">{{ removedChanges().join(",") }}</output>
      <output data-testid="removed-presses">{{ removedPresses().join(",") }}</output>
    </section>

    <section>
      <h2>Dormant link</h2>
      <a
        routerLink="."
        queryParamsHandling="merge"
        data-testid="link-set-name-descending"
        [queryParams]="{ linkSort: '-name' }"
      >
        Set the route to Name descending
      </a>
      <table
        ogSort
        clearable
        data-testid="link"
        [sort]="linkSort()"
        (sortChange)="linkWrites.set(linkWrites() + 1)"
      >
        <caption>
          Dormant link
        </caption>
        <thead>
          @defer (hydrate on interaction) {
            <tr sortLinkHeaderRow (pressed)="linkClicks.set(linkClicks() + 1)"></tr>
          } @placeholder {
            <tr>
              <th scope="col">Deferred link</th>
            </tr>
          }
        </thead>
      </table>
      <output data-testid="link-route-sort">{{ format(linkSort()) }}</output>
      <output data-testid="link-writes">{{ linkWrites() }}</output>
      <output data-testid="link-clicks">{{ linkClicks() }}</output>
      <output data-testid="link-requests">{{ requests() }}</output>
      <output data-testid="link-navigations">{{ navigations() }}</output>
    </section>

    <section>
      <h2>Sibling roots</h2>
      @defer (hydrate on interaction) {
        <table
          ogSort
          data-testid="sibling-a"
          [(sort)]="siblingA"
          (sortChange)="log(siblingAChanges, $event)"
        >
          <caption>
            Sibling A
          </caption>
          <thead>
            <tr>
              <th ogSortHeader column="name" scope="col" data-testid="sibling-a-name-header">
                <button ogSortButton [attr.data-block-hydrated]="hydrated" data-testid="sibling-a-name">Name</button>
              </th>
            </tr>
          </thead>
        </table>
      } @placeholder {
        <p>Deferred sibling A</p>
      }
      @defer (hydrate on interaction) {
        <table
          ogSort
          data-testid="sibling-b"
          [(sort)]="siblingB"
          (sortChange)="log(siblingBChanges, $event)"
        >
          <caption>
            Sibling B
          </caption>
          <thead>
            <tr>
              <th ogSortHeader column="name" scope="col" data-testid="sibling-b-name-header">
                <button ogSortButton [attr.data-block-hydrated]="hydrated" data-testid="sibling-b-name">Name</button>
              </th>
            </tr>
          </thead>
        </table>
      } @placeholder {
        <p>Deferred sibling B</p>
      }
      <output data-testid="sibling-a-changes">{{ siblingAChanges().join(",") }}</output>
      <output data-testid="sibling-b-changes">{{ siblingBChanges().join(",") }}</output>
    </section>

    <section>
      <h2>Nested in a deferred boundary</h2>
      <table
        ogSort
        data-testid="nest-outer"
        [(sort)]="nestOuter"
        (sortChange)="log(nestOuterChanges, $event)"
      >
        <caption>
          Outer
        </caption>
        <thead>
          <tr>
            <th ogSortHeader column="name" scope="col" data-testid="nest-outer-name-header">
              <button ogSortButton data-testid="nest-outer-name">Name</button>
            </th>
            <th scope="col" data-testid="nest-outer-inner-cell">
              @defer (hydrate on interaction) {
                <table
                  ogSort
                  data-testid="nest-inner"
                  [(sort)]="nestInner"
                  (sortChange)="log(nestInnerChanges, $event)"
                >
                  <caption>
                    Inner
                  </caption>
                  <thead>
                    <tr>
                      <th
                        ogSortHeader
                        column="name"
                        scope="col"
                        data-testid="nest-inner-name-header"
                      >
                        <button ogSortButton [attr.data-block-hydrated]="hydrated" data-testid="nest-inner-name">
                          Name
                        </button>
                      </th>
                    </tr>
                  </thead>
                </table>
              } @placeholder {
                <span>Deferred inner table</span>
              }
            </th>
          </tr>
        </thead>
      </table>
      <output data-testid="nest-outer-changes">{{ nestOuterChanges().join(",") }}</output>
      <output data-testid="nest-inner-changes">{{ nestInnerChanges().join(",") }}</output>
    </section>
  `,
})
export class SortBlockFixture {
  /** `data-block-hydrated`: absent in server HTML and in a still-dehydrated block. */
  protected readonly hydrated = isPlatformBrowser(inject(PLATFORM_ID)) || null;
  protected readonly format = format;
  readonly attached = signal(false);
  readonly columns = ["name", "submitted", "status"] as const;

  readonly replaySort = signal<OrigamiSortDescriptor | null>({
    column: "name",
    direction: "ascending",
  });
  readonly replayChanges = signal<string[]>([]);
  readonly replayPresses = signal<string[]>([]);

  readonly disabledSort = signal<OrigamiSortDescriptor | null>(null);
  readonly disabledRoot = signal(false);
  readonly disabledChanges = signal<string[]>([]);
  readonly disabledPresses = signal<string[]>([]);

  readonly removedSort = signal<OrigamiSortDescriptor | null>(null);
  readonly removedColumns = signal<readonly string[]>(["name", "submitted", "status"]);
  readonly removedChanges = signal<string[]>([]);
  readonly removedPresses = signal<string[]>([]);

  readonly #params = toSignal(inject(ActivatedRoute).queryParamMap, { requireSync: true });
  readonly linkSort = computed(() => parseRouteSort(this.#params().get("linkSort")));
  readonly linkWrites = signal(0);
  readonly linkClicks = signal(0);
  readonly requests = signal(0);
  readonly navigations = signal(0);

  readonly siblingA = signal<OrigamiSortDescriptor | null>({
    column: "name",
    direction: "descending",
  });
  readonly siblingB = signal<OrigamiSortDescriptor | null>({
    column: "name",
    direction: "descending",
  });
  readonly siblingAChanges = signal<string[]>([]);
  readonly siblingBChanges = signal<string[]>([]);

  readonly nestOuter = signal<OrigamiSortDescriptor | null>(null);
  readonly nestInner = signal<OrigamiSortDescriptor | null>({
    column: "name",
    direction: "descending",
  });
  readonly nestOuterChanges = signal<string[]>([]);
  readonly nestInnerChanges = signal<string[]>([]);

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
      });
  }

  log(target: WritableSignal<string[]>, value: OrigamiSortDescriptor | string | null): void {
    let text: string;

    if (typeof value === "string") {
      text = value;
    } else {
      text = format(value);
    }

    target.update((values) => [...values, text]);
  }
}
