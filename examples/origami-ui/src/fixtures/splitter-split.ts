import { isPlatformBrowser } from "@angular/common";
import { Component, PLATFORM_ID, inject, signal, type WritableSignal } from "@angular/core";
import {
  OrigamiSplitter,
  OrigamiSplitterHandle,
  OrigamiSplitterPanel,
  type OrigamiSplitterLayout,
} from "@loozo/origami-ui/splitter";
import { describeLayout } from "./splitter.js";

// SR14 and SR15: Splitters whose panels sit across a hydrate boundary. In `middle`, A–H1–B–H2–C,
// B is in its own `@defer (on immediate; hydrate on interaction)` block, so under incremental
// hydration both Handles lose their pair until B hydrates. In `edge`, the last panel C is in its
// own block, so H2 is unpaired while H1 still resizes A and B. Each block starts with a button
// that hydrates it. Without incremental hydration the server renders the blocks' placeholders and
// the browser renders the blocks at once.

type Split = "middle" | "edge";

@Component({
  selector: "acceptance-splitter-split-fixture",
  host: { "[attr.data-client-rendered]": "clientRendered" },
  imports: [OrigamiSplitter, OrigamiSplitterPanel, OrigamiSplitterHandle],
  styles: `
    .splitter {
      display: flex;
      inline-size: 900px;
      block-size: 6rem;
    }
    .panel {
      flex: var(--og-splitter-size) 1 0px;
      min-inline-size: 0;
      overflow: auto;
    }
    .handle {
      flex: none;
      inline-size: 8px;
      touch-action: none;
      background: #888;
    }
  `,
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach split splitter behavior
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>

    <div
      ogSplitter
      #middle="ogSplitter"
      class="splitter"
      data-testid="middle"
      [(layout)]="layouts.middle"
      (layoutChange)="record('middle', $event)"
      (layoutCommit)="commit('middle', $event)"
    >
      <section ogSplitterPanel value="a" defaultSize="25" class="panel" data-testid="middle-a">
        A
      </section>
      <div
        ogSplitterHandle
        class="handle"
        data-testid="middle-h1"
        aria-label="Resize A"
        (keydown)="key($event)"
      ></div>
      @defer (on immediate; hydrate on interaction) {
        <section
          ogSplitterPanel
          value="b"
          defaultSize="45"
          class="panel"
          data-testid="middle-b"
          [attr.data-client-rendered]="clientRendered"
        >
          <button type="button" data-testid="middle-hydrate">Hydrate B</button>
        </section>
      } @placeholder {
        <p>Deferred B</p>
      }
      <div ogSplitterHandle class="handle" data-testid="middle-h2" aria-label="Resize B"></div>
      <section ogSplitterPanel value="c" defaultSize="30" class="panel" data-testid="middle-c">
        C
      </section>
    </div>
    <output data-testid="middle-state">{{ describe(middle.state.layout()) }}</output>

    <button type="button" data-testid="edge-unmount" (click)="unmount()">Unmount edge</button>
    <button type="button" data-testid="edge-remount" (click)="remount()">
      Mount the saved layout
    </button>
    @if (edgeMounted()) {
      <div
        ogSplitter
        #edge="ogSplitter"
        class="splitter"
        data-testid="edge"
        [(layout)]="layouts.edge"
        (layoutChange)="record('edge', $event)"
        (layoutCommit)="commit('edge', $event)"
      >
        <section ogSplitterPanel value="a" defaultSize="25" class="panel" data-testid="edge-a">
          A
        </section>
        <div ogSplitterHandle class="handle" data-testid="edge-h1" aria-label="Resize A"></div>
        <section ogSplitterPanel value="b" defaultSize="25" class="panel" data-testid="edge-b">
          B
        </section>
        <div ogSplitterHandle class="handle" data-testid="edge-h2" aria-label="Resize B"></div>
        @defer (on immediate; hydrate on interaction) {
          <section
            ogSplitterPanel
            value="c"
            defaultSize="50"
            class="panel"
            data-testid="edge-c"
            [attr.data-client-rendered]="clientRendered"
          >
            <button type="button" data-testid="edge-hydrate">Hydrate C</button>
          </section>
        } @placeholder {
          <p>Deferred C</p>
        }
      </div>
      <output data-testid="edge-state">{{ describe(edge.state.layout()) }}</output>
    }
  `,
})
export class SplitterSplitFixture {
  readonly clientRendered = isPlatformBrowser(inject(PLATFORM_ID)) || null;
  readonly attached = signal(false);
  readonly edgeMounted = signal(true);
  protected readonly describe = describeLayout;
  readonly layouts: Record<Split, WritableSignal<OrigamiSplitterLayout>> = {
    middle: signal({}),
    edge: signal({}),
  };
  /** Every user write, in order, per root. */
  readonly history: Record<Split, WritableSignal<readonly string[]>> = {
    middle: signal([]),
    edge: signal([]),
  };
  /** Every commit, in order, per root. */
  readonly commits: Record<Split, WritableSignal<readonly string[]>> = {
    middle: signal([]),
    edge: signal([]),
  };
  /** Every keydown that reached H1 of `middle` through Angular, live or replayed. */
  readonly keys = signal<readonly string[]>([]);
  #saved: OrigamiSplitterLayout = {};

  constructor() {
    if (this.clientRendered) {
      (window as unknown as { splitterSplitFixture: SplitterSplitFixture }).splitterSplitFixture =
        this;
    }
  }

  /** Unmounts the edge root and clears its binding, as a page that keeps only the saved commit would. */
  protected unmount(): void {
    this.edgeMounted.set(false);
    this.layouts.edge.set({});
  }

  /** Remounts the edge root from its last commit, as a page that saved it would. */
  protected remount(): void {
    this.layouts.edge.set(this.#saved);
    this.edgeMounted.set(true);
  }

  protected key(event: KeyboardEvent): void {
    this.keys.update((keys) => [...keys, event.key]);
  }

  protected record(split: Split, layout: OrigamiSplitterLayout): void {
    this.history[split].update((history) => [...history, describeLayout(layout)]);
  }

  protected commit(split: Split, layout: OrigamiSplitterLayout): void {
    if (split === "edge") {
      this.#saved = layout;
    }

    this.commits[split].update((commits) => [...commits, describeLayout(layout)]);
  }
}
