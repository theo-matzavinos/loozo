import { DOCUMENT, isPlatformBrowser } from "@angular/common";
import {
  ChangeDetectionStrategy,
  Component,
  Directive,
  PLATFORM_ID,
  Service,
  ViewEncapsulation,
  computed,
  forwardRef,
  inject,
  input,
  signal,
} from "@angular/core";
import {
  OrigamiToc,
  OrigamiTocLink,
  OrigamiTocLinkOptions,
  OrigamiTocState,
} from "@loozo/origami-ui/toc";

/** A descendant reading its nearest table of contents State through DI. */
@Directive({
  selector: "[tocStateProbe]",
  host: {
    "data-probe": "",
    "[attr.data-state]": "describe()",
  },
})
export class TocStateProbe {
  readonly state = inject(OrigamiTocState);

  protected describe(): string {
    const current = this.state.current();

    if (current === null) {
      return "null";
    }

    return current;
  }
}

/** A link rendered in a consumer component's own view, under the nearest root outside it. */
@Component({
  selector: "toc-child-entry",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [OrigamiTocLink],
  template: `
    <a [ogTocLink]="heading()" [href]="'toc#' + heading()" [attr.data-testid]="testid()">{{
      heading()
    }}</a>
  `,
})
export class TocChildEntry {
  readonly heading = input.required<string>();
  readonly testid = input.required<string>();
}

/** A consumer link composing the link part, exposing its required `ogTocLink`. */
@Directive({
  selector: "a[appTocEntry]",
  hostDirectives: [{ directive: OrigamiTocLink, inputs: ["ogTocLink"] }],
})
export class AppTocEntry {}

/** A consumer table of contents composing the root and exposing its State. */
@Component({
  selector: "app-toc",
  exportAs: "appToc",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AppTocEntry, TocStateProbe],
  hostDirectives: [OrigamiToc],
  template: `
    <span tocStateProbe data-testid="composer-probe"></span>
    <a appTocEntry ogTocLink="usage" href="toc#usage" data-testid="composer-usage">Usage</a>
    <a appTocEntry ogTocLink="styling" href="toc#styling" data-testid="composer-styling">Styling</a>
  `,
})
export class AppToc {
  readonly state = inject(OrigamiTocState);
}

/** The heading the factory link's Options name, changed at runtime by a control. */
@Service({ autoProvided: false })
export class TocFactoryHeading {
  readonly heading = signal("options");
}

/** A link whose factory Options name a heading over a contradicting exposed input. */
@Directive({
  selector: "a[appFactoryTocLink]",
  hostDirectives: [{ directive: OrigamiTocLink, inputs: ["ogTocLink: decoyHeading"] }],
  providers: [
    OrigamiTocLinkOptions.provideFactory(() => ({ heading: inject(TocFactoryHeading).heading })),
  ],
})
export class AppFactoryTocLink {}

/** An abstract heading source a consumer provides; the link resolves it by `provideExisting`. */
export abstract class TocHeadingSource implements OrigamiTocLinkOptions {
  abstract readonly heading: OrigamiTocLinkOptions["heading"];
}

/** A link whose existing Options, its own heading signal, contradict its exposed input. */
@Directive({
  selector: "a[appExistingTocLink]",
  hostDirectives: [{ directive: OrigamiTocLink, inputs: ["ogTocLink: decoyHeading"] }],
  providers: [
    { provide: TocHeadingSource, useExisting: forwardRef(() => AppExistingTocLink) },
    OrigamiTocLinkOptions.provideExisting(() => TocHeadingSource),
  ],
})
export class AppExistingTocLink implements TocHeadingSource {
  readonly heading = signal("styling");
}

interface TocSection {
  readonly id: string;
  readonly title: string;
  /** The section body's height below its 40 px heading. */
  readonly body: number;
}

/**
 * Eight sections of varied length. With a 600 px viewport and the 80 px padding, the last three
 * (FAQ, Changelog, License) can't reach the line, and Testing, the last reachable heading, sits
 * inside the stretch a sweep over the final overflow would cover.
 */
const sections: readonly TocSection[] = [
  { id: "install", title: "Install", body: 600 },
  { id: "usage", title: "Usage", body: 900 },
  { id: "options", title: "Options", body: 300 },
  { id: "styling", title: "Styling", body: 700 },
  { id: "testing", title: "Testing", body: 60 },
  { id: "faq", title: "FAQ", body: 100 },
  { id: "changelog", title: "Changelog", body: 100 },
  { id: "license", title: "License", body: 140 },
];

interface ControlEntry {
  readonly key: string;
  readonly heading: string;
}

type Hidden = "" | "until-found" | null;

/**
 * `data-client-rendered` is absent in server HTML and set once the browser renders the fixture.
 * The article scrolls the document under a 64 px sticky header with `scroll-padding-top: 80px`;
 * every table of contents and control sits in a fixed column beside it, so neither a mark nor a
 * control moves a heading.
 */
@Component({
  selector: "acceptance-toc-fixture",
  encapsulation: ViewEncapsulation.None,
  imports: [
    OrigamiToc,
    OrigamiTocLink,
    TocStateProbe,
    TocChildEntry,
    AppToc,
    AppFactoryTocLink,
    AppExistingTocLink,
  ],
  providers: [TocFactoryHeading],
  host: { "[attr.data-client-rendered]": "clientRendered" },
  template: `
    <header class="toc-header" data-testid="toc-header">Table of contents fixture</header>
    <main class="toc-article" data-testid="article" [class.toc-margins]="margins()">
      <div class="toc-insert" data-testid="insert" [style.height.px]="inserted()"></div>
      <div class="toc-intro"></div>
      @for (section of sections; track section.id) {
        <section>
          <div
            class="toc-heading-wrap"
            [attr.data-testid]="section.id + '-wrap'"
            [attr.hidden]="wrapperHidden(section.id)"
            [style.zoom]="wrapperZoom(section.id)"
            (beforematch)="revealed(section.id)"
          >
            <h2
              [id]="section.id"
              [attr.data-testid]="section.id + '-heading'"
              [attr.hidden]="headingHidden(section.id)"
              [style.scroll-margin-top.px]="headingMargin(section.id)"
              (beforematch)="revealed(section.id)"
            >
              {{ section.title }}
            </h2>
          </div>
          <div [style.height.px]="section.body"></div>
        </section>
      }
      @if (appendix()) {
        <section>
          <h2 id="appendix" data-testid="appendix-heading">Appendix</h2>
          <div [style.height.px]="100"></div>
        </section>
      }
      <div data-testid="tail" [style.height.px]="tail()"></div>
    </main>

    <aside class="toc-aside" data-testid="aside">
      <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
        Attach table of contents behavior
      </button>
      <output data-testid="fixture-attached">{{ attached() }}</output>

      <nav ogToc #article="ogToc" data-testid="article-toc" aria-label="On this page">
        <span tocStateProbe data-testid="article-probe"></span>
        <ul>
          @for (section of sections; track section.id) {
            <li>
              @if (section.id === "options") {
                <toc-child-entry heading="options" testid="article-options" />
              } @else {
                <a
                  [ogTocLink]="section.id"
                  [href]="'toc#' + section.id"
                  [attr.data-testid]="'article-' + section.id"
                  >{{ section.title }}</a
                >
              }
            </li>
          }
        </ul>
        @if (nestedMounted()) {
          <div ogToc data-testid="nested-toc">
            <span tocStateProbe data-testid="nested-probe"></span>
            <a ogTocLink="usage" href="toc#usage" data-testid="nested-usage">Usage</a>
            <a ogTocLink="styling" href="toc#styling" data-testid="nested-styling">Styling</a>
          </div>
        }
      </nav>
      <output data-testid="article-ref-state">{{ article.state.current() ?? "null" }}</output>

      @if (controlsMounted()) {
        <nav ogToc #controls="ogToc" data-testid="controls-toc" aria-label="Controls">
          <span tocStateProbe data-testid="controls-probe"></span>
          <button
            type="button"
            data-testid="retain-controls-state"
            (click)="retainedState.set(controls.state)"
          >
            Retain the controls root's State
          </button>
          @for (entry of controlEntries(); track entry.key) {
            <a
              [ogTocLink]="entry.heading"
              [href]="'toc#' + entry.heading"
              [attr.data-testid]="'controls-' + entry.key"
              >{{ entry.heading }}</a
            >
          }
          @if (childMounted()) {
            <toc-child-entry [heading]="childHeading()" testid="controls-child" />
          }
        </nav>
      }

      <output data-testid="retained-state">{{ retainedCurrent() }}</output>

      <app-toc #composer="appToc" data-testid="composer" />
      <output data-testid="composer-ref-state">{{ composer.state.current() ?? "null" }}</output>

      <nav ogToc data-testid="factory-toc" aria-label="Factory">
        <span tocStateProbe data-testid="factory-probe"></span>
        <a appFactoryTocLink decoyHeading="install" href="toc#options" data-testid="factory-link"
          >Factory</a
        >
      </nav>

      <nav ogToc data-testid="existing-toc" aria-label="Existing">
        <span tocStateProbe data-testid="existing-probe"></span>
        <a appExistingTocLink decoyHeading="usage" href="toc#styling" data-testid="existing-link"
          >Existing</a
        >
      </nav>

      @if (unrooted()) {
        <a ogTocLink="install" href="toc#install" data-testid="unrooted-link">Unrooted</a>
      }

      <div class="toc-controls">
        <button type="button" data-testid="child-mount" (click)="childMounted.set(true)">
          Mount child link
        </button>
        @for (section of sections; track section.id) {
          <button
            type="button"
            [attr.data-testid]="'child-retarget-' + section.id"
            (click)="childHeading.set(section.id)"
          >
            Child to {{ section.id }}
          </button>
        }
        <button type="button" data-testid="replace-install" (click)="replaceInstall()">
          Replace the install link
        </button>
        <button type="button" data-testid="remove-install" (click)="removeInstall()">
          Remove the install link
        </button>
        <button type="button" data-testid="link-appendix" (click)="linkAppendix()">
          Link the appendix
        </button>
        <button type="button" data-testid="append-appendix" (click)="appendix.set(true)">
          Append the appendix heading
        </button>
        <button type="button" data-testid="controls-unmount" (click)="controlsMounted.set(false)">
          Destroy the controls root
        </button>
        <button
          type="button"
          data-testid="nested-toggle"
          (click)="nestedMounted.set(!nestedMounted())"
        >
          Toggle the nested root
        </button>
        <button type="button" data-testid="unrooted-toggle" (click)="unrooted.set(true)">
          Mount the unrooted link
        </button>
        <button
          type="button"
          data-testid="factory-retarget"
          (click)="factoryHeading.heading.set('testing')"
        >
          Factory to testing
        </button>
        @for (variant of hiding; track variant.label) {
          <button
            type="button"
            [attr.data-testid]="'hide-' + variant.label"
            (click)="hide(variant.wrapper, variant.value)"
          >
            Hide options {{ variant.label }}
          </button>
        }
        <button type="button" data-testid="show-options" (click)="hide(false, null)">
          Show options
        </button>
        <button type="button" data-testid="insert-200" (click)="inserted.set(inserted() + 200)">
          Insert 200 px
        </button>
        <label
          >Insert
          <input
            type="number"
            step="any"
            data-testid="insert-input"
            [value]="inserted()"
            (input)="inserted.set(number($event))"
        /></label>
        <label
          >Tail
          <input
            type="number"
            step="any"
            data-testid="tail-input"
            [value]="tail()"
            (input)="tail.set(number($event))"
        /></label>
        <button type="button" data-testid="margins-on" (click)="margins.set(true)">
          Heading margins 80px
        </button>
        <button type="button" data-testid="zoom-root" (click)="zoomRoot()">Root zoom 1.5</button>
        <button type="button" data-testid="zoom-styling" (click)="zoomStyling()">
          Styling's wrapper zoom 1.5, its margin 40px
        </button>
        <button type="button" data-testid="styling-margin-400" (click)="stylingMargin.set(400)">
          Styling margin 400px
        </button>
        @for (padding of paddings; track padding) {
          <button
            type="button"
            [attr.data-testid]="'padding-' + padding"
            (click)="setPadding(padding)"
          >
            Padding {{ padding }}
          </button>
        }
        <button type="button" data-testid="fix-root" (click)="fixRoot()">Root height 100%</button>
        <button type="button" data-testid="body-padding-20" (click)="padBody()">
          Body top padding 20px
        </button>
        <button type="button" data-testid="fix-sizes" (click)="fixSizes()">
          Root and body at fixed sizes
        </button>
        <button type="button" data-testid="flat" (click)="flatten()">
          Shell without a minimum height
        </button>
      </div>
    </aside>
  `,
  styles: `
    :root {
      scroll-padding-top: 80px;
      overflow-anchor: none;
    }

    .toc-header {
      position: sticky;
      top: 0;
      z-index: 1;
      height: 64px;
      box-sizing: border-box;
      background: #202020;
    }

    .toc-article {
      margin-inline-end: 320px;
    }

    .toc-intro {
      height: 400px;
    }

    .toc-article h2 {
      height: 40px;
      margin: 0;
      overflow: hidden;
      font-size: 20px;
      line-height: 40px;
    }

    .toc-margins h2 {
      scroll-margin-top: 80px;
    }

    .toc-aside {
      position: fixed;
      top: 64px;
      right: 0;
      bottom: 0;
      width: 300px;
      z-index: 2;
      overflow: auto;
      font-size: 12px;
    }

    .toc-aside nav,
    .toc-aside app-toc {
      display: block;
    }

    .toc-controls button {
      display: block;
    }
  `,
})
export class TocFixture {
  readonly clientRendered = isPlatformBrowser(inject(PLATFORM_ID)) || null;
  readonly #document = inject(DOCUMENT);
  readonly attached = signal(false);
  protected readonly sections = sections;
  protected readonly paddings = [
    "80px",
    "12.5%",
    "calc(5% + 50px)",
    "calc(10% - 100px)",
    "auto",
    "1200px",
  ];
  protected readonly hiding = [
    { label: "heading", wrapper: false, value: "" as const },
    { label: "heading-until-found", wrapper: false, value: "until-found" as const },
    { label: "wrapper", wrapper: true, value: "" as const },
    { label: "wrapper-until-found", wrapper: true, value: "until-found" as const },
  ];
  readonly factoryHeading = inject(TocFactoryHeading);
  readonly nestedMounted = signal(true);
  readonly controlsMounted = signal(true);
  /** The controls root's State, kept past the root's destruction to read what it holds. */
  readonly retainedState = signal<OrigamiTocState | null>(null);
  protected readonly retainedCurrent = computed(() => {
    const state = this.retainedState();

    if (state === null) {
      return "none";
    }

    return state.current() ?? "null";
  });
  readonly controlEntries = signal<readonly ControlEntry[]>([
    { key: "i1", heading: "install" },
    { key: "t1", heading: "testing" },
  ]);
  readonly childMounted = signal(false);
  readonly childHeading = signal("options");
  readonly unrooted = signal(false);
  readonly appendix = signal(false);
  readonly margins = signal(false);
  /** Styling's own `scroll-margin-top`: larger than its distance from Options when set. */
  readonly stylingMargin = signal<number | null>(null);
  /** The CSS `zoom` of Styling's heading wrapper, when set. */
  readonly stylingZoom = signal<number | null>(null);
  readonly inserted = signal(0);
  readonly tail = signal(0);
  /** Which of the Options section's heading or wrapper is hidden, and how. */
  readonly optionsHidden = signal<{ wrapper: boolean; value: Hidden }>({
    wrapper: false,
    value: null,
  });

  protected wrapperZoom(id: string): number | null {
    if (id !== "styling") {
      return null;
    }

    return this.stylingZoom();
  }

  protected zoomRoot(): void {
    this.#document.documentElement.style.zoom = "1.5";
  }

  protected zoomStyling(): void {
    this.stylingZoom.set(1.5);
    this.stylingMargin.set(40);
  }

  protected headingMargin(id: string): number | null {
    if (id !== "styling") {
      return null;
    }

    return this.stylingMargin();
  }

  protected headingHidden(id: string): Hidden {
    const hidden = this.optionsHidden();

    if (id !== "options" || hidden.wrapper) {
      return null;
    }

    return hidden.value;
  }

  protected wrapperHidden(id: string): Hidden {
    const hidden = this.optionsHidden();

    if (id !== "options" || !hidden.wrapper) {
      return null;
    }

    return hidden.value;
  }

  /** The browser removed `hidden="until-found"` itself before revealing the match. */
  protected revealed(id: string): void {
    if (id === "options") {
      this.optionsHidden.set({ wrapper: false, value: null });
    }
  }

  protected hide(wrapper: boolean, value: Hidden): void {
    this.optionsHidden.set({ wrapper, value });
  }

  protected replaceInstall(): void {
    const entries: ControlEntry[] = [];

    for (const entry of this.controlEntries()) {
      if (entry.key === "i1") {
        entries.push({ key: "i2", heading: "install" });
      } else {
        entries.push(entry);
      }
    }

    this.controlEntries.set(entries);
  }

  protected removeInstall(): void {
    const entries: ControlEntry[] = [];

    for (const entry of this.controlEntries()) {
      if (entry.heading !== "install") {
        entries.push(entry);
      }
    }

    this.controlEntries.set(entries);
  }

  protected linkAppendix(): void {
    this.controlEntries.set([...this.controlEntries(), { key: "a1", heading: "appendix" }]);
  }

  protected number(event: Event): number {
    if (!(event.target instanceof HTMLInputElement)) {
      throw new Error("Expected a fixture input");
    }

    return event.target.valueAsNumber;
  }

  protected setPadding(padding: string): void {
    this.#document.documentElement.style.scrollPaddingTop = padding;
  }

  protected fixRoot(): void {
    this.#document.documentElement.style.height = "100%";
  }

  /** Moves the article down by growing only the body's padding: its content box keeps its size. */
  protected padBody(): void {
    const body = this.#document.body;
    const padding = Number.parseFloat(getComputedStyle(body).paddingTop);

    body.style.paddingTop = `${padding + 20}px`;
  }

  /**
   * Drops the fixture shell's `min-block-size: 100vh` and the body margin, so a viewport taller
   * than the article leaves the document without a scroll range.
   */
  protected flatten(): void {
    const shell = this.#document.querySelector("setup-readiness");

    if (shell instanceof HTMLElement) {
      shell.style.minBlockSize = "0";
    }

    this.#document.body.style.margin = "0";
  }

  /** Fixes the root and the body at their current sizes, so only the viewport can change. */
  protected fixSizes(): void {
    const root = this.#document.documentElement;
    const body = this.#document.body;

    root.style.height = `${root.scrollHeight}px`;
    body.style.height = `${body.offsetHeight}px`;
  }
}
