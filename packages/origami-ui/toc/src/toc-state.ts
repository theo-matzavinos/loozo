import { Service, inject } from "@angular/core";
import type { Signal } from "@angular/core";
import { TocContext } from "./toc-context";

/**
 * Locally provided readonly facade for the nearest table of contents root; nested roots have
 * independent owners. Inject it and read it anywhere, at any time: it reads no input.
 */
@Service({ autoProvided: false })
export class OrigamiTocState {
  /**
   * The effective heading ID of the reader's location: the last registered heading, in document
   * order, that has scrolled past the root element's `scroll-padding-top`, with the final short
   * sections taking turns over the last stretch of scrolling and the last heading current at the
   * end, unless the last heading that can reach the line only reaches it within a pixel of the
   * end: then that one stays current. Null on the server, before the first browser measurement,
   * and above the first heading. Only headings that exist and are rendered count: one under
   * `display: none` (as `hidden` gives by default) or inside `hidden="until-found"`, or carrying
   * `hidden` itself, is skipped.
   */
  readonly current: Signal<string | null> = inject(TocContext).current;
}
