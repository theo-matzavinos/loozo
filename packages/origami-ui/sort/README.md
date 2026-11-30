# Sort

Sortable column headers for a table: one active column and its direction. You bind the sort on a root; each sortable `<th>` names its column and gets `aria-sort` while it is the active one, and a button inside it writes the next sort when pressed. When the sort lives in the URL, render your own links instead, built from the header's next sort. You own the table, its caption, every name, the icons, the rows and any announcement.

[src/sort/applications-table.ts](../snippets/src/sort/applications-table.ts "playground")

| Directive              | Configuration                                                                                                                                                                 |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ogSort`               | `sort` model (`OrigamiSortDescriptor \| null`, default `null`), `start` (default `"ascending"`), `clearable` (default `false`), `disabled` (default `false`); exposes `state` |
| `th[ogSortHeader]`     | `column: string` (required); exposes `state`                                                                                                                                  |
| `button[ogSortButton]` | none; writes its header's next sort to the root's `sort`                                                                                                                      |

A sort is `{ column, direction }`, where `column` is your key and `direction` is `"ascending"` or `"descending"`, the `aria-sort` values.

## Buttons: the table owns its sort

```html
<table ogSort [(sort)]="sort" [attr.aria-busy]="rows.isLoading() || null">
  <caption>
    Applications
    <span class="sr-only">(column headers with buttons are sortable)</span>
  </caption>
  <thead>
    <tr>
      <th ogSortHeader column="name" scope="col">
        <button ogSortButton>Name <svg aria-hidden="true">…</svg></button>
      </th>
      <th ogSortHeader column="submitted" scope="col">
        <button ogSortButton>Submitted <svg aria-hidden="true">…</svg></button>
      </th>
      <th scope="col">Actions</th>
    </tr>
  </thead>
  …
</table>
```

After pressing Name once:

```html
<th scope="col" aria-sort="ascending" data-sort="ascending">
  <button type="button" data-sort="ascending">Name …</button>
</th>
<th scope="col"><button type="button">Submitted …</button></th>
```

Bind `sort` two-way to a writable signal you own. A press writes the next sort once and `sortChange` emits it once; a value arriving through your binding emits nothing. Only the active header carries `aria-sort`; the others have none, as ARIA asks. Style the direction from `data-sort` on the header or the button. A column that isn't sortable is a plain `<th>`.

The cycle, from `start` (`"ascending"` by default):

| pressed column              | `clearable` false      | `clearable` true       |
| --------------------------- | ---------------------- | ---------------------- |
| another column, or no sort  | start direction        | start direction        |
| active, in `start`          | the opposite direction | the opposite direction |
| active, opposite to `start` | back to `start`        | cleared (`null`)       |

`start="descending"` suits a table that should list newest first. Every press writes: the next sort is never the current one.

`disabled` disables every Sort Button of the table while, for example, a request runs. The buttons stay focusable (`aria-disabled="true"`, `data-disabled`, no native `disabled`), so the pressed button keeps focus when you disable sorting inside `sortChange`, and a press writes nothing. The active header keeps its `aria-sort`. A `[disabled]="saving()"` binding is an Angular input: a click in the same task as `saving.set(true)`, before Angular refreshes the binding, still sorts. Set it earlier, or replace the Options with your own signal, if that click must not sort.

## What the mark means

A header marks whatever `sort` holds; Origami doesn't know whether your rows show it yet. A button writes the requested sort, so with rows fetched from a server the header announces the new sort while the previous rows are still on screen. Set `aria-busy` on the table while rows load, as above. If the request fails and the previous rows stay on screen, set `sort` back to those rows' sort before you clear `aria-busy`, so the header never reports an order the rows didn't get.

With `[(sort)]`, a rollback reaches the header only once Angular has checked the binding with the pressed sort. Before that check, `[(sort)]` has already written the pressed sort into your signal; set the old value back and Angular sees the value it last pushed, pushes nothing, and the root keeps the pressed sort. That happens to any rollback that settles before the next change detection, not only inside the `sortChange` listener: a synchronous refusal, a cached or pre-aborted request that rejects in a microtask. If your rollback can come that early, or a press must be refused, own the sort through replacement Options, so a press writes your signal directly and setting it back moves the header back at any time (or set `disabled` before the press):

```ts
@Directive({
  selector: "table[appSort]",
  hostDirectives: [OrigamiSort],
  providers: [
    OrigamiSortOptions.provideFactory(() => {
      const store = inject(ApplicationsStore); // holds `sort: WritableSignal<OrigamiSortDescriptor | null>`

      return {
        sort: store.sort, // a press writes here; setting it back in the same task rolls the header back
        start: signal<OrigamiSortDirection>("ascending").asReadonly(),
        clearable: signal(false).asReadonly(),
        disabled: store.loading,
      };
    }),
  ],
})
export class AppSort {}
```

With replaced Options the directive's `sortChange` doesn't emit; observe `store.sort` instead.

## Announcing the sort

Most screen readers don't announce an `aria-sort` change while focus stays on the button, so a press can be silent. Origami renders no text, so add a polite status region, empty and mounted from the start, and set its message in your language once the rows for the new sort are on screen:

```html
<table ogSort [(sort)]="sort" [attr.aria-busy]="rows.isFetching() || null">
  …
</table>
<p class="sr-only" role="status">{{ appliedSortMessage() }}</p>
```

`appliedSortMessage()` reads, for example, "Sorted by Name, ascending" or "Sort cleared", set when the rows arrive and left unchanged when the request fails. Tell users the headers are sortable in the caption, as above.

## Links: the route owns the sort

When the sort is in the URL, keep your links (copyable, openable in a new tab) and bind the root's `sort` from the route. Read the header's `state.next()` in a binding inside the `<th>` to build each link's destination:

```html
<table ogSort [sort]="routeSort()" clearable>
  <thead>
    <tr>
      <th ogSortHeader column="name" scope="col" #name="ogSortHeader">
        <a routerLink="." [queryParams]="sortParams(name.state.next())" queryParamsHandling="merge">
          Name
        </a>
      </th>
    </tr>
  </thead>
</table>
```

```ts
sortParams(sort: OrigamiSortDescriptor | null) {
  if (sort === null) {
    return { sort: null, page: null };
  }

  const prefix = sort.direction === "descending" ? "-" : "";

  return { sort: prefix + sort.column, page: null };
}
```

Setting `page: null` sends the user back to the first page when the sort changes. Origami adds nothing to the link: it never writes `sort` for it and adds no listener, so the mark moves when the router activates the new URL, a guard that cancels the navigation leaves it, and a Ctrl/Cmd-click opening a new tab changes nothing here. `disabled` doesn't reach links: to block a second navigation while rows load, render the header's text without a link meanwhile.

With data loaded per route, the mark moves with the route, before rows kept from the previous request are replaced. Binding the sort that came back with the rows instead, as a resolver does, marks only applied rows.

Don't drive a route-owned sort with buttons: a table bound `[sort]="routeSort()" (sortChange)="navigate($event)"` keeps the clicked sort marked if the navigation is cancelled, because Angular doesn't push an unchanged parent binding again. Use links for a sort in the URL, and a writable signal bound with `[(sort)]` for a sort the component owns.

### Mapping your URL shape

The root's value must be a descriptor with `"ascending"` or `"descending"`; anything else, such as `{ column: "name", direction: "asc" }` cast to the type, marks nothing and the next press starts at `start`. Map at your boundary. For a URL with `asc`/`desc` and a column schema of your own, narrow the key and fall back to a default sort:

```ts
const columns = ["name", "submitted", "status"] as const;
type Column = (typeof columns)[number];

interface AppSort {
  readonly column: Column;
  readonly direction: OrigamiSortDirection;
}

const defaultSort: AppSort = { column: "submitted", direction: "descending" };

function isColumn(value: string | null): value is Column {
  return columns.some((column) => column === value);
}

// Incoming: the URL to the applied sort, keeping your column type.
readonly routeSort = computed<AppSort>(() => {
  const params = this.params();
  const column = params.get("sortBy");
  const order = params.get("order");

  if (!isColumn(column) || (order !== "asc" && order !== "desc")) {
    return defaultSort;
  }

  return { column, direction: order === "asc" ? "ascending" : "descending" };
});

// Outgoing: a header's next sort, narrowed through the same schema before your typed URL helper.
linkParams(sort: OrigamiSortDescriptor | null): { sortBy: Column; order: "asc" | "desc"; page: 1 } {
  let next = defaultSort;

  if (sort !== null && isColumn(sort.column)) {
    next = { column: sort.column, direction: sort.direction };
  }

  return {
    sortBy: next.column,
    order: next.direction === "ascending" ? "asc" : "desc",
    page: 1,
  };
}
```

## State

`table.state` (or `inject(OrigamiSortState)` in a descendant) has `sort`, the effective sort (null when the value isn't a valid descriptor), and `disabled`. A header's `state` (`#h="ogSortHeader"`, or `inject(OrigamiSortHeaderState)` inside it) has `direction`, its direction while it is the active column, else null, and `next`, what pressing it writes. All are readonly signals. Evaluate them inside or after the root, in a composer's template, a lazy `computed`, `ngOnInit` or later; header State reads the required `column` when it needs it (`next()` always reads the key and `direction()` reads it once the root has an effective sort (with no sort it returns null without reading it)), so in a constructor, a field initializer or a binding placed before the header such a read throws NG0950. Read it late either way.

## Composition

Compose the root or a header into your own directive or component with `hostDirectives`. A header composer must expose and bind `column`, because Angular rejects an unexposed or unbound required host-directive input; alias it when the name clashes, such as `inputs: ["column: sortColumn"]` next to your own object-valued `column`. Replace the root's Options with `OrigamiSortOptions.provideExisting` or `provideFactory`, such as a plain writable signal for the sort, and a header's with `OrigamiSortHeaderOptions`, for example deriving the key from your own column input. A Sort Button's write to a replacement's plain signal emits nothing from the unused `sortChange`, so observe your signal yourself.

Keep column keys unique within a table: two headers with the same key are both marked. A sortable table nested inside another table's header cell needs its own headers: a Sort Button follows its nearest header, so one whose header belongs to the outer table sorts the outer one.

## Server rendering and hydration

The server renders `aria-sort`, `data-sort`, `type` and the disabled attributes. Hydration keeps the server's nodes and leaves those attributes as they are while the browser's Options equal the server's: the same sort, `start`, `clearable` and `disabled`, and the same columns. Where they differ, a hydrated part shows the live state on the same node as long as Angular keeps a live part for that server node; a server node the live view no longer has, such as a column you removed before it hydrated, is dropped instead.

A part in a `@defer` block that hasn't hydrated yet shows the server's state, while a press on it acts on the live one:

- **Buttons.** A click held before hydration is replayed once and acts on the live root: the live sort, the live `disabled` (a button that looked enabled writes nothing if the root was disabled meanwhile, though your own `(click)` still runs) and the header's live key, so a press on a header whose key or position changed before it hydrated sorts the live key, not the one the user saw. If you removed that column before the block hydrated, Angular drops its server button and the click does nothing.
- **Links.** A dormant link keeps the server's `href` and mark. If the route's sort changed meanwhile, the link can offer, say, "Name descending" while the live sort already is Name descending: copying it or opening it in a new tab gets the server's URL, while a same-tab click is replayed through RouterLink, which navigates to the live destination (here, clearing the sort).

So keep the header row in the same hydration unit as its root, and keep column keys stable, whenever the sort, `disabled` or the columns can change before it hydrates. A header row in its own block can otherwise show an old mark next to a hydrated header's new one.

## Not included

One column only: no multi-column sort, no per-header `start` and no per-button `disabled`. No built-in text or announcement, no link part, no `aria-sort="none"`, no row headers or `div[role=columnheader]` hosts, no grid keyboard navigation, and no sorting of the rows: you sort or fetch them. The contract is SPEC section 43.
