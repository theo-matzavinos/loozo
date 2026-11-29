import { DOCUMENT, isPlatformBrowser } from "@angular/common";
import {
  Component,
  Directive,
  PLATFORM_ID,
  ViewEncapsulation,
  inject,
  signal,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { NavigationEnd, Router, RouterLink } from "@angular/router";
import { filter } from "rxjs";
import { OrigamiToc, OrigamiTocLink, OrigamiTocState } from "@loozo/origami-ui/toc";

/**
 * A dormancy marker the fixture owns: `data-block-hydrated` is absent in server HTML and in a
 * still-dehydrated block, and set once the element's block renders in the browser.
 */
@Directive({
  selector: "[tocBlockHydrated]",
  host: { "[attr.data-block-hydrated]": "browser" },
})
export class TocBlockHydrated {
  protected readonly browser = isPlatformBrowser(inject(PLATFORM_ID)) || null;
}

/** A descendant reading its nearest table of contents State through DI. */
@Directive({
  selector: "[tocBlockProbe]",
  host: { "[attr.data-state]": "describe()" },
})
export class TocBlockProbe {
  readonly state = inject(OrigamiTocState);

  protected describe(): string {
    const current = this.state.current();

    if (current === null) {
      return "null";
    }

    return current;
  }
}

const sections = [
  { id: "alpha", title: "Alpha" },
  { id: "beta", title: "Beta" },
  { id: "gamma", title: "Gamma" },
  { id: "delta", title: "Delta" },
];

/**
 * TC11: a root in the route component whose links sit in their own
 * `@defer (hydrate on interaction)` blocks; a root in its own block; a root in its own block whose
 * link sits in a child block; a root in the route component with a link to a heading rendered in
 * a block of the article; and a plain `href` link and a `RouterLink` link to fragments in their own
 * blocks. Each `on interaction` block holds a button that hydrates it without navigating. The
 * plain link's block hydrates when the route component says so: Angular annotates a dormant
 * `hydrate on interaction` block's root nodes with its trigger, and a plain anchor carrying it has
 * its click captured, so the browser doesn't follow the fragment. The fixture scrolls a router
 * navigation's fragment into view, as a consumer without the router's anchor scrolling would.
 */
@Component({
  selector: "acceptance-toc-block-fixture",
  encapsulation: ViewEncapsulation.None,
  imports: [RouterLink, OrigamiToc, OrigamiTocLink, TocBlockHydrated, TocBlockProbe],
  template: `
    <header class="toc-block-header">Table of contents blocks</header>
    <main class="toc-block-article">
      <div class="toc-block-intro"></div>
      @for (section of sections; track section.id) {
        <section>
          <h2 [id]="section.id" [attr.data-testid]="section.id + '-heading'">
            {{ section.title }}
          </h2>
          <div class="toc-block-body"></div>
        </section>
      }
      @defer (hydrate on interaction) {
        <section tocBlockHydrated data-testid="epsilon-section">
          <h2 id="epsilon" data-testid="epsilon-heading">Epsilon</h2>
          <button type="button" data-testid="epsilon-wake">Hydrate Epsilon</button>
          <div class="toc-block-body"></div>
        </section>
      } @placeholder {
        <p>Deferred Epsilon</p>
      }
    </main>

    <aside class="toc-block-aside">
      <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
        Attach table of contents behavior
      </button>
      <output data-testid="fixture-attached">{{ attached() }}</output>
      <output data-testid="block-navigations">{{ navigations() }}</output>
      <button type="button" data-testid="hydrate-plain" (click)="plainHydrated.set(true)">
        Hydrate the plain link
      </button>

      <nav ogToc data-testid="split-toc" aria-label="Split">
        <span tocBlockProbe data-testid="split-probe"></span>
        @defer (hydrate on interaction) {
          <a ogTocLink="alpha" href="toc-block#alpha" tocBlockHydrated data-testid="split-alpha"
            >Alpha</a
          >
          <button type="button" data-testid="split-wake-alpha">Hydrate Alpha</button>
        } @placeholder {
          <span>Deferred Alpha</span>
        }
        @defer (hydrate on interaction) {
          <a ogTocLink="beta" href="toc-block#beta" tocBlockHydrated data-testid="split-beta"
            >Beta</a
          >
          <button type="button" data-testid="split-wake-beta">Hydrate Beta</button>
        } @placeholder {
          <span>Deferred Beta</span>
        }
        @defer (hydrate when plainHydrated()) {
          <a ogTocLink="gamma" href="toc-block#gamma" tocBlockHydrated data-testid="split-plain"
            >Gamma</a
          >
        } @placeholder {
          <span>Deferred Gamma</span>
        }
        @defer (hydrate on interaction) {
          <a
            ogTocLink="delta"
            [routerLink]="[]"
            fragment="delta"
            tocBlockHydrated
            data-testid="split-router"
            >Delta</a
          >
        } @placeholder {
          <span>Deferred Delta</span>
        }
      </nav>

      <nav ogToc data-testid="heading-toc" aria-label="Headings">
        <span tocBlockProbe data-testid="heading-probe"></span>
        <a ogTocLink="delta" href="toc-block#delta" data-testid="heading-delta">Delta</a>
        <a ogTocLink="epsilon" href="toc-block#epsilon" data-testid="heading-epsilon">Epsilon</a>
      </nav>

      @defer (hydrate on interaction) {
        <nav ogToc tocBlockHydrated data-testid="outer-block-toc" aria-label="Outer block">
          <span tocBlockProbe data-testid="outer-block-probe"></span>
          <button type="button" data-testid="outer-block-wake">Hydrate the outer root</button>
          @defer (hydrate on interaction) {
            <a
              ogTocLink="beta"
              href="toc-block#beta"
              tocBlockHydrated
              data-testid="inner-block-beta"
              >Beta</a
            >
            <button type="button" data-testid="inner-block-wake">Hydrate the inner link</button>
          } @placeholder {
            <span>Deferred inner link</span>
          }
        </nav>
      } @placeholder {
        <span>Deferred outer root</span>
      }

      @defer (hydrate on interaction) {
        <nav ogToc tocBlockHydrated data-testid="dormant-toc" aria-label="Dormant">
          <span tocBlockProbe data-testid="dormant-probe"></span>
          <a ogTocLink="alpha" href="toc-block#alpha" data-testid="dormant-alpha">Alpha</a>
          <a ogTocLink="beta" href="toc-block#beta" data-testid="dormant-beta">Beta</a>
          <button type="button" data-testid="dormant-wake">Hydrate the root</button>
        </nav>
      } @placeholder {
        <span>Deferred root</span>
      }
    </aside>
  `,
  styles: `
    :root {
      scroll-padding-top: 80px;
      overflow-anchor: none;
    }

    .toc-block-header {
      position: sticky;
      top: 0;
      z-index: 1;
      height: 64px;
      background: #202020;
    }

    .toc-block-article {
      margin-inline-end: 320px;
    }

    .toc-block-intro {
      height: 400px;
    }

    .toc-block-article h2 {
      height: 40px;
      margin: 0;
      overflow: hidden;
      font-size: 20px;
      line-height: 40px;
    }

    .toc-block-body {
      height: 800px;
    }

    .toc-block-aside {
      position: fixed;
      top: 64px;
      right: 0;
      bottom: 0;
      width: 300px;
      z-index: 2;
      overflow: auto;
      font-size: 12px;
    }

    .toc-block-aside nav,
    .toc-block-aside button,
    .toc-block-aside a {
      display: block;
    }
  `,
})
export class TocBlockFixture {
  readonly attached = signal(false);
  readonly navigations = signal(0);
  /** Releases the plain link's `hydrate when` block. */
  readonly plainHydrated = signal(false);
  protected readonly sections = sections;

  constructor() {
    const document = inject(DOCUMENT);
    const router = inject(Router);
    const browser = isPlatformBrowser(inject(PLATFORM_ID));

    router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        this.navigations.update((count) => count + 1);

        const fragment = router.parseUrl(router.url).fragment;

        if (browser && fragment !== null) {
          document.getElementById(fragment)?.scrollIntoView();
        }
      });
  }
}
