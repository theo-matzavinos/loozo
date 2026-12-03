import { Component, input, signal } from "@angular/core";
import type { OrigamiSplitterLayout } from "@loozo/origami-ui/splitter";
import {
  OrigamiSplitter,
  OrigamiSplitterHandle,
  OrigamiSplitterPanel,
} from "@loozo/origami-ui/splitter";

// A sidebar beside an editor over a terminal: a vertical root nested on the content panel. Each
// panel has an authored `value`, so a saved layout finds it again. Panels share the root by
// their `--og-splitter-size`, with padding on a child; a Handle needs `touch-action: none` for
// touch drags. Drag a Handle, or focus it and use the arrows, Home, End or Enter. The saved
// layout updates on commit only.
@Component({
  selector: "app-workspace",
  imports: [OrigamiSplitter, OrigamiSplitterPanel, OrigamiSplitterHandle],
  template: `
    <div ogSplitter [(layout)]="layout" (layoutCommit)="saved.set($event)" class="splitter">
      <aside
        ogSplitterPanel
        value="sidebar"
        defaultSize="25"
        min="15"
        max="40"
        collapsible
        class="panel"
      >
        <div class="pad">Files</div>
      </aside>
      <div
        ogSplitterHandle
        [disabled]="disabled()"
        aria-label="Resize sidebar"
        class="handle"
      ></div>
      <div
        ogSplitterPanel
        value="main"
        defaultSize="75"
        min="30"
        ogSplitter
        orientation="vertical"
        [(layout)]="inner"
        class="panel splitter"
      >
        <section ogSplitterPanel value="editor" defaultSize="70" min="20" class="panel">
          <div class="pad">Editor</div>
        </section>
        <div
          ogSplitterHandle
          primary="after"
          [disabled]="disabled()"
          aria-label="Resize terminal"
          class="handle"
        ></div>
        <section
          ogSplitterPanel
          value="terminal"
          defaultSize="30"
          min="10"
          max="60"
          collapsible
          class="panel"
        >
          <div class="pad">Terminal</div>
        </section>
      </div>
    </div>
    <output>Saved: {{ describe(saved()) }}</output>
  `,
  styles: `
    .splitter {
      display: flex;
      block-size: 16rem;
    }

    .splitter[data-orientation="vertical"] {
      flex-direction: column;
      block-size: auto;
    }

    .panel {
      flex: var(--og-splitter-size) 1 0px;
      min-inline-size: 0;
      min-block-size: 0;
      overflow: auto;
    }

    /* Padding, borders and minimum sizes go on a child: on the panel itself they'd keep its box
       from matching its size, and the Handle would lag the pointer. */
    .pad {
      padding: 0.5rem;
    }

    .handle {
      flex: none;
      inline-size: 6px;
      background: color-mix(in srgb, currentColor 25%, transparent);
      cursor: col-resize;
      touch-action: none;
    }

    .splitter[data-orientation="vertical"] > .handle {
      inline-size: auto;
      block-size: 6px;
      cursor: row-resize;
    }

    .handle[data-dragging],
    .handle:focus-visible {
      background: currentColor;
      outline: none;
    }

    .handle[data-disabled] {
      cursor: default;
      opacity: 0.4;
    }

    @media (forced-colors: active) {
      .handle {
        background: CanvasText;
      }

      .handle[data-dragging],
      .handle:focus-visible {
        background: Highlight;
      }
    }
  `,
})
export class Workspace {
  readonly disabled = input(false);
  protected readonly layout = signal<OrigamiSplitterLayout>({});
  protected readonly inner = signal<OrigamiSplitterLayout>({});
  protected readonly saved = signal<OrigamiSplitterLayout>({});

  protected describe(layout: OrigamiSplitterLayout): string {
    const entries = Object.entries(layout).map(([key, size]) => `${key} ${size.toFixed(1)}`);

    return entries.length > 0 ? entries.join(", ") : "nothing yet";
  }
}
