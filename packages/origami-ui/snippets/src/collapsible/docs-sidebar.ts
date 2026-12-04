import { NgTemplateOutlet } from "@angular/common";
import { Component, inject, signal } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import {
  type IsActiveMatchOptions,
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationSkipped,
  PRIMARY_OUTLET,
  Router,
  RouterLink,
  RouterLinkActive,
} from "@angular/router";
import {
  OrigamiCollapsible,
  OrigamiCollapsiblePanel,
  OrigamiCollapsibleTrigger,
} from "@loozo/origami-ui/collapsible";

interface Page {
  readonly path: string;
  readonly title: string;
  readonly children?: readonly Page[];
}

// A docs sidebar of any depth: each section is a Collapsible whose Trigger sits next to the
// section's own link, with its pages in the Panel. The router marks the current page's link with
// `aria-current="page"`, matching the path exactly and ignoring the query and fragment, so a
// section's link stays unmarked on its pages. Each `path` is a RouterLink path, unescaped. The
// sections that hold the router's current page in this list open whenever a navigation ends,
// and when the sidebar is created between navigations; nothing closes one but the reader. Each
// Trigger is named for what it reveals.
@Component({
  selector: "app-docs-sidebar",
  imports: [
    NgTemplateOutlet,
    RouterLink,
    RouterLinkActive,
    OrigamiCollapsible,
    OrigamiCollapsibleTrigger,
    OrigamiCollapsiblePanel,
  ],
  template: `
    <nav aria-label="Documentation" class="sidebar">
      <ng-template #pageTemplate let-page>
        @if (page.children?.length) {
          <li
            ogCollapsible
            [expanded]="open().includes(page.path)"
            (expandedChange)="setOpen(page.path, $event)"
          >
            <div class="row">
              <a
                [routerLink]="page.path"
                routerLinkActive
                [routerLinkActiveOptions]="samePage"
                ariaCurrentWhenActive="page"
                >{{ page.title }}</a
              >
              <button ogCollapsibleTrigger [attr.aria-label]="page.title + ' pages'" class="toggle">
                <span aria-hidden="true">▸</span>
              </button>
            </div>
            <ul ogCollapsiblePanel class="pages">
              @for (child of page.children; track child.path) {
                <ng-container *ngTemplateOutlet="pageTemplate; context: { $implicit: child }" />
              }
            </ul>
          </li>
        } @else {
          <li>
            <a
              [routerLink]="page.path"
              routerLinkActive
              [routerLinkActiveOptions]="samePage"
              ariaCurrentWhenActive="page"
              >{{ page.title }}</a
            >
          </li>
        }
      </ng-template>
      <ul class="pages">
        @for (page of pages; track page.path) {
          <ng-container *ngTemplateOutlet="pageTemplate; context: { $implicit: page }" />
        }
      </ul>
    </nav>
  `,
  styles: `
    .pages {
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .pages .pages {
      padding-inline-start: 1rem;
    }

    .row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.25rem;
    }

    a {
      display: block;
      padding: 0.25rem 0.5rem;
      border-inline-start: 2px solid transparent;
      color: inherit;
      overflow-wrap: anywhere;
      text-decoration: none;
    }

    a[aria-current="page"] {
      border-inline-start-color: currentColor;
      font-weight: 600;
    }

    .toggle {
      inline-size: 1.75rem;
      block-size: 1.75rem;
      flex: none;
      padding: 0;
      border: 0;
      background: transparent;
      color: inherit;
      cursor: pointer;
    }

    .toggle > span {
      display: inline-block;
      transition: rotate 150ms;
    }

    .toggle[aria-expanded="true"] > span {
      rotate: 90deg;
    }

    .toggle:dir(rtl) > span {
      scale: -1 1;
    }

    .toggle:dir(rtl)[aria-expanded="true"] > span {
      rotate: -90deg;
    }
  `,
})
export class DocsSidebar {
  readonly #router = inject(Router);

  protected readonly samePage: IsActiveMatchOptions = {
    paths: "exact",
    queryParams: "ignored",
    fragment: "ignored",
    matrixParams: "ignored",
  };
  protected readonly open = signal<readonly string[]>([]);
  protected readonly pages: readonly Page[] = [
    { path: "/start", title: "Getting started" },
    {
      path: "/guides",
      title: "Guides",
      children: [
        { path: "/guides/install", title: "Install" },
        {
          path: "/guides/forms",
          title: "Forms",
          children: [
            { path: "/guides/forms/fields", title: "Fields" },
            { path: "/guides/forms/validation", title: "Validation" },
          ],
        },
      ],
    },
    {
      path: "/api",
      title: "API",
      children: [
        { path: "/api/components", title: "Components" },
        { path: "/api/services", title: "Services" },
      ],
    },
  ];

  constructor() {
    // The current page is the last successful navigation's, none before the first one succeeds.
    // A sidebar created while another navigation is on its way waits for that one to end.
    const pending = this.#router.currentNavigation();
    const isNavigatingElsewhere =
      pending !== null && pending !== this.#router.lastSuccessfulNavigation();

    if (!isNavigatingElsewhere) {
      this.#revealCurrent();
    }

    this.#router.events.pipe(takeUntilDestroyed()).subscribe((event) => {
      const hasEnded =
        event instanceof NavigationEnd ||
        event instanceof NavigationCancel ||
        event instanceof NavigationError ||
        event instanceof NavigationSkipped;

      if (hasEnded) {
        this.#revealCurrent();
      }
    });
  }

  protected setOpen(path: string, expanded: boolean): void {
    this.open.update((open) => {
      const others = open.filter((other) => other !== path);

      if (!expanded) {
        return others;
      }

      return [...others, path];
    });
  }

  /** Opens the sections that hold the current page in this list, its own included; closes none. */
  #revealCurrent(): void {
    const url = this.#router.lastSuccessfulNavigation()?.finalUrl;

    if (url === undefined) {
      return;
    }

    const segments = url.root.children[PRIMARY_OUTLET]?.segments ?? [];
    const current = segments.map((segment) => segment.path);
    const sections = sectionsTo(this.pages, current) ?? [];

    this.open.update((open) => {
      const missing = sections.filter((section) => !open.includes(section));

      return [...open, ...missing];
    });
  }
}

/**
 * The paths of the sections that hold the page at the decoded URL segments `current`, outermost
 * first, the page's own included when it's a section; undefined when `pages` doesn't list it.
 */
function sectionsTo(
  pages: readonly Page[],
  current: readonly string[],
): readonly string[] | undefined {
  for (const page of pages) {
    const isCurrent = isPathOf(page.path, current);
    const isSection = page.children !== undefined && page.children.length > 0;

    if (!isSection) {
      if (isCurrent) {
        return [];
      }

      continue;
    }

    if (isCurrent) {
      return [page.path];
    }

    const inner = sectionsTo(page.children ?? [], current);

    if (inner !== undefined) {
      return [page.path, ...inner];
    }
  }

  return undefined;
}

/** Whether the RouterLink path `path` names the decoded URL segments `segments`, one by one. */
function isPathOf(path: string, segments: readonly string[]): boolean {
  const parts = path.split("/").filter((part) => part !== "");

  if (parts.length !== segments.length) {
    return false;
  }

  for (let index = 0; index < parts.length; index++) {
    if (parts[index] !== segments[index]) {
      return false;
    }
  }

  return true;
}
