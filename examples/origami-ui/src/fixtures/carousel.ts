import {
  ChangeDetectorRef,
  Component,
  Directive,
  Injector,
  TemplateRef,
  ViewContainerRef,
  afterEveryRender,
  afterNextRender,
  inject,
  signal,
  viewChild,
} from "@angular/core";
import { ActivatedRoute } from "@angular/router";
import {
  OrigamiCarousel,
  OrigamiCarouselNext,
  OrigamiCarouselOptions,
  OrigamiCarouselPicker,
  OrigamiCarouselPickerItem,
  OrigamiCarouselPrevious,
  OrigamiCarouselRotation,
  OrigamiCarouselSlide,
  OrigamiCarouselState,
  OrigamiCarouselViewport,
} from "@loozo/origami-ui/carousel";

type Hooks = {
  readonly log: string[];
  value(value: string | null): void;
  slides(values: string[]): void;
  show(value: boolean): void;
  interval(value: number | null): void;
  hide(value: boolean): void;
  factory(value: string | null): void;
  /**
   * Once `valueChange d` fires, at that command's render, after the carousel's reconciliation and
   * before the command's render callback: request `zz` and remove `b`.
   */
  arm(): void;
  /** Creates a rotation control in an embedded view and reads `rotating` before its first check. */
  lateRotation(): boolean;
};

declare global {
  interface Window {
    carouselFixture?: Hooks;
  }
}

/**
 * A host-composed consumer: `ogCarousel` through `hostDirectives`, with Options from a factory
 * whose `value` is a plain signal and whose role descriptions are localized. With `caseless`, the
 * signal's equality ignores case, so it rejects the carousel's write of `Y` over `y`.
 */
@Directive({
  selector: "[factoryCarousel]",
  exportAs: "factoryCarousel",
  hostDirectives: [OrigamiCarousel],
  providers: [
    OrigamiCarouselOptions.provideFactory(() => {
      const owner = inject(FactoryCarousel);

      return {
        value: owner.value,
        loop: signal(true).asReadonly(),
        rotationInterval: signal<number | null>(null).asReadonly(),
        roleDescription: signal("Karussell").asReadonly(),
        slideRoleDescription: signal("Folie").asReadonly(),
      };
    }),
  ],
})
export class FactoryCarousel {
  readonly value = signal<string | null>(
    "y",
    inject(ActivatedRoute).snapshot.queryParamMap.has("caseless")
      ? { equal: (a, b) => a?.toLowerCase() === b?.toLowerCase() }
      : undefined,
  );
  readonly state = inject(OrigamiCarouselState);
}

@Component({
  selector: "acceptance-carousel-fixture",
  imports: [
    OrigamiCarousel,
    OrigamiCarouselViewport,
    OrigamiCarouselSlide,
    OrigamiCarouselPrevious,
    OrigamiCarouselNext,
    OrigamiCarouselPicker,
    OrigamiCarouselPickerItem,
    OrigamiCarouselRotation,
    FactoryCarousel,
  ],
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach carousel behavior
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>
    <button id="before" type="button">Before carousel</button>
    <div id="outer" tabindex="-1">
      <div
        id="positioned"
        [class.scaled]="scaled"
        [style.display]="hidden() ? 'none' : null"
        [attr.dir]="geometry === 'inherited' ? 'rtl' : null"
      >
        @if (shown()) {
          <section
            ogCarousel
            #carousel="ogCarousel"
            data-testid="carousel"
            aria-label="Featured products"
            [value]="value()"
            (valueChange)="changed($event)"
            [loop]="loop"
            [rotationInterval]="interval()"
          >
            @if (rotationControl) {
              <button id="rotation" ogCarouselRotation>
                {{ carousel.state.rotating() ? "Stop" : "Start" }} automatic slide show
              </button>
            }
            <ng-template #lateRotation>
              <button id="late-rotation" ogCarouselRotation>Late rotation</button>
            </ng-template>
            <ng-container #lateHost></ng-container>
            <div
              ogCarouselViewport
              data-testid="viewport"
              class="viewport"
              [class.padding]="geometry !== null"
              [class.border]="border"
              [class.margin]="margin"
              [attr.dir]="geometry === 'viewport' ? 'rtl' : null"
            >
              @for (slide of slides(); track slide; let index = $index) {
                <div
                  ogCarouselSlide
                  [value]="slide"
                  [attr.data-slide]="slide"
                  [attr.aria-labelledby]="'title-' + slide"
                  (focusin)="slideFocused(slide, $event)"
                >
                  <a [id]="'link-' + slide" [href]="'#' + slide">
                    <span [id]="'title-' + slide">Product {{ slide }}</span>
                  </a>
                </div>
              }
            </div>
            <button id="previous" ogCarouselPrevious aria-label="Previous slide">‹</button>
            <button id="next" ogCarouselNext aria-label="Next slide">›</button>
            <div ogCarouselPicker data-testid="picker" aria-label="Choose slide">
              @for (slide of slides(); track slide) {
                <button
                  [id]="'pick-' + slide"
                  ogCarouselPickerItem
                  [value]="slide"
                  [attr.aria-label]="'Product ' + slide"
                ></button>
              }
            </div>
            <output id="requested">{{ value() === null ? "(null)" : value() }}</output>
            <output id="state">{{ describe(carousel.state) }}</output>
          </section>
        }
      </div>
    </div>
    <section
      factoryCarousel
      #factory="factoryCarousel"
      data-testid="factory"
      aria-label="Factory carousel"
    >
      <div ogCarouselViewport id="factory-viewport" class="viewport small">
        @for (slide of factorySlides; track slide) {
          <div
            ogCarouselSlide
            [value]="slide"
            [attr.data-slide]="slide"
            [attr.aria-label]="slide"
          ></div>
        }
      </div>
      <button id="factory-next" ogCarouselNext aria-label="Next">›</button>
      <output id="factory-state">{{ describe(factory.state) }}</output>
    </section>
  `,
  styles: `
    :host {
      display: block;
      min-height: 120vh;
    }
    #outer {
      width: 664px;
      overflow: auto;
    }
    #positioned {
      position: relative;
      padding: 18px;
      width: 650px;
    }
    /* An ancestor's scale: rects are rendered px, scroll offsets layout px. */
    #positioned.scaled {
      transform: scale(0.5);
      transform-origin: 0 0;
    }
    .viewport {
      display: flex;
      gap: 12px;
      width: 600px;
      height: 160px;
      scrollbar-width: none;
    }
    .viewport.small {
      width: 300px;
      height: 80px;
    }
    @media (prefers-reduced-motion: no-preference) {
      .viewport {
        scroll-behavior: smooth;
      }
    }
    .viewport.padding {
      scroll-padding-inline-start: 8px;
    }
    .viewport.border {
      border: 5px solid currentColor;
    }
    /* An unsupported layout: c's snap area shifted 40 px back, so the browser stops 40 px short. */
    .viewport.margin [data-slide="c"] {
      scroll-margin-inline-start: 40px;
      scroll-margin-inline-end: -40px;
    }
    [ogCarouselSlide] {
      flex: 0 0 100%;
      display: grid;
      place-items: center;
      background: #19304b;
      color: #f1f5ff;
    }
    [ogCarouselSlide]:nth-child(even) {
      background: #39335d;
    }
    a {
      color: inherit;
    }
  `,
})
export class CarouselFixture {
  readonly #query = inject(ActivatedRoute).snapshot.queryParamMap;
  private readonly factoryCarousel = viewChild.required(FactoryCarousel);
  private readonly carousel = viewChild.required(OrigamiCarousel);
  private readonly lateRotation = viewChild.required<TemplateRef<unknown>>("lateRotation");
  private readonly lateHost = viewChild.required("lateHost", { read: ViewContainerRef });
  protected readonly value = signal<string | null>(this.#query.get("initial") ?? null);
  protected readonly slides = signal(
    this.#query.has("one") ? ["a"] : ["a", "b", "c", "d", "e", "f"],
  );
  protected readonly attached = signal(false);
  protected readonly shown = signal(true);
  protected readonly hidden = signal(this.#query.has("hidden"));
  protected readonly interval = signal(
    this.#query.has("interval") ? Number(this.#query.get("interval")) : null,
  );
  protected readonly loop = this.#query.has("loop");
  protected readonly margin = this.#query.has("margin");
  protected readonly border = this.#query.has("border");
  protected readonly geometry = this.#query.get("geometry");
  protected readonly scaled = this.#query.has("scale");
  readonly #changes = inject(ChangeDetectorRef);
  protected readonly rotationControl = !this.#query.has("noRotation");
  protected readonly factorySlides = this.#query.has("caseless")
    ? ["x", "y", "Y"]
    : ["x", "y", "z"];
  readonly #log: string[] = [];
  readonly #injector = inject(Injector);
  #armOnD = false;
  #armed = false;

  constructor() {
    afterNextRender(() => {
      window.carouselFixture = {
        log: this.#log,
        value: (value) => this.value.set(value),
        slides: (values) => this.slides.set(values),
        show: (value) => this.shown.set(value),
        interval: (value) => this.interval.set(value),
        hide: (value) => this.hidden.set(value),
        factory: (value) => this.factoryCarousel().value.set(value),
        arm: () => {
          this.#armOnD = true;
        },
        lateRotation: () => {
          this.lateHost().createEmbeddedView(this.lateRotation());

          return this.carousel().state.rotating();
        },
      };
      // Registered after the carousel's reconciliation effect, so it runs between that effect and
      // a command's render callback registered later.
      afterEveryRender(
        {
          mixedReadWrite: () => {
            if (!this.#armed) {
              return;
            }

            this.#armed = false;
            this.#log.push("hook");
            this.value.set("zz");
            this.slides.update((slides) => slides.filter((slide) => slide !== "b"));
            this.#changes.detectChanges();
          },
        },
        { injector: this.#injector },
      );
    });
  }

  protected describe(state: OrigamiCarouselState): string {
    return [
      state.value() ?? "null",
      state.index(),
      state.count(),
      `${state.previous() ?? "null"}/${state.next() ?? "null"}`,
      state.moving() ? "moving" : "still",
      state.rotating() ? "rotating" : "stopped",
    ].join(" | ");
  }

  protected changed(value: string | null): void {
    this.#log.push(`valueChange ${value}`);
    this.value.set(value);

    if (this.#armOnD && value === "d") {
      this.#armOnD = false;
      this.#armed = true;
    }

    if (value !== "b") {
      return;
    }

    const reentry = this.#query.get("reentry");

    if (reentry === "value") {
      this.value.set("d");
    } else if (reentry === "remove") {
      this.slides.set(["a", "c", "d", "e", "f"]);
    } else if (reentry === "destroy") {
      this.shown.set(false);
    } else if (reentry === "destroyNow") {
      // Destroyed on the listener's own stack, before the write returns to the carousel.
      this.shown.set(false);
      this.#changes.detectChanges();
    } else if (reentry === "removeNow") {
      // The destination removed on the listener's own stack, before the write returns.
      this.slides.set(["a", "c", "d", "e", "f"]);
      this.#changes.detectChanges();
    } else if (reentry === "focusOutgoing") {
      // A listener that sends focus back into the slide the settle leaves.
      document.querySelector<HTMLElement>('[data-slide="a"]')?.focus({ preventScroll: true });
    } else if (reentry === "focusInside") {
      // A listener that continues in the settled slide.
      document.querySelector<HTMLAnchorElement>("#link-b")?.focus();
    } else if (reentry === "focusOut") {
      // A listener that sends focus elsewhere as the settle's write reaches it.
      document.querySelector<HTMLButtonElement>("#before")?.focus();
    } else if (reentry === "next" || reentry === "pick") {
      // A control pressed from the output listener, as a native settle's write reaches it.
      document.querySelector<HTMLButtonElement>(reentry === "next" ? "#next" : "#pick-d")?.click();
    }
  }

  /** A destination focus handler that starts the next move, for the commit-first rule. */
  protected slideFocused(slide: string, event: FocusEvent): void {
    if (this.#query.get("focusNext") === slide && event.target === event.currentTarget) {
      this.#log.push(`focus ${slide}`);
      document.querySelector<HTMLButtonElement>("#next")?.click();
    }
  }
}
