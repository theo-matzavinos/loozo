import {
  DestroyRef,
  Directive,
  Service,
  afterRenderEffect,
  booleanAttribute,
  computed,
  forwardRef,
  inject,
  input,
  linkedSignal,
  untracked,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import {
  OrigamiCollapsible,
  OrigamiCollapsibleOptions,
  OrigamiCollapsibleState,
} from "@loozo/origami-ui/collapsible";
import { injectDeferred, injectUniqueValue } from "@loozo/origami-ui/utils";
import { NavigationMenuContext } from "./navigation-menu";

/**
 * Effective upper Item configuration. It drives the composed Collapsible's expansion and disabled
 * state, so replacing only these Options configures the item without lower Options. The lower
 * adapter resolves it after construction, when Angular has set the item's inputs.
 */
export abstract class OrigamiNavigationMenuItemOptions {
  /** The value the root's `value` names to open this item. Values are distinct within a root. */
  abstract readonly value: Signal<string>;
  /** Blocks opening this item by activation and hover; the application can still open it. */
  abstract readonly disabled: Signal<boolean>;

  /**
   * Replaces item Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () =>
      | Type<OrigamiNavigationMenuItemOptions>
      | AbstractType<OrigamiNavigationMenuItemOptions>,
  ): Provider {
    return { provide: OrigamiNavigationMenuItemOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all item Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply value and disabled.
   * @returns A local provider; unused directive defaults are not merged into the result.
   */
  static provideFactory(factory: () => OrigamiNavigationMenuItemOptions): Provider {
    return { provide: OrigamiNavigationMenuItemOptions, useFactory: factory };
  }
}

/** @internal One Item's record in its root: effective Options, and its parts' elements once registered. */
@Service({ autoProvided: false })
export class NavigationMenuItemContext {
  readonly root = inject(NavigationMenuContext);
  readonly #options = injectDeferred(OrigamiNavigationMenuItemOptions);
  /** The registered Trigger's element, set from its `ngOnInit`; read in events and timers only. */
  trigger: HTMLElement | null = null;
  /** The registered Panel's element, set from its `ngOnInit`; read in events and timers only. */
  panel: HTMLElement | null = null;

  readonly value = computed(() => this.#options().value());
  readonly disabled = computed(() => this.#options().disabled());
  /** Whether the root's effective `value` names this item; writes become root requests. */
  readonly expanded = linkedSignal(() => this.root.value() === this.value(), {
    set: (expanded) => this.root.request(this, expanded),
  });
}

/**
 * One top-level entry of a Navigation menu, composing Collapsible: its Trigger and Panel are the
 * Collapsible's, so the disclosure attributes, IDs, `hidden` and the Panel's exit retention are
 * Collapsible's and Presence's. Expansion observes the root's effective `value`; a Trigger's
 * activation requests it from the root, which writes the effective `value`. An item holding only
 * a link needs no Item. Requires a nearest Navigation menu root; orphans fail DI.
 */
@Directive({
  selector: "[ogNavigationMenuItem]",
  exportAs: "ogNavigationMenuItem",
  hostDirectives: [OrigamiCollapsible],
  providers: [
    NavigationMenuItemContext,
    OrigamiNavigationMenuItemOptions.provideExisting(() => OrigamiNavigationMenuItem),
    OrigamiCollapsibleOptions.provideFactory(() => {
      const item = inject(NavigationMenuItemContext);

      return {
        expanded: item.expanded,
        disabled: item.disabled,
        hiding: computed(() => "hidden" as const),
      };
    }),
  ],
})
export class OrigamiNavigationMenuItem implements OrigamiNavigationMenuItemOptions {
  /**
   * Own value input, default a generated value that hydration doesn't keep: an item open in
   * server HTML needs an explicit value. Replaced Options supply the effective value. Two items of
   * one root with the same value are unsupported.
   */
  readonly value = input(injectUniqueValue("navigation-menu-item"));
  /** Own disabled input, default false with boolean-attribute coercion; replaced Options supply the effective policy. */
  readonly disabled = input(false, { transform: booleanAttribute });
  /**
   * This item's readonly observation, from its composed Collapsible: `expanded` is whether the
   * root's effective `value` requests this item, also while its Panel isn't mounted or hydrated
   * (a mounted Panel's State says what is shown), and `disabled` is the item's effective disabled
   * state.
   */
  readonly state = inject(OrigamiCollapsibleState);

  readonly #context = inject(NavigationMenuItemContext);
  readonly #destroyRef = inject(DestroyRef);

  constructor() {
    // Rendered disabled cancels this item's pending hover open, so enabling it again before the
    // delay expires doesn't revive it. Browser only, after the render that shows the change.
    afterRenderEffect(() => {
      if (this.#context.disabled()) {
        untracked(() => this.#context.root.intent.itemDisabled(this.#context));
      }
    });
  }

  /** @internal Registers this item with its root once Angular has set its inputs. */
  ngOnInit(): void {
    this.#context.root.register(this.#context, this.#destroyRef);
  }
}
