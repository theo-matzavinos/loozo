import { ElementRef, Service, computed, inject } from "@angular/core";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { SplitterContext } from "./splitter-context";
import type { SplitterPanelRecord } from "./splitter-context";
import { rendersCollapsed } from "./splitter-math";
import { OrigamiSplitterPanelOptions } from "./splitter-panel-options";

/**
 * @internal A panel's private owner: its effective Options and its size, read from the nearest
 * Splitter root above its own element, so an `ogSplitter` on the same element nests inside it.
 */
@Service({ autoProvided: false })
export class SplitterPanelContext implements SplitterPanelRecord {
  readonly #options = injectDeferred(OrigamiSplitterPanelOptions);
  readonly root = inject(SplitterContext, { skipSelf: true });
  readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly id = computed(() => this.#options().id());
  readonly key = computed(() => this.#options().value() ?? this.#options().id());
  readonly defaultSize = computed(() => this.#options().defaultSize());
  readonly min = computed(() => this.#options().min());
  readonly max = computed(() => this.#options().max());
  readonly collapsible = computed(() => this.#options().collapsible());
  readonly collapsedSize = computed(() => this.#options().collapsedSize());
  /** The layout's own finite entry for the key, else `defaultSize`, possibly non-finite. */
  readonly size = computed(() => this.root.entry(this.key()) ?? this.defaultSize());
  #memory: number | undefined = undefined;
  #revision = 0;

  get memory(): number | undefined {
    return this.#memory;
  }

  remember(size: number): number {
    this.#memory = size;
    this.#revision++;

    return this.#revision;
  }

  forget(revision: number, previous: number | undefined): void {
    if (this.#revision === revision) {
      this.#memory = previous;
    }
  }

  readonly collapsed = computed(() =>
    rendersCollapsed(
      { collapsible: this.collapsible(), collapsedSize: this.collapsedSize() },
      this.size(),
    ),
  );
}
