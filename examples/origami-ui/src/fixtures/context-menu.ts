import {
  Component,
  DOCUMENT,
  Directive,
  PLATFORM_ID,
  Service,
  inject,
  signal,
  viewChild,
} from "@angular/core";
import { isPlatformBrowser } from "@angular/common";
import { OrigamiDialog, OrigamiDialogContent } from "@loozo/origami-ui/dialog";
import {
  OrigamiContextMenuTrigger,
  OrigamiMenu,
  OrigamiMenuContent,
  OrigamiMenuItem,
  OrigamiMenuOptions,
  OrigamiMenuState,
  OrigamiMenuSub,
  OrigamiMenuSubTrigger,
  OrigamiMenuTrigger,
} from "@loozo/origami-ui/menu";
import {
  OrigamiPopover,
  OrigamiPopoverAnchor,
  OrigamiPopoverContent,
  OrigamiPopoverTrigger,
} from "@loozo/origami-ui/popover";
import {
  OrigamiQueryField,
  OrigamiQueryFieldContent,
  OrigamiQueryFieldInput,
  OrigamiQueryFieldSuggestion,
} from "@loozo/origami-ui/query-field";
import type { OrigamiQueryAnalysis } from "@loozo/origami-ui/query-field";

// Context menu cases (CM): the canvas area with Node A, Node B (an independent menu whose area
// and Content are authored inside the canvas area), a Popover authored inside the area and an area
// inside the canvas menu's Content; a second area; an ordinary Popover; a Dialog holding an area
// and a Query field; menus that fail to mount; a lifecycle menu whose area and Content can be
// removed or replaced; and a menu whose Options a factory replaces.
// Controls the tests click by script are buttons.

/** The hooks the browser tests drive, on `window.contextMenuFixture`. */
export interface ContextMenuHooks {
  /** `openChange` and `select` records, `name:value`, in order. */
  readonly log: string[];
  /** Focus at each `select`, by test ID. */
  readonly selectFocus: string[];
  /** The canvas menu's requested `open` at each `select`. */
  readonly selectOpen: boolean[];
  /**
   * Runs once, inside the canvas menu's next `openChange(false)`: a close listener's reentrant
   * gesture or write.
   */
  onCanvasClose: (() => void) | null;
  /** While true, every canvas `openChange(false)` writes the menu's own `open` model back to true. */
  refuseCanvasClose: boolean;
  /** Writes the canvas menu's own `open` model, in force at once. */
  canvasWrite(open: boolean): void;
  /** Writes the other area's menu's own `open` model, in force at once. */
  otherWrite(open: boolean): void;
  readonly clicks: string[];
  canvas(state: {
    open?: boolean;
    disabled?: boolean;
    dir?: string | null;
    animate?: boolean;
    nodeBDisabled?: boolean;
    protectedOpen?: boolean;
  }): void;
  dialog(state: { open?: boolean; menuOpen?: boolean }): void;
  /** Writes the Dialog's menu's own `open` model, in force at once, before any render. */
  dialogMenuWrite(open: boolean): void;
  life(state: {
    area?: boolean;
    content?: boolean;
    replaceContent?: boolean;
    open?: boolean;
    disabled?: boolean;
  }): void;
  factory(state: { open?: boolean; disabled?: boolean }): void;
  /** Script writes to the nested areas' outer menu and to the protected Popover in its Content. */
  nest(state: { outer?: boolean; guard?: boolean }): void;
  canvasOpen(): boolean;
}

declare global {
  interface Window {
    contextMenuFixture?: ContextMenuHooks;
  }
}

/** The consumer's writable Options, which the factory root reads. */
@Service({ autoProvided: false })
export class ContextMenuFactorySettings {
  readonly open = signal(false);
  readonly disabled = signal(false);
}

/** A consumer root composing `ogMenu` and replacing its Options with the settings. */
@Directive({
  selector: "[contextFactoryMenu]",
  exportAs: "contextFactoryMenu",
  hostDirectives: [OrigamiMenu],
  providers: [OrigamiMenuOptions.provideFactory(() => inject(ContextMenuFactorySettings))],
})
export class ContextFactoryMenu {
  readonly state = inject(OrigamiMenuState);
}

const suggestions: OrigamiQueryAnalysis = {
  query: "",
  caret: 0,
  tokens: [],
  suggestions: [
    { start: 0, end: 0, insert: "status:" },
    { start: 0, end: 0, insert: "by:" },
  ],
};

@Component({
  selector: "acceptance-context-menu-fixture",
  imports: [
    ContextFactoryMenu,
    OrigamiContextMenuTrigger,
    OrigamiDialog,
    OrigamiDialogContent,
    OrigamiMenu,
    OrigamiMenuContent,
    OrigamiMenuItem,
    OrigamiMenuSub,
    OrigamiMenuSubTrigger,
    OrigamiMenuTrigger,
    OrigamiPopover,
    OrigamiPopoverAnchor,
    OrigamiPopoverContent,
    OrigamiPopoverTrigger,
    OrigamiQueryField,
    OrigamiQueryFieldContent,
    OrigamiQueryFieldInput,
    OrigamiQueryFieldSuggestion,
  ],
  providers: [ContextMenuFactorySettings],
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach context menu
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>
    <input data-testid="outside-input" aria-label="Outside field" />

    <div
      ogMenu
      #canvasMenu="ogMenu"
      [open]="canvasOpen()"
      (openChange)="canvasOpen.set($event); record('canvas', $event); canvasChanged($event)"
      [disabled]="canvasDisabled()"
    >
      <div
        ogContextMenuTrigger
        #canvasArea="ogContextMenuTrigger"
        id="canvas-authored-id"
        class="canvas"
        data-testid="canvas"
        [attr.dir]="canvasDir()"
        (click)="clicked('canvas')"
      >
        <button type="button" data-testid="node-a" (click)="clicked('node-a')">Node A</button>
        <button type="button" data-testid="node-next">Next node</button>
        <div ogMenu [disabled]="nodeBDisabled()" (openChange)="record('node-b', $event)">
          <div ogContextMenuTrigger tabindex="0" class="node-b" data-testid="node-b">Node B</div>
          <div ogMenuContent class="menu" data-testid="node-b-content" aria-label="Node B actions">
            <button ogMenuItem data-testid="node-b-rename" (select)="selected('rename')">
              Rename
            </button>
          </div>
        </div>
        <div ogPopover (openChange)="record('inside', $event)">
          <button
            type="button"
            ogPopoverTrigger
            ogPopoverAnchor
            class="inside-trigger"
            data-testid="inside-trigger"
          >
            Inside Popover
          </button>
          <div ogPopoverContent class="menu" data-testid="inside-content">Inside details</div>
        </div>
        <output data-testid="canvas-state">{{ canvasArea.state.open() }}</output>
      </div>
      <div
        ogMenuContent
        class="menu"
        data-testid="canvas-content"
        aria-label="Canvas actions"
        [attr.data-animate]="canvasAnimate() ? '' : null"
      >
        <button ogMenuItem data-testid="canvas-copy" (select)="selected('copy')">Copy</button>
        <button ogMenuItem data-testid="canvas-paste" (select)="selected('paste')">Paste</button>
        <div ogMenuSub (openChange)="record('arrange', $event)">
          <button ogMenuSubTrigger data-testid="canvas-arrange">Arrange</button>
          <div ogMenuContent class="menu" data-testid="canvas-arrange-content">
            <button ogMenuItem data-testid="canvas-front" (select)="selected('front')">
              Bring to front
            </button>
          </div>
        </div>
        <div ogMenu (openChange)="record('selection', $event)">
          <div ogContextMenuTrigger class="selection" data-testid="selection-area">Selection</div>
          <div
            ogMenuContent
            class="menu"
            data-testid="selection-content"
            aria-label="Selection actions"
          >
            <button ogMenuItem data-testid="selection-inspect" (select)="selected('inspect')">
              Inspect
            </button>
          </div>
        </div>
        <div
          ogPopover
          [open]="protectedOpen()"
          (openChange)="protectedOpen.set($event); record('protected', $event)"
          [dismissible]="false"
        >
          <button
            type="button"
            tabindex="-1"
            ogPopoverTrigger
            ogPopoverAnchor
            data-testid="protected-trigger"
          >
            Pinned
          </button>
          <div ogPopoverContent class="menu" data-testid="protected-content">Pinned details</div>
        </div>
      </div>
    </div>

    <div ogMenu #otherMenu="ogMenu" (openChange)="record('other', $event)">
      <div ogContextMenuTrigger class="other" data-testid="other-area">Other area</div>
      <div ogMenuContent class="menu" data-testid="other-content" aria-label="Other actions">
        <button ogMenuItem data-testid="other-item">Other action</button>
      </div>
    </div>

    <div ogPopover (openChange)="record('ordinary', $event)">
      <button type="button" ogPopoverTrigger ogPopoverAnchor data-testid="ordinary-trigger">
        Ordinary Popover
      </button>
      <div ogPopoverContent class="menu" data-testid="ordinary-content">Ordinary details</div>
    </div>

    <div ogDialog [open]="dialogOpen()" (openChange)="dialogOpen.set($event)">
      <dialog ogDialogContent data-testid="dialog" aria-label="Board">
        <div
          ogMenu
          #dialogMenu="ogMenu"
          [open]="dialogMenuOpen()"
          (openChange)="dialogMenuOpen.set($event); record('dialog-menu', $event)"
        >
          <div ogContextMenuTrigger tabindex="0" class="board" data-testid="dialog-area">Board</div>
          <div ogMenuContent class="menu" data-testid="dialog-content" aria-label="Board actions">
            <button ogMenuItem data-testid="dialog-item">Clear board</button>
          </div>
        </div>
        <div ogQueryField #filter="ogQueryField" [analysis]="analysis">
          <input ogQueryFieldInput data-testid="dialog-query" aria-label="Filter" />
          <div ogQueryFieldContent class="menu" data-testid="dialog-query-content">
            @for (suggestion of filter.state.suggestions(); track $index) {
              <div ogQueryFieldSuggestion [suggestion]="suggestion">{{ suggestion.insert }}</div>
            }
          </div>
        </div>
      </dialog>
    </div>

    <div
      ogMenu
      [open]="lifeOpen()"
      (openChange)="lifeOpen.set($event); record('life', $event)"
      [disabled]="lifeDisabled()"
    >
      @if (lifeArea()) {
        <div ogContextMenuTrigger class="life" data-testid="life-area">Lifecycle area</div>
      }
      @if (lifeContent()) {
        @if (lifeGeneration() % 2 === 0) {
          <div ogMenuContent class="menu" data-testid="life-content" data-animate aria-label="Life">
            <button ogMenuItem data-testid="life-item">Even</button>
          </div>
        } @else {
          <div ogMenuContent class="menu" data-testid="life-content" data-animate aria-label="Life">
            <button ogMenuItem data-testid="life-item">Odd</button>
          </div>
        }
      }
    </div>

    <div contextFactoryMenu #factory="contextFactoryMenu">
      <div
        ogContextMenuTrigger
        tabindex="0"
        class="factory"
        data-testid="factory-area"
        (click)="clicked('factory')"
      >
        Factory area
      </div>
      <div ogMenuContent class="menu" data-testid="factory-content" aria-label="Factory actions">
        <button ogMenuItem data-testid="factory-item">Factory action</button>
      </div>
      <output data-testid="factory-state">{{ factory.state.open() }}</output>
    </div>

    <!-- An ordinary Popover co-applied to the area: the area still anchors its Menu's Popover. -->
    <div ogMenu (openChange)="record('coapplied', $event)">
      <section
        ogContextMenuTrigger
        ogPopover
        (openChange)="record('section-popover', $event)"
        class="factory"
        data-testid="coapplied-area"
      >
        <button type="button" ogPopoverTrigger ogPopoverAnchor data-testid="coapplied-trigger">
          Section info
        </button>
        <div ogPopoverContent class="menu" data-testid="coapplied-popover">Section details</div>
      </section>
      <div ogMenuContent class="menu" data-testid="coapplied-content" aria-label="Section actions">
        <button ogMenuItem data-testid="coapplied-item">Section action</button>
      </div>
    </div>

    <!-- The area on its Menu's own element, its Content inside it. -->
    <div
      ogMenu
      ogContextMenuTrigger
      class="factory"
      data-testid="self-area"
      (openChange)="record('self', $event)"
    >
      Self area
      <div ogMenuContent class="menu" data-testid="self-content" aria-label="Self actions">
        <button ogMenuItem data-testid="self-item">Self action</button>
      </div>
    </div>

    <!--
      Menus on their own areas, one nested in the other outside the outer Content, and a
      dismissible="false" Popover inside the outer Content.
    -->
    <div
      ogMenu
      ogContextMenuTrigger
      class="factory"
      data-testid="nest-outer"
      style="height: auto; padding-block-end: 8px"
      [open]="nestOuter()"
      (openChange)="nestOuter.set($event); record('nest-outer', $event)"
    >
      Outer area
      <div
        ogMenu
        ogContextMenuTrigger
        class="factory"
        data-testid="nest-inner"
        style="width: 200px; height: 40px; margin-inline-start: 48px"
        (openChange)="record('nest-inner', $event)"
      >
        Inner area
        <div ogMenuContent class="menu" data-testid="nest-inner-content" aria-label="Inner actions">
          <button ogMenuItem data-testid="nest-inner-item">Inner action</button>
        </div>
      </div>
      <div ogMenuContent class="menu" data-testid="nest-outer-content" aria-label="Outer actions">
        <button ogMenuItem data-testid="nest-outer-item">Outer action</button>
        <div
          ogPopover
          [dismissible]="false"
          [open]="nestGuard()"
          (openChange)="nestGuard.set($event); record('nest-guard', $event)"
        >
          <button type="button" tabindex="-1" ogPopoverTrigger ogPopoverAnchor>Pinned</button>
          <div ogPopoverContent class="menu" data-testid="nest-guard-content">
            Pinned outer details
          </div>
        </div>
      </div>
    </div>

    <!-- An ordinary Popover between the Menu and its area. -->
    <div ogMenu (openChange)="record('between', $event)">
      <div ogPopover>
        <button type="button" ogPopoverTrigger ogPopoverAnchor data-testid="between-trigger">
          Between
        </button>
        <div ogPopoverContent class="menu" data-testid="between-popover">Between details</div>
        <div ogContextMenuTrigger class="factory" data-testid="between-area">Between area</div>
      </div>
      <div ogMenuContent class="menu" data-testid="between-content" aria-label="Between actions">
        <button ogMenuItem data-testid="between-item">Between action</button>
      </div>
    </div>

    <button type="button" data-testid="mount-area-then-trigger" (click)="areaFirst.set(true)">
      Mount an area, then a Trigger
    </button>
    <button type="button" data-testid="mount-trigger-then-area" (click)="triggerFirst.set(true)">
      Mount a Trigger, then an area
    </button>
    <button type="button" data-testid="mount-sub-area" (click)="subArea.set(true)">
      Mount an area under a Sub
    </button>
    @if (areaFirst()) {
      <div ogMenu>
        <div ogContextMenuTrigger>Area first</div>
        <button ogMenuTrigger>Trigger second</button>
        <div ogMenuContent aria-label="Two openers"><button ogMenuItem>Item</button></div>
      </div>
    }
    @if (triggerFirst()) {
      <div ogMenu>
        <button ogMenuTrigger>Trigger first</button>
        <div ogContextMenuTrigger>Area second</div>
        <div ogMenuContent aria-label="Two openers"><button ogMenuItem>Item</button></div>
      </div>
    }
    @if (subArea()) {
      <div ogMenu>
        <button ogMenuTrigger>Root</button>
        <div ogMenuContent>
          <div ogMenuSub>
            <div ogContextMenuTrigger>Sub area</div>
            <div ogMenuContent><button ogMenuItem>Item</button></div>
          </div>
        </div>
      </div>
    }
    <div class="spacer"></div>
  `,
  styles: `
    :host {
      display: block;
    }
    .canvas {
      position: relative;
      box-sizing: border-box;
      width: 760px;
      height: 520px;
      padding: 16px;
      border: 1px solid;
      user-select: none;
      -webkit-touch-callout: none;
    }
    .node-b {
      position: absolute;
      top: 60px;
      right: 40px;
      width: 160px;
      height: 80px;
      border: 1px solid;
    }
    .inside-trigger {
      position: absolute;
      bottom: 24px;
      left: 16px;
    }
    .other,
    .life,
    .factory,
    .board {
      box-sizing: border-box;
      width: 300px;
      height: 80px;
      margin-block: 8px;
      border: 1px solid;
      user-select: none;
    }
    .selection {
      padding: 6px;
      border: 1px dashed;
    }
    .menu {
      box-sizing: border-box;
      width: 160px;
      margin: 0;
      padding: 4px;
      border: 1px solid;
      background: Canvas;
      color: CanvasText;
    }
    .menu:not(:popover-open) {
      display: none;
    }
    .menu[data-animate][data-leaving] {
      animation: context-menu-exit 300ms linear both;
    }
    @keyframes context-menu-exit {
      from {
        opacity: 1;
      }
      to {
        opacity: 0;
      }
    }
    [ogMenuItem],
    [ogMenuSubTrigger] {
      display: block;
      width: 100%;
      text-align: start;
    }
    .spacer {
      height: 1600px;
    }
  `,
})
export class ContextMenuFixture {
  readonly attached = signal(false);
  readonly canvasOpen = signal(false);
  readonly canvasDisabled = signal(false);
  readonly canvasDir = signal<string | null>(null);
  readonly canvasAnimate = signal(false);
  readonly nodeBDisabled = signal(false);
  readonly dialogOpen = signal(false);
  readonly dialogMenuOpen = signal(false);
  readonly lifeArea = signal(true);
  readonly lifeContent = signal(true);
  readonly lifeGeneration = signal(0);
  readonly lifeOpen = signal(false);
  readonly lifeDisabled = signal(false);
  readonly areaFirst = signal(false);
  readonly triggerFirst = signal(false);
  readonly subArea = signal(false);
  readonly analysis = suggestions;
  readonly dialogMenu = viewChild.required<OrigamiMenu>("dialogMenu");
  readonly canvasMenu = viewChild.required<OrigamiMenu>("canvasMenu");
  readonly otherMenu = viewChild.required<OrigamiMenu>("otherMenu");
  readonly protectedOpen = signal(false);
  readonly nestOuter = signal(false);
  readonly nestGuard = signal(false);

  readonly #document = inject(DOCUMENT);
  readonly #factory = inject(ContextMenuFactorySettings);
  readonly #hooks: ContextMenuHooks = {
    log: [],
    selectFocus: [],
    selectOpen: [],
    onCanvasClose: null,
    refuseCanvasClose: false,
    clicks: [],
    canvas: (state) => {
      if (state.open !== undefined) {
        this.canvasOpen.set(state.open);
      }

      if (state.disabled !== undefined) {
        this.canvasDisabled.set(state.disabled);
      }

      if (state.dir !== undefined) {
        this.canvasDir.set(state.dir);
      }

      if (state.animate !== undefined) {
        this.canvasAnimate.set(state.animate);
      }

      if (state.protectedOpen !== undefined) {
        this.protectedOpen.set(state.protectedOpen);
      }

      if (state.nodeBDisabled !== undefined) {
        this.nodeBDisabled.set(state.nodeBDisabled);
      }
    },
    dialog: (state) => {
      if (state.open !== undefined) {
        this.dialogOpen.set(state.open);
      }

      if (state.menuOpen !== undefined) {
        this.dialogMenuOpen.set(state.menuOpen);
      }
    },
    dialogMenuWrite: (open) => {
      this.dialogMenu().open.set(open);
    },
    life: (state) => {
      if (state.area !== undefined) {
        this.lifeArea.set(state.area);
      }

      if (state.content !== undefined) {
        this.lifeContent.set(state.content);
      }

      if (state.replaceContent === true) {
        this.lifeGeneration.update((generation) => generation + 1);
      }

      if (state.open !== undefined) {
        this.lifeOpen.set(state.open);
      }

      if (state.disabled !== undefined) {
        this.lifeDisabled.set(state.disabled);
      }
    },
    factory: (state) => {
      if (state.open !== undefined) {
        this.#factory.open.set(state.open);
      }

      if (state.disabled !== undefined) {
        this.#factory.disabled.set(state.disabled);
      }
    },
    nest: (state) => {
      if (state.outer !== undefined) {
        this.nestOuter.set(state.outer);
      }

      if (state.guard !== undefined) {
        this.nestGuard.set(state.guard);
      }
    },
    canvasOpen: () => this.canvasOpen(),
    canvasWrite: (open) => {
      this.canvasMenu().open.set(open);
    },
    otherWrite: (open) => {
      this.otherMenu().open.set(open);
    },
  };

  constructor() {
    if (isPlatformBrowser(inject(PLATFORM_ID))) {
      window.contextMenuFixture = this.#hooks;
    }
  }

  protected record(name: string, open: boolean): void {
    this.#hooks.log.push(`${name}:${open}`);
  }

  /** The canvas menu's `openChange`: a close runs the armed listener, or is refused. */
  protected canvasChanged(open: boolean): void {
    if (open) {
      return;
    }

    const listener = this.#hooks.onCanvasClose;

    this.#hooks.onCanvasClose = null;
    listener?.();

    if (this.#hooks.refuseCanvasClose) {
      this.canvasMenu().open.set(true);
    }
  }

  protected clicked(name: string): void {
    this.#hooks.clicks.push(name);
  }

  protected selected(name: string): void {
    const focused = this.#document.activeElement;
    let id = "";

    if (focused instanceof HTMLElement) {
      id = focused.dataset["testid"] ?? focused.localName;
    }

    this.#hooks.log.push(`select:${name}`);
    this.#hooks.selectFocus.push(id);
    this.#hooks.selectOpen.push(this.canvasMenu().open());
  }
}
