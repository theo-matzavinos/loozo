import {
  ApplicationRef,
  Component,
  Directive,
  ErrorHandler,
  PLATFORM_ID,
  Service,
  inject,
  signal,
} from "@angular/core";
import { isPlatformBrowser } from "@angular/common";
import {
  OrigamiDialog,
  OrigamiDialogContent,
  OrigamiDialogTrigger,
} from "@loozo/origami-ui/dialog";
import {
  OrigamiNavigationMenu,
  OrigamiNavigationMenuItem,
  OrigamiNavigationMenuItemOptions,
  OrigamiNavigationMenuLink,
  OrigamiNavigationMenuOptions,
  OrigamiNavigationMenuPanel,
  OrigamiNavigationMenuPanelOptions,
  OrigamiNavigationMenuState,
  OrigamiNavigationMenuTrigger,
  OrigamiNavigationMenuTriggerOptions,
} from "@loozo/origami-ui/navigation-menu";
import {
  OrigamiPopover,
  OrigamiPopoverAnchor,
  OrigamiPopoverContent,
  OrigamiPopoverTrigger,
} from "@loozo/origami-ui/popover";

// Navigation menu cases (NV): the main header navigation with a disclosure item whose panel holds
// links, a hybrid item (a link and its own disclosure button), a plain link item and a disabled
// item; a composer whose root Options a factory replaces; and a lifecycle menu whose root and
// parts can be removed, or mount a second Trigger or Panel. Controls the tests click by script are
// buttons.

/** The hooks the browser tests drive, on `window.navigationMenuFixture`. */
export interface NavigationMenuHooks {
  /** The main root's `valueChange` emissions, `null` written as `-`. */
  readonly log: string[];
  main(state: {
    disabled?: boolean;
    exit?: boolean;
    automation?: boolean;
    /** Products' Trigger writes the root `value` to `docs` through its model when it takes focus. */
    focusSwitch?: boolean;
    /** Docs' Trigger is not rendered (`display: none`), so it can't take focus. */
    docsTriggerHidden?: boolean;
    motionExit?: boolean;
    openDelay?: number;
    closeDelay?: number;
  }): void;
  /** Writes the main root's own `value` model, in force at once. */
  write(value: string | null): void;
  /** Writes the factory composer's `value` signal. */
  factory(value: string | null): void;
  /** Writes the factory Item's `disabled` signal. */
  factoryItemDisabled(disabled: boolean): void;
  /** Writes the Dialog nav's own `value` model, in force at once. */
  dialogNav(value: string | null): void;
  /** Writes the factory composer's `openDelay` and `closeDelay` signals. */
  factoryDelays(openDelay: number, closeDelay: number): void;
  life(state: {
    root?: boolean;
    item?: boolean;
    trigger?: boolean;
    panel?: boolean;
    value?: string | null;
    openDelay?: number;
  }): void;
  /** Runs change detection now. */
  tick(): void;
  /** The errors the fixture's own `ErrorHandler` received, by type and message. */
  readonly errors: { name: string; message: string }[];
}

declare global {
  interface Window {
    navigationMenuFixture?: NavigationMenuHooks;
  }
}

/** The consumer's writable Options, which the factory root reads. */
@Service({ autoProvided: false })
export class NavigationMenuFactorySettings implements OrigamiNavigationMenuOptions {
  readonly value = signal<string | null>(null);
  readonly openDelay = signal(120);
  readonly closeDelay = signal(120);
  /** The factory Item's Options, which its composer's factory reads. */
  readonly itemValue = signal("three");
  readonly itemDisabled = signal(false);
}

/** Records what reaches the application's `ErrorHandler`, by error type and message. */
@Service({ autoProvided: false })
export class NavigationMenuErrors extends ErrorHandler {
  readonly records: { name: string; message: string }[] = [];

  override handleError(error: unknown): void {
    if (error instanceof Error) {
      this.records.push({ name: error.name, message: error.message });
    } else {
      this.records.push({ name: typeof error, message: String(error) });
    }
  }
}

/** A composer through `hostDirectives` whose root Options a factory over its own signals replaces. */
@Directive({
  selector: "[factoryNavigationMenu]",
  exportAs: "factoryNavigationMenu",
  // The unused model's output is exposed so the fixture can record that it never emits.
  hostDirectives: [{ directive: OrigamiNavigationMenu, outputs: ["valueChange"] }],
  providers: [
    OrigamiNavigationMenuOptions.provideFactory(() => inject(NavigationMenuFactorySettings)),
  ],
})
export class FactoryNavigationMenu {
  readonly state = inject(OrigamiNavigationMenuState);
}

/** An Item composer whose Options a factory over the fixture's signals replaces. */
@Directive({
  selector: "[factoryNavigationMenuItem]",
  hostDirectives: [OrigamiNavigationMenuItem],
  providers: [
    OrigamiNavigationMenuItemOptions.provideFactory(() => {
      const settings = inject(NavigationMenuFactorySettings);

      return { value: settings.itemValue, disabled: settings.itemDisabled };
    }),
  ],
})
export class FactoryNavigationMenuItem {}

/** A Trigger composer with factory Options: a fixed id, focusable while disabled. */
@Directive({
  selector: "button[factoryNavigationMenuTrigger]",
  hostDirectives: [OrigamiNavigationMenuTrigger],
  providers: [
    OrigamiNavigationMenuTriggerOptions.provideFactory(() => ({
      id: signal("factory-three-trigger"),
      focusableWhenDisabled: signal(true),
    })),
  ],
})
export class FactoryNavigationMenuTrigger {}

/** A Panel composer with factory Options: a fixed id. */
@Directive({
  selector: "[factoryNavigationMenuPanel]",
  hostDirectives: [OrigamiNavigationMenuPanel],
  providers: [
    OrigamiNavigationMenuPanelOptions.provideFactory(() => ({ id: signal("factory-three-panel") })),
  ],
})
export class FactoryNavigationMenuPanel {}

@Component({
  selector: "acceptance-navigation-menu-fixture",
  imports: [
    FactoryNavigationMenu,
    FactoryNavigationMenuItem,
    FactoryNavigationMenuPanel,
    FactoryNavigationMenuTrigger,
    OrigamiDialog,
    OrigamiDialogContent,
    OrigamiDialogTrigger,
    OrigamiNavigationMenu,
    OrigamiNavigationMenuItem,
    OrigamiNavigationMenuLink,
    OrigamiNavigationMenuPanel,
    OrigamiNavigationMenuTrigger,
    OrigamiPopover,
    OrigamiPopoverAnchor,
    OrigamiPopoverContent,
    OrigamiPopoverTrigger,
  ],
  providers: [
    NavigationMenuFactorySettings,
    NavigationMenuErrors,
    { provide: ErrorHandler, useExisting: NavigationMenuErrors },
  ],
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach navigation menu
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>

    <header class="header" data-testid="main-stage">
      <button type="button" data-testid="before">Before navigation</button>
      <nav
        ogNavigationMenu
        #main="ogNavigationMenu"
        aria-label="Main"
        data-testid="main-root"
        [(value)]="mainValue"
        (valueChange)="log($event)"
        [openDelay]="mainOpenDelay()"
        [closeDelay]="mainCloseDelay()"
      >
        <ul class="items">
          <li ogNavigationMenuItem value="products" data-testid="products-item">
            <!-- No type attribute: the composed Button supplies type="button". -->
            <button
              ogNavigationMenuTrigger
              class="trigger"
              data-testid="products-trigger"
              (focus)="switchOnFocus(main)"
            >
              Products
            </button>
            <div
              ogNavigationMenuPanel
              class="panel"
              data-testid="products-panel"
              [class.exit]="mainExit()"
              [class.motion-exit]="mainMotionExit()"
            >
              <a
                ogNavigationMenuLink
                href="#analytics"
                data-testid="analytics"
                (click)="follow($event)"
                >Analytics</a
              >
              <span ogPopover>
                <button
                  ogPopoverTrigger
                  ogPopoverAnchor
                  type="button"
                  data-testid="details-trigger"
                >
                  Details
                </button>
                <span
                  ogPopoverContent
                  class="popover"
                  role="dialog"
                  aria-label="Details"
                  data-testid="details"
                >
                  <button type="button" data-testid="details-action">More</button>
                </span>
              </span>
              @if (mainAutomation()) {
                <a
                  ogNavigationMenuLink
                  href="#automation"
                  data-testid="automation"
                  (click)="follow($event)"
                  >Automation</a
                >
              }
              <a
                ogNavigationMenuLink
                href="#integrations"
                data-testid="integrations"
                (click)="follow($event)"
                >Integrations</a
              >
            </div>
          </li>
          <li ogNavigationMenuItem value="docs" class="hybrid" data-testid="docs-item">
            <a
              ogNavigationMenuLink
              href="#docs"
              class="link"
              data-testid="docs-link"
              (click)="follow($event)"
              >Docs</a
            >
            <button
              type="button"
              ogNavigationMenuTrigger
              class="trigger narrow"
              aria-label="More Docs pages"
              data-testid="docs-trigger"
              [style.display]="mainDocsTriggerHidden() ? 'none' : null"
            >
              ▾
            </button>
            <div ogNavigationMenuPanel class="panel" data-testid="docs-panel">
              <a
                ogNavigationMenuLink
                href="#tutorials"
                data-testid="tutorials"
                (click)="follow($event)"
                >Tutorials</a
              >
              <a
                ogNavigationMenuLink
                href="#reference"
                data-testid="reference"
                (click)="follow($event)"
                >Reference</a
              >
              <input
                form="docs-search-form"
                required
                aria-label="Search docs"
                data-testid="docs-search"
              />
            </div>
          </li>
          <li>
            <a href="#pricing" class="link" data-testid="pricing" (click)="follow($event)"
              >Pricing</a
            >
          </li>
          <li
            ogNavigationMenuItem
            value="company"
            [disabled]="mainDisabled()"
            data-testid="company-item"
          >
            <button
              type="button"
              ogNavigationMenuTrigger
              class="trigger"
              data-testid="company-trigger"
              [focusableWhenDisabled]="true"
            >
              Company
            </button>
            <div ogNavigationMenuPanel class="panel" data-testid="company-panel">
              <a ogNavigationMenuLink href="#about" data-testid="about" (click)="follow($event)"
                >About</a
              >
            </div>
          </li>
        </ul>
      </nav>
      <button type="button" data-testid="after">After navigation</button>
      <button type="button" data-testid="close-by-application" (click)="mainValue.set(null)">
        Close by the application
      </button>
      <button type="button" data-testid="remove-automation" (click)="mainAutomation.set(false)">
        Remove Automation
      </button>
    </header>
    <!-- Below the header, so no click aimed through a panel can submit it. -->
    <form id="docs-search-form" (submit)="$event.preventDefault()">
      <button data-testid="docs-search-submit">Search</button>
    </form>
    <output data-testid="main-value">{{ main.state.value() ?? "none" }}</output>
    <output data-testid="main-followed">{{ followed() }}</output>

    <section class="header">
      <nav
        factoryNavigationMenu
        #factory="factoryNavigationMenu"
        aria-label="Factory"
        data-testid="factory-root"
        (valueChange)="factoryOutputs.set(factoryOutputs() + 1)"
      >
        <ul class="items">
          <li ogNavigationMenuItem value="one">
            <button type="button" ogNavigationMenuTrigger class="trigger" data-testid="factory-one">
              One
            </button>
            <div ogNavigationMenuPanel class="panel" data-testid="factory-one-panel">
              Factory one
            </div>
          </li>
          <li ogNavigationMenuItem value="two">
            <button type="button" ogNavigationMenuTrigger class="trigger" data-testid="factory-two">
              Two
            </button>
            <div ogNavigationMenuPanel class="panel" data-testid="factory-two-panel">
              Factory two
            </div>
          </li>
          <li factoryNavigationMenuItem data-testid="factory-three-item">
            <button factoryNavigationMenuTrigger class="trigger" data-testid="factory-three">
              Three
            </button>
            <div factoryNavigationMenuPanel class="panel" data-testid="factory-three-panel">
              Factory three
            </div>
          </li>
        </ul>
      </nav>
      <output data-testid="factory-value">{{ factory.state.value() ?? "none" }}</output>
      <output data-testid="factory-outputs">{{ factoryOutputs() }}</output>
    </section>

    <section class="header">
      <div ogDialog>
        <button type="button" ogDialogTrigger data-testid="dialog-trigger">Open dialog</button>
        <dialog ogDialogContent aria-label="Dialog navigation" data-testid="dialog">
          <nav
            ogNavigationMenu
            aria-label="In dialog"
            class="dialog-nav"
            [(value)]="dialogNavValue"
          >
            <ul class="items">
              <li ogNavigationMenuItem value="inside">
                <button
                  type="button"
                  ogNavigationMenuTrigger
                  class="trigger"
                  data-testid="dialog-nav-trigger"
                >
                  Inside
                </button>
                <div ogNavigationMenuPanel class="panel" data-testid="dialog-nav-panel">
                  <a
                    ogNavigationMenuLink
                    href="#inside"
                    data-testid="dialog-nav-link"
                    (click)="follow($event)"
                    >Inside link</a
                  >
                  <!-- A finite exit: the leaving Content stays natively open, and inert. -->
                  <span ogPopover>
                    <button
                      ogPopoverTrigger
                      ogPopoverAnchor
                      type="button"
                      data-testid="dialog-details-trigger"
                    >
                      Details
                    </button>
                    <span
                      ogPopoverContent
                      class="popover exit"
                      role="dialog"
                      aria-label="Inside details"
                      data-testid="dialog-details"
                    >
                      <button type="button" data-testid="dialog-details-action">More</button>
                    </span>
                  </span>
                </div>
              </li>
            </ul>
          </nav>
          <!-- Focused when the Dialog opens, so an item requested before stays open. -->
          <button type="button" data-testid="dialog-sibling" autofocus>Beside the nav</button>
        </dialog>
      </div>
    </section>

    <section class="header">
      @if (lifeRoot()) {
        <nav
          ogNavigationMenu
          aria-label="Lifecycle"
          data-testid="life-root"
          [(value)]="lifeValue"
          [openDelay]="lifeOpenDelay()"
        >
          <ul class="items">
            @if (lifeItem()) {
              <li ogNavigationMenuItem value="life" data-testid="life-item">
                @if (lifeTrigger()) {
                  <button
                    type="button"
                    ogNavigationMenuTrigger
                    class="trigger"
                    data-testid="life-trigger"
                  >
                    Life
                  </button>
                }
                @if (lifeSecondTrigger()) {
                  <button
                    type="button"
                    ogNavigationMenuTrigger
                    class="trigger"
                    data-testid="life-second-trigger"
                  >
                    Second
                  </button>
                }
                @if (lifePanel()) {
                  <div ogNavigationMenuPanel class="panel" data-testid="life-panel">
                    <a
                      ogNavigationMenuLink
                      href="#life"
                      data-testid="life-link"
                      (click)="follow($event)"
                      >Life link</a
                    >
                  </div>
                }
                @if (lifeSecondPanel()) {
                  <div ogNavigationMenuPanel class="panel" data-testid="life-second-panel">
                    Second
                  </div>
                }
              </li>
            }
            <!-- At the row's far end: removing the parts before it never moves it under the pointer. -->
            <li ogNavigationMenuItem value="life-b" class="far">
              <button
                type="button"
                ogNavigationMenuTrigger
                class="trigger"
                data-testid="life-b-trigger"
              >
                Other
              </button>
              <div ogNavigationMenuPanel class="panel" data-testid="life-b-panel">Other panel</div>
            </li>
          </ul>
        </nav>
      }
      <output data-testid="life-value">{{ lifeValue() ?? "none" }}</output>
      <button
        type="button"
        data-testid="mount-second-trigger"
        (click)="lifeSecondTrigger.set(true)"
      >
        Mount a second Trigger
      </button>
      <button type="button" data-testid="mount-second-panel" (click)="lifeSecondPanel.set(true)">
        Mount a second Panel
      </button>
    </section>
  `,
  styles: `
    :host {
      display: block;
    }

    .header {
      position: relative;
      min-height: 240px;
      padding: 16px;
    }

    nav {
      display: block;
      width: 600px;
    }

    .items {
      position: relative;
      display: flex;
      gap: 4px;
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .items > li {
      display: flex;
    }

    .trigger,
    .link {
      box-sizing: border-box;
      width: 110px;
      height: 44px;
      padding: 8px;
      font: inherit;
    }

    .narrow {
      width: 44px;
    }

    .far {
      margin-inline-start: auto;
    }

    .link {
      display: grid;
      align-items: center;
      width: 80px;
    }

    /* 34px below the Triggers: the hover corridor from one Trigger crosses the next one's lower part. */
    .panel {
      position: absolute;
      top: 78px;
      inset-inline-start: 0;
      box-sizing: border-box;
      width: 560px;
      height: 120px;
      padding: 16px;
      border: 1px solid;
      background: Canvas;
      z-index: 1;
    }

    .panel:not([hidden]) {
      display: flex;
      align-items: flex-start;
      gap: 12px;
    }

    .panel a {
      padding: 8px;
    }

    .popover {
      box-sizing: border-box;
      width: 160px;
      padding: 8px;
      border: 1px solid;
      background: Canvas;
    }

    .popover:popover-open {
      display: block;
    }

    .dialog-nav {
      position: relative;
      width: 480px;
      min-height: 200px;
    }

    .exit[data-leaving] {
      animation: navigation-menu-leave 2000ms linear;
    }

    /* How a consumer usually writes an exit: motion only for those who haven't asked for less. */
    @media (prefers-reduced-motion: no-preference) {
      .motion-exit[data-leaving] {
        animation: navigation-menu-leave 2000ms linear;
      }
    }

    @keyframes navigation-menu-leave {
      to {
        opacity: 0.4;
      }
    }
  `,
})
export class NavigationMenuFixture {
  readonly attached = signal(false);
  readonly mainValue = signal<string | null>(null);
  readonly mainDisabled = signal(false);
  readonly mainExit = signal(false);
  readonly mainMotionExit = signal(false);
  readonly mainAutomation = signal(true);
  readonly mainFocusSwitch = signal(false);
  readonly mainDocsTriggerHidden = signal(false);
  readonly mainOpenDelay = signal(200);
  readonly mainCloseDelay = signal(150);
  readonly followed = signal("");
  readonly factoryOutputs = signal(0);
  readonly lifeRoot = signal(true);
  readonly lifeItem = signal(true);
  readonly lifeTrigger = signal(true);
  readonly lifePanel = signal(true);
  readonly lifeSecondTrigger = signal(false);
  readonly lifeSecondPanel = signal(false);
  readonly lifeValue = signal<string | null>(null);
  readonly lifeOpenDelay = signal(200);
  readonly dialogNavValue = signal<string | null>(null);

  readonly #application = inject(ApplicationRef);
  readonly #settings = inject(NavigationMenuFactorySettings);
  readonly #errors = inject(NavigationMenuErrors);
  readonly #hooks: NavigationMenuHooks = {
    log: [],
    main: (state) => {
      if (state.disabled !== undefined) {
        this.mainDisabled.set(state.disabled);
      }

      if (state.exit !== undefined) {
        this.mainExit.set(state.exit);
      }

      if (state.automation !== undefined) {
        this.mainAutomation.set(state.automation);
      }

      if (state.focusSwitch !== undefined) {
        this.mainFocusSwitch.set(state.focusSwitch);
      }

      if (state.docsTriggerHidden !== undefined) {
        this.mainDocsTriggerHidden.set(state.docsTriggerHidden);
      }

      if (state.motionExit !== undefined) {
        this.mainMotionExit.set(state.motionExit);
      }

      if (state.openDelay !== undefined) {
        this.mainOpenDelay.set(state.openDelay);
      }

      if (state.closeDelay !== undefined) {
        this.mainCloseDelay.set(state.closeDelay);
      }

      this.#application.tick();
    },
    write: (value) => {
      this.mainValue.set(value);
    },
    factory: (value) => {
      this.#settings.value.set(value);
    },
    factoryItemDisabled: (disabled) => {
      this.#settings.itemDisabled.set(disabled);
    },
    dialogNav: (value) => {
      this.dialogNavValue.set(value);
    },
    factoryDelays: (openDelay, closeDelay) => {
      this.#settings.openDelay.set(openDelay);
      this.#settings.closeDelay.set(closeDelay);
    },
    life: (state) => {
      if (state.root !== undefined) {
        this.lifeRoot.set(state.root);
      }

      if (state.item !== undefined) {
        this.lifeItem.set(state.item);
      }

      if (state.trigger !== undefined) {
        this.lifeTrigger.set(state.trigger);
      }

      if (state.panel !== undefined) {
        this.lifePanel.set(state.panel);
      }

      if (state.openDelay !== undefined) {
        this.lifeOpenDelay.set(state.openDelay);
      }

      if (state.value !== undefined) {
        this.lifeValue.set(state.value);
      }

      this.#application.tick();
    },
    tick: () => this.#application.tick(),
    errors: this.#errors.records,
  };

  constructor() {
    if (isPlatformBrowser(inject(PLATFORM_ID))) {
      window.navigationMenuFixture = this.#hooks;
    }
  }

  protected log(value: string | null): void {
    this.#hooks.log.push(value ?? "-");
  }

  /** Products' Trigger focus, while switched on: a synchronous write through the root's model. */
  protected switchOnFocus(nav: OrigamiNavigationMenu): void {
    if (this.mainFocusSwitch()) {
      nav.value.set("docs");
    }
  }

  /** A link's click, as an in-place router navigation: the page and header stay. */
  protected follow(event: MouseEvent): void {
    event.preventDefault();
    // The value at the click: a Link's own close comes on a later task.
    const name = (event.currentTarget as HTMLElement).dataset["testid"] ?? "";

    this.followed.set(`${name}@${this.mainValue() ?? "none"}`);
  }
}
