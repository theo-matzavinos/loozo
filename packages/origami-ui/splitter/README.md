# Splitter

Splitter lays panels out along one axis and lets the user resize each adjacent pair with the Handle between them, by dragging it or with the keyboard, as the [APG window splitter](https://www.w3.org/WAI/ARIA/apg/patterns/windowsplitter/) describes. Sizes are percentages in one layout record on the root, which you bind, render on the server and save when an edit finishes. Splitter doesn't save anything itself, dock panels, or move a panel past its neighbour.

[src/splitter/workspace.ts](../snippets/src/splitter/workspace.ts "playground")

| Directive          | Configuration                                                                                                                                                                                  |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ogSplitter`       | `layout: OrigamiSplitterLayout` model (default `{}`), `orientation: 'horizontal' \| 'vertical'` (default `'horizontal'`), `keyboardStep` (default `5`); `layoutCommit` output                  |
| `ogSplitterPanel`  | `defaultSize` (required), `min` (default `0`), `max` (default `100`), `collapsible` (default `false`), `collapsedSize` (default `0`), `value` (default none) and `id` (default a generated ID) |
| `ogSplitterHandle` | `primary: 'before' \| 'after'` (default `'before'`) and `disabled` (default `false`); place it between two panels                                                                              |

Number inputs accept strings such as `defaultSize="25"`, converted with `numberAttribute`.

```html
<div ogSplitter [(layout)]="layout" (layoutCommit)="save($event)" class="splitter">
  <aside
    ogSplitterPanel
    value="sidebar"
    defaultSize="25"
    min="15"
    max="40"
    collapsible
    class="panel"
  >
    …
  </aside>
  <div ogSplitterHandle aria-label="Resize sidebar" class="handle"></div>
  <main ogSplitterPanel value="content" defaultSize="75" min="30" class="panel">…</main>
</div>
```

## Layout

The layout is a plain record from each panel's key to its size in percent, such as `{ sidebar: 25, content: 75 }`. A panel's key is its `value`, else its `id`.

- A panel without an entry, or whose entry isn't a finite number, takes its `defaultSize`. So `{}` renders every default.
- Splitter never normalizes or prunes the layout. Entries for panels that aren't mounted stay, so a panel shown later finds its size again, and sizes don't need to sum to 100: panels share the root in proportion, and a Handle works within its pair's current total. The styling recipe below fills the root while the mounted panels' sizes sum to at least 1; fractional sizes that sum below 1 leave the rest of the root empty, as CSS flex distributes only that share of the space.
- A user edit writes the whole effective layout, every mounted panel's size over your entries, with one `set` per change, each drag step included.
- Your own writes apply once they reach the root, at the next change detection, also during a drag. One that changes the dragged pair's sizes ends the drag then; one that changes only other panels leaves the drag going. A user write before that, such as a drag move in the same task as your write, sets the root's current layout over yours, which is then lost.
- Give panels distinct keys within one root. Nothing checks this.

### Saving

`layoutChange` fires on every drag step. Save on `layoutCommit` instead: it emits the effective layout once per finished user edit, when a drag ends or after each key that changed something. A write of yours commits nothing on its own, so saving it is up to you; but when it reaches the root and ends a drag that had already written, that drag commits, carrying your layout.

```ts
protected readonly layout = signal<OrigamiSplitterLayout>(load() ?? {});

protected save(layout: OrigamiSplitterLayout): void {
  localStorage.setItem("workspace", JSON.stringify(layout));
}
```

- Give each panel you save an authored `value`. A generated `id` names one rendered instance, so a saved layout keyed by it finds nothing after a reload or a remount.
- Bind the saved layout before the first render, on the server too, so the server HTML already has the saved sizes and hydration changes nothing. Saved in a cookie, it's readable during server rendering; saved in `localStorage`, it isn't, and the page renders the defaults first.
- A commit carries the layout as the root holds it. A replacement you write in a `layoutChange` handler reaches the root at the next change detection at the earliest, so a commit emitted before it reaches the root still carries the user's edit: save your replacement yourself. A handler that sets the bound layout back to the object it last bound doesn't reach the root at all, since Angular sees no binding change; write a new object instead.
- A drag or key whose every write your setter kept, such as a replacement signal whose `equal` ignores small changes, still commits once, with the layout unchanged.

## Styling

Splitter writes no styles. Each panel carries `--og-splitter-size`, its size as a plain number, never negative: a size of yours below 0 or not a number renders as `0`, though the layout keeps it. Use it as the flex grow factor with a zero basis, so panels share the space in proportion and Handles keep their own size:

```css
.splitter {
  display: flex;
}
.splitter[data-orientation="vertical"] {
  flex-direction: column;
}
.panel {
  flex: var(--og-splitter-size) 1 0px;
  min-inline-size: 0;
  min-block-size: 0;
  overflow: auto;
}
.handle {
  flex: none;
  inline-size: 6px;
  touch-action: none;
}
.splitter[data-orientation="vertical"] > .handle {
  inline-size: auto;
  block-size: 6px;
}
```

- Put padding, borders and minimum sizes on a child of the panel, not on the panel element. A drag converts the pointer's distance with the panels' border boxes, while flex shares only the space left after the panels' own padding, so on a padded panel the Handle lags the pointer, and a panel can't shrink below its padding.
- Give a vertical root a definite block size, such as a `height`, or stretch it in a sized parent. A column has no height of its own, so the panels' zero basis would leave them no height and a drag nothing to measure. A vertical Splitter on a horizontal one's panel element takes its height from that row, as the panel stretches across it. One nested inside a panel's content needs a definite block size of its own, such as `block-size: 100%` while every element between it and the panel has one.
- `touch-action: none` on the Handle lets a touch drag resize instead of scrolling the page.
- The root carries `data-orientation` and, while a drag is live, `data-dragging`, which you can use to stop text selection or change the cursor. The dragged Handle carries `data-dragging` too, and a collapsed panel `data-collapsed`.
- The axis is physical: a horizontal root lays out left to right, or right to left under `dir="rtl"`. Vertical writing modes aren't supported.

## Bounds and collapsing

A panel's size stays within `[min, max]` when the user resizes it. A `collapsible` panel can also collapse to its `collapsedSize`, `0` by default, from below its `min`:

- A drag past halfway between `min` and the collapsed size collapses it, and a drag back past halfway opens it at `min`. It never rests in between.
- Both panels of a pair keep their bounds, so a Handle stops where either panel would leave its range. What one panel gains, the other loses, so the pair's total stays the same, up to 1e-9 points for each panel a write lands on a bound, so up to 2e-9 when it lands both (below).
- A panel at size `0` is `inert`, collapsed or not, so its content leaves the Tab order and the accessibility tree: a panel that isn't `collapsible` reaches 0 at its default `min`. When your own write empties it while focus is inside, the browser moves focus to the `body`; emptying it from the Handle keeps focus on the Handle. A nonzero `collapsedSize`, such as an icon rail, stays operable.
- Collapsing doesn't remove the panel. Its content stays mounted at its collapsed size.
- Fractional bounds work as written: sizes within 1e-9 points of each other count as one size, so a sidebar with `min` 8.21 beside content with `min` 91.79 reaches exactly 8.21/91.79, and a write lands on a bound exactly, not a rounding residue off it. The tolerance is absolute, sized for percentages. Bounds or sizes you write within about 2e-9 points of another constraint they meet, such as `min` 20.0000000008 beside a peer `min` 79.9999999985, or an external size of 59.9999999995 beside a collapse point, aren't qualified, nor is a drag or `keyboardStep` whose distances to two candidates differ by 1e-9 to within float rounding, the edge of a tie: the result may depend on which panel is primary.

The Handle's primary panel is the one before it, or the one after it with `primary="after"`, such as a terminal below an editor. Home, End, Enter and the Handle's `aria-valuenow` are about the primary panel.

## Keyboard

| Key                                | Action                                                                                                                                                               |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ArrowLeft / ArrowRight, horizontal | moves the Handle left or right by `keyboardStep` percent, to the nearest size the pair can reach; in right-to-left text, the panel before the Handle is on the right |
| ArrowUp / ArrowDown, vertical      | moves the Handle up or down the same way                                                                                                                             |
| Home / End                         | the primary panel's smallest or largest size, collapsed included                                                                                                     |
| Enter                              | collapses an open collapsible primary panel, or restores a collapsed one                                                                                             |

- Enter restores the size the panel last showed, or that the collapse replaced. A panel that has never been open, such as one saved collapsed and loaded again, restores to its `defaultSize`, else its `min`. A panel that isn't collapsible, or has nothing to restore to, stays as it is. A held Enter toggles once.
- A Handle only takes arrows along its axis. Keys with Alt, Ctrl, Meta or Shift, keys already `defaultPrevented`, keys during IME composition and every key on a disabled Handle are ignored.
- The Handle is one Tab stop. Splitter moves focus nowhere else.

## Pointer

Pressing the primary button on a Handle focuses it and starts a drag that follows the pointer, also outside the Handle and the root. The drag ends when the button is released, also while another button is held, the pointer is cancelled, or something changes the pair: a disabled Handle, a removed panel, or your own write to the pair's sizes. Other buttons and a second pointer during a drag are ignored. A drag that didn't move commits nothing, and a drag back to where it started commits the original sizes when they meet the pair's bounds, or the bound a size of yours within 1e-9 of it lands on; from a layout of yours outside them, such as a size below `min`, it commits the nearest sizes within them.

## Buttons for the layout

Dragging needs a single-pointer alternative that doesn't drag (WCAG 2.5.7). The Handle's keyboard doesn't count: it serves keyboard users, not someone who can click or tap but can't drag. Give the sidebar buttons that write the layout, or a labelled size input where precision matters. They write like any of your writes, which commit nothing on their own, so you save them yourself. Give them the Handle's bounds, and remember the last open size so Show restores it, including a size the user last set with the Handle:

```html
<div
  ogSplitter
  [(layout)]="layout"
  (layoutChange)="record($event)"
  (layoutCommit)="save($event)"
  class="splitter"
>
  …the panels and Handle above…
</div>
<button type="button" aria-label="Narrow sidebar" (click)="grow(-5)">−</button>
<button type="button" aria-label="Widen sidebar" (click)="grow(5)">+</button>
<button type="button" [attr.aria-pressed]="layout()['sidebar'] === 0" (click)="toggleSidebar()">
  Hide sidebar
</button>
```

```ts
private lastOpen = 25;

constructor() {
  this.remember(this.layout()); // the saved or default layout
}

protected record(layout: OrigamiSplitterLayout): void { // (layoutChange)
  this.remember(layout);
}

// The Handle's own steps: 15 to 40 for the sidebar, at least 30 for the content, and a collapse
// below 15.
protected grow(delta: number): void {
  const current = this.layout()["sidebar"] ?? 25;
  let sidebar = Math.min(40, 100 - 30, current + delta);

  if (current === 0) {
    sidebar = delta > 0 ? 15 : 0;
  } else if (sidebar < 15) {
    sidebar = current > 15 ? 15 : 0;
  }

  this.write({ ...this.layout(), sidebar, content: 100 - sidebar });
}

protected toggleSidebar(): void {
  const sidebar = this.layout()["sidebar"] === 0 ? this.lastOpen : 0;
  this.write({ ...this.layout(), sidebar, content: 100 - sidebar });
}

private write(layout: OrigamiSplitterLayout): void {
  this.remember(layout);
  this.layout.set(layout);
  this.save(layout);
}

private remember(layout: OrigamiSplitterLayout): void {
  const sidebar = layout["sidebar"] ?? 25;

  if (sidebar > 0) {
    this.lastOpen = sidebar;
  }
}
```

The buttons need their own history, `lastOpen`, because the Handle's restore memory is private. That memory follows every expanded size the sidebar renders, so after Widen to 30 renders, Hide and then Enter on the Handle restores 30.

## Nesting

Put an `ogSplitter` on a panel's element, or inside it, for a nested layout, such as a vertical editor and terminal on the content panel. The nested root is independent: its own layout, orientation and commits, and its panels and Handles belong to it. A panel belongs to the nearest root above its own element, so the panel on the nested root's element still belongs to the outer root.

A Handle pairs with its previous and next element siblings, which must be panels of its own root. Text nodes and comments between them don't matter; any other element does. An unpaired Handle has no values, isn't in the Tab order (`tabindex="-1"`) and ignores input.

## Replacing Options

The root, the panel and the Handle each have their own Options: `OrigamiSplitterOptions`, `OrigamiSplitterPanelOptions` and `OrigamiSplitterHandleOptions`. They're read only after Angular has set the inputs, so replacement Options can use required inputs. A replacement root owns the layout: Splitter calls its `layout.set` and fabricates no output, and a `set` it keeps doesn't end a drag. A panel's `defaultSize` input is required, so a directive composing the panel through `hostDirectives` exposes it. See [How the primitives fit together](../README.md#how-the-primitives-fit-together).

## State and attributes

`OrigamiSplitterState` has `layout()`, the effective layout, `orientation()`, `dragging()` and `layoutCommit`, an Observable of the root's commits that completes when the root is destroyed. `OrigamiSplitterPanelState` has `size()` and `collapsed()`. Each directive exposes its State as `state`, and descendants can inject it. Handles have no State.

| Element | Attributes                                                                                                                                                                                                                                                                              |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Root    | `data-orientation`, `data-dragging` while a drag is live. No role                                                                                                                                                                                                                       |
| Panel   | `id`, `--og-splitter-size`, `data-collapsed` while collapsed, `inert` at size `0`                                                                                                                                                                                                       |
| Handle  | `role="separator"`, `tabindex`, `aria-orientation` (`vertical` in a horizontal root), `aria-valuenow`, `aria-valuemin` and `aria-valuemax` from the primary panel, `aria-controls` the primary panel's `id`, `data-dragging`; when disabled, `aria-disabled="true"` and `data-disabled` |

## Accessibility

- Name each Handle, such as with `aria-label="Resize sidebar"`. There are no default labels.
- Put each Handle on a non-interactive element, such as a `div`. A native control, such as a `button`, keeps its own tab stop and activation: a disabled Handle on it stays in the Tab order, and Enter still submits its form.
- A disabled Handle leaves the Tab order and keeps its values. A Handle outside a pair of panels has no values and no tab stop.
- Unsupported, not guarded: a root or Handle on an element with `ogSlider`, `ogSliderMultiple`, `ogColorSlider` or `ogColorArea`, or an `ogSplitter` on an `ogSplitterHandle`'s element, which both write `data-dragging` (nest a Splitter on or inside a panel instead); a root on an element with another part that writes `data-orientation`, such as `ogTabs` or `ogToolbar`; a panel on an element with another part that writes `id` or `inert`, or with a Handle; and a Handle on an element with another part that writes `role`, `tabindex`, `aria-orientation`, `aria-controls`, `aria-disabled` or `data-disabled`, such as a slider Thumb or a button part.

## Server rendering and hydration

Every panel's `id`, `--og-splitter-size`, `data-collapsed` and `inert`, every Handle's role, tab stop and values, and the root's `data-orientation` are in the server HTML from the bound layout, and hydration doesn't change them.

- A key pressed before hydration applies once, from the sizes at that time, when the Handle hydrates. A press before hydration starts no drag.
- Keep a Handle and both of its panels inside one hydrate boundary. A Handle whose panel is still dehydrated in a separate `@defer` block isn't paired: it loses its tab stop and values until that panel hydrates, and a key pressed on it meanwhile is dropped. A commit meanwhile carries the mounted panels' sizes and keeps the absent panel's saved entry.

What holds for every primitive is in [Server rendering and hydration](../README.md#server-rendering-and-hydration).

## Not included

No persistence, pixel sizes, minimum sizes in pixels, docking, panels dragged past their neighbours, a collapse button part, or double-click to reset.
