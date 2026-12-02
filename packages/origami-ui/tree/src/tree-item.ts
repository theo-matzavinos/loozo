import {
  DestroyRef,
  Directive,
  ElementRef,
  Service,
  booleanAttribute,
  computed,
  forwardRef,
  inject,
  input,
  linkedSignal,
  signal,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import { EventPhase } from "@angular/core/primitives/event-dispatch";
import { OrigamiCollapsible, OrigamiCollapsibleOptions } from "@loozo/origami-ui/collapsible";
import type { OrigamiCollapsibleHiding } from "@loozo/origami-ui/collapsible";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { TreeContext, hasFocus } from "./tree";
import type { TreeItemRecord } from "./tree";

/**
 * Whether Angular replays the event: one that reached the server-rendered item before it
 * hydrated. Eager hydration's replay marks it `EventPhase.REPLAY`; incremental hydration's
 * calls the listener with `Event.NONE`.
 */
function replayed(event: Event): boolean {
  return event.eventPhase === EventPhase.REPLAY || event.eventPhase === Event.NONE;
}

/**
 * Effective item configuration. Other items and the root read it only once the item has
 * registered in `ngOnInit`, after Angular set its inputs, so replacement Options may use required
 * inputs.
 */
export abstract class OrigamiTreeItemOptions {
  /**
   * The value this item selects and, as a branch, expands: distinct across the whole tree,
   * lazily mounted items included, such as a path or a database ID rather than a name. Not
   * validated. Renaming it makes a new key: selection and expansion stay under the old one.
   */
  abstract readonly value: Signal<string>;
  /**
   * Blocks this item's selection and expansion, combined with the root's and every ancestor
   * item's disabled state, which also disables its whole subtree; default false.
   */
  abstract readonly disabled: Signal<boolean>;
  /**
   * While the item is disabled and visible, it stays in the arrow-key sequence and typeahead and
   * can hold the tab stop; default false.
   */
  abstract readonly focusableWhenDisabled: Signal<boolean>;
  /**
   * The item's typeahead text; default null, when typeahead reads the item's own text outside
   * its Group, its Toggle and any `aria-hidden="true"` subtree. It isn't the accessible name.
   */
  abstract readonly label: Signal<string | null>;
  /**
   * Collapsed hiding of the item's Group; default `hidden`. `until-found` lets find-in-page and
   * fragment navigation reveal mounted collapsed content in engines with `beforematch`, while the
   * item is enabled; every collapsible ancestor needs it too.
   */
  abstract readonly hiding: Signal<OrigamiCollapsibleHiding>;

  /**
   * Replaces item Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiTreeItemOptions> | AbstractType<OrigamiTreeItemOptions>,
  ): Provider {
    return { provide: OrigamiTreeItemOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all item Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply value, disabled,
   *   focusableWhenDisabled, label and hiding.
   * @returns A local provider; unused directive defaults are not merged into the result.
   */
  static provideFactory(factory: () => OrigamiTreeItemOptions): Provider {
    return { provide: OrigamiTreeItemOptions, useFactory: factory };
  }
}

@Service({ autoProvided: false })
export class TreeItemContext implements TreeItemRecord {
  readonly #options = injectDeferred(OrigamiTreeItemOptions);
  /** The item's root. */
  readonly tree = inject(TreeContext);
  readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  /** The registered Group's element, which makes the item a branch. */
  readonly #group = signal<HTMLElement | null>(null);
  /** The registered Toggle's element. */
  #toggle: HTMLElement | null = null;
  #destroyed = false;

  /**
   * The nearest item of the same root, or null at level 1. An item of another root, such as an
   * outer tree around an independent inner one, isn't a parent.
   */
  readonly parent: TreeItemContext | null;
  /** 1 for the root's top-level items. */
  readonly level: number;

  readonly value = computed(() => this.#options().value());
  readonly focusableWhenDisabled = computed(() => this.#options().focusableWhenDisabled());
  readonly disabled: Signal<boolean>;
  readonly branch = computed(() => this.#group() !== null);
  readonly expanded = computed(() => this.branch() && this.tree.expanded().includes(this.value()));
  readonly visible: Signal<boolean>;
  readonly selected = computed(() => this.tree.selection().includes(this.value()));
  /**
   * The composed Collapsible's expansion: the effective expansion, whose writes (a Group's native
   * or validation reveal) request it through the root while this item is an enabled branch.
   */
  readonly collapsibleExpanded = linkedSignal(() => this.expanded(), {
    set: (expanded) => {
      if (!this.#destroyed && this.branch() && !this.disabled()) {
        this.tree.requestExpansion(this.value(), expanded);
      }
    },
  });

  constructor() {
    const nearest = inject(TreeItemContext, { skipSelf: true, optional: true });
    let parent: TreeItemContext | null = null;

    if (nearest !== null && nearest.tree === this.tree) {
      parent = nearest;
    }

    this.parent = parent;
    this.level = (parent?.level ?? 0) + 1;
    this.disabled = computed(() => {
      const ancestorDisabled = parent?.disabled() ?? false;

      return this.tree.disabled() || this.#options().disabled() || ancestorDisabled;
    });
    this.visible = computed(() => {
      if (parent === null) {
        return true;
      }

      return parent.expanded() && parent.visible();
    });

    inject(DestroyRef).onDestroy(() => {
      this.#destroyed = true;
    });
  }

  /**
   * @internal Registers the item's Group from its `ngOnInit`, unless its view is already
   * destroyed; `destroyRef` removes it. A second mounted Group fails clearly.
   */
  registerGroup(element: HTMLElement, destroyRef: DestroyRef): void {
    if (destroyRef.destroyed) {
      return;
    }

    if (this.#group() !== null) {
      throw new Error("A Tree item supports only one mounted Group.");
    }

    this.#group.set(element);
    destroyRef.onDestroy(() => {
      if (this.#group() === element) {
        this.#group.set(null);
      }
    });
  }

  /**
   * @internal Registers the item's Toggle from its `ngOnInit`, unless its view is already
   * destroyed; `destroyRef` removes it. A second mounted Toggle fails clearly.
   */
  registerToggle(element: HTMLElement, destroyRef: DestroyRef): void {
    if (destroyRef.destroyed) {
      return;
    }

    if (this.#toggle !== null) {
      throw new Error("A Tree item supports only one mounted Toggle.");
    }

    this.#toggle = element;
    destroyRef.onDestroy(() => {
      if (this.#toggle === element) {
        this.#toggle = null;
      }
    });
  }

  /** Whether `element` is this item's registered Toggle. */
  hasToggle(element: HTMLElement): boolean {
    return this.#toggle === element;
  }

  /**
   * Whether a click on `target` is the row's own: inside neither the registered Group, which
   * holds every child item, nor the registered Toggle.
   */
  ownsClick(target: Node): boolean {
    const group = this.#group();
    const inGroup = group !== null && group.contains(target);
    const inToggle = this.#toggle !== null && this.#toggle.contains(target);

    return !inGroup && !inToggle;
  }

  /**
   * The typeahead text, read when a key is pressed: the `label` Option, else the host's text
   * outside its Group, its Toggle and every `aria-hidden="true"` subtree, with whitespace
   * collapsed and trimmed.
   */
  text(): string {
    const label = this.#options().label();

    if (label !== null) {
      return label;
    }

    const group = this.#group();
    const toggle = this.#toggle;
    const walker = this.element.ownerDocument.createTreeWalker(
      this.element,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
      {
        acceptNode: (node) => {
          const decorative = node instanceof Element && node.getAttribute("aria-hidden") === "true";

          if (node === group || node === toggle || decorative) {
            return NodeFilter.FILTER_REJECT;
          }

          if (node.nodeType === Node.TEXT_NODE) {
            return NodeFilter.FILTER_ACCEPT;
          }

          return NodeFilter.FILTER_SKIP;
        },
      },
    );
    let text = "";

    while (walker.nextNode() !== null) {
      text += walker.currentNode.textContent ?? "";
    }

    return text.replace(/\s+/g, " ").trim();
  }
}

/** Locally provided readonly facade for the nearest Tree item. */
@Service({ autoProvided: false })
export class OrigamiTreeItemState {
  readonly #context = inject(TreeItemContext);

  /** Whether the item is a branch whose value is in the root's expanded set. */
  readonly expanded: Signal<boolean> = this.#context.expanded;
  /** Whether the item's value is selected. */
  readonly selected: Signal<boolean> = this.#context.selected;
  /** The item's effective disabled state: the root's, its own or any ancestor item's. */
  readonly disabled: Signal<boolean> = this.#context.disabled;
  /** Whether a Group is registered under the item, which makes it a branch. */
  readonly branch: Signal<boolean> = this.#context.branch;
  /** The item's depth: 1 for the root's top-level items. */
  readonly level: Signal<number>;

  constructor() {
    const level = this.#context.level;

    this.level = computed(() => level);
  }
}

/**
 * A Tree item: the focusable `role="treeitem"` row, with `aria-level`, `aria-selected` always
 * `"true"` or `"false"`, `aria-expanded` only on a branch (an item with a registered
 * `ogTreeGroup`), `aria-disabled="true"` while disabled, the roving `tabindex`, and empty
 * `data-selected`, `data-expanded` and `data-disabled` markers. It finds its parent through the
 * nearest item of the same root, so a recursive `ngTemplateOutlet` must pass `injector:
 * 'outlet'`. It is visible while no ancestor item is collapsed; a hidden item is out of the arrow
 * sequence, typeahead and the tab stop. Its effective disabled state is the root's, its own or
 * any ancestor item's.
 *
 * A click on the row itself, outside its Group and its Toggle, focuses it and, while it is
 * visible and enabled, selects it (Single) or toggles it and makes it the anchor (Multiple); with
 * Shift, Multiple adds the range from the anchor. A click Angular replays after hydration acts the
 * same, once. Keys pressed on the item's own host follow the root's keyboard model; a keydown
 * Angular replays is ignored. It composes `ogCollapsible`, whose expansion is the root's
 * expanded set, so its Group hides through Collapsible Panel and Presence. Supported hosts are
 * non-interactive elements, such as `li` or `div`; interactive row content is unsupported. Its
 * accessible name comes from its content, a named Toggle's name included, so name every item with
 * `aria-label`. Requires a nearest Tree root.
 */
@Directive({
  selector: "[ogTreeItem]",
  exportAs: "ogTreeItem",
  hostDirectives: [OrigamiCollapsible],
  providers: [
    TreeItemContext,
    OrigamiTreeItemState,
    OrigamiTreeItemOptions.provideExisting(() => OrigamiTreeItem),
    OrigamiCollapsibleOptions.provideFactory(() => {
      const item = inject(TreeItemContext);
      const options = injectDeferred(OrigamiTreeItemOptions);

      return {
        expanded: item.collapsibleExpanded,
        disabled: item.disabled,
        hiding: computed(() => options().hiding()),
      };
    }),
  ],
  host: {
    role: "treeitem",
    "[attr.aria-level]": "level",
    "[attr.aria-expanded]": "ariaExpanded()",
    "[attr.aria-selected]": "selected()",
    "[attr.aria-disabled]": "ariaDisabled()",
    "[attr.tabindex]": "tabIndex()",
    "[attr.data-selected]": "selectedAttribute()",
    "(click)": "clicked($event)",
    "(keydown)": "keydown($event)",
    "(focus)": "focused($event)",
    "(blur)": "blurred()",
  },
})
export class OrigamiTreeItem implements OrigamiTreeItemOptions {
  /**
   * Own value input, required; distinct across the whole tree. Replaced Options supply the
   * effective value.
   */
  readonly value = input.required<string>();
  /** Own disabled input, default false with boolean-attribute coercion; replaced Options supply effective policy instead. */
  readonly disabled = input(false, { transform: booleanAttribute });
  /** Own input keeping the disabled item focusable, default false with boolean-attribute coercion; replaced Options supply effective policy instead. */
  readonly focusableWhenDisabled = input(false, { transform: booleanAttribute });
  /** Own typeahead text input, default null (the item's own text); replaced Options supply the effective text. */
  readonly label = input<string | null>(null);
  /** Own collapsed hiding input for the item's Group, default `hidden`; replaced Options supply the effective policy. */
  readonly hiding = input<OrigamiCollapsibleHiding>("hidden");
  /** This item's readonly observation: expanded, selected, disabled, branch and level. */
  readonly state = inject(OrigamiTreeItemState);

  readonly #context = inject(TreeItemContext);
  readonly #tree = this.#context.tree;
  readonly #element = this.#context.element;
  readonly #destroyRef = inject(DestroyRef);

  /** @internal Depth. */
  protected readonly level = this.#context.level;
  /** @internal Selected ARIA observation, always `true` or `false`. */
  protected readonly selected = this.#context.selected;

  /** @internal Present only on a branch. */
  protected readonly ariaExpanded = computed(() => {
    if (!this.#context.branch()) {
      return null;
    }

    return String(this.#context.expanded());
  });

  /** @internal Present only while disabled. */
  protected readonly ariaDisabled = computed(() => {
    if (this.#context.disabled()) {
      return "true";
    }

    return null;
  });

  /** @internal Selected host marker. */
  protected readonly selectedAttribute = computed(() => {
    if (this.#context.selected()) {
      return "";
    }

    return null;
  });

  /** @internal Roving tab stop. */
  protected readonly tabIndex = computed(() => {
    if (this.#tree.roving.tabStop() === this.#element) {
      return "0";
    }

    return "-1";
  });

  /** @internal Registers with its own root once Angular has set its inputs. */
  ngOnInit(): void {
    const context = this.#context;

    this.#tree.registerItem(context, this.#destroyRef);
    this.#tree.roving.register(
      {
        element: this.#element,
        value: context.value,
        // A hidden item is out of the arrow sequence, typeahead and the tab stop.
        disabled: computed(() => context.disabled() || !context.visible()),
        focusable: computed(() => context.visible() && context.focusableWhenDisabled()),
        label: () => context.text(),
      },
      this.#destroyRef,
    );
  }

  /**
   * @internal A click, live or replayed, on the row itself: outside its Group, which holds every
   * child item, and outside its Toggle. A replayed click whose target has left the host is
   * dropped. A click that reaches the item before its first update (an incremental view Angular
   * is still claiming) is applied after that update, with the same checks.
   */
  protected clicked(event: MouseEvent): void {
    const target = event.target;

    if (!(target instanceof Node)) {
      return;
    }

    const range = event.shiftKey;

    this.#tree.whenReady(
      () => this.#tree.registered(this.#context),
      () => {
        if (this.#element.contains(target) && this.#context.ownsClick(target)) {
          this.#tree.activate(this.#context, range);
        }
      },
    );
  }

  /** @internal Keys pressed on the item's own host; bubbled, replayed, cancelled and composing keys are ignored. */
  protected keydown(event: KeyboardEvent): void {
    const ignored =
      event.target !== this.#element ||
      replayed(event) ||
      event.defaultPrevented ||
      event.isComposing;

    if (ignored) {
      return;
    }

    this.#tree.keydown(this.#context, event);
  }

  /**
   * @internal Focus tracking for the roving tab stop. A deferred or replayed focus updates the
   * roving record only while this item still has focus.
   */
  protected focused(event: FocusEvent): void {
    const replay = replayed(event);

    this.#tree.whenReady(
      () => this.#tree.registered(this.#context),
      (deferred) => {
        const late = replay || deferred;

        if (late && !hasFocus(this.#element)) {
          return;
        }

        this.#tree.roving.focus(this.#element);
      },
    );
  }

  /** @internal Focus tracking for the roving tab stop. */
  protected blurred(): void {
    this.#tree.roving.blur(this.#element);
  }
}
