import { Service, inject } from "@angular/core";
import type { Signal } from "@angular/core";
import type { Observable } from "rxjs";
import { SplitterContext } from "./splitter-context";
import type { OrigamiSplitterLayout, OrigamiSplitterOrientation } from "./splitter-options";

/** Locally provided readonly facade for the nearest Splitter root; nested roots have independent owners. */
@Service({ autoProvided: false })
export class OrigamiSplitterState {
  readonly #context = inject(SplitterContext);

  /**
   * The effective layout: the layout's own entries, as they are, overlaid with every mounted
   * panel's effective size, so it names each mounted panel even before any user write. Entries
   * for panels that aren't mounted are kept. No writable alias is exposed.
   */
  readonly layout: Signal<OrigamiSplitterLayout> = this.#context.effectiveLayout;
  /** Effective orientation: `vertical` only for `vertical`, `horizontal` for any other value. */
  readonly orientation: Signal<OrigamiSplitterOrientation> = this.#context.orientation;
  /**
   * Whether a pointer drag on one of the root's Handles is live. Always false on the server and
   * for a press replayed before hydration.
   */
  readonly dragging: Signal<boolean> = this.#context.dragging;
  /**
   * The root's `layoutCommit` commits: the effective layout once a user edit is finished, after
   * each key that writes and when a pointer drag that wrote ends other than by destruction; never
   * for external writes. The layout is as State `layout()` reads it at emission. Completes when
   * the root is destroyed. A listener that destroys the root, replaces its Options or parts, writes
   * its state or moves focus while it's still activating or dragging isn't supported.
   */
  readonly layoutCommit: Observable<OrigamiSplitterLayout> = this.#context.commits;
}
