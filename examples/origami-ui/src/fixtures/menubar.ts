import { isPlatformBrowser } from "@angular/common";
import {
  ChangeDetectorRef,
  Component,
  Directive,
  ElementRef,
  PLATFORM_ID,
  computed,
  forwardRef,
  inject,
  signal,
  viewChild,
} from "@angular/core";
import type { WritableSignal } from "@angular/core";
import {
  OrigamiMenu,
  OrigamiMenuContent,
  OrigamiMenuItem,
  OrigamiMenuOptions,
  OrigamiMenuSub,
  OrigamiMenuSubTrigger,
  OrigamiMenuTriggerOptions,
} from "@loozo/origami-ui/menu";
import { OrigamiMenubar, OrigamiMenubarTrigger } from "@loozo/origami-ui/menubar";
import {
  OrigamiPopover,
  OrigamiPopoverAnchor,
  OrigamiPopoverContent,
  OrigamiPopoverTrigger,
} from "@loozo/origami-ui/popover";

/**
 * What a File `openChange` listener does when File closes, set by the browser test before the
 * gesture: nothing, focus the outside field, disable Edit, click Edit and then write Edit's `open`
 * false, click View, close and reopen View, write View open, remove View's Menu or only its
 * trigger, remove File's Menu or only its trigger, move focus to the outside field and back to
 * Edit's trigger, or reopen File itself. Removals render at once.
 */
export type MenubarScenario =
  | "none"
  | "focus-outside"
  | "disable-edit"
  | "click-edit-close-edit"
  | "click-view"
  | "reopen-view"
  | "write-view"
  | "remove-view"
  | "remove-view-trigger"
  | "remove-file"
  | "remove-file-trigger"
  | "bounce-focus"
  | "write-edit"
  | "blur-edit"
  | "reopen-file";

/** The hooks the browser tests drive, on `window.menubarFixture`. */
export interface MenubarHooks {
  scenario: MenubarScenario;
  /** Export's close listener reopens Export once. */
  reopenExport: boolean;
  /** Export's close listener focuses the outside field once. */
  exportFocusOutside: boolean;
  /** Export's close listener focuses Edit's Paste item once. */
  exportFocusPaste: boolean;
  /** Edit's trigger moves its next focus to the outside field, once. */
  redirectEditFocus: boolean;
  /** Edit's trigger writes View open on its next focus, once, without moving focus. */
  writeViewOnEditFocus: boolean;
  /** Edit's trigger moves its next focus to the outside field and back to itself, once. */
  bounceEditFocus: boolean;
  /** Edit's trigger writes Edit's own `open` true on its next focus, once, without moving focus. */
  writeEditOnEditFocus: boolean;
  /** Edit's trigger blurs on its next focus, once, leaving focus on the page. */
  blurEditFocus: boolean;
  /** Every Menu `open` write the listeners saw, as `name:open`, in order. */
  readonly writes: string[];
  /** Every click a trigger's own `(click)` listener saw, by trigger name. */
  readonly clicks: string[];
  write(menu: "file" | "edit" | "view", open: boolean): void;
  edit(state: {
    disabled?: boolean;
    focusable?: boolean;
    hidden?: boolean;
    dir?: string | null;
    rootDisabled?: boolean;
  }): void;
  bar(state: { dir?: string; shifted?: boolean }): void;
  reorder(): void;
  /** Puts every removed Menu and trigger back. */
  restore(): void;
  /** View's requested `open`, its replaced Options' signal. */
  viewOpen(): boolean;
}

declare global {
  interface Window {
    menubarFixture?: MenubarHooks;
  }
}

/** `source` with every `set` and `update` also reported to `record`, synchronously. */
function recorded(
  source: WritableSignal<boolean>,
  record: (open: boolean) => void,
): WritableSignal<boolean> {
  const set = source.set.bind(source);

  source.set = (open: boolean) => {
    record(open);
    set(open);
  };
  source.update = (update: (open: boolean) => boolean) => {
    source.set(update(source()));
  };

  return source;
}

/** Edit's trigger with replaced Options from the fixture's signals, read when a key or the pointer reaches the bar. */
@Directive({
  selector: "button[editTrigger]",
  hostDirectives: [OrigamiMenubarTrigger],
  providers: [
    OrigamiMenuTriggerOptions.provideFactory(() => {
      const fixture = inject(forwardRef(() => MenubarFixture));

      return {
        id: computed(() => "edit-trigger-id"),
        disabled: fixture.editDisabled,
        focusableWhenDisabled: fixture.editFocusable,
      };
    }),
  ],
})
export class EditTrigger {}

/** View's root with replaced Options: its `open` is the fixture's writable signal. */
@Directive({
  selector: "[viewMenu]",
  hostDirectives: [OrigamiMenu],
  providers: [
    OrigamiMenuOptions.provideFactory(() => ({
      open: inject(forwardRef(() => MenubarFixture)).viewOpen,
      disabled: computed(() => false),
    })),
  ],
})
export class ViewMenu {}

/** A composer whose factory Options contradict its exposed `id` and `disabled` inputs. */
@Directive({
  selector: "button[factoryTrigger]",
  hostDirectives: [{ directive: OrigamiMenubarTrigger, inputs: ["id", "disabled"] }],
  providers: [
    OrigamiMenuTriggerOptions.provideFactory(() => ({
      id: computed(() => "factory-trigger-id"),
      disabled: computed(() => false),
      focusableWhenDisabled: computed(() => false),
    })),
  ],
})
export class FactoryTrigger {}

/** A composer whose existing Options contradict its exposed inputs: disabled but focusable. */
@Directive({
  selector: "button[existingTrigger]",
  hostDirectives: [{ directive: OrigamiMenubarTrigger, inputs: ["id", "disabled"] }],
  providers: [OrigamiMenuTriggerOptions.provideExisting(() => ExistingTrigger)],
})
export class ExistingTrigger implements OrigamiMenuTriggerOptions {
  readonly id = computed(() => "existing-trigger-id");
  readonly disabled = computed(() => true);
  readonly focusableWhenDisabled = computed(() => true);
}

/**
 * Menubar (section 40, MB): the editor bar (File with two nested submenus and a disabled one,
 * Edit with replaced trigger Options and a non-dismissible nested Popover, View with replaced root
 * Options), a bar of replaced-Options composers, a single-menu bar, a keyed `@for` bar and an
 * all-disabled bar and a bar whose only reachable trigger is disabled but focusable.
 */
@Component({
  selector: "acceptance-menubar-fixture",
  imports: [
    OrigamiMenubar,
    OrigamiMenubarTrigger,
    OrigamiMenu,
    OrigamiMenuContent,
    OrigamiMenuItem,
    OrigamiMenuSub,
    OrigamiMenuSubTrigger,
    OrigamiPopover,
    OrigamiPopoverTrigger,
    OrigamiPopoverAnchor,
    OrigamiPopoverContent,
    EditTrigger,
    ViewMenu,
    FactoryTrigger,
    ExistingTrigger,
  ],
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach Menubar
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>
    <input data-testid="outside" aria-label="Outside" />
    <button type="button" data-testid="before">Before</button>
    <div
      ogMenubar
      #bar
      aria-label="Editor"
      data-testid="editor"
      class="bar"
      [class.shifted]="shifted()"
      [attr.dir]="barDir()"
    >
      @if (filePresent()) {
        <div ogMenu #fileMenu="ogMenu" (openChange)="fileChanged($event)">
          @if (fileTriggerPresent()) {
            <button ogMenubarTrigger data-testid="file-trigger">File</button>
          }
          <div ogMenuContent class="menu" data-testid="file-content">
            <button ogMenuItem data-testid="file-new">New</button>
            <div ogMenuSub #exportSub="ogMenuSub" (openChange)="exportChanged($event)">
              <button ogMenuSubTrigger data-testid="export-trigger">Export</button>
              <div ogMenuContent class="menu" data-testid="export-content">
                <div ogMenuSub (openChange)="record('format', $event)">
                  <button ogMenuSubTrigger data-testid="format-trigger">Format</button>
                  <div ogMenuContent class="menu" data-testid="format-content">
                    <button ogMenuItem data-testid="format-pdf">PDF</button>
                  </div>
                </div>
              </div>
            </div>
            <div ogMenuSub disabled>
              <button ogMenuSubTrigger data-testid="recent-trigger">Recent</button>
              <div ogMenuContent class="menu" data-testid="recent-content">
                <button ogMenuItem>Draft</button>
              </div>
            </div>
          </div>
        </div>
      }
      <div
        ogMenu
        #editMenu="ogMenu"
        [disabled]="editRootDisabled()"
        (openChange)="record('edit', $event)"
      >
        <button
          editTrigger
          data-testid="edit-trigger"
          [hidden]="editHidden()"
          [attr.dir]="editDir()"
          (focus)="editFocused()"
          (click)="clicked('edit')"
        >
          Edit
        </button>
        <div ogMenuContent class="menu" data-testid="edit-content">
          <button ogMenuItem data-testid="edit-copy">Copy</button>
          <button ogMenuItem data-testid="edit-paste">Paste</button>
          <div ogPopover dismissible="false" data-testid="edit-details-root">
            <button
              ogPopoverTrigger
              ogPopoverAnchor
              tabindex="-1"
              data-testid="edit-details-trigger"
            >
              Details
            </button>
            <div ogPopoverContent class="menu" data-testid="edit-details">Details</div>
          </div>
        </div>
      </div>
      @if (viewPresent()) {
        <div viewMenu>
          @if (viewTriggerPresent()) {
            <button ogMenubarTrigger data-testid="view-trigger">View</button>
          }
          <div ogMenuContent class="menu" data-testid="view-content">
            <button ogMenuItem data-testid="view-zoom">Zoom</button>
          </div>
        </div>
      }
    </div>
    <button type="button" data-testid="after">After</button>

    <div ogMenubar aria-label="Options" data-testid="options" class="bar">
      <div ogMenu>
        <button factoryTrigger id="factory-input-id" disabled data-testid="factory-trigger">
          Factory
        </button>
        <div ogMenuContent class="menu" data-testid="factory-content">
          <button ogMenuItem data-testid="factory-item">Factory item</button>
        </div>
      </div>
      <div ogMenu>
        <button ogMenubarTrigger disabled data-testid="plain-disabled-trigger">Plain</button>
        <div ogMenuContent class="menu">
          <button ogMenuItem>Plain item</button>
        </div>
      </div>
      <div ogMenu>
        <button existingTrigger id="existing-input-id" data-testid="existing-trigger">
          Existing
        </button>
        <div ogMenuContent class="menu" data-testid="existing-content">
          <button ogMenuItem>Existing item</button>
        </div>
      </div>
    </div>

    <div ogMenubar aria-label="Help" data-testid="single" class="bar">
      <div ogMenu (openChange)="record('help', $event)">
        <button ogMenubarTrigger data-testid="help-trigger">Help</button>
        <div ogMenuContent class="menu" data-testid="help-content">
          <button ogMenuItem data-testid="help-about">About</button>
          <button ogMenuItem hidden data-testid="help-hidden">Hidden</button>
        </div>
      </div>
    </div>

    <div ogMenubar aria-label="Ordered" data-testid="ordered" class="bar">
      @for (name of order(); track name) {
        <div ogMenu>
          <button ogMenubarTrigger [attr.data-testid]="'ordered-' + name">{{ name }}</button>
          <div ogMenuContent class="menu">
            <button ogMenuItem [attr.data-testid]="'ordered-' + name + '-item'">
              {{ name }} item
            </button>
          </div>
        </div>
      }
    </div>

    <div ogMenubar aria-label="Disabled" data-testid="all-disabled" class="bar">
      <div ogMenu>
        <button ogMenubarTrigger disabled data-testid="disabled-one">One</button>
        <div ogMenuContent class="menu"><button ogMenuItem>One item</button></div>
      </div>
      <div ogMenu disabled>
        <button ogMenubarTrigger data-testid="disabled-two">Two</button>
        <div ogMenuContent class="menu"><button ogMenuItem>Two item</button></div>
      </div>
    </div>

    <div ogMenubar aria-label="Fallback" data-testid="fallback" class="bar">
      <div ogMenu>
        <button ogMenubarTrigger disabled data-testid="fallback-native">Native</button>
        <div ogMenuContent class="menu"><button ogMenuItem>Native item</button></div>
      </div>
      <div ogMenu>
        <button ogMenubarTrigger disabled focusableWhenDisabled data-testid="fallback-focusable">
          Focusable
        </button>
        <div ogMenuContent class="menu"><button ogMenuItem>Focusable item</button></div>
      </div>
    </div>
  `,
  styles: `
    :host {
      display: block;
      padding: 16px;
    }
    .bar {
      display: flex;
      margin-block: 12px;
    }
    .bar.shifted {
      padding-inline-start: 100px;
    }
    .bar > [ogMenu] > button,
    .bar > [viewMenu] > button {
      inline-size: 100px;
      block-size: 32px;
      margin: 0;
    }
    .menu {
      margin: 0;
      padding: 4px;
      box-sizing: border-box;
      inline-size: 90px;
      color: #e6edf3;
      background: #171b24;
      border: 1px solid #73829d;
    }
    .menu:popover-open {
      display: flex;
      flex-direction: column;
    }
    [role="menuitem"]:focus {
      outline: 2px solid #87d7ff;
    }
  `,
})
export class MenubarFixture {
  readonly attached = signal(false);
  readonly editDisabled = signal(false);
  readonly editFocusable = signal(false);
  readonly editHidden = signal(false);
  readonly editDir = signal<string | null>(null);
  readonly editRootDisabled = signal(false);
  readonly barDir = signal("ltr");
  readonly shifted = signal(false);
  readonly viewOpen: WritableSignal<boolean> = recorded(signal(false), (open) => {
    this.record("view", open);
  });
  readonly filePresent = signal(true);
  readonly fileTriggerPresent = signal(true);
  readonly viewPresent = signal(true);
  readonly viewTriggerPresent = signal(true);
  readonly #changes = inject(ChangeDetectorRef);
  readonly order = signal(["alpha", "beta", "gamma"]);
  private readonly fileMenu = viewChild<OrigamiMenu>("fileMenu");
  private readonly editMenu = viewChild.required<OrigamiMenu>("editMenu");
  private readonly exportSub = viewChild.required<OrigamiMenuSub>("exportSub");
  private readonly bar = viewChild.required("bar", { read: ElementRef });
  readonly #hooks: MenubarHooks = {
    scenario: "none",
    reopenExport: false,
    exportFocusOutside: false,
    exportFocusPaste: false,
    redirectEditFocus: false,
    writeViewOnEditFocus: false,
    bounceEditFocus: false,
    writeEditOnEditFocus: false,
    blurEditFocus: false,
    writes: [],
    clicks: [],
    write: (menu, open) => {
      if (menu === "view") {
        this.viewOpen.set(open);

        return;
      }

      if (menu === "file") {
        this.fileMenu()?.open.set(open);

        return;
      }

      this.editMenu().open.set(open);
    },
    edit: (state) => {
      if (state.disabled !== undefined) {
        this.editDisabled.set(state.disabled);
      }

      if (state.focusable !== undefined) {
        this.editFocusable.set(state.focusable);
      }

      if (state.hidden !== undefined) {
        this.editHidden.set(state.hidden);
      }

      if (state.dir !== undefined) {
        this.editDir.set(state.dir);
      }

      if (state.rootDisabled !== undefined) {
        this.editRootDisabled.set(state.rootDisabled);
      }
    },
    bar: (state) => {
      if (state.dir !== undefined) {
        this.barDir.set(state.dir);
      }

      if (state.shifted !== undefined) {
        this.shifted.set(state.shifted);
      }
    },
    reorder: () => {
      this.order.update((order) => [...order].reverse());
    },
    restore: () => {
      this.filePresent.set(true);
      this.fileTriggerPresent.set(true);
      this.viewPresent.set(true);
      this.viewTriggerPresent.set(true);
    },
    viewOpen: () => this.viewOpen(),
  };

  constructor() {
    if (isPlatformBrowser(inject(PLATFORM_ID))) {
      window.menubarFixture = this.#hooks;
    }
  }

  protected record(name: string, open: boolean): void {
    this.#hooks.writes.push(`${name}:${open}`);
  }

  protected clicked(name: string): void {
    this.#hooks.clicks.push(name);
  }

  protected fileChanged(open: boolean): void {
    this.record("file", open);

    if (open) {
      return;
    }

    const element: HTMLElement = this.bar().nativeElement;
    const scenario = this.#hooks.scenario;

    if (scenario === "focus-outside") {
      element.ownerDocument.querySelector<HTMLElement>("[data-testid='outside']")?.focus();
    } else if (scenario === "disable-edit") {
      this.editDisabled.set(true);
    } else if (scenario === "click-edit-close-edit") {
      element.querySelector<HTMLElement>("[data-testid='edit-trigger']")?.click();
      this.editMenu().open.set(false);
    } else if (scenario === "click-view") {
      element.querySelector<HTMLElement>("[data-testid='view-trigger']")?.click();
    } else if (scenario === "reopen-view") {
      this.viewOpen.set(false);
      this.viewOpen.set(true);
    } else if (scenario === "write-view") {
      this.viewOpen.set(true);
    } else if (scenario === "remove-view") {
      this.viewPresent.set(false);
      this.#changes.detectChanges();
    } else if (scenario === "remove-view-trigger") {
      this.viewTriggerPresent.set(false);
      this.#changes.detectChanges();
    } else if (scenario === "remove-file") {
      this.filePresent.set(false);
      this.#changes.detectChanges();
    } else if (scenario === "remove-file-trigger") {
      this.fileTriggerPresent.set(false);
      this.#changes.detectChanges();
    } else if (scenario === "bounce-focus") {
      element.ownerDocument.querySelector<HTMLElement>("[data-testid='outside']")?.focus();
      element.querySelector<HTMLElement>("[data-testid='edit-trigger']")?.focus();
    } else if (scenario === "blur-edit") {
      element.querySelector<HTMLElement>("[data-testid='edit-trigger']")?.blur();
    } else if (scenario === "write-edit") {
      this.editMenu().open.set(true);
    } else if (scenario === "reopen-file") {
      this.fileMenu()?.open.set(true);
    }
  }

  protected exportChanged(open: boolean): void {
    this.record("export", open);

    if (!open && this.#hooks.exportFocusPaste) {
      this.#hooks.exportFocusPaste = false;
      this.bar().nativeElement.ownerDocument.querySelector("[data-testid='edit-paste']")?.focus();
    }

    if (!open && this.#hooks.exportFocusOutside) {
      this.#hooks.exportFocusOutside = false;
      this.bar().nativeElement.ownerDocument.querySelector("[data-testid='outside']")?.focus();
    }

    if (!open && this.#hooks.reopenExport) {
      this.#hooks.reopenExport = false;
      this.exportSub().open.set(true);
    }
  }

  protected editFocused(): void {
    if (this.#hooks.writeEditOnEditFocus) {
      this.#hooks.writeEditOnEditFocus = false;
      this.editMenu().open.set(true);
    }

    if (this.#hooks.blurEditFocus) {
      this.#hooks.blurEditFocus = false;

      const trigger: HTMLElement | null = this.bar().nativeElement.querySelector(
        "[data-testid='edit-trigger']",
      );

      trigger?.blur();
    }

    if (this.#hooks.bounceEditFocus) {
      this.#hooks.bounceEditFocus = false;

      const document: Document = this.bar().nativeElement.ownerDocument;

      document.querySelector<HTMLElement>("[data-testid='outside']")?.focus();
      document.querySelector<HTMLElement>("[data-testid='edit-trigger']")?.focus();
    }

    if (this.#hooks.writeViewOnEditFocus) {
      this.#hooks.writeViewOnEditFocus = false;
      this.viewOpen.set(true);
    }

    if (!this.#hooks.redirectEditFocus) {
      return;
    }

    this.#hooks.redirectEditFocus = false;
    this.bar().nativeElement.ownerDocument.querySelector("[data-testid='outside']")?.focus();
  }
}
