import {
  DestroyRef,
  Directive,
  ElementRef,
  afterEveryRender,
  forwardRef,
  inject,
  input,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import {
  OrigamiCollapsiblePanel,
  OrigamiCollapsiblePanelOptions,
} from "@loozo/origami-ui/collapsible";
import { OrigamiPresenceState } from "@loozo/origami-ui/presence";
import { injectUniqueId } from "@loozo/origami-ui/utils";
import { NavigationMenuItemContext } from "./navigation-menu-item";

/**
 * Effective upper Panel identity, forwarded to the composed Collapsible Panel Options token.
 * Helper providers replace identity locally.
 */
export abstract class OrigamiNavigationMenuPanelOptions {
  /** Authoritative reactive DOM ID, named by the mounted Trigger's `aria-controls`. */
  abstract readonly id: Signal<string>;

  /**
   * Replaces upper Panel configuration; no lower Options replacement is required.
   * @param type - Compatible concrete or abstract class supplier, allowing forward references.
   * @returns A local provider, resolved after construction.
   */
  static provideExisting(
    type: () =>
      | Type<OrigamiNavigationMenuPanelOptions>
      | AbstractType<OrigamiNavigationMenuPanelOptions>,
  ): Provider {
    return { provide: OrigamiNavigationMenuPanelOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces upper Panel identity as a whole.
   * @param factory - Injection-context factory supplying the required id signal.
   * @returns A local provider; lower bindings use this token instead of unused directive defaults.
   */
  static provideFactory(factory: () => OrigamiNavigationMenuPanelOptions): Provider {
    return { provide: OrigamiNavigationMenuPanelOptions, useFactory: factory };
  }
}

/**
 * A Navigation menu item's panel, composed through Collapsible and Presence and authored inside
 * its item, so Tab goes from its Trigger into its links and on to the next item. `aria-labelledby`,
 * `data-expanded` and `hidden` after exit retention are Collapsible's. While Presence retains it
 * through an exit, it is `inert`, so a closing panel is never a Tab stop or a pointer target; a
 * settled closed panel is only `hidden`, so a native validation reveal can focus a control in it,
 * and server HTML carries no `inert`. Consumers position it (usually `position: absolute` under the list), name it if
 * they give it a role, and own its content and motion. Requires a nearest Navigation menu Item;
 * one Panel per item.
 */
@Directive({
  selector: "[ogNavigationMenuPanel]",
  exportAs: "ogNavigationMenuPanel",
  hostDirectives: [OrigamiCollapsiblePanel],
  providers: [
    OrigamiNavigationMenuPanelOptions.provideExisting(() => OrigamiNavigationMenuPanel),
    OrigamiCollapsiblePanelOptions.provideFactory(() => inject(OrigamiNavigationMenuPanelOptions)),
  ],
  host: {
    "(focusin)": "focused($event)",
    "(pointerenter)": "entered($event)",
    "(pointerleave)": "left($event)",
  },
})
export class OrigamiNavigationMenuPanel implements OrigamiNavigationMenuPanelOptions {
  /** Own ID input, default opaque generated identity; static/bound IDs or substituted upper Options reactively update mounted-only controls links. */
  readonly id = input(injectUniqueId("navigation-menu-panel"));
  /**
   * This Panel's readonly exit retention, from the Presence its Collapsible Panel composes:
   * `state.open()` stays true through a finite exit, so consumers gate content on it.
   */
  readonly state = inject(OrigamiPresenceState);

  readonly #item = inject(NavigationMenuItemContext);
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);

  constructor() {
    // Browser only, after every render rather than a binding: the root also sets `inert` eagerly on
    // Escape, before Angular renders, and an unchanged binding would never undo that write if the
    // same panel reopened before the render.
    afterEveryRender(() => {
      const retained = !this.#item.expanded() && this.state.open();

      if (this.#host.inert !== retained) {
        this.#host.inert = retained;
      }
    });
  }

  /** @internal Focus entering the panel claims it for focus return and makes its open sticky. */
  protected focused(event: FocusEvent): void {
    this.#item.root.panelFocused(this.#item, event);
  }

  /** @internal A hovering pointer over the panel holds a hover-opened panel open. */
  protected entered(event: PointerEvent): void {
    this.#item.root.intent.panelEnter(this.#item, event);
  }

  /** @internal Leaving the panel, except onto its own Trigger, starts a hover-opened panel's close. */
  protected left(event: PointerEvent): void {
    this.#item.root.intent.panelLeave(this.#item, event);
  }

  /** @internal Records this Panel's element on its item once Angular has set its inputs. */
  ngOnInit(): void {
    if (this.#destroyRef.destroyed) {
      return;
    }

    this.#item.panel = this.#host;
    this.#destroyRef.onDestroy(() => {
      if (this.#item.panel === this.#host) {
        this.#item.panel = null;
      }
    });
  }
}
