import { Component, input, signal } from "@angular/core";
import {
  OrigamiReorderGrip,
  OrigamiReorderInstructions,
  OrigamiReorderItem,
  OrigamiReorderList,
  OrigamiReorderMove,
  OrigamiReorderStatus,
} from "@loozo/origami-ui/reorder";

// A task list in priority order. Drag a row by its grip, or focus the grip and press Space, the
// arrow keys and Space again; the arrow buttons move a row without dragging. Rows render from the
// list's value, keyed by ID, and translate themselves by `--og-reorder-offset` while dragged; the
// row the drop lands beside shows a line through `data-drop`. The grip needs `touch-action: none`
// for touch drags.
@Component({
  selector: "app-tasks",
  imports: [
    OrigamiReorderList,
    OrigamiReorderItem,
    OrigamiReorderGrip,
    OrigamiReorderMove,
    OrigamiReorderInstructions,
    OrigamiReorderStatus,
  ],
  template: `
    <div ogReorderList [(value)]="order" [disabled]="disabled()" #list="ogReorderList">
      <ol class="list">
        @for (id of list.state.value(); track id) {
          <li ogReorderItem [value]="id" [label]="titles[id]" class="row">
            <button ogReorderGrip [attr.aria-label]="'Reorder ' + titles[id]" class="grip">
              ⠿
            </button>
            <span class="title">{{ titles[id] }}</span>
            <button ogReorderMove="up" [attr.aria-label]="'Move ' + titles[id] + ' up'">↑</button>
            <button ogReorderMove="down" [attr.aria-label]="'Move ' + titles[id] + ' down'">
              ↓
            </button>
          </li>
        }
      </ol>
      <p ogReorderInstructions class="sr-only"></p>
      <div ogReorderStatus class="sr-only"></div>
    </div>
    <output>Order: {{ order().join(", ") }}</output>
  `,
  styles: `
    .list {
      display: grid;
      gap: 0.25rem;
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .row {
      position: relative;
      display: flex;
      gap: 0.5rem;
      align-items: center;
      padding: 0.25rem 0.5rem;
      border: 1px solid color-mix(in srgb, currentColor 25%, transparent);
      border-radius: 0.375rem;
      background: Canvas;
    }

    /* Follow the pointer by exactly the offset, with no transition. */
    .row[data-dragging] {
      z-index: 1;
      translate: 0 var(--og-reorder-offset);
      box-shadow: 0 0.25rem 0.75rem color-mix(in srgb, currentColor 25%, transparent);
    }

    .row[data-grabbed] {
      outline: 2px solid currentColor;
    }

    /* The line paints above the dragged row (2 over its 1), so it shows where they overlap. */
    .row[data-drop]::after {
      content: "";
      position: absolute;
      z-index: 2;
      inset-inline: 0;
      border-block-start: 3px solid currentColor;
      pointer-events: none;
    }

    .row[data-drop="before"]::after {
      inset-block-start: -1.5px;
    }

    .row[data-drop="after"]::after {
      inset-block-end: -1.5px;
    }

    .row[data-disabled] {
      opacity: 0.5;
    }

    .title {
      flex: 1;
    }

    .grip {
      cursor: grab;
      touch-action: none;
    }

    .sr-only {
      position: absolute;
      inline-size: 1px;
      block-size: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }

    @media (forced-colors: active) {
      .row[data-grabbed] {
        outline-color: Highlight;
      }

      .row[data-drop]::after {
        border-color: Highlight;
      }
    }
  `,
})
export class Tasks {
  readonly disabled = input(false);
  protected readonly titles: Readonly<Record<string, string>> = {
    triage: "Triage new issues",
    review: "Review pull requests",
    release: "Cut the release",
    notes: "Write release notes",
  };
  protected readonly order = signal<readonly string[]>(["triage", "review", "release", "notes"]);
}
