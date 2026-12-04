import { Component, Directive, signal } from "@angular/core";
import {
  OrigamiAlertDialog,
  OrigamiDialog,
  OrigamiDialogClose,
  OrigamiDialogContent,
  OrigamiDialogSwipeHandle,
  OrigamiDialogSwipeHandleOptions,
  OrigamiDialogTitle,
  type OrigamiDialogSwipeDirection,
  OrigamiDialogTrigger,
  injectOrigamiDialogOpener,
} from "@loozo/origami-ui/dialog";
import {
  OrigamiPopover,
  OrigamiPopoverAnchor,
  OrigamiPopoverContent,
  OrigamiPopoverTrigger,
} from "@loozo/origami-ui/popover";
import {
  OrigamiTooltip,
  OrigamiTooltipContent,
  OrigamiTooltipTrigger,
} from "@loozo/origami-ui/tooltip";

/** SW14: a consumer handle composing the Swipe handle, exposing its `direction`. */
@Component({
  selector: "swipe-sheet-handle",
  hostDirectives: [{ directive: OrigamiDialogSwipeHandle, inputs: ["direction"] }],
  template: `<ng-content />`,
  styles: `
    :host {
      display: block;
      padding: 16px;
      background: #293849;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
    }
  `,
})
export class SwipeSheetHandle {}

/** SW14: a composer whose own Options replace the handle's, overriding its exposed `direction`. */
@Directive({
  selector: "[swipeFixedHandle]",
  hostDirectives: [{ directive: OrigamiDialogSwipeHandle, inputs: ["direction"] }],
  providers: [
    OrigamiDialogSwipeHandleOptions.provideFactory(() => ({
      direction: signal<OrigamiDialogSwipeDirection>("inline-end"),
    })),
  ],
})
export class SwipeFixedHandle {}

/** SW14: an opener-mounted bottom sheet whose exit is a to-only keyframe. */
@Component({
  selector: "swipe-mounted-sheet",
  imports: [OrigamiDialogContent, OrigamiDialogTitle, SwipeSheetHandle],
  hostDirectives: [OrigamiDialog],
  template: `
    <dialog ogDialogContent id="mounted-sheet">
      <swipe-sheet-handle direction="down" id="mounted-handle">
        <h2 ogDialogTitle>Opener-mounted sheet</h2>
      </swipe-sheet-handle>
    </dialog>
  `,
  styles: `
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

    dialog[data-leaving] {
      animation: mounted-out 300ms ease-in forwards;
    }

    @keyframes mounted-out {
      to {
        translate: 0 100%;
      }
    }
  `,
})
export class SwipeMountedSheet {}

type Sheet = "side" | "bottom" | "thin" | "rtl" | "local" | "conditional";

/**
 * SW1–SW18: sheets dismissed by a Swipe handle. `side` is an inline-end sheet with a transition
 * exit; `bottom` a bottom sheet with a to-only keyframe exit; `thin` has a 16 px grab bar; `rtl`
 * and `local` resolve `inline-end` against a right-to-left page and a local `dir="ltr"`;
 * `conditional` renders its handle under `@if (open())`, so the swipe destroys it. `host` puts
 * the handle on Content, `alert` on an AlertDialog, `options` behind a composer whose Options
 * override its `direction`, and `mounted` on an opener-mounted sheet through a composer. The side
 * handle's own `pointerup` can reopen the root or close the native dialog before the swipe's
 * release. Hidden buttons are script hooks.
 */
@Component({
  selector: "acceptance-dialog-swipe",
  imports: [
    OrigamiAlertDialog,
    OrigamiDialog,
    OrigamiDialogClose,
    OrigamiDialogContent,
    OrigamiDialogSwipeHandle,
    OrigamiDialogTitle,
    OrigamiDialogTrigger,
    OrigamiPopover,
    OrigamiPopoverAnchor,
    OrigamiPopoverContent,
    OrigamiPopoverTrigger,
    OrigamiTooltip,
    OrigamiTooltipContent,
    OrigamiTooltipTrigger,
    SwipeFixedHandle,
  ],
  template: `
    <h1>Dialog swipe</h1>
    <label>
      <input
        id="sheet-dismissible"
        type="checkbox"
        checked
        (change)="sheetDismissible.set(!sheetDismissible())"
      />
      Side sheet dismissible
    </label>
    <label>
      <input
        id="popover-dismissible"
        type="checkbox"
        checked
        (change)="popoverDismissible.set(!popoverDismissible())"
      />
      Popover dismissible
    </label>
    @for (id of sheets; track id) {
      <div
        ogDialog
        #root="ogDialog"
        [(open)]="open[id]"
        [dismissible]="id !== 'side' || sheetDismissible()"
        [attr.dir]="id === 'rtl' ? 'rtl' : null"
      >
        <p>
          <button ogDialogTrigger [id]="id + '-trigger'">Open {{ id }} sheet</button>
        </p>
        <output [id]="id + '-requested'">{{ open[id]() }}</output>
        <dialog
          ogDialogContent
          [id]="id + '-sheet'"
          [class.side]="id === 'side' || id === 'rtl' || id === 'local' || id === 'conditional'"
          [class.bottom]="id === 'bottom' || id === 'thin'"
          [attr.dir]="id === 'local' ? 'ltr' : null"
        >
          @if (id === "thin") {
            <div ogDialogSwipeHandle direction="down" id="thin-handle"></div>
            <h2 ogDialogTitle>Thin handle</h2>
            <button ogDialogClose autofocus id="thin-close">Done</button>
          } @else if (id !== "conditional" || open[id]()) {
            <header
              ogDialogSwipeHandle
              [direction]="id === 'bottom' ? 'down' : 'inline-end'"
              [id]="id + '-handle'"
              (pointerup)="handleUp($event, root)"
            >
              <h2 ogDialogTitle>Filter the task list</h2>
              <label><input type="checkbox" [id]="id + '-checkbox'" /> Only my tasks</label>
              <button ogDialogClose autofocus [id]="id + '-close'">Done</button>
            </header>
          }
          @if (id === "side" && secondHandle()) {
            <header ogDialogSwipeHandle direction="inline-end" id="second-handle">
              Second handle
            </header>
          }
          <div class="scroll" [id]="id + '-scroll'">
            @if (id === "side") {
              <div
                ogPopover
                [(open)]="popoverOpen"
                (openChange)="recordPopover($event)"
                [dismissible]="popoverDismissible()"
              >
                <button ogPopoverTrigger ogPopoverAnchor id="side-popover-trigger">
                  Open Popover
                </button>
                <div ogPopoverContent id="side-popover">Popover inside the sheet</div>
              </div>
              <div ogTooltip [(open)]="tooltipOpen">
                <button ogTooltipTrigger id="side-tooltip-trigger">Hint</button>
                <div ogTooltipContent id="side-tooltip">Tooltip inside the sheet</div>
              </div>
              <div ogDialog [(open)]="innerOpen">
                <dialog ogDialogContent id="inner-sheet">
                  <h2 ogDialogTitle>Nested dialog</h2>
                  <button ogDialogClose autofocus id="inner-close">Close nested dialog</button>
                </dialog>
              </div>
              <button hidden id="show-inner" (click)="innerOpen.set(true)"></button>
              <button hidden id="reopen-root" (click)="reopen(root)"></button>
              <button hidden id="show-popover" (click)="popoverOpen.set(true)"></button>
              <button hidden id="show-tooltip" (click)="tooltipOpen.set(true)"></button>
              <button hidden id="close-side" (click)="open.side.set(false)"></button>
              <button hidden id="up-reopen" (click)="upAction.set('reopen')"></button>
              <button hidden id="up-native-close" (click)="upAction.set('native-close')"></button>
            }
            @for (row of rows; track row) {
              <p>Task {{ row }}</p>
            }
          </div>
        </dialog>
      </div>
    }
    <button hidden id="toggle-second-handle" (click)="secondHandle.set(!secondHandle())"></button>

    <div ogDialog [(open)]="open.host">
      <p><button ogDialogTrigger id="host-trigger">Open Content handle sheet</button></p>
      <output id="host-requested">{{ open.host() }}</output>
      <dialog
        ogDialogContent
        ogDialogSwipeHandle
        direction="inline-end"
        class="side host"
        id="host-sheet"
      >
        <h2 ogDialogTitle>Content handle</h2>
        <button ogDialogClose autofocus id="host-close">Done</button>
      </dialog>
    </div>

    <div ogAlertDialog [(open)]="open.alert" [dismissible]="alertDismissible()">
      <p><button ogDialogTrigger id="alert-trigger">Open alert sheet</button></p>
      <output id="alert-requested">{{ open.alert() }}</output>
      <label>
        <input
          id="alert-dismissible"
          type="checkbox"
          checked
          (change)="alertDismissible.set(!alertDismissible())"
        />
        Alert dismissible
      </label>
      <dialog ogDialogContent class="bottom" id="alert-sheet">
        <header ogDialogSwipeHandle direction="down" id="alert-handle">
          <h2 ogDialogTitle>Discard the draft?</h2>
          <button ogDialogClose autofocus id="alert-close">Keep editing</button>
        </header>
      </dialog>
    </div>

    <div ogDialog [(open)]="open.options">
      <p><button ogDialogTrigger id="options-trigger">Open Options sheet</button></p>
      <output id="options-requested">{{ open.options() }}</output>
      <dialog ogDialogContent class="side" id="options-sheet">
        <header swipeFixedHandle direction="down" id="options-handle">
          <h2 ogDialogTitle>Composer Options</h2>
          <button ogDialogClose autofocus id="options-close">Done</button>
        </header>
      </dialog>
    </div>

    <p><button id="mounted-trigger" (click)="openMounted()">Open mounted sheet</button></p>
    <output id="mounted-resolved">{{ mountedResolved() }}</output>
  `,
  styles: `
    dialog {
      box-sizing: border-box;
      max-width: none;
      max-height: none;
      padding: 0;
      border: 0;
      background: #19212c;
      color: #eef4fa;
    }

    dialog::backdrop {
      background: rgb(0 0 0 / 0.55);
    }

    header {
      min-height: 100px;
      padding: 16px;
      background: #293849;
    }

    [ogDialogSwipeHandle],
    [swipeFixedHandle] {
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
    }

    h2 {
      margin: 0 0 12px;
      font-size: 20px;
    }

    .scroll {
      overflow-y: auto;
      height: calc(100% - 132px);
      padding-inline: 16px;
    }

    .side {
      --edge: 100%;
      inset: 0 0 0 auto;
      margin: 0;
      width: 320px;
      height: 100dvh;
      translate: var(--og-dialog-swipe-x, 0px) 0;
      transition: translate 200ms ease-out;
    }

    .side:dir(rtl) {
      --edge: -100%;
      inset: 0 auto 0 0;
    }

    .side[data-leaving] {
      translate: var(--edge) 0;
      transition-timing-function: ease-in;
    }

    @starting-style {
      .side[open][data-entering] {
        translate: var(--edge) 0;
      }
    }

    .host {
      overflow: hidden;
    }

    #thin-handle {
      height: 16px;
      background: #455e78;
    }

    .bottom {
      inset: auto 0 0;
      margin: 0;
      width: 100%;
      height: 400px;
      translate: 0 var(--og-dialog-swipe-y, 0px);
      transition: translate 200ms ease-out;
    }

    .bottom[data-leaving] {
      animation: bottom-out 200ms ease-in forwards;
    }

    @keyframes bottom-out {
      to {
        translate: 0 100%;
      }
    }

    dialog[data-swiping] {
      transition: none;
    }

    @media (prefers-reduced-motion: reduce) {
      .side,
      .side[data-leaving],
      .bottom,
      .bottom[data-leaving] {
        transition: none;
        animation: none;
      }
    }
  `,
})
export class DialogSwipeFixture {
  readonly sheets: readonly Sheet[] = ["side", "bottom", "thin", "rtl", "local", "conditional"];
  readonly rows = Array.from({ length: 60 }, (_, row) => row + 1);
  readonly open = {
    side: signal(false),
    bottom: signal(false),
    thin: signal(false),
    rtl: signal(false),
    local: signal(false),
    conditional: signal(false),
    host: signal(false),
    alert: signal(false),
    options: signal(false),
  };
  readonly sheetDismissible = signal(true);
  readonly popoverDismissible = signal(true);
  readonly alertDismissible = signal(true);
  readonly popoverOpen = signal(false);
  readonly tooltipOpen = signal(false);
  readonly innerOpen = signal(false);
  readonly secondHandle = signal(false);
  readonly mountedResolved = signal(false);
  /** SW10: what the side handle's own `pointerup` does before the Swipe handle's release. */
  readonly upAction = signal<"none" | "reopen" | "native-close">("none");
  /** SW7 and SW10: every Popover open write, and the side handle's `pointerup` as a marker. */
  readonly popoverWrites: (boolean | string)[] = [];
  readonly #mounted = injectOrigamiDialogOpener(SwipeMountedSheet);

  reopen(root: OrigamiDialog): void {
    root.open.set(false);
    root.open.set(true);
  }

  recordPopover(open: boolean): void {
    this.popoverWrites.push(open);
    Object.assign(window, { popoverWrites: this.popoverWrites });
  }

  handleUp(event: PointerEvent, root: OrigamiDialog): void {
    const action = this.upAction();

    if (action === "none") {
      return;
    }

    this.upAction.set("none");
    this.popoverWrites.push(`${action}:${root.open()}`);
    Object.assign(window, { popoverWrites: this.popoverWrites });

    if (action === "reopen") {
      this.reopen(root);
    } else {
      (event.currentTarget as HTMLElement).closest("dialog")!.close();
    }
  }

  async openMounted(): Promise<void> {
    this.mountedResolved.set(false);

    const ref = this.#mounted.open();

    await ref.closed;

    const present = document.getElementById("mounted-sheet") !== null;

    Object.assign(window, { mountedResolution: { at: performance.now(), present } });
    this.mountedResolved.set(true);
  }
}
