import { Component, signal } from "@angular/core";
import {
  OrigamiDialog,
  OrigamiDialogClose,
  OrigamiDialogContent,
  OrigamiDialogDescription,
  OrigamiDialogSwipeHandle,
  OrigamiDialogTitle,
  OrigamiDialogTrigger,
} from "@loozo/origami-ui/dialog";

// A sheet is a Dialog styled against the inline-end edge; it slides in and out with Presence, and
// its header drags it back out toward that edge.
@Component({
  selector: "app-filters-sheet",
  imports: [
    OrigamiDialog,
    OrigamiDialogTrigger,
    OrigamiDialogContent,
    OrigamiDialogTitle,
    OrigamiDialogDescription,
    OrigamiDialogClose,
    OrigamiDialogSwipeHandle,
  ],
  template: `
    <div ogDialog [(open)]="open">
      <button ogDialogTrigger>Filters</button>
      <dialog ogDialogContent class="sheet">
        <header ogDialogSwipeHandle direction="inline-end" class="sheet-header">
          <h2 ogDialogTitle>Filters</h2>
          <button ogDialogClose autofocus>Done</button>
        </header>
        <p ogDialogDescription>Narrow the task list.</p>
        <label><input type="checkbox" /> Only my tasks</label>
      </dialog>
    </div>
  `,
  styles: `
    .sheet {
      --edge: 100%;
      box-sizing: border-box;
      margin-inline: auto 0;
      margin-block: 0;
      block-size: 100dvh;
      max-block-size: none;
      inline-size: min(20rem, 100vw);
      max-inline-size: none;
      padding: 1rem;
      border: none;
      border-inline-start: 1px solid currentColor;
      color: inherit;
      background: var(--surface, Canvas);
      translate: var(--og-dialog-swipe-x, 0px) 0;
      transition: translate 200ms ease-out;
    }

    .sheet:dir(rtl) {
      --edge: -100%;
    }

    .sheet::backdrop {
      background: rgb(0 0 0 / 0.4);
    }

    @starting-style {
      .sheet[open][data-entering] {
        translate: var(--edge) 0;
      }
    }

    .sheet[data-leaving] {
      translate: var(--edge) 0;
      transition-timing-function: ease-in;
    }

    .sheet[data-swiping] {
      transition: none;
    }

    .sheet-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
    }

    @media (prefers-reduced-motion: reduce) {
      .sheet {
        transition: none;
      }
    }
  `,
})
export class FiltersSheet {
  readonly open = signal(false);
}
