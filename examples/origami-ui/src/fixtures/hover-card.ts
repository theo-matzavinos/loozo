import {
  ApplicationRef,
  Component,
  DOCUMENT,
  Directive,
  ErrorHandler,
  PLATFORM_ID,
  Service,
  inject,
  signal,
  viewChild,
} from "@angular/core";
import type { WritableSignal } from "@angular/core";
import { isPlatformBrowser } from "@angular/common";
import { OrigamiDialog, OrigamiDialogContent } from "@loozo/origami-ui/dialog";
import { OrigamiField, OrigamiFieldControl, OrigamiFieldLabel } from "@loozo/origami-ui/field";
import {
  OrigamiHoverCard,
  OrigamiHoverCardContent,
  OrigamiHoverCardContentOptions,
  OrigamiHoverCardOptions,
  OrigamiHoverCardState,
  OrigamiHoverCardTrigger,
} from "@loozo/origami-ui/hover-card";
import type { OrigamiHoverCardAlign, OrigamiHoverCardSide } from "@loozo/origami-ui/hover-card";
import {
  OrigamiMenu,
  OrigamiMenuContent,
  OrigamiMenuItem,
  OrigamiMenuTrigger,
} from "@loozo/origami-ui/menu";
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

// Hover card cases (HC): the main card on a link in running text, whose Content holds a Follow
// button, a profile link, a nested Menu, a nested Popover and Tooltip, a press stopper, a draggable
// chip and a removable control; an outer Popover whose Content holds a card; a card inside Menu
// Content and inside a Dialog; a card with a Popover root between its root and its Trigger; two
// independent cards; a card whose Trigger is a Field control; a disabled Trigger; a lifecycle card
// whose root and parts can be removed; a composer whose Options a factory replaces; and cards that
// fail to mount. Controls the tests click by script are buttons.

/** One `openChange`, `name:value`, with its time and the type of the event it ran in, or `none`. */
export type HoverCardRecord = {
  readonly name: string;
  readonly open: boolean;
  readonly at: number;
  readonly event: string;
};

/** The hooks the browser tests drive, on `window.hoverCardFixture`. */
export interface HoverCardHooks {
  /** `openChange` records, in order. */
  readonly log: HoverCardRecord[];
  main(state: {
    open?: boolean;
    disabled?: boolean;
    openDelay?: number;
    closeDelay?: number;
    trigger?: boolean;
    removable?: boolean;
  }): void;
  /** Writes the main card's own `open` model, in force at once. */
  mainWrite(open: boolean): void;
  outer(state: {
    open?: boolean;
    anchor?: boolean;
    innerOpen?: boolean;
    innerCloseDelay?: number;
  }): void;
  life(state: { root?: boolean; trigger?: boolean; content?: boolean; open?: boolean }): void;
  /** Writes the factory settings; an explicit `undefined` delay is written as given. */
  factory(
    state: Partial<Record<"open" | "disabled", boolean>> & {
      openDelay?: number | undefined;
      closeDelay?: number | undefined;
    },
  ): void;
  twin(state: { a?: boolean; b?: boolean }): void;
  /** Runs change detection now, as a listener that renders synchronously would. */
  tick(): void;
  /**
   * The errors the fixture's own `ErrorHandler` received, the one the Hover card's timers and
   * document listeners inject; Angular's template listeners report to the application's instead.
   */
  readonly errors: { name: string; message: string }[];
}

declare global {
  interface Window {
    hoverCardFixture?: HoverCardHooks;
  }
}

/** The consumer's writable Options, which the factory root reads. */
@Service({ autoProvided: false })
export class HoverCardFactorySettings implements OrigamiHoverCardOptions {
  readonly open = signal(false);
  readonly disabled = signal(false);
  // Explicit `undefined` from replaced Options is a value the root validates.
  readonly openDelay = signal<number>(120);
  readonly closeDelay = signal<number>(120);
}

/** Records what the Hover card's timers and document listeners report, by error type and message. */
@Service({ autoProvided: false })
export class HoverCardErrors extends ErrorHandler {
  readonly records: { name: string; message: string }[] = [];

  override handleError(error: unknown): void {
    if (error instanceof Error) {
      this.records.push({ name: error.name, message: error.message });
    } else {
      this.records.push({ name: typeof error, message: String(error) });
    }
  }
}

/** A consumer root composing `ogHoverCard` and replacing its Options with the settings. */
@Directive({
  selector: "[factoryHoverCard]",
  exportAs: "factoryHoverCard",
  hostDirectives: [OrigamiHoverCard],
  providers: [OrigamiHoverCardOptions.provideFactory(() => inject(HoverCardFactorySettings))],
})
export class FactoryHoverCard {
  readonly state = inject(OrigamiHoverCardState);
}

/** A consumer Content composing `ogHoverCardContent` with factory Content Options. */
@Directive({
  selector: "[factoryHoverCardContent]",
  hostDirectives: [OrigamiHoverCardContent],
  providers: [
    OrigamiHoverCardContentOptions.provideFactory(() => ({
      id: signal("factory-card"),
      side: signal<OrigamiHoverCardSide>("block-start"),
      align: signal<OrigamiHoverCardAlign>("start"),
      gap: signal(4),
    })),
  ],
})
export class FactoryHoverCardContent {}

@Component({
  selector: "acceptance-hover-card-fixture",
  imports: [
    FactoryHoverCard,
    FactoryHoverCardContent,
    OrigamiDialog,
    OrigamiDialogContent,
    OrigamiField,
    OrigamiFieldControl,
    OrigamiFieldLabel,
    OrigamiHoverCard,
    OrigamiHoverCardContent,
    OrigamiHoverCardTrigger,
    OrigamiMenu,
    OrigamiMenuContent,
    OrigamiMenuItem,
    OrigamiMenuTrigger,
    OrigamiPopover,
    OrigamiPopoverAnchor,
    OrigamiPopoverContent,
    OrigamiPopoverTrigger,
    OrigamiTooltip,
    OrigamiTooltipContent,
    OrigamiTooltipTrigger,
  ],
  providers: [
    HoverCardFactorySettings,
    HoverCardErrors,
    { provide: ErrorHandler, useExisting: HoverCardErrors },
  ],
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach hover card
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>

    <section class="stage" data-testid="main-stage">
      <button type="button" data-testid="before">Before</button>
      <div class="mover" data-testid="mover" (pointermove)="$event.stopPropagation()">
        A widget that stops every pointermove
      </div>
      <p class="text" data-testid="main-text">
        The change was reviewed by
        <span
          ogHoverCard
          #main="ogHoverCard"
          data-testid="main-root"
          [open]="mainOpen()"
          (openChange)="mainOpen.set($event); record('main', $event)"
          [disabled]="mainDisabled()"
          [openDelay]="mainOpenDelay()"
          [closeDelay]="mainCloseDelay()"
        >
          @if (mainTrigger()) {
            <a
              ogHoverCardTrigger
              href="#people-ada"
              id="ada-link"
              class="link"
              data-testid="main-trigger"
              (click)="$event.preventDefault()"
              >&#64;ada</a
            >
          }
          <span
            ogHoverCardContent
            #mainCard="ogHoverCardContent"
            class="card"
            role="dialog"
            aria-labelledby="ada-link"
            data-testid="main-content"
            align="start"
            [gap]="24"
          >
            <span class="name" data-testid="main-name">Ada Lovelace</span>
            <button type="button" data-testid="main-follow">Follow</button>
            <a href="#profile" data-testid="main-profile" (click)="$event.preventDefault()"
              >View profile</a
            >
            <span ogMenu (openChange)="record('main-menu', $event)">
              <button type="button" ogMenuTrigger data-testid="main-menu-trigger">More</button>
              <span ogMenuContent class="menu" data-testid="main-menu-content">
                <button ogMenuItem data-testid="main-menu-item">Mute</button>
              </span>
            </span>
            <span ogPopover (openChange)="record('main-popover', $event)">
              <button
                type="button"
                ogPopoverTrigger
                ogPopoverAnchor
                data-testid="main-popover-trigger"
              >
                Details
              </button>
              <span ogPopoverContent class="menu" data-testid="main-popover-content"
                >Joined 1843</span
              >
            </span>
            <span ogTooltip [openDelay]="0" (openChange)="record('main-tooltip', $event)">
              <button
                type="button"
                ogTooltipTrigger
                aria-label="Verified"
                data-testid="main-tooltip-trigger"
              >
                ✓
              </button>
              <span ogTooltipContent class="tip" data-testid="main-tooltip-content"
                >Verified maintainer</span
              >
            </span>
            <span
              class="stopper"
              data-testid="main-stopper"
              (pointerdown)="$event.stopPropagation()"
              (pointerup)="$event.stopPropagation()"
              >Hold here</span
            >
            <span
              class="chip"
              draggable="true"
              data-testid="main-chip"
              (dragend)="$event.stopPropagation()"
              (drop)="$event.stopPropagation()"
              >Drag me</span
            >
            @if (mainRemovable()) {
              <button type="button" data-testid="main-removable">Dismiss</button>
            }
            <span data-testid="main-card-state">{{ mainCard.state.open() }}</span>
          </span>
        </span>
        and merged on Tuesday after a long discussion about the rendering pipeline.
      </p>
      <output data-testid="main-state">{{ main.state.open() }}</output>
      <input data-testid="outside-input" aria-label="Outside field" />
      <button type="button" data-testid="after">After</button>
    </section>

    <section class="stage" data-testid="outer-stage">
      <span
        ogPopover
        [open]="outerOpen()"
        (openChange)="outerOpen.set($event); record('outer', $event)"
      >
        @if (outerAnchor()) {
          <button type="button" ogPopoverTrigger ogPopoverAnchor data-testid="outer-trigger">
            Reviewers
          </button>
        }
        <span ogPopoverContent class="menu" data-testid="outer-content">
          <span
            ogHoverCard
            [openDelay]="80"
            [closeDelay]="innerCloseDelay()"
            [open]="innerOpen()"
            (openChange)="innerOpen.set($event); record('inner', $event)"
          >
            <a
              ogHoverCardTrigger
              href="#people-grace"
              data-testid="inner-trigger"
              (click)="$event.preventDefault()"
              >&#64;grace</a
            >
            <span
              ogHoverCardContent
              class="card"
              role="group"
              aria-label="Grace Hopper"
              data-testid="inner-content"
              [gap]="8"
            >
              <button type="button" data-testid="inner-follow">Follow</button>
            </span>
          </span>
        </span>
      </span>
    </section>

    <section class="stage" data-testid="menu-stage">
      <span ogMenu (openChange)="record('host-menu', $event)">
        <button type="button" ogMenuTrigger data-testid="host-menu-trigger">Reviewers menu</button>
        <span ogMenuContent class="menu" data-testid="host-menu-content">
          <button ogMenuItem data-testid="host-menu-item">Assign</button>
          <span
            ogHoverCard
            [openDelay]="80"
            [closeDelay]="80"
            (openChange)="record('menu-card', $event)"
          >
            <a
              ogHoverCardTrigger
              href="#people-linus"
              data-testid="menu-card-trigger"
              (click)="$event.preventDefault()"
              >&#64;linus</a
            >
            <span
              ogHoverCardContent
              class="card"
              role="group"
              aria-label="Linus"
              data-testid="menu-card-content"
              side="inline-end"
              [gap]="8"
              >Kernel maintainer</span
            >
          </span>
        </span>
      </span>
    </section>

    <section class="stage" data-testid="between-stage">
      <span ogHoverCard [openDelay]="80" [closeDelay]="80" (openChange)="record('between', $event)">
        <span ogPopover (openChange)="record('between-popover', $event)">
          <a
            ogHoverCardTrigger
            href="#people-margaret"
            data-testid="between-trigger"
            (click)="$event.preventDefault()"
            >&#64;margaret</a
          >
          <button
            type="button"
            ogPopoverTrigger
            ogPopoverAnchor
            data-testid="between-popover-trigger"
          >
            Info
          </button>
          <span ogPopoverContent class="menu" data-testid="between-popover-content">Apollo</span>
        </span>
        <span
          ogHoverCardContent
          class="card"
          role="group"
          aria-label="Margaret Hamilton"
          data-testid="between-content"
          [gap]="8"
          >Flight software</span
        >
      </span>
    </section>

    <section class="stage" data-testid="twin-stage">
      <button type="button" data-testid="twin-before">Before the cards</button>
      <span
        ogHoverCard
        [openDelay]="80"
        [closeDelay]="80"
        [open]="twinA()"
        (openChange)="twinA.set($event); record('twin-a', $event)"
      >
        <a
          ogHoverCardTrigger
          href="#a"
          data-testid="twin-a-trigger"
          (click)="$event.preventDefault()"
          >Card A</a
        >
        <span
          ogHoverCardContent
          class="card"
          role="group"
          aria-label="A"
          data-testid="twin-a-content"
          >First card</span
        >
      </span>
      <span class="spacer"></span>
      <span
        ogHoverCard
        [openDelay]="80"
        [closeDelay]="80"
        [open]="twinB()"
        (openChange)="twinB.set($event); record('twin-b', $event)"
      >
        <a
          ogHoverCardTrigger
          href="#b"
          data-testid="twin-b-trigger"
          (click)="$event.preventDefault()"
          >Card B</a
        >
        <span
          ogHoverCardContent
          class="card"
          role="group"
          aria-label="B"
          data-testid="twin-b-content"
          >Second card</span
        >
      </span>
    </section>

    <section class="stage" data-testid="field-stage">
      <button type="button" data-testid="field-before">Before the field</button>
      <div ogField>
        <label ogFieldLabel>Reviewer</label>
        <span ogHoverCard [openDelay]="80" [closeDelay]="80" (openChange)="record('field', $event)">
          <input ogFieldControl ogHoverCardTrigger data-testid="field-trigger" />
          <span
            ogHoverCardContent
            class="card"
            role="group"
            aria-label="Reviewer details"
            data-testid="field-content"
            >Pick a maintainer</span
          >
        </span>
      </div>
      <span ogHoverCard [openDelay]="80" (openChange)="record('disabled-trigger', $event)">
        <button type="button" ogHoverCardTrigger disabled data-testid="disabled-trigger">
          Unavailable
        </button>
        <span
          ogHoverCardContent
          class="card"
          role="group"
          aria-label="Unavailable"
          data-testid="disabled-trigger-content"
          >Never shown</span
        >
      </span>
    </section>

    <section class="stage" data-testid="life-stage">
      @if (lifeRoot()) {
        <span
          ogHoverCard
          [openDelay]="80"
          [closeDelay]="120"
          [open]="lifeOpen()"
          (openChange)="lifeOpen.set($event); record('life', $event)"
        >
          @if (lifeTrigger()) {
            <a
              ogHoverCardTrigger
              href="#life"
              data-testid="life-trigger"
              (click)="$event.preventDefault()"
              >Lifecycle</a
            >
          }
          @if (lifeContent()) {
            <span
              ogHoverCardContent
              class="card"
              role="group"
              aria-label="Lifecycle"
              data-testid="life-content"
              >Lifecycle card</span
            >
          }
        </span>
      }
    </section>

    <section class="stage" data-testid="factory-stage">
      <span factoryHoverCard #factory="factoryHoverCard">
        <a
          ogHoverCardTrigger
          href="#factory"
          data-testid="factory-trigger"
          (click)="$event.preventDefault()"
          >Factory</a
        >
        <span
          factoryHoverCardContent
          class="card"
          role="group"
          aria-label="Factory"
          data-testid="factory-content"
          >Factory card</span
        >
      </span>
      <output data-testid="factory-state">{{ factory.state.open() }}</output>
    </section>

    <section class="stage" data-testid="dialog-stage">
      <button type="button" data-testid="dialog-open" (click)="dialogOpen.set(true)">
        Open dialog
      </button>
      <div
        ogDialog
        [open]="dialogOpen()"
        (openChange)="dialogOpen.set($event); record('dialog', $event)"
      >
        <dialog ogDialogContent data-testid="dialog" aria-label="Review">
          <p>
            Reviewed by
            <span
              ogHoverCard
              [openDelay]="80"
              [closeDelay]="80"
              (openChange)="record('dialog-card', $event)"
            >
              <a
                ogHoverCardTrigger
                href="#people-barbara"
                data-testid="dialog-card-trigger"
                (click)="$event.preventDefault()"
                >&#64;barbara</a
              >
              <span
                ogHoverCardContent
                class="card"
                role="group"
                aria-label="Barbara Liskov"
                data-testid="dialog-card-content"
                [gap]="8"
                >Substitution</span
              >
            </span>
          </p>
          <button type="button" data-testid="dialog-close" (click)="dialogOpen.set(false)">
            Close
          </button>
        </dialog>
      </div>
    </section>

    <section class="stage" data-testid="errors-stage">
      <button type="button" data-testid="mount-second-trigger" (click)="secondTrigger.set(true)">
        Mount a second Trigger
      </button>
      <button type="button" data-testid="mount-second-content" (click)="secondContent.set(true)">
        Mount a second Content
      </button>
      <span ogHoverCard>
        <a ogHoverCardTrigger href="#e1" data-testid="error-trigger">One</a>
        @if (secondTrigger()) {
          <a ogHoverCardTrigger href="#e2" data-testid="error-trigger-2">Two</a>
        }
      </span>
      <span ogHoverCard>
        <a ogHoverCardTrigger href="#e3">Three</a>
        <span ogHoverCardContent class="card">One</span>
        @if (secondContent()) {
          <span ogHoverCardContent class="card">Two</span>
        }
      </span>
    </section>
  `,
  styles: `
    .stage {
      margin: 24px 32px 180px;
    }

    .mover {
      width: 520px;
      padding: 8px 0;
    }

    .text {
      max-width: 520px;
      line-height: 1.6;
    }

    .card {
      box-sizing: border-box;
      width: 240px;
      padding: 12px;
      border: 1px solid;
      background: Canvas;
    }

    .card:popover-open,
    .menu:popover-open,
    .tip:popover-open {
      display: block;
    }

    .menu {
      padding: 8px;
      border: 1px solid;
      background: Canvas;
    }

    .stopper,
    .chip {
      display: inline-block;
      margin: 4px;
      padding: 4px;
      border: 1px dashed;
    }

    /* No text selection: Firefox holds boundary events back while a selection drag runs. */
    .stopper {
      user-select: none;
      -webkit-user-select: none;
    }

    .spacer {
      display: inline-block;
      width: 280px;
    }
  `,
})
export class HoverCardFixture {
  readonly attached = signal(false);
  readonly mainOpen = signal(false);
  readonly mainDisabled = signal(false);
  readonly mainOpenDelay = signal(200);
  readonly mainCloseDelay = signal(150);
  readonly mainTrigger = signal(true);
  readonly mainRemovable = signal(true);
  readonly outerOpen = signal(false);
  readonly outerAnchor = signal(true);
  readonly innerOpen = signal(false);
  readonly innerCloseDelay = signal(80);
  readonly lifeRoot = signal(true);
  readonly lifeTrigger = signal(true);
  readonly lifeContent = signal(true);
  readonly lifeOpen = signal(false);
  readonly twinA = signal(false);
  readonly twinB = signal(false);
  readonly dialogOpen = signal(false);
  readonly secondTrigger = signal(false);
  readonly secondContent = signal(false);
  readonly main = viewChild.required<OrigamiHoverCard>("main");

  readonly #document = inject(DOCUMENT);
  readonly #application = inject(ApplicationRef);
  readonly #factory = inject(HoverCardFactorySettings);
  readonly #errors = inject(HoverCardErrors);
  readonly #hooks: HoverCardHooks = {
    log: [],
    main: (state) => {
      this.#write(this.mainOpen, state.open);
      this.#write(this.mainDisabled, state.disabled);
      this.#write(this.mainOpenDelay, state.openDelay);
      this.#write(this.mainCloseDelay, state.closeDelay);
      this.#write(this.mainTrigger, state.trigger);
      this.#write(this.mainRemovable, state.removable);
    },
    mainWrite: (open) => {
      this.main().open.set(open);
    },
    outer: (state) => {
      this.#write(this.outerOpen, state.open);
      this.#write(this.outerAnchor, state.anchor);
      this.#write(this.innerOpen, state.innerOpen);
      this.#write(this.innerCloseDelay, state.innerCloseDelay);
    },
    life: (state) => {
      this.#write(this.lifeRoot, state.root);
      this.#write(this.lifeTrigger, state.trigger);
      this.#write(this.lifeContent, state.content);
      this.#write(this.lifeOpen, state.open);
    },
    factory: (state) => {
      this.#write(this.#factory.open, state.open);
      this.#write(this.#factory.disabled, state.disabled);

      if ("openDelay" in state) {
        this.#factory.openDelay.set(state.openDelay as number);
      }

      if ("closeDelay" in state) {
        this.#factory.closeDelay.set(state.closeDelay as number);
      }
    },
    twin: (state) => {
      this.#write(this.twinA, state.a);
      this.#write(this.twinB, state.b);
    },
    tick: () => {
      this.#application.tick();
    },
    errors: this.#errors.records,
  };

  constructor() {
    if (isPlatformBrowser(inject(PLATFORM_ID))) {
      window.hoverCardFixture = this.#hooks;
    }
  }

  protected record(name: string, open: boolean): void {
    const view = this.#document.defaultView;
    // The deprecated global event names the event a listener runs in, in every engine.
    const event = (view as (Window & { event?: Event }) | null)?.event;

    this.#hooks.log.push({
      name,
      open,
      at: view?.performance.now() ?? 0,
      event: event?.type ?? "none",
    });
  }

  #write<T>(target: WritableSignal<T>, value: T | undefined): void {
    if (value !== undefined) {
      target.set(value);
    }
  }
}
