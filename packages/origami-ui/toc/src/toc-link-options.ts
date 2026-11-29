import { forwardRef } from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";

/** Effective configuration of a table of contents link, replaced as a whole. */
export abstract class OrigamiTocLinkOptions {
  /**
   * The ID of the heading this link points to, on this page, required on the directive. Keep it
   * equal to the link's fragment, and unique among the links of one table of contents: two links
   * to one heading are both marked.
   */
  abstract readonly heading: Signal<string>;

  /**
   * Replaces table of contents link Options with an existing compatible concrete or abstract
   * provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiTocLinkOptions> | AbstractType<OrigamiTocLinkOptions>,
  ): Provider {
    return { provide: OrigamiTocLinkOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all table of contents link Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply `heading`. The link registers
   *   it in `ngOnInit` and its host bindings read it from the first change detection, so it must
   *   hold its value by then.
   * @returns A local provider; unused directive defaults are not merged into the result.
   */
  static provideFactory(factory: () => OrigamiTocLinkOptions): Provider {
    return { provide: OrigamiTocLinkOptions, useFactory: factory };
  }
}
