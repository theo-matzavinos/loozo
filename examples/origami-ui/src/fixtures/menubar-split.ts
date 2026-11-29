import { Component, signal } from "@angular/core";
import { OrigamiMenu, OrigamiMenuContent, OrigamiMenuItem } from "@loozo/origami-ui/menu";
import { OrigamiMenubar, OrigamiMenubarTrigger } from "@loozo/origami-ui/menubar";

// MB16: a bar whose Edit trigger, with its Menu, is in its own hydrate boundary, and whose View
// Content is in an inner one. Without incremental hydration the server renders the blocks'
// placeholders, so the case runs under incremental hydration only.
@Component({
  selector: "acceptance-menubar-split-edit",
  imports: [OrigamiMenu, OrigamiMenubarTrigger, OrigamiMenuContent, OrigamiMenuItem],
  host: { style: "display: contents" },
  template: `
    <div ogMenu>
      <button ogMenubarTrigger data-testid="split-edit-trigger">Edit</button>
      <div ogMenuContent data-testid="split-edit-content">
        <button ogMenuItem data-testid="split-edit-copy">Copy</button>
      </div>
    </div>
  `,
})
export class MenubarSplitEdit {}

@Component({
  selector: "acceptance-menubar-split-view-content",
  imports: [OrigamiMenuContent, OrigamiMenuItem],
  host: { style: "display: contents" },
  template: `
    <div ogMenuContent id="split-view-content-id" data-testid="split-view-content">
      <button ogMenuItem data-testid="split-view-zoom">Zoom</button>
    </div>
  `,
})
export class MenubarSplitViewContent {}

@Component({
  selector: "acceptance-menubar-split-fixture",
  imports: [
    OrigamiMenubar,
    OrigamiMenubarTrigger,
    OrigamiMenu,
    OrigamiMenuContent,
    OrigamiMenuItem,
    MenubarSplitEdit,
    MenubarSplitViewContent,
  ],
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach split Menubar
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>
    <button type="button" data-testid="split-hydrate-edit" (click)="editHydrated.set(true)">
      Hydrate Edit
    </button>
    <button type="button" data-testid="split-hydrate-content" (click)="contentHydrated.set(true)">
      Hydrate View's Content
    </button>
    <div ogMenubar aria-label="Split" data-testid="split">
      <div ogMenu>
        <button ogMenubarTrigger data-testid="split-file-trigger">File</button>
        <div ogMenuContent data-testid="split-file-content">
          <button ogMenuItem data-testid="split-file-new">New</button>
        </div>
      </div>
      @defer (hydrate when editHydrated()) {
        <acceptance-menubar-split-edit />
      } @placeholder {
        <span>Edit</span>
      }
      <div ogMenu>
        <button ogMenubarTrigger data-testid="split-view-trigger">View</button>
        @defer (hydrate when contentHydrated()) {
          <acceptance-menubar-split-view-content />
        } @placeholder {
          <span>View content</span>
        }
      </div>
    </div>
  `,
})
export class MenubarSplitFixture {
  readonly attached = signal(false);
  readonly editHydrated = signal(false);
  readonly contentHydrated = signal(false);
}
