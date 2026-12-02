import {
  DestroyRef,
  Directive,
  ElementRef,
  booleanAttribute,
  computed,
  forwardRef,
  inject,
  input,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import {
  OrigamiCollapsibleTrigger,
  OrigamiCollapsibleTriggerOptions,
} from "@loozo/origami-ui/collapsible";
import { injectUniqueId } from "@loozo/origami-ui/utils";
import { NavigationMenuItemContext } from "./navigation-menu-item";

/**
 * Effective upper Trigger identity and disabled focusability, forwarded to the composed
 * Collapsible Trigger Options token. Helper providers replace them locally.
 */
export abstract class OrigamiNavigationMenuTriggerOptions {
  /** Authoritative reactive DOM ID for this Trigger and its mounted Panel's labelling association. */
  abstract readonly id: Signal<string>;
  /**
   * While the item is disabled, the Trigger stays focusable: `aria-disabled="true"` and
   * `data-disabled` without native `disabled`. Activation stays blocked, but the button's own
   * `(click)` listeners still run. Default false.
   */
  abstract readonly focusableWhenDisabled: Signal<boolean>;

  /**
   * Replaces upper Trigger configuration; no lower Options replacement is required.
   * @param type - Compatible concrete or abstract class supplier, allowing forward references.
   * @returns A local provider.
   */
  static provideExisting(
    type: () =>
      | Type<OrigamiNavigationMenuTriggerOptions>
      | AbstractType<OrigamiNavigationMenuTriggerOptions>,
  ): Provider {
    return { provide: OrigamiNavigationMenuTriggerOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces upper Trigger configuration as a whole.
   * @param factory - Injection-context factory supplying the required `id` and
   *   `focusableWhenDisabled` signals.
   * @returns A local provider; lower behavior reads this upper token, not the upper directive.
   */
  static provideFactory(factory: () => OrigamiNavigationMenuTriggerOptions): Provider {
    return { provide: OrigamiNavigationMenuTriggerOptions, useFactory: factory };
  }
}

/**
 * Native `type="button"` disclosure button of a Navigation menu item, composed through
 * Collapsible, and through it `ogButton`: `aria-expanded`, `aria-controls` while its Panel is
 * mounted, `data-expanded` and the item's disabled policy are Collapsible's. Click, tap, Enter and
 * Space toggle its panel; opening closes any other panel. No key handler is added beyond the
 * root's Escape, and Tab moves on in authored order. Its accessible name is its content, or an
 * `aria-label` such as "More Docs pages" when it sits next to the item's own link. Requires a
 * nearest Navigation menu Item; one Trigger per item.
 */
@Directive({
  selector: "button[ogNavigationMenuTrigger]",
  hostDirectives: [OrigamiCollapsibleTrigger],
  providers: [
    OrigamiNavigationMenuTriggerOptions.provideExisting(() => OrigamiNavigationMenuTrigger),
    OrigamiCollapsibleTriggerOptions.provideFactory(() => {
      const upper = inject(OrigamiNavigationMenuTriggerOptions);

      return {
        id: upper.id,
        disabled: computed(() => false),
        focusableWhenDisabled: upper.focusableWhenDisabled,
      };
    }),
  ],
  host: {
    "(pointerenter)": "entered($event)",
    "(pointerleave)": "left($event)",
    "(pointerdown)": "pressed()",
  },
})
export class OrigamiNavigationMenuTrigger implements OrigamiNavigationMenuTriggerOptions {
  /** Own ID input, default opaque generated identity; static/bound IDs remain authoritative unless upper Options are replaced. */
  readonly id = input(injectUniqueId("navigation-menu-trigger"));
  /** Own input keeping the Trigger focusable while its item is disabled, default false with boolean-attribute coercion; replaced Options supply effective policy instead. */
  readonly focusableWhenDisabled = input(false, { transform: booleanAttribute });

  readonly #item = inject(NavigationMenuItemContext);
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);

  /** @internal A mouse or pen resting on the Trigger opens its panel, or switches to it. */
  protected entered(event: PointerEvent): void {
    this.#item.root.intent.triggerEnter(this.#item, event);
  }

  /** @internal Leaving toward the panel arms the corridor; otherwise a hover-opened panel closes. */
  protected left(event: PointerEvent): void {
    this.#item.root.intent.triggerLeave(this.#item, event);
  }

  /** @internal A press gives way to the click: a pending hover open is cancelled. */
  protected pressed(): void {
    this.#item.root.intent.triggerPress(this.#item);
  }

  /** @internal Records this Trigger's element on its item once Angular has set its inputs. */
  ngOnInit(): void {
    if (this.#destroyRef.destroyed) {
      return;
    }

    this.#item.trigger = this.#host;
    this.#destroyRef.onDestroy(() => {
      if (this.#item.trigger === this.#host) {
        this.#item.trigger = null;
      }
    });
  }
}
