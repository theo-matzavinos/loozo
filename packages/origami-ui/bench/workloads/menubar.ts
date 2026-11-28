import { Component, signal } from "@angular/core";
import { OrigamiMenu, OrigamiMenuContent, OrigamiMenuItem } from "@loozo/origami-ui/menu";
import { OrigamiMenubar, OrigamiMenubarTrigger } from "@loozo/origami-ui/menubar";

// A three-menu bar: each top-level item is a Menu whose Trigger is the bar's.
@Component({
  selector: "bench-root, bench-menubar",
  imports: [
    OrigamiMenubar,
    OrigamiMenubarTrigger,
    OrigamiMenu,
    OrigamiMenuContent,
    OrigamiMenuItem,
  ],
  template: `
    <div ogMenubar aria-label="Editor">
      <div ogMenu>
        <button ogMenubarTrigger>File</button>
        <div ogMenuContent>
          <button ogMenuItem (select)="last.set('new')">New</button>
          <button ogMenuItem (select)="last.set('open')">Open</button>
        </div>
      </div>
      <div ogMenu>
        <button ogMenubarTrigger>Edit</button>
        <div ogMenuContent>
          <button ogMenuItem (select)="last.set('undo')">Undo</button>
          <button ogMenuItem (select)="last.set('redo')">Redo</button>
        </div>
      </div>
      <div ogMenu>
        <button ogMenubarTrigger>View</button>
        <div ogMenuContent>
          <button ogMenuItem (select)="last.set('zoom')">Zoom</button>
        </div>
      </div>
    </div>
    <p>Last action: {{ last() ?? "none" }}</p>
  `,
})
export class Workload {
  readonly last = signal<string | null>(null);
}
