import { forwardRef } from "@angular/core";
import type { AbstractType, Provider, Signal, Type, WritableSignal } from "@angular/core";

/**
 * A Splitter's sizes: each panel's key (its `value`, else its `id`) mapped to its size in percent
 * of the panel space, what is left of the root's main axis after Handles, gaps and padding.
 * Sizes summing to 100 render as those percentages; other sums render proportionally.
 */
export type OrigamiSplitterLayout = Readonly<Record<string, number>>;

/**
 * The axis a Splitter lays its panels out and resizes them along: `horizontal` side by side along
 * the inline axis, `vertical` stacked along the block axis.
 */
export type OrigamiSplitterOrientation = "horizontal" | "vertical";

/** Effective Splitter configuration, replaced as a whole rather than merged with unused defaults. */
export abstract class OrigamiSplitterOptions {
  /**
   * Writable layout; the direct directive model defaults to `{}`, where every panel renders its
   * `defaultSize`. Only a user's key or pointer input on a Handle writes it, one `set` per
   * change, holding the record's own entries overlaid with every mounted panel's effective size.
   * An external layout is never normalized or written back.
   */
  abstract readonly layout: WritableSignal<OrigamiSplitterLayout>;
  /**
   * The axis panels are laid out and resized along; direct default `horizontal`. Any other value
   * is horizontal.
   */
  abstract readonly orientation: Signal<OrigamiSplitterOrientation>;
  /**
   * The points an arrow key moves a Handle's primary panel by; direct default 5. A non-finite or
   * nonpositive step moves nothing.
   */
  abstract readonly keyboardStep: Signal<number>;

  /**
   * Replaces Splitter Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiSplitterOptions> | AbstractType<OrigamiSplitterOptions>,
  ): Provider {
    return { provide: OrigamiSplitterOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all Splitter Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply layout, orientation and
   *   keyboardStep.
   * @returns A local provider. Ordinary writable signals do not emit an unused directive model's
   *   output.
   */
  static provideFactory(factory: () => OrigamiSplitterOptions): Provider {
    return { provide: OrigamiSplitterOptions, useFactory: factory };
  }
}
