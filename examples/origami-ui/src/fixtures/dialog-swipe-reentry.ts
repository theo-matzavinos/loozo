import {
  ApplicationRef,
  Component,
  ErrorHandler,
  afterNextRender,
  inject,
  signal,
} from "@angular/core";
import {
  OrigamiDialog,
  OrigamiDialogClose,
  OrigamiDialogContent,
  OrigamiDialogSwipeHandle,
  OrigamiDialogTitle,
} from "@loozo/origami-ui/dialog";
import {
  OrigamiPopover,
  OrigamiPopoverAnchor,
  OrigamiPopoverContent,
  OrigamiPopoverTrigger,
} from "@loozo/origami-ui/popover";

class ReentryErrors implements ErrorHandler {
  handleError(error: unknown): void {
    const errors = Reflect.get(window, "reentryErrors") as string[];
    errors.push(String(error));
  }
}

/**
 * SW19: a sheet whose Popover, with a 320 ms exit, opens a Dialog nested in the sheet from its
 * close output, under normal scheduling, a forced tick (`?mode=tick`) or only the tick
 * (`?mode=control`). Errors go to `window.reentryErrors` instead of the console.
 */
@Component({
  selector: "acceptance-dialog-swipe-reentry",
  imports: [
    OrigamiDialog,
    OrigamiDialogClose,
    OrigamiDialogContent,
    OrigamiDialogSwipeHandle,
    OrigamiDialogTitle,
    OrigamiPopover,
    OrigamiPopoverAnchor,
    OrigamiPopoverContent,
    OrigamiPopoverTrigger,
  ],
  providers: [{ provide: ErrorHandler, useClass: ReentryErrors }],
  template: `
    <h1>Dialog dismissal with a nested Popover</h1>
    <button id="background" (click)="outsideClicks.set(outsideClicks() + 1)">
      Background action
    </button>
    <output id="outside-clicks">{{ outsideClicks() }}</output>
    <output id="reentry-state">{{ outerOpen() }},{{ popoverOpen() }},{{ innerOpen() }}</output>

    <div ogDialog [(open)]="outerOpen" (openChange)="record('outer openChange')">
      <dialog ogDialogContent id="reentry-outer">
        <header ogDialogSwipeHandle direction="right" id="reentry-handle">
          <h2 ogDialogTitle>Outer sheet</h2>
          <p>Drag right to dismiss</p>
        </header>
        <div ogPopover [(open)]="popoverOpen" (openChange)="popoverChanged($event)">
          <button ogPopoverTrigger ogPopoverAnchor>Popover anchor</button>
          <div ogPopoverContent id="reentry-popover">Popover with a finite exit</div>
        </div>
        <div ogDialog [(open)]="innerOpen">
          <dialog ogDialogContent id="reentry-inner">
            <h2 ogDialogTitle>Nested Dialog</h2>
            <button ogDialogClose autofocus>Close nested Dialog</button>
          </dialog>
        </div>
      </dialog>
    </div>
    <div ogDialog [(open)]="siblingOpen">
      <dialog ogDialogContent id="reentry-sibling">
        <h2 ogDialogTitle>Sibling Dialog above the outer sheet</h2>
      </dialog>
    </div>
  `,
  styles: `
    dialog {
      background: #19212c;
      color: #eef4fa;
      border: 0;
    }
    #reentry-outer {
      box-sizing: border-box;
      inset: 0 0 0 auto;
      margin: 0;
      width: 320px;
      height: 100dvh;
      max-height: none;
      translate: var(--og-dialog-swipe-x, 0px) 0;
    }
    #reentry-outer[data-leaving] {
      animation: sheet-out 450ms ease-in forwards;
    }
    #reentry-handle {
      padding: 8px;
      background: #293849;
      touch-action: none;
      user-select: none;
    }
    #reentry-popover {
      background: #293849;
      color: #eef4fa;
      padding: 8px;
    }
    #reentry-popover[data-leaving] {
      animation: popover-out 320ms linear forwards;
    }
    @keyframes sheet-out {
      to {
        translate: 100% 0;
      }
    }
    @keyframes popover-out {
      to {
        opacity: 0;
      }
    }
  `,
})
export class DialogSwipeReentry {
  readonly outerOpen = signal(true);
  readonly popoverOpen = signal(false);
  readonly innerOpen = signal(false);
  readonly outsideClicks = signal(0);
  readonly siblingOpen = signal(false);
  readonly #app = inject(ApplicationRef);

  constructor() {
    afterNextRender(() => {
      Object.assign(window, {
        reentryOrder: [],
        reentryErrors: [],
        openReentryPopover: () => this.popoverOpen.set(true),
        setReentrySibling: (open: boolean) => this.siblingOpen.set(open),
      });
      const inner = document.querySelector<HTMLDialogElement>("#reentry-inner")!;
      const showModal = inner.showModal;
      const fixture = this;
      inner.showModal = function () {
        showModal.call(this);
        fixture.record("inner showModal");
      };
    });
  }

  record(step: string): void {
    const popover = document.querySelector<HTMLElement>("#reentry-popover")!;
    const events = Reflect.get(window, "reentryOrder") as object[];
    events.push({
      step,
      at: performance.now(),
      popoverNativeOpen: popover.matches(":popover-open"),
      popoverLeaving: popover.hasAttribute("data-leaving"),
      popoverAnimations: popover
        .getAnimations()
        .map((animation) => animation.effect?.getTiming().duration),
    });
  }

  popoverChanged(open: boolean): void {
    if (open) {
      return;
    }

    this.record("popover openChange(false)");
    const mode = new URLSearchParams(location.search).get("mode");
    if (mode !== "control") {
      this.innerOpen.set(true);
      this.record("inner requested open");
    }
    if (mode !== "normal") {
      this.#app.tick();
      this.record("tick returned");
    }
  }
}
