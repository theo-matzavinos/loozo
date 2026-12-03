import { Service, inject } from "@angular/core";
import type { Signal } from "@angular/core";
import { SplitterPanelContext } from "./splitter-panel-context";

/** Locally provided readonly facade for the nearest Splitter panel. */
@Service({ autoProvided: false })
export class OrigamiSplitterPanelState {
  readonly #context = inject(SplitterPanelContext);

  /**
   * The effective size, in percent of the panel space: the root layout's own finite entry for the
   * panel's key, else its `defaultSize`, as it is; the `--og-splitter-size` custom property
   * renders a non-finite one as 0.
   */
  readonly size: Signal<number> = this.#context.size;
  /** Whether the panel is collapsible and at or below its `collapsedSize`. */
  readonly collapsed: Signal<boolean> = this.#context.collapsed;
}
