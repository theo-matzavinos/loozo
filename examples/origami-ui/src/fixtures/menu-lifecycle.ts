import { Component, DOCUMENT, Directive, inject, signal } from "@angular/core";
import type { WritableSignal } from "@angular/core";
import {
  OrigamiMenu,
  OrigamiMenuContent,
  OrigamiMenuItem,
  OrigamiMenuOptions,
  OrigamiMenuTrigger,
} from "@loozo/origami-ui/menu";

// Menu cases MN9, MN10, MN12 and MN15: openings that haven't reached their item yet, a menu disabled
// while open, a close and reopen written before render and an item that refuses focus.
// Controls the tests click by script are buttons.

/** A consumer root composing `ogMenu` with its own writable Options, which it exposes. */
@Directive({
  selector: "[replacedMenu]",
  exportAs: "replacedMenu",
  hostDirectives: [OrigamiMenu],
  providers: [
    OrigamiMenuOptions.provideFactory(() => ({ open: signal(false), disabled: signal(false) })),
  ],
})
export class ReplacedMenu {
  readonly options = inject(OrigamiMenuOptions);
}

@Component({
  selector: "acceptance-menu-lifecycle",
  imports: [OrigamiMenu, OrigamiMenuTrigger, OrigamiMenuContent, OrigamiMenuItem, ReplacedMenu],
  template: `
    <section>
      <h2>Mounting</h2>
      <div ogMenu #mountingMenu="ogMenu" [(open)]="mountingOpen">
        <button ogMenuTrigger #mountingTrigger data-testid="mounting-trigger">Mounting</button>
        @if (mountingContent()) {
          <div ogMenuContent data-testid="mounting-content" class="menu">
            <button ogMenuItem data-testid="mounting-first">First</button>
            <button ogMenuItem data-testid="mounting-last">Last</button>
          </div>
        }
      </div>
      <output data-testid="mounting-open">{{ mountingOpen() }}</output>
      <button
        type="button"
        data-testid="toggle-mounting-content"
        (click)="mountingContent.set(!mountingContent())"
      >
        Mount or remove Content
      </button>
      <button
        type="button"
        data-testid="reopen-mounting"
        (click)="reopen(mountingMenu.open, mountingContent)"
      >
        Close, reopen and mount Content
      </button>
      <button
        type="button"
        data-testid="escape-reopen-mounting"
        (click)="escapeAndReopen(mountingTrigger, mountingMenu.open, mountingContent)"
      >
        Escape on the Trigger, reopen and mount Content
      </button>
    </section>

    <section>
      <h2>Replaced</h2>
      <div replacedMenu #replaced="replacedMenu">
        <button ogMenuTrigger data-testid="replaced-trigger">Replaced</button>
        @if (replacedContent()) {
          <div ogMenuContent data-testid="replaced-content" class="menu">
            <button ogMenuItem data-testid="replaced-first">First</button>
            <button ogMenuItem data-testid="replaced-last">Last</button>
          </div>
        }
      </div>
      <output data-testid="replaced-open">{{ replaced.options.open() }}</output>
      <button
        type="button"
        data-testid="reopen-replaced"
        (click)="reopen(replaced.options.open, replacedContent)"
      >
        Close, reopen and mount Content
      </button>
    </section>

    <section>
      <h2>Late items</h2>
      <div ogMenu>
        <button ogMenuTrigger data-testid="late-trigger">Late</button>
        <div ogMenuContent data-testid="late-content" class="menu">
          @if (lateItems()) {
            <button ogMenuItem data-testid="late-first">First</button>
            <button ogMenuItem data-testid="late-second">Second</button>
          }
        </div>
      </div>
      @if (elsewhere()) {
        <button type="button" data-testid="elsewhere">Elsewhere</button>
      }
      <button type="button" data-testid="toggle-late-items" (click)="lateItems.set(!lateItems())">
        Mount or remove the items
      </button>
      <button type="button" data-testid="toggle-elsewhere" (click)="elsewhere.set(!elsewhere())">
        Mount or remove Elsewhere
      </button>
    </section>

    <section>
      <h2>Refused</h2>
      <div ogMenu [(open)]="refusedOpen">
        <button ogMenuTrigger data-testid="refused-trigger">Refused</button>
        <div ogMenuContent data-testid="refused-content" class="menu">
          @if (refusedLoaded()) {
            <button ogMenuItem data-testid="refused-loaded">Loaded</button>
          }
          <button ogMenuItem hidden data-testid="refused-hidden">Unavailable until loaded</button>
        </div>
      </div>
      <output data-testid="refused-open">{{ refusedOpen() }}</output>
      <button
        type="button"
        data-testid="toggle-refused-loaded"
        (click)="refusedLoaded.set(!refusedLoaded())"
      >
        Mount or remove the loaded item
      </button>
    </section>

    <section>
      <h2>Disabling</h2>
      <div ogMenu [(open)]="disablingOpen" [disabled]="disablingRoot()">
        <button ogMenuTrigger data-testid="disabling-trigger" [disabled]="disablingTrigger()">
          Disabling
        </button>
        <div ogMenuContent data-testid="disabling-content" class="menu">
          <button ogMenuItem data-testid="disabling-first" (select)="record('first')">First</button>
        </div>
      </div>
      <output data-testid="disabling-open">{{ disablingOpen() }}</output>
      <button
        type="button"
        data-testid="toggle-disabling-root"
        (click)="disablingRoot.set(!disablingRoot())"
      >
        Disable or enable the Menu
      </button>
      <button
        type="button"
        data-testid="toggle-disabling-trigger"
        (click)="disablingTrigger.set(!disablingTrigger())"
      >
        Disable or enable the Trigger
      </button>
    </section>

    <output data-testid="lifecycle-selected">{{ selections().join(",") }}</output>
  `,
  styles: `
    .menu {
      color: inherit;
      background: #222222;
      border: 1px solid #555555;
      padding: 4px;
      min-inline-size: 120px;
    }
    .menu:popover-open {
      display: flex;
      flex-direction: column;
    }
    .menu [role="menuitem"]:focus {
      background: #444466;
      outline: none;
    }
  `,
})
export class MenuLifecycle {
  readonly mountingOpen = signal(false);
  readonly mountingContent = signal(false);
  readonly replacedContent = signal(false);
  readonly lateItems = signal(false);
  readonly elsewhere = signal(true);
  readonly refusedOpen = signal(false);
  readonly refusedLoaded = signal(false);
  readonly disablingOpen = signal(false);
  readonly disablingRoot = signal(false);
  readonly disablingTrigger = signal(false);
  /** `name@testid`: each activated item and what was focused while its `(select)` ran. */
  readonly selections = signal<readonly string[]>([]);

  readonly #document = inject(DOCUMENT);

  /** Writes the effective `open` false and then true and mounts Content, all before any render. */
  protected reopen(open: WritableSignal<boolean>, content: WritableSignal<boolean>): void {
    open.set(false);
    open.set(true);
    content.set(true);
  }

  /** Escape on the Trigger of a menu that isn't presented yet, which closes it, then `reopen`. */
  protected escapeAndReopen(
    trigger: HTMLElement,
    open: WritableSignal<boolean>,
    content: WritableSignal<boolean>,
  ): void {
    trigger.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    open.set(true);
    content.set(true);
  }

  protected record(name: string): void {
    const focused = this.#document.activeElement?.getAttribute("data-testid") ?? "none";

    this.selections.update((selections) => [...selections, `${name}@${focused}`]);
  }
}
