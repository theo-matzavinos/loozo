import { Component, signal } from "@angular/core";
import type { OrigamiSplitterLayout } from "@loozo/origami-ui/splitter";
import {
  OrigamiSplitter,
  OrigamiSplitterHandle,
  OrigamiSplitterPanel,
} from "@loozo/origami-ui/splitter";

@Component({
  selector: "bench-root, bench-splitter",
  imports: [OrigamiSplitter, OrigamiSplitterPanel, OrigamiSplitterHandle],
  template: `
    <div ogSplitter [(layout)]="layout" (layoutCommit)="saved.set($event)">
      <aside ogSplitterPanel value="sidebar" defaultSize="25" min="15" max="40" collapsible>
        Files
      </aside>
      <div ogSplitterHandle aria-label="Resize sidebar"></div>
      <main ogSplitterPanel value="content" defaultSize="75" min="30">Editor</main>
    </div>
  `,
})
export class Workload {
  readonly layout = signal<OrigamiSplitterLayout>({});
  readonly saved = signal<OrigamiSplitterLayout>({});
}
