import {
  DestroyRef,
  Directive,
  ElementRef,
  Service,
  booleanAttribute,
  computed,
  inject,
  input,
} from "@angular/core";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { SplitterContext, panelBounds } from "./splitter-context";
import type { SplitterHandleRecord, SplitterPair, SplitterSides } from "./splitter-context";
import { OrigamiSplitterHandleOptions } from "./splitter-handle-options";
import type { OrigamiSplitterHandlePrimary } from "./splitter-handle-options";
import { NO_REACH, reachFirst, reachLast, splitterReach } from "./splitter-math";
import type { SplitterReach } from "./splitter-math";

function samePair(a: SplitterPair | null, b: SplitterPair | null): boolean {
  return a === b || (a !== null && b !== null && a.before === b.before && a.after === b.after);
}

/**
 * @internal A Handle's private owner: its pair, read from the nearest Splitter root above its
 * element, and the sizes its primary panel can reach.
 */
@Service({ autoProvided: false })
export class SplitterHandleContext implements SplitterHandleRecord {
  readonly #options = injectDeferred(OrigamiSplitterHandleOptions);
  readonly root = inject(SplitterContext, { skipSelf: true });
  readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly disabled = computed(() => this.#options().disabled());
  /** Whether the primary panel is the one after the Handle; any other value is `before`. */
  readonly primaryAfter = computed(() => this.#options().primary() === "after");
  /** Its element siblings, when both are panels registered with its root. */
  readonly pair = computed(() => this.root.pair(this.element), { equal: samePair });
  readonly sides = computed<SplitterSides | null>(() => {
    const pair = this.pair();

    if (pair === null) {
      return null;
    }

    if (this.primaryAfter()) {
      return { primary: pair.after, peer: pair.before };
    }

    return { primary: pair.before, peer: pair.after };
  });
  /** The primary panel's effective size; null while unpaired. */
  readonly now = computed(() => this.sides()?.primary.size() ?? null);
  /** Whether a pointer drag on this Handle is live. */
  readonly dragging = computed(() => this.root.draggingHandle() === this);

  /** Set when the Handle's view is destroyed, before its drag is released. */
  destroyed = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.root.releaseHandle(this);
    });
  }

  /** The sizes the primary panel can reach; nothing while unpaired or any size isn't finite. */
  readonly reach = computed<SplitterReach>(() => {
    const sides = this.sides();

    if (sides === null) {
      return NO_REACH;
    }

    const total = sides.primary.size() + sides.peer.size();

    return splitterReach(
      panelBounds(sides.primary),
      panelBounds(sides.peer),
      total,
      this.primaryAfter(),
    );
  });
}

/**
 * A Splitter Handle, the APG window splitter's focusable separator between two panels: static
 * `role="separator"`, `aria-orientation` perpendicular to its root's (`vertical` in a horizontal
 * root), and, while paired, `aria-valuenow` (its primary panel's size), `aria-valuemin` and
 * `aria-valuemax` (the lowest and highest sizes it can reach, widened to include the current
 * one) and `aria-controls` (the primary panel's ID). It pairs with its previous and next element
 * siblings when both are panels of its root; otherwise it is unpaired, with no values and no
 * input. Its tab stop is `tabindex="0"` while paired and enabled, `-1` while unpaired, and none
 * while disabled, with `aria-disabled="true"` and an empty `data-disabled` marker. The consumer
 * names it, such as with `aria-label`. It doesn't compose `ogButton`. Its host is a
 * non-interactive element, such as a `div`: a native control keeps its own tab stop and
 * activation, also while the Handle is disabled.
 *
 * @example
 * ```html
 * <div ogSplitterHandle aria-label="Resize sidebar"></div>
 * ```
 */
@Directive({
  selector: "[ogSplitterHandle]",
  providers: [
    SplitterHandleContext,
    OrigamiSplitterHandleOptions.provideExisting(() => OrigamiSplitterHandle),
  ],
  host: {
    role: "separator",
    "[attr.tabindex]": "tabIndex()",
    "[attr.aria-orientation]": "ariaOrientation()",
    "[attr.aria-valuenow]": "valueNow()",
    "[attr.aria-valuemin]": "valueMin()",
    "[attr.aria-valuemax]": "valueMax()",
    "[attr.aria-controls]": "controls()",
    "[attr.aria-disabled]": "ariaDisabled()",
    "[attr.data-disabled]": "disabledAttribute()",
    "[attr.data-dragging]": "draggingAttribute()",
    "(pointerdown)": "pointerdown($event)",
    "(keydown)": "keydown($event)",
  },
})
export class OrigamiSplitterHandle implements OrigamiSplitterHandleOptions {
  /**
   * Own primary panel, default `before`. Replaced Options supply the effective primary panel
   * instead.
   */
  readonly primary = input<OrigamiSplitterHandlePrimary>("before");
  /**
   * Own disabled input, default false with boolean-attribute coercion. Replaced Options supply
   * effective policy instead.
   */
  readonly disabled = input(false, { transform: booleanAttribute });

  readonly #context = inject(SplitterHandleContext);

  /** @internal The tab stop while paired and enabled; out of the Tab order while unpaired. */
  protected readonly tabIndex = computed(() => {
    if (this.#context.disabled()) {
      return null;
    }

    if (this.#context.pair() === null) {
      return "-1";
    }

    return "0";
  });
  /** @internal Perpendicular to the root's orientation. */
  protected readonly ariaOrientation = computed(() => {
    if (this.#context.root.orientation() === "horizontal") {
      return "vertical";
    }

    return "horizontal";
  });
  /**
   * @internal The primary panel's size as it renders, a non-finite or negative one as 0; absent
   * while unpaired.
   */
  protected readonly valueNow = computed(() => {
    const now = this.#context.now();

    if (now === null) {
      return null;
    }

    if (!Number.isFinite(now)) {
      return 0;
    }

    return Math.max(now, 0);
  });
  /**
   * @internal The lowest reachable size, widened to include the current one; the current one
   * when nothing is reachable, such as while a size isn't finite.
   */
  protected readonly valueMin = computed(() => {
    const now = this.valueNow();

    if (now === null) {
      return null;
    }

    return Math.min(reachFirst(this.#context.reach())?.primary ?? now, now);
  });
  /** @internal The highest reachable size, widened to include the current one. */
  protected readonly valueMax = computed(() => {
    const now = this.valueNow();

    if (now === null) {
      return null;
    }

    return Math.max(reachLast(this.#context.reach())?.primary ?? now, now);
  });
  /** @internal The primary panel's ID while paired. */
  protected readonly controls = computed(() => this.#context.sides()?.primary.id() ?? null);
  /** @internal Present while disabled. */
  protected readonly ariaDisabled = computed(() => {
    if (this.#context.disabled()) {
      return "true";
    }

    return null;
  });
  /** @internal Present while disabled. */
  protected readonly disabledAttribute = computed(() => {
    if (this.#context.disabled()) {
      return "";
    }

    return null;
  });

  /** @internal Present while a pointer drag on this Handle is live. */
  protected readonly draggingAttribute = computed(() => {
    if (this.#context.dragging()) {
      return "";
    }

    return null;
  });

  /** @internal A press: a drag, measured from here. */
  protected pointerdown(event: PointerEvent): void {
    this.#context.root.press(event, this.#context);
  }

  /** @internal The Splitter's keys. */
  protected keydown(event: KeyboardEvent): void {
    this.#context.root.keydown(event, this.#context);
  }
}
