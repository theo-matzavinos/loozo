import {
  Component,
  DestroyRef,
  Directive,
  ElementRef,
  EnvironmentInjector,
  Service,
  afterEveryRender,
  afterNextRender,
  inject,
  input,
  signal,
} from "@angular/core";
import {
  OrigamiPopover,
  OrigamiPopoverOptions,
  OrigamiPopoverState,
  OrigamiPopoverTrigger,
  OrigamiPopoverAnchor,
  OrigamiPopoverContent,
  OrigamiPopoverContentOptions,
  OrigamiPopoverContentState,
  type OrigamiPopoverSide,
  type OrigamiPopoverAlign,
} from "@loozo/origami-ui/popover";
import { OrigamiPresenceState } from "@loozo/origami-ui/presence";

/** Consumer-authored styles and read-only native callback observations for one client-mounted Popover. */
@Service({ autoProvided: false })
export class PresentationSettings {
  readonly open = signal(false);
  readonly disabled = signal(false);
  readonly dismissible = signal(true);
  readonly side = signal<OrigamiPopoverSide>("block-end");
  readonly align = signal<OrigamiPopoverAlign>("start");
  readonly gap = signal(8);
  readonly anchorMounted = signal(true);
  readonly opacity = signal("0.8");
  readonly pointerEvents = signal<string | null>(null);
  readonly cancelOpening = signal(false);
  readonly scriptEntrance = signal(false);
  readonly showCapture = signal("");
  readonly focusCapture = signal("");
  readonly shows = signal(0);
  readonly hides = signal(0);
  readonly live = signal("initial");
}

function captureCallbackStyles(content: HTMLElement, event: Event, settings: PresentationSettings) {
  const computed = getComputedStyle(content);

  return JSON.stringify({
    computedOpacity: computed.opacity,
    computedPointer: computed.pointerEvents,
    boundOpacity: settings.opacity(),
    boundPointer: settings.pointerEvents(),
    trusted: event.isTrusted,
    native: content.matches(":popover-open"),
  });
}

@Directive({
  selector: "[presentationRoot]",
  exportAs: "presentationRoot",
  hostDirectives: [{ directive: OrigamiPopover, outputs: ["openChange: unusedOpenChange"] }],
  providers: [
    PresentationSettings,
    OrigamiPopoverOptions.provideFactory(() => inject(PresentationSettings)),
  ],
})
export class PresentationRoot {
  readonly settings = inject(PresentationSettings);
  readonly state = inject(OrigamiPopoverState);

  /** Genuine native beforetoggle on the authored Content host. */
  native(event: Event): void {
    if (!(event instanceof ToggleEvent) || !(event.currentTarget instanceof HTMLElement)) {
      throw new Error("Expected a native ToggleEvent on the authored Content host");
    }

    if (event.newState !== "open") {
      this.settings.hides.update((value) => value + 1);

      return;
    }

    const content = event.currentTarget;

    this.settings.shows.update((value) => value + 1);
    this.settings.showCapture.set(captureCallbackStyles(content, event, this.settings));

    if (this.settings.scriptEntrance()) {
      this.settings.scriptEntrance.set(false);
      // Consumer script motion is not tied to the entering marker or the host's display,
      // so it outlives both when the activation is suppressed.
      content.animate([{ outlineColor: "#3a3a3a" }, { outlineColor: "#aaaaaa" }], {
        id: "script-entrance",
        duration: 800,
      });
    }

    if (this.settings.cancelOpening()) {
      event.preventDefault();
    }
  }

  /** Genuine native autofocus on a Content child. */
  focus(event: FocusEvent): void {
    if (!(event.currentTarget instanceof HTMLElement)) {
      throw new Error("Expected the native autofocus target");
    }

    const content = event.currentTarget.closest("section");

    if (content === null) {
      throw new Error("Expected the authored Content ancestor");
    }

    this.settings.focusCapture.set(captureCallbackStyles(content, event, this.settings));
  }
}

@Directive({
  selector: "[presentationContent]",
  exportAs: "presentationContent",
  hostDirectives: [OrigamiPopoverContent],
  providers: [OrigamiPopoverContentOptions.provideExisting(() => PresentationContent)],
  host: { "[attr.data-phase]": "phase()" },
})
export class PresentationContent implements OrigamiPopoverContentOptions {
  readonly #settings = inject(PresentationSettings);
  readonly id = input("presentation-content-id");
  readonly side = this.#settings.side;
  readonly align = this.#settings.align;
  readonly gap = this.#settings.gap;
  readonly state = inject(OrigamiPopoverContentState);
  readonly phase = inject(OrigamiPresenceState).phase;
}

/** Client-mounted on demand, so ordinary Popover cases never share its page state. */
@Component({
  selector: "acceptance-popover-presentation",
  imports: [PresentationRoot, PresentationContent, OrigamiPopoverTrigger, OrigamiPopoverAnchor],
  template: `
    <div presentationRoot #root="presentationRoot" (unusedOpenChange)="unused.update(increment)">
      <div class="journal">
        <output data-testid="presentation-intent">{{ root.state.open() }}</output>
        <output data-testid="presentation-shows">{{ root.settings.shows() }}</output>
        <output data-testid="presentation-hides">{{ root.settings.hides() }}</output>
        <output data-testid="presentation-unused">{{ unused() }}</output>
        <output data-testid="presentation-show-capture">{{ root.settings.showCapture() }}</output>
        <output data-testid="presentation-focus-capture">{{ root.settings.focusCapture() }}</output>
      </div>
      <div class="controls">
        <button
          type="button"
          data-testid="presentation-open"
          (click)="root.settings.open.set(true)"
        >
          Open from Options
        </button>
        <button
          type="button"
          data-testid="presentation-close"
          (click)="root.settings.open.set(false)"
        >
          Close from Options
        </button>
        <button
          type="button"
          data-testid="presentation-restore-anchor"
          (click)="root.settings.anchorMounted.set(true)"
        >
          Restore Anchor
        </button>
        <button
          type="button"
          data-testid="presentation-cancel-show"
          (click)="root.settings.cancelOpening.set(true)"
        >
          Cancel next show
        </button>
        <button
          type="button"
          data-testid="presentation-arm-script-entrance"
          (click)="root.settings.scriptEntrance.set(true)"
        >
          Script entrance on next show
        </button>
        <button
          type="button"
          data-testid="presentation-important-opacity"
          (click)="root.settings.opacity.set('0.8 !important')"
        >
          Important opacity
        </button>
        <button
          type="button"
          data-testid="presentation-normal-opacity"
          (click)="root.settings.opacity.set('0.6')"
        >
          Normal opacity
        </button>
        <button
          type="button"
          data-testid="presentation-collision-baseline"
          (click)="
            root.settings.opacity.set('0.8 !important');
            root.settings.pointerEvents.set('auto !important')
          "
        >
          Important baseline
        </button>
        <button type="button" data-testid="presentation-arm-axes" (click)="armAxesChanges()">
          Change Anchor axes before reveal
        </button>
        <button
          type="button"
          data-testid="presentation-place-settle"
          (click)="placeThenSettle(root.settings, 'block-start', 'end', 12)"
        >
          Logical placement, then settle after the position READ
        </button>
        <button
          type="button"
          data-testid="presentation-default-place-settle"
          (click)="placeThenSettle(root.settings, 'block-end', 'start', 8)"
        >
          Default placement, then settle after the position READ
        </button>
      </div>
      <div class="outer" data-testid="presentation-outer">
        <div class="inner" data-testid="presentation-inner">
          @if (root.settings.anchorMounted()) {
            <button ogPopoverTrigger ogPopoverAnchor data-testid="presentation-trigger">
              Presentation Trigger and Anchor
            </button>
          }
          <section
            presentationContent
            #content="presentationContent"
            role="group"
            aria-label="Presentation tasks"
            class="surface motion"
            data-testid="presentation-content"
            style="--consumer-visual: preserved"
            [style.opacity]="root.settings.opacity()"
            [style.pointer-events]="root.settings.pointerEvents()"
            (beforetoggle)="root.native($event)"
          >
            @if (content.state.open()) {
              <input
                autofocus
                data-testid="presentation-autofocus"
                aria-label="Presentation autofocus"
                (focus)="root.focus($event)"
              />
              <p data-testid="presentation-live">{{ root.settings.live() }}</p>
              <button
                type="button"
                data-testid="presentation-live-change"
                (click)="root.settings.live.set('updated')"
              >
                Live update
              </button>
              <button
                type="button"
                data-testid="presentation-place"
                (click)="
                  root.settings.side.set('inline-end');
                  root.settings.align.set('end');
                  root.settings.gap.set(12)
                "
              >
                Logical placement
              </button>
              <button
                type="button"
                data-testid="presentation-remove-anchor"
                (click)="root.settings.anchorMounted.set(false)"
              >
                Unmount required Anchor
              </button>
            }
          </section>
          <div class="space" aria-hidden="true"></div>
        </div>
      </div>
    </div>
  `,
  styles: `
    :host {
      position: fixed;
      inset-block-start: 16px;
      inset-inline-end: 16px;
      z-index: 5;
      inline-size: 460px;
      padding: 8px;
      color-scheme: dark;
      background: #151515;
      color: #eee;
      border: 1px solid #555;
    }
    .journal output {
      display: block;
      max-inline-size: 440px;
      overflow: hidden;
      white-space: nowrap;
      font-size: 10px;
    }
    .controls button {
      margin: 2px;
      font-size: 11px;
    }
    .outer {
      inline-size: 420px;
      block-size: 200px;
      overflow: auto;
      transform: translateZ(0);
      border: 1px solid #777;
    }
    .inner {
      inline-size: 560px;
      block-size: 400px;
      overflow: auto;
      padding: 16px;
      box-sizing: border-box;
    }
    .space {
      inline-size: 700px;
      block-size: 500px;
    }
    .surface {
      inline-size: 220px;
      block-size: 160px;
      box-sizing: border-box;
      margin: 0;
      padding: 8px;
      border: 1px solid #aaa;
      background: #242424;
      color: #eee;
      overflow: auto;
    }
    .surface:popover-open {
      display: grid;
      gap: 3px;
    }
    /* Paint-only finite motion: no geometry or opacity contribution. */
    .motion[data-entering] {
      animation: presentation-enter 800ms linear;
    }
    .motion[data-leaving] {
      animation: presentation-leave 800ms linear;
    }
    @keyframes presentation-enter {
      from {
        background-color: #3a3a3a;
      }
      to {
        background-color: #242424;
      }
    }
    @keyframes presentation-leave {
      from {
        background-color: #242424;
      }
      to {
        background-color: #3a3a3a;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .motion {
        animation: none !important;
      }
    }
  `,
})
export class PopoverPresentation {
  readonly unused = signal(0);
  readonly increment = (value: number): number => value + 1;
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #environment = inject(EnvironmentInjector);
  #axesChanges = 0;
  #recordingFirstVisible = false;
  #axesJournal: object[] = [];

  constructor() {
    // An environment-scoped hook joins the render sequence at registration, ahead of the
    // Popover owners in this view, whose hooks join when the view first refreshes.
    // Each phase therefore runs this consumer first.
    const hooks = afterEveryRender(
      {
        earlyRead: () => this.#changeAxesBeforeReveal(),
        read: () => this.#recordFirstVisible(),
      },
      { injector: this.#environment },
    );

    inject(DestroyRef).onDestroy(() => hooks.destroy());
  }

  /** Arms three Anchor direction changes and a record of the first visible presentation. */
  armAxesChanges(): void {
    this.#axesChanges = 3;
    this.#recordingFirstVisible = true;
    this.#axesJournal = [];
    this.#host.removeAttribute("data-axes-changes");
    this.#host.removeAttribute("data-first-visible");
  }

  /**
   * Changes the placement, then finishes the Content's finite host animations from a READ hook
   * registered now. It joins the render sequence after the Popover owners, so in the next render
   * it runs after their READ, which starts the position calculation for this change, and before
   * any later WRITE can commit that position. The host records what this READ saw.
   */
  placeThenSettle(
    settings: PresentationSettings,
    side: OrigamiPopoverSide,
    align: OrigamiPopoverAlign,
    gap: number,
  ): void {
    settings.side.set(side);
    settings.align.set(align);
    settings.gap.set(gap);
    this.#host.removeAttribute("data-settle-read");
    afterNextRender(
      { read: () => this.#settleAfterPositionRead() },
      { injector: this.#environment },
    );
  }

  #settleAfterPositionRead(): void {
    const content = this.#part("presentation-content");

    if (content === null) {
      throw new Error("Expected the authored Content host");
    }

    const finite: Animation[] = [];

    for (const animation of content.getAnimations()) {
      const end = Number(animation.effect?.getComputedTiming().endTime);

      if (Number.isFinite(end)) {
        finite.push(animation);
      }
    }

    this.#host.setAttribute(
      "data-settle-read",
      JSON.stringify({
        phase: content.getAttribute("data-phase"),
        entering: content.hasAttribute("data-entering"),
        leaving: content.hasAttribute("data-leaving"),
        left: content.style.getPropertyValue("left"),
        top: content.style.getPropertyValue("top"),
        finished: finite.length,
      }),
    );

    for (const animation of finite) {
      animation.finish();
    }
  }

  #part(testId: string): HTMLElement | null {
    const part = this.#host.querySelector(`[data-testid="${testId}"]`);

    if (part instanceof HTMLElement) {
      return part;
    }

    return null;
  }

  /**
   * Before any owner's earlyRead in a render whose Content shows the entering marker (its
   * coordinate result arrived) while still transparent (not yet revealed), flip the Anchor's
   * direction directly: no signal, Options or box change. Repeating it in consecutive such
   * renders lands at least one change on a render whose result is still ready, however
   * autoUpdate's initial observer callbacks interleave.
   */
  #changeAxesBeforeReveal(): void {
    const content = this.#part("presentation-content");
    const anchor = this.#part("presentation-trigger");

    if (this.#axesChanges === 0 || content === null || anchor === null) {
      return;
    }

    if (!content.hasAttribute("data-entering") || getComputedStyle(content).opacity !== "0") {
      return;
    }

    let direction = "rtl";

    if (getComputedStyle(anchor).direction === "rtl") {
      direction = "ltr";
    }

    this.#axesChanges -= 1;
    anchor.style.direction = direction;
    this.#axesJournal.push({ direction, native: content.matches(":popover-open") });
    this.#host.setAttribute("data-axes-changes", JSON.stringify(this.#axesJournal));
  }

  /** After every WRITE, before any owner's READ: the presentation at the moment opacity suppression is released. */
  #recordFirstVisible(): void {
    const content = this.#part("presentation-content");
    const anchor = this.#part("presentation-trigger");

    if (!this.#recordingFirstVisible || content === null || anchor === null) {
      return;
    }

    const computed = getComputedStyle(content);

    if (!content.matches(":popover-open") || Number(computed.opacity) === 0) {
      return;
    }

    const rect = content.getBoundingClientRect();
    const anchorRect = anchor.getBoundingClientRect();

    this.#recordingFirstVisible = false;
    this.#host.setAttribute(
      "data-first-visible",
      JSON.stringify({
        opacity: computed.opacity,
        anchorDirection: getComputedStyle(anchor).direction,
        left: rect.left,
        right: rect.right,
        top: rect.top,
        anchorLeft: anchorRect.left,
        anchorRight: anchorRect.right,
        anchorBottom: anchorRect.bottom,
      }),
    );
  }
}
