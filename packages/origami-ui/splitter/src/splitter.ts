import { Directive, computed, inject, input, model, numberAttribute } from "@angular/core";
import { outputFromObservable } from "@angular/core/rxjs-interop";
import { SplitterContext } from "./splitter-context";
import { OrigamiSplitterOptions } from "./splitter-options";
import type { OrigamiSplitterLayout, OrigamiSplitterOrientation } from "./splitter-options";
import { OrigamiSplitterState } from "./splitter-state";

/**
 * Splitter root, the APG window splitter: `ogSplitterPanel`s laid out along one axis, resized by
 * the `ogSplitterHandle` between each adjacent pair, by keys and by pointer drag. It owns one
 * layout, each panel's key mapped to its size in percent; only user input on a Handle writes it,
 * one `set` per change, and an external layout is never normalized or written back. Persistence is
 * the consumer's: it binds the layout, which the server renders, and saves on commit.
 *
 * Binds `data-orientation` and, while a drag is live, an empty `data-dragging` marker. It binds no
 * role and no styles: the consumer lays panels and Handles out as flex items of the root, sizing
 * each panel from its `--og-splitter-size`.
 *
 * @example
 * ```html
 * <div ogSplitter class="splitter" [(layout)]="layout">
 *   <aside ogSplitterPanel value="sidebar" defaultSize="25" min="15" max="40">…</aside>
 *   <div ogSplitterHandle aria-label="Resize sidebar"></div>
 *   <main ogSplitterPanel value="content" defaultSize="75">…</main>
 * </div>
 * ```
 */
@Directive({
  selector: "[ogSplitter]",
  exportAs: "ogSplitter",
  providers: [
    OrigamiSplitterOptions.provideExisting(() => OrigamiSplitter),
    SplitterContext,
    OrigamiSplitterState,
  ],
  host: {
    "[attr.data-orientation]": "effectiveOrientation()",
    "[attr.data-dragging]": "draggingAttribute()",
  },
})
export class OrigamiSplitter implements OrigamiSplitterOptions {
  /**
   * Own layout model, default `{}`; `layoutChange` emits every user write, each step of a drag
   * included. Replaced Options supply the effective layout instead and do not fabricate this
   * output.
   */
  readonly layout = model<OrigamiSplitterLayout>({});
  /**
   * Own orientation, default `horizontal`. Replaced Options supply the effective orientation
   * instead.
   */
  readonly orientation = input<OrigamiSplitterOrientation>("horizontal");
  /**
   * Own arrow-key step, default 5, with number-attribute coercion (`keyboardStep="10"`).
   * Replaced Options supply the effective step instead.
   */
  readonly keyboardStep = input<number, number | string>(5, { transform: numberAttribute });
  /** This root's readonly effective observation, shared with its descendants. */
  readonly state = inject(OrigamiSplitterState);

  readonly #context = inject(SplitterContext);

  /**
   * Emits the effective layout once a user edit is finished: after each key that writes, and
   * when a pointer drag that wrote ends (release, browser cancel, lost capture, or the Handle
   * becoming disabled or unpaired, the orientation changing or another writer changing the
   * pair's sizes); never when the root, a Handle or a resized panel is destroyed, and never for
   * external writes. The payload is the root's effective layout at that moment, as State
   * `layout()` reads it. It's emitted after the write's `layoutChange` handlers ran, without
   * waiting for parent bindings, so a `[(layout)]` setter or `layoutChange` handler that replaces
   * the layout is reflected only once that layout has reached the root; such a caller saves its
   * own layout.
   */
  readonly layoutCommit = outputFromObservable(this.#context.commits);

  /** @internal The effective orientation, always present. */
  protected readonly effectiveOrientation = this.#context.orientation;
  /** @internal Present while a pointer drag is live. */
  protected readonly draggingAttribute = computed(() => {
    if (this.#context.dragging()) {
      return "";
    }

    return null;
  });
}
