import { Directive, inject } from "@angular/core";
import { TocContext } from "./toc-context";
import { OrigamiTocState } from "./toc-state";

/**
 * Table of contents root: tracks which of its links' headings the reader has scrolled to, for an
 * on-page table of contents, and marks that link (`ogTocLink`) with `aria-current="location"`.
 * The current heading is the last one, in document order, whose top has scrolled past the root
 * element's `scroll-padding-top` (heading `scroll-margin-top` counts, as for fragment jumps);
 * the final sections that can't scroll that far are marked in turn over the last stretch of
 * scrolling, the last one at the end (unless the last heading that can reach the line only reaches
 * it within a pixel of the end, which then stays current). A fragment jump marks its heading
 * unless a later heading passes the line at the same position. It measures the document's
 * scroller only.
 *
 * It binds nothing on its host and has no inputs. The consumer owns the landmark
 * (`<nav aria-label>`), the headings and their IDs, the links' destinations, the
 * `scroll-padding-top` that clears a sticky header, and all styling. In the browser it measures
 * after its first render, on window scroll and resize, when the border box of `<html>` or `<body>` resizes, and
 * when a link's heading changes; on the server nothing is current.
 *
 * @example
 * ```html
 * <nav ogToc aria-label="On this page">
 *   <ul>
 *     @for (entry of contents(); track entry.id) {
 *       <li><a [ogTocLink]="entry.id" [routerLink]="[]" [fragment]="entry.id">{{ entry.text }}</a></li>
 *     }
 *   </ul>
 * </nav>
 * ```
 */
@Directive({
  selector: "[ogToc]",
  exportAs: "ogToc",
  providers: [TocContext, OrigamiTocState],
})
export class OrigamiToc {
  /** This root's readonly current location, shared with its links. */
  readonly state = inject(OrigamiTocState);
}
