import { NgTemplateOutlet } from "@angular/common";
import { Component, input, signal } from "@angular/core";
import {
  OrigamiTreeGroup,
  OrigamiTreeItem,
  OrigamiTreeItemToggle,
  OrigamiTreeSingle,
} from "@loozo/origami-ui/tree";

interface FileNode {
  readonly id: string;
  readonly name: string;
  readonly children?: readonly FileNode[];
}

// A file tree of any depth from one recursive template. The recursive outlet passes
// `injector: 'outlet'`, so each child item finds its parent item; collapsed children stay
// mounted in their hidden Group. Only branches get a Toggle; each row's `aria-label` keeps the
// Toggle's name out of the row's. Every value is a path, distinct across the whole tree.
@Component({
  selector: "app-project-files",
  imports: [
    NgTemplateOutlet,
    OrigamiTreeSingle,
    OrigamiTreeItem,
    OrigamiTreeGroup,
    OrigamiTreeItemToggle,
  ],
  template: `
    <ul
      ogTreeSingle
      [(value)]="selected"
      [(expanded)]="open"
      [disabled]="disabled()"
      aria-label="Project files"
      class="tree"
    >
      <ng-template #nodeTemplate let-node>
        <li
          ogTreeItem
          [value]="node.id"
          #item="ogTreeItem"
          [attr.aria-label]="node.name"
          class="item"
        >
          <span class="row">
            @if (node.children) {
              <button ogTreeItemToggle [attr.aria-label]="'Toggle ' + node.name" class="toggle">
                {{ item.state.expanded() ? "▾" : "▸" }}
              </button>
            } @else {
              <span class="spacer"></span>
            }
            {{ node.name }}
          </span>
          @if (node.children) {
            <ul ogTreeGroup class="group">
              @for (child of node.children; track child.id) {
                <ng-container
                  *ngTemplateOutlet="
                    nodeTemplate;
                    context: { $implicit: child };
                    injector: 'outlet'
                  "
                />
              }
            </ul>
          }
        </li>
      </ng-template>
      @for (root of files; track root.id) {
        <ng-container *ngTemplateOutlet="nodeTemplate; context: { $implicit: root }" />
      }
    </ul>
    <output>{{ selected() ?? "Nothing selected" }}</output>
  `,
  styles: `
    .tree,
    .group {
      list-style: none;
      margin: 0;
      padding: 0;
    }

    .group {
      padding-inline-start: 20px;
    }

    .row {
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 2px 6px;
      border-radius: 4px;
    }

    .item {
      cursor: default;
    }

    .item:focus-visible {
      outline: none;
    }

    .item:focus-visible > .row {
      outline: 2px solid currentColor;
      outline-offset: -2px;
    }

    .item[data-selected] > .row {
      background: color-mix(in srgb, currentColor 15%, transparent);
    }

    .item[data-disabled] > .row {
      opacity: 0.5;
    }

    .toggle,
    .spacer {
      inline-size: 20px;
      block-size: 20px;
      flex: none;
    }

    .toggle {
      padding: 0;
      border: 0;
      background: transparent;
      color: inherit;
      cursor: pointer;
    }

    @media (forced-colors: active) {
      .item[data-selected] > .row {
        outline: 2px solid Highlight;
      }
    }
  `,
})
export class ProjectFiles {
  readonly disabled = input(false);
  protected readonly selected = signal<string | null>("src/app.ts");
  protected readonly open = signal<readonly string[]>(["src"]);
  protected readonly files: readonly FileNode[] = [
    {
      id: "src",
      name: "src",
      children: [
        { id: "src/app.ts", name: "app.ts" },
        {
          id: "src/routes",
          name: "routes",
          children: [
            { id: "src/routes/home.ts", name: "home.ts" },
            { id: "src/routes/settings.ts", name: "settings.ts" },
          ],
        },
        { id: "src/main.ts", name: "main.ts" },
      ],
    },
    {
      id: "public",
      name: "public",
      children: [{ id: "public/favicon.svg", name: "favicon.svg" }],
    },
    { id: "package.json", name: "package.json" },
  ];
}
