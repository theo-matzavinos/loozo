import type { Provider, Signal } from "@angular/core";
import { ɵReplaceableOptions } from "@loozo/origami-ui/utils";

/**
 * Effective panel configuration. Its root and Handles read it only once the panel has registered
 * in `ngOnInit`, after Angular set its inputs, so replacement Options may use required inputs.
 * Sizes are percentages of the root's panel space.
 */
export abstract class OrigamiSplitterPanelOptions extends ɵReplaceableOptions {
  /**
   * The panel's key in its root's layout; `undefined`, the direct directive's default, keys it by
   * its `id`, which is stable only within one rendered page: a panel whose size is saved needs an
   * authored value. Distinct among the root's panels; not validated.
   */
  abstract readonly value: Signal<string | undefined>;
  /**
   * The size the panel renders while the layout has no own, finite entry for its key; required on
   * the direct directive. A non-finite size renders as 0 and its Handles write nothing.
   */
  abstract readonly defaultSize: Signal<number>;
  /** The smallest expanded size a Handle resizes the panel to; direct default 0. */
  abstract readonly min: Signal<number>;
  /** The largest size a Handle resizes the panel to; direct default 100. */
  abstract readonly max: Signal<number>;
  /**
   * Whether a Handle can collapse the panel to `collapsedSize`, below `min`; direct default false.
   */
  abstract readonly collapsible: Signal<boolean>;
  /**
   * The size a collapsible panel collapses to; direct default 0. A panel at size 0, collapsed or
   * not, is `inert`.
   */
  abstract readonly collapsedSize: Signal<number>;
  /** Effective DOM ID; its Handles' `aria-controls` name it while it is their primary panel. */
  abstract readonly id: Signal<string>;

  /**
   * Replaces all panel Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply value, defaultSize, min, max,
   *   collapsible, collapsedSize and id.
   * @returns A local provider; unused directive defaults are not merged into the result.
   */
  static provideFactory(factory: () => OrigamiSplitterPanelOptions): Provider {
    return { provide: OrigamiSplitterPanelOptions, useFactory: factory };
  }
}
