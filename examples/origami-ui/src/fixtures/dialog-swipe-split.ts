import { Component, Directive, ElementRef, afterNextRender, inject, signal } from "@angular/core";
import {
  OrigamiDialog,
  OrigamiDialogClose,
  OrigamiDialogContent,
  OrigamiDialogSwipeHandle,
  OrigamiDialogTitle,
} from "@loozo/origami-ui/dialog";

/** Marks its host `data-attached` once it's live in the browser, after hydration. */
@Directive({ selector: "[acceptanceAttached]" })
export class AcceptanceAttached {
  constructor() {
    const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

    afterNextRender(() => {
      element.setAttribute("data-attached", "");
    });
  }
}

const imports = [
  AcceptanceAttached,
  OrigamiDialog,
  OrigamiDialogClose,
  OrigamiDialogContent,
  OrigamiDialogSwipeHandle,
  OrigamiDialogTitle,
];
const styles = `
  dialog {
    box-sizing: border-box;
    inset: auto 0 0;
    margin: 0;
    padding: 0;
    border: 0;
    width: 100%;
    max-width: none;
    height: 400px;
    background: #19212c;
    color: #eef4fa;
    translate: 0 var(--og-dialog-swipe-y, 0px);
  }

  header {
    padding: 12px;
    background: #293849;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }
`;

/**
 * SW13 under incremental hydration: a sheet open from the first render whose Swipe handle waits
 * alone in a `@defer (hydrate when …)` block, hydrated by `window.hydrateSwipeHandle()`.
 */
@Component({
  selector: "acceptance-dialog-swipe-split",
  imports,
  template: `
    <div ogDialog [(open)]="open">
      <dialog ogDialogContent id="split-sheet" data-testid="split-sheet">
        <h2 ogDialogTitle>Split hydration sheet</h2>
        @defer (hydrate when handleHydrated()) {
          <header ogDialogSwipeHandle acceptanceAttached direction="down" id="split-handle">
            Drag down to dismiss
          </header>
        } @placeholder {
          <p>Handle</p>
        }
        <button ogDialogClose autofocus>Close</button>
      </dialog>
    </div>
  `,
  styles,
})
export class DialogSwipeSplit {
  readonly open = signal(true);
  readonly handleHydrated = signal(false);

  constructor() {
    afterNextRender(() => {
      Object.assign(window, { hydrateSwipeHandle: () => this.handleHydrated.set(true) });
    });
  }
}

/** SW13 under eager hydration: the same sheet with the handle authored directly. */
@Component({
  selector: "acceptance-dialog-swipe-split-eager",
  imports,
  template: `
    <div ogDialog [(open)]="open">
      <dialog ogDialogContent id="split-sheet" data-testid="split-sheet">
        <h2 ogDialogTitle>Split hydration sheet</h2>
        <header ogDialogSwipeHandle acceptanceAttached direction="down" id="split-handle">
          Drag down to dismiss
        </header>
        <button ogDialogClose autofocus>Close</button>
      </dialog>
    </div>
  `,
  styles,
})
export class DialogSwipeSplitEager {
  readonly open = signal(true);
}
