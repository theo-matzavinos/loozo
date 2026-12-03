import {
  DestroyRef,
  Directive,
  booleanAttribute,
  computed,
  inject,
  input,
  numberAttribute,
} from "@angular/core";
import { injectUniqueId } from "@loozo/origami-ui/utils";
import { rendersEmpty } from "./splitter-math";
import { SplitterPanelContext } from "./splitter-panel-context";
import { OrigamiSplitterPanelOptions } from "./splitter-panel-options";
import { OrigamiSplitterPanelState } from "./splitter-panel-state";

/**
 * A Splitter panel: binds its effective `id`, the `--og-splitter-size` custom property, its
 * effective size as a plain number (`25`), for the consumer's CSS to size it with, and, while it
 * is collapsed, an empty `data-collapsed` marker; at size 0, collapsed or not, it is `inert`. The
 * layout is its root's, so the server renders every panel at its final size, in any hydration
 * block. It registers with its nearest Splitter root once Angular has set its inputs; its Handles
 * are its element siblings. An `ogSplitter` on its own element is a nested root for the panel's
 * children.
 *
 * @example
 * ```html
 * <aside ogSplitterPanel value="sidebar" defaultSize="25" min="15" max="40" collapsible>…</aside>
 * ```
 */
@Directive({
  selector: "[ogSplitterPanel]",
  exportAs: "ogSplitterPanel",
  providers: [
    SplitterPanelContext,
    OrigamiSplitterPanelState,
    OrigamiSplitterPanelOptions.provideExisting(() => OrigamiSplitterPanel),
  ],
  host: {
    "[id]": "effectiveId()",
    "[style.--og-splitter-size]": "sizeProperty()",
    "[attr.data-collapsed]": "collapsedAttribute()",
    "[attr.inert]": "inertAttribute()",
  },
})
export class OrigamiSplitterPanel implements OrigamiSplitterPanelOptions {
  /**
   * Own ID input, default opaque hydration-stable generated identity. Replaced Options supply the
   * effective ID instead.
   */
  readonly id = input(injectUniqueId("splitter-panel"));
  /**
   * Own layout key, default `undefined`, which keys the panel by its `id`. Replaced Options supply
   * the effective key instead.
   */
  readonly value = input<string | undefined>(undefined);
  /**
   * Own size while the layout has no entry for the panel, required, with number-attribute coercion
   * (`defaultSize="25"`). Replaced Options supply the effective size instead.
   */
  readonly defaultSize = input.required<number, number | string>({ transform: numberAttribute });
  /** Own smallest expanded size, default 0, with number-attribute coercion. */
  readonly min = input<number, number | string>(0, { transform: numberAttribute });
  /** Own largest size, default 100, with number-attribute coercion. */
  readonly max = input<number, number | string>(100, { transform: numberAttribute });
  /** Own collapsible policy, default false, with boolean-attribute coercion. */
  readonly collapsible = input(false, { transform: booleanAttribute });
  /** Own collapsed size, default 0, with number-attribute coercion. */
  readonly collapsedSize = input<number, number | string>(0, { transform: numberAttribute });
  /** This panel's readonly effective size and collapse. */
  readonly state = inject(OrigamiSplitterPanelState);

  readonly #context = inject(SplitterPanelContext);
  readonly #destroyRef = inject(DestroyRef);

  /** @internal Readonly effective host identity. */
  protected readonly effectiveId = this.#context.id;
  /**
   * @internal The effective size; a non-finite or negative one renders as 0, which keeps a grow
   * factor valid, so the panel is empty where it is `inert`. Rendering a finite expanded size
   * records it as the panel's restore memory, so only what rendered is remembered, not what a
   * State read saw.
   */
  protected sizeProperty(): number {
    const size = this.#context.size();

    if (!Number.isFinite(size)) {
      return 0;
    }

    if (!this.#context.collapsed()) {
      this.#context.remember(size);
    }

    return Math.max(size, 0);
  }
  /** @internal Present while collapsed. */
  protected readonly collapsedAttribute = computed(() => {
    if (this.#context.collapsed()) {
      return "";
    }

    return null;
  });
  /**
   * @internal Present while the panel renders no area, collapsed or not, so its clipped content
   * leaves the Tab order and the accessibility tree.
   */
  protected readonly inertAttribute = computed(() => {
    if (rendersEmpty(this.#context.size())) {
      return "";
    }

    return null;
  });

  /** @internal Registers with the nearest Splitter root once Angular has set its inputs. */
  ngOnInit(): void {
    this.#context.root.registerPanel(this.#context, this.#destroyRef);
  }
}
