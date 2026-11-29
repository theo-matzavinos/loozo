import { Component, input, linkedSignal } from "@angular/core";
import { RouterLink } from "@angular/router";
import {
  OrigamiCollapsible,
  OrigamiCollapsiblePanel,
  OrigamiCollapsibleTrigger,
} from "@loozo/origami-ui/collapsible";
import { OrigamiToc, OrigamiTocLink } from "@loozo/origami-ui/toc";

/** A heading of the article that its table of contents links to. */
export interface ContentsEntry {
  /** The heading's element ID, on this page. */
  readonly id: string;
  readonly text: string;
  /** Indented below the entry before it. */
  readonly nested: boolean;
}

/**
 * A documentation page's article: its projected `<header>`, then a table of contents of
 * `contents`, then the rest of the projected content. An article with fewer than two entries gets
 * no table of contents.
 *
 * styles.css puts the table of contents in a sticky column beside the body on wide screens, where
 * it's always open; on narrow ones it's a disclosure under the header, closed until opened. In the
 * browser, Origami's table of contents marks the entry of the heading the reader has scrolled to
 * as the current location.
 */
@Component({
  selector: "docs-article",
  imports: [
    RouterLink,
    OrigamiCollapsible,
    OrigamiCollapsibleTrigger,
    OrigamiCollapsiblePanel,
    OrigamiToc,
    OrigamiTocLink,
  ],
  template: `
    <article class="prose article">
      <ng-content select="header" />

      @if (contents().length > 1) {
        <nav class="toc" aria-labelledby="toc-heading" ogCollapsible ogToc [(expanded)]="open">
          <h2 id="toc-heading" class="toc-heading">On this page</h2>
          <button ogCollapsibleTrigger class="toc-button">On this page</button>
          <!-- Collapsed hides the list only under 75rem; styles.css keeps it visible on wider screens. -->
          <ul ogCollapsiblePanel class="toc-list" (click)="closeAfterLink($event)">
            @for (entry of contents(); track entry.id) {
              <li [class.nested]="entry.nested">
                <!-- Same-page anchors to headings aren't route destinations, so not typed links. -->
                <a [ogTocLink]="entry.id" [routerLink]="[]" [fragment]="entry.id">{{
                  entry.text
                }}</a>
              </li>
            }
          </ul>
        </nav>
      }

      <div class="article-body">
        <ng-content />
      </div>
    </article>
  `,
})
export class Article {
  readonly contents = input.required<readonly ContentsEntry[]>();

  /** Closed again whenever the page's contents change, as on a move to another guide. */
  readonly open = linkedSignal({ source: this.contents, computation: () => false });

  closeAfterLink(event: MouseEvent) {
    if (event.target instanceof Element && event.target.closest("a") !== null) {
      this.open.set(false);
    }
  }
}
