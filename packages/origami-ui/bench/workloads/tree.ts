import { Component, signal } from "@angular/core";
import {
  OrigamiTreeGroup,
  OrigamiTreeItem,
  OrigamiTreeItemToggle,
  OrigamiTreeSingle,
} from "@loozo/origami-ui/tree";

@Component({
  selector: "bench-root, bench-tree",
  imports: [OrigamiTreeSingle, OrigamiTreeItem, OrigamiTreeGroup, OrigamiTreeItemToggle],
  template: `
    <ul ogTreeSingle [(value)]="selected" [(expanded)]="open" aria-label="Files">
      @for (folder of folders; track folder.id) {
        <li ogTreeItem [value]="folder.id" #item="ogTreeItem">
          <button ogTreeItemToggle [attr.aria-label]="'Toggle ' + folder.name">
            {{ item.state.expanded() ? "▾" : "▸" }}
          </button>
          {{ folder.name }}
          <ul ogTreeGroup>
            @for (file of folder.files; track file) {
              <li ogTreeItem [value]="folder.id + '/' + file">{{ file }}</li>
            }
          </ul>
        </li>
      }
    </ul>
  `,
})
export class Workload {
  protected readonly folders = [
    { id: "projects", name: "Projects", files: ["report.pdf", "notes.txt"] },
    { id: "archive", name: "Archive", files: ["old.txt"] },
  ];
  readonly selected = signal<string | null>(null);
  readonly open = signal<readonly string[]>(["projects"]);
}
