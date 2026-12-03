import { isPlatformBrowser } from "@angular/common";
import {
  ApplicationRef,
  Component,
  Directive,
  PLATFORM_ID,
  PendingTasks,
  Service,
  computed,
  inject,
  signal,
  viewChild,
} from "@angular/core";
import type { WritableSignal } from "@angular/core";
import { ActivatedRoute } from "@angular/router";
import {
  OrigamiSplitter,
  OrigamiSplitterHandle,
  OrigamiSplitterOptions,
  OrigamiSplitterPanel,
} from "@loozo/origami-ui/splitter";
import type { OrigamiSplitterLayout } from "@loozo/origami-ui/splitter";

// SR cases. `workspace` is the fold Resizable shape, 1104 px wide or the page's width if less: a
// collapsible `sidebar` (25, 15–40) and a `content` panel (75, min 30) around Handle `outer`,
// which is `dir="ltr"` in either direction, and inside `content` a nested vertical root on the
// panel's own element with `editor` (70) and a collapsible `terminal` (30, 10–60) around Handle
// `inner`, whose primary panel is the one after it. With `?saved` in the URL the workspace
// starts from {sidebar: 30, content: 70}, also on the server, and with `?collapsed` from
// {sidebar: 0, content: 100}. `three` is A–H1–B–H2–C at
// [25, 45, 30] with minima [10, 40, 20]. `late` has a Handle before a panel `@if` adds, with a
// minimum of 0.2; `@if`s also remove its first panel, so the Handle renders with no element on
// either side, its Handle and the whole `three` root. `invalid` has a panel
// whose `defaultSize` isn't a number. `round` is 99.8 and a collapsible 0.2 collapsed at 0.2 with
// no expanded minimum, around a Handle whose primary panel is the one after it while the
// `roundAfter` flag is set. `coarse` is a consumer root with replacement Options whose layout
// signal keeps its value through any change under 1 percentage point, and through a collapse of its
// collapsible `c1` until the fixture allows one, or throws from `equal` when told to; it starts at 50/50. Every
// layout write and commit is logged per root; a `reaction`, when set, runs in every
// `layoutChange` handler after its write is logged. In the browser, `window.splitterFixture` is
// this fixture. With `?hold-stability` in the URL, a browser-only pending task keeps the
// application unstable until `window.splitterReleaseStability()`, so eager hydration attaches
// listeners but holds its replay.

type Root = "workspace" | "nested" | "three" | "late" | "round" | "twins" | "bare" | "coarse";

type Flag =
  | "rtl"
  | "outerDisabled"
  | "latePanel"
  | "lateFirstRemoved"
  | "lateHandleRemoved"
  | "threeRemoved"
  | "roundAfter"
  | "twinsAfter";

/** Whether two layouts hold the same keys, each finite and less than 1 apart. */
function coarselyEqual(a: OrigamiSplitterLayout, b: OrigamiSplitterLayout): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);

  for (const key of keys) {
    const left = a[key];
    const right = b[key];

    if (left === undefined || right === undefined || !(Math.abs(left - right) < 1)) {
      return false;
    }
  }

  return true;
}

/**
 * The coarse root's replacement layout, owned by the fixture: it also keeps its value through a
 * write that collapses `c1` until `allowCollapse` is set. `throws` makes its `equal` throw
 * instead, before the value is replaced: on a collapse it would keep, or on every write; a
 * `beforeThrow` hook runs first. A `beforeEqual` hook runs at the start of every `equal`, so a
 * test can re-enter the Splitter from inside a write. Each rejection is numbered, since WebKit
 * reports a repeat of the previous console message as a count rather than as another page error.
 */
@Service({ autoProvided: false })
export class SplitterCoarseLayout {
  allowCollapse = false;
  throws: "never" | "collapse" | "always" = "never";
  beforeThrow: (() => void) | null = null;
  beforeEqual: (() => void) | null = null;
  #rejections = 0;
  readonly layout = signal<OrigamiSplitterLayout>(
    { c1: 50, c2: 50 },
    {
      equal: (a, b) => {
        this.beforeEqual?.();

        const keepsCollapse = !this.allowCollapse && b["c1"] === 0;

        if (this.throws === "always" || (this.throws === "collapse" && keepsCollapse)) {
          this.beforeThrow?.();

          this.#rejections += 1;

          throw new Error(`The coarse layout rejects this write (${this.#rejections}).`);
        }

        return keepsCollapse || coarselyEqual(a, b);
      },
    },
  );
}

/** A consumer Splitter whose existing Options are its own record, over the coarse layout. */
@Directive({
  selector: "[coarseSplitter]",
  hostDirectives: [{ directive: OrigamiSplitter, outputs: ["layoutCommit"] }],
  providers: [OrigamiSplitterOptions.provideExisting(() => CoarseSplitter)],
})
export class CoarseSplitter implements OrigamiSplitterOptions {
  readonly layout = inject(SplitterCoarseLayout).layout;
  readonly orientation = signal("horizontal" as const);
  readonly keyboardStep = signal(5);
}

@Component({
  selector: "acceptance-splitter-fixture",
  host: { "[attr.data-client-rendered]": "clientRendered" },
  imports: [CoarseSplitter, OrigamiSplitter, OrigamiSplitterHandle, OrigamiSplitterPanel],
  providers: [SplitterCoarseLayout],
  styles: `
    .splitter {
      display: flex;
    }
    .splitter[data-orientation="vertical"] {
      flex-direction: column;
    }
    .workspace {
      inline-size: min(1104px, 100%);
      block-size: 20rem;
    }
    .row {
      inline-size: 1116px;
      block-size: 6rem;
    }
    .fill {
      block-size: 100%;
    }
    .panel {
      flex: var(--og-splitter-size) 1 0px;
      min-inline-size: 0;
      min-block-size: 0;
      overflow: auto;
    }
    .handle {
      flex: none;
      inline-size: 8px;
      touch-action: none;
      background: #888;
    }
    .splitter[data-orientation="vertical"] > .handle {
      inline-size: auto;
      block-size: 8px;
    }
    .pad {
      padding: 1rem;
    }
  `,
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach fixture
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>

    <div
      ogSplitter
      #workspace="ogSplitter"
      class="splitter workspace"
      data-testid="workspace"
      [attr.dir]="direction()"
      [(layout)]="layouts.workspace"
      (layoutChange)="record('workspace', $event)"
      (layoutCommit)="commit('workspace', $event)"
    >
      <aside
        ogSplitterPanel
        value="sidebar"
        defaultSize="25"
        min="15"
        max="40"
        collapsible
        class="panel"
        data-testid="sidebar"
      >
        <div class="pad">
          <input aria-label="Search" data-testid="search" />
          <a href="#top" data-testid="sidebar-link">Top</a>
        </div>
      </aside>
      <div
        ogSplitterHandle
        class="handle"
        data-testid="outer"
        aria-label="Resize sidebar"
        dir="ltr"
        [disabled]="flags.outerDisabled()"
      ></div>
      <main
        ogSplitterPanel
        value="content"
        defaultSize="75"
        min="30"
        ogSplitter
        orientation="vertical"
        class="panel splitter fill"
        data-testid="content"
        [(layout)]="layouts.nested"
        (layoutChange)="record('nested', $event)"
        (layoutCommit)="commit('nested', $event)"
      >
        <section ogSplitterPanel value="editor" defaultSize="70" class="panel" data-testid="editor">
          <div class="pad">editor</div>
        </section>
        <div
          ogSplitterHandle
          primary="after"
          class="handle"
          data-testid="inner"
          aria-label="Resize terminal"
        ></div>
        <section
          ogSplitterPanel
          value="terminal"
          defaultSize="30"
          min="10"
          max="60"
          collapsible
          class="panel"
          data-testid="terminal"
        >
          <div class="pad">terminal</div>
        </section>
      </main>
    </div>

    @if (!flags.threeRemoved()) {
      <div
        ogSplitter
        #three="ogSplitter"
        class="splitter row"
        data-testid="three"
        [(layout)]="layouts.three"
        (layoutChange)="record('three', $event)"
        (layoutCommit)="commit('three', $event)"
      >
        <div ogSplitterPanel value="a" defaultSize="25" min="10" class="panel" data-testid="a">
          A
        </div>
        <div ogSplitterHandle class="handle" data-testid="h1" aria-label="Resize A"></div>
        <div ogSplitterPanel value="b" defaultSize="45" min="40" class="panel" data-testid="b">
          B
        </div>
        <div ogSplitterHandle class="handle" data-testid="h2" aria-label="Resize B"></div>
        <div ogSplitterPanel value="c" defaultSize="30" min="20" class="panel" data-testid="c">
          C
        </div>
      </div>
    }

    <div
      ogSplitter
      class="splitter row"
      data-testid="late"
      [(layout)]="layouts.late"
      (layoutChange)="record('late', $event)"
      (layoutCommit)="commit('late', $event)"
    >
      @if (!flags.lateFirstRemoved()) {
        <div ogSplitterPanel value="first" defaultSize="50" class="panel" data-testid="late-first">
          first
        </div>
      }
      @if (!flags.lateHandleRemoved()) {
        <div
          ogSplitterHandle
          class="handle"
          data-testid="late-handle"
          aria-label="Resize first"
        ></div>
      }
      @if (flags.latePanel()) {
        <div
          ogSplitterPanel
          value="second"
          defaultSize="50"
          min="0.2"
          class="panel"
          data-testid="late-second"
        >
          second
        </div>
      }
    </div>

    <div ogSplitter #invalid="ogSplitter" class="splitter row" data-testid="invalid">
      <div ogSplitterPanel value="p" defaultSize="bad" class="panel" data-testid="invalid-p">p</div>
      <div ogSplitterHandle class="handle" data-testid="invalid-handle" aria-label="Resize p"></div>
      <div ogSplitterPanel value="q" defaultSize="50" class="panel" data-testid="invalid-q">q</div>
    </div>
    <output data-testid="invalid-state">{{ describe(invalid.state.layout()) }}</output>

    <div
      ogSplitter
      class="splitter row"
      data-testid="round"
      [(layout)]="layouts.round"
      (layoutChange)="record('round', $event)"
      (layoutCommit)="commit('round', $event)"
    >
      <div ogSplitterPanel value="r1" defaultSize="99.8" class="panel" data-testid="r1">r1</div>
      <div
        ogSplitterHandle
        class="handle"
        data-testid="round-handle"
        aria-label="Resize r1"
        [primary]="flags.roundAfter() ? 'after' : 'before'"
      ></div>
      <div
        ogSplitterPanel
        value="r2"
        defaultSize="0.2"
        collapsible
        collapsedSize="0.2"
        class="panel"
        data-testid="r2"
      ></div>
    </div>

    <div
      coarseSplitter
      class="splitter row"
      data-testid="coarse"
      (layoutCommit)="commit('coarse', $event)"
    >
      <div ogSplitterPanel value="c1" defaultSize="50" collapsible class="panel" data-testid="c1">
        c1
      </div>
      <div ogSplitterHandle class="handle" data-testid="coarse-handle" aria-label="Resize c1"></div>
      <div ogSplitterPanel value="c2" defaultSize="50" class="panel" data-testid="c2">c2</div>
    </div>
    <output data-testid="coarse-state">{{ describe(coarse()) }}</output>

    <div
      ogSplitter
      class="splitter row"
      data-testid="twins"
      [(layout)]="layouts.twins"
      (layoutChange)="record('twins', $event)"
      (layoutCommit)="commit('twins', $event)"
    >
      <div
        ogSplitterPanel
        value="t1"
        defaultSize="0"
        min="65"
        collapsible
        class="panel"
        data-testid="t1"
      ></div>
      <div
        ogSplitterHandle
        class="handle"
        data-testid="twins-handle"
        aria-label="Resize t1"
        [primary]="flags.twinsAfter() ? 'after' : 'before'"
      ></div>
      <div
        ogSplitterPanel
        value="t2"
        defaultSize="100"
        min="65"
        collapsible
        class="panel"
        data-testid="t2"
      ></div>
    </div>

    <div
      ogSplitter
      class="splitter row"
      data-testid="bare"
      [(layout)]="layouts.bare"
      (layoutChange)="record('bare', $event)"
      (layoutCommit)="commit('bare', $event)"
    >
      <div ogSplitterPanel value="b1" defaultSize="50" class="panel" data-testid="b1">
        <button type="button" data-testid="b1-button">b1</button>
      </div>
      <div ogSplitterHandle class="handle" data-testid="bare-handle" aria-label="Resize b1"></div>
      <div ogSplitterPanel value="b2" defaultSize="50" class="panel" data-testid="b2">
        <button type="button" data-testid="b2-button">b2</button>
      </div>
    </div>

    <div class="recipe">
      <button
        type="button"
        data-testid="recipe-narrow"
        aria-label="Narrow sidebar"
        (click)="grow(-5)"
      >
        −
      </button>
      <button type="button" data-testid="recipe-widen" aria-label="Widen sidebar" (click)="grow(5)">
        +
      </button>
      <button
        type="button"
        data-testid="recipe-toggle"
        [attr.aria-pressed]="sidebarCollapsed()"
        (click)="toggleSidebar()"
      >
        Hide sidebar
      </button>
    </div>

    <output data-testid="workspace-state">{{ describe(workspace.state.layout()) }}</output>
  `,
})
export class SplitterFixture {
  readonly clientRendered = isPlatformBrowser(inject(PLATFORM_ID)) || null;
  readonly #pendingTasks = inject(PendingTasks);
  protected readonly describe = describeLayout;
  readonly attached = signal(false);
  readonly appRef = inject(ApplicationRef);
  /** The coarse root's replacement layout and its collapse policy. */
  readonly coarseSettings = inject(SplitterCoarseLayout);
  /** The coarse root's layout. */
  readonly coarse = this.coarseSettings.layout;
  /** The `three` root while it is mounted. */
  readonly threeRoot = viewChild<OrigamiSplitter>("three");
  /** Every save the recipe made, in order. */
  readonly saves = signal<readonly string[]>([]);
  /** The README recipe's last open sidebar size. */
  lastOpen = 25;
  readonly sidebarCollapsed = computed(() => (this.layouts.workspace()["sidebar"] ?? 25) === 0);
  /** Runs in every `layoutChange` handler, after the write is logged, when set. */
  reaction: ((root: Root, layout: OrigamiSplitterLayout) => void) | null = null;

  readonly flags: Record<Flag, WritableSignal<boolean>> = {
    rtl: signal(false),
    outerDisabled: signal(false),
    latePanel: signal(false),
    lateFirstRemoved: signal(false),
    lateHandleRemoved: signal(false),
    threeRemoved: signal(false),
    roundAfter: signal(false),
    twinsAfter: signal(false),
  };
  /** Each own-model root's bound layout; the coarse root's is `coarse`. */
  readonly layouts: Record<Exclude<Root, "coarse">, WritableSignal<OrigamiSplitterLayout>> = {
    workspace: signal({}),
    nested: signal({}),
    three: signal({}),
    late: signal({}),
    round: signal({}),
    twins: signal({}),
    bare: signal({}),
  };
  /** Every commit, in order, per root. */
  readonly commits: Record<Root, WritableSignal<readonly string[]>> = {
    workspace: signal([]),
    nested: signal([]),
    three: signal([]),
    late: signal([]),
    round: signal([]),
    twins: signal([]),
    bare: signal([]),
    coarse: signal([]),
  };
  /** Every user write, in order, per root. */
  readonly history: Record<Root, WritableSignal<readonly string[]>> = {
    workspace: signal([]),
    nested: signal([]),
    three: signal([]),
    late: signal([]),
    round: signal([]),
    twins: signal([]),
    bare: signal([]),
    coarse: signal([]),
  };

  constructor() {
    const query = inject(ActivatedRoute).snapshot.queryParamMap;

    if (query.has("saved")) {
      this.layouts.workspace.set({ sidebar: 30, content: 70 });
    }

    if (query.has("collapsed")) {
      this.layouts.workspace.set({ sidebar: 0, content: 100 });
    }

    this.remember(this.layouts.workspace());

    if (!this.clientRendered) {
      return;
    }

    (window as unknown as { splitterFixture: SplitterFixture }).splitterFixture = this;

    if (new URLSearchParams(location.search).has("hold-stability")) {
      const release = this.#pendingTasks.add();

      (window as unknown as { splitterReleaseStability: () => void }).splitterReleaseStability =
        release;
    }
  }

  /** The README recipe: the sidebar's keyboard steps, from outside, with the Handle's bounds. */
  protected grow(delta: number): void {
    const current = this.layouts.workspace()["sidebar"] ?? 25;
    const target = current + delta;
    let sidebar = Math.min(40, 100 - 30, target);

    if (current === 0) {
      sidebar = delta > 0 ? 15 : 0;
    } else if (target < 15) {
      sidebar = current > 15 ? 15 : 0;
    }

    this.write({ ...this.layouts.workspace(), sidebar, content: 100 - sidebar });
  }

  /** The README recipe: collapses the sidebar, or restores its last open size. */
  protected toggleSidebar(): void {
    if (this.sidebarCollapsed()) {
      this.write({
        ...this.layouts.workspace(),
        sidebar: this.lastOpen,
        content: 100 - this.lastOpen,
      });
    } else {
      this.write({ ...this.layouts.workspace(), sidebar: 0, content: 100 });
    }
  }

  /** An external write saves its own layout: it emits no commit. */
  protected write(layout: OrigamiSplitterLayout): void {
    this.remember(layout);
    this.layouts.workspace.set(layout);
    this.saves.update((saves) => [...saves, describeLayout(layout)]);
  }

  protected direction(): string | null {
    if (this.flags.rtl()) {
      return "rtl";
    }

    return null;
  }

  protected commit(root: Root, layout: OrigamiSplitterLayout): void {
    this.commits[root].update((commits) => [...commits, describeLayout(layout)]);
  }

  /** The README recipe: an open sidebar size, from the buttons, the Handle or a saved layout. */
  protected remember(layout: OrigamiSplitterLayout): void {
    const sidebar = layout["sidebar"] ?? 25;

    if (sidebar > 0) {
      this.lastOpen = sidebar;
    }
  }

  protected record(root: Root, layout: OrigamiSplitterLayout): void {
    if (root === "workspace") {
      this.remember(layout);
    }

    this.history[root].update((history) => [...history, describeLayout(layout)]);
    this.reaction?.(root, layout);
  }
}

/** A layout as `key:size` pairs in key order, so logs compare as strings. */
export function describeLayout(layout: OrigamiSplitterLayout): string {
  return Object.keys(layout)
    .sort()
    .map((key) => `${key}:${String(layout[key])}`)
    .join(" ");
}
