import type { Provider, Signal } from "@angular/core";
import { ɵReplaceableOptions } from "@loozo/origami-ui/utils";

/** Effective configuration of a table of contents link, replaced as a whole. */
export abstract class OrigamiTocLinkOptions extends ɵReplaceableOptions {
  /**
   * The ID of the heading this link points to, on this page, required on the directive. Keep it
   * equal to the link's fragment, and unique among the links of one table of contents: two links
   * to one heading are both marked.
   */
  abstract readonly heading: Signal<string>;

  /**
   * Replaces these Options with the object `factory` returns; it may call `inject()`. The link
   * registers `heading` in `ngOnInit` and its host bindings read it from the first change
   * detection, so it must hold its value by then.
   */
  static provideFactory(factory: () => OrigamiTocLinkOptions): Provider {
    return { provide: OrigamiTocLinkOptions, useFactory: factory };
  }
}
