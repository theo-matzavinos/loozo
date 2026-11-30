import { DestroyRef, Directive, computed, forwardRef, inject, input } from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import { injectDeferred, injectUniqueId } from "@loozo/origami-ui/utils";
import { FieldsetContext } from "./fieldset-context";

/** Effective Legend identity, named by its Fieldset. */
export abstract class OrigamiFieldsetLegendOptions {
  /** Effective DOM ID; the Fieldset's `aria-labelledby` names it while it is mounted. */
  abstract readonly id: Signal<string>;

  /**
   * Substitutes the Legend's entire effective Options.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiFieldsetLegendOptions> | AbstractType<OrigamiFieldsetLegendOptions>,
  ): Provider {
    return { provide: OrigamiFieldsetLegendOptions, useExisting: forwardRef(type) };
  }

  /**
   * Substitutes reactive Legend identity.
   * @param factory - Runs in injection context and supplies the required `id` signal.
   * @returns A local provider; defaults on an unused directive cannot repair missing Options.
   */
  static provideFactory(factory: () => OrigamiFieldsetLegendOptions): Provider {
    return { provide: OrigamiFieldsetLegendOptions, useFactory: factory };
  }
}

/**
 * The visible name of its nearest Fieldset, on any element, such as a `<div>`: it binds its
 * effective `id`, and the Fieldset's `aria-labelledby` names it while it is mounted, with several
 * Legends in the order they registered. On a native `<legend>` the explicit name agrees with the
 * native one. Put it first in the fieldset, so it is read before the controls. It registers once
 * Angular has set its inputs. Outside a Fieldset it binds only its `id`.
 * Co-applied with another Origami part that has an `id` input, such as `ogFieldLabel`,
 * both parts' effective IDs must be the same: an authored `id` that reaches both `id` inputs,
 * or replacement Options on both resolving the same ID (an authored `id` doesn't reach a
 * replacement); otherwise one association dangles.
 *
 * @example
 * ```html
 * <div ogFieldsetLegend>Billing address</div>
 * ```
 */
@Directive({
  selector: "[ogFieldsetLegend]",
  providers: [OrigamiFieldsetLegendOptions.provideExisting(() => OrigamiFieldsetLegend)],
  host: { "[id]": "effectiveId()" },
})
export class OrigamiFieldsetLegend implements OrigamiFieldsetLegendOptions {
  /** Own ID input, default opaque hydration-stable generated identity. Static/bound IDs drive default Options; replacements supply effective ID instead. */
  readonly id = input(injectUniqueId("fieldset-legend"));

  readonly #options = injectDeferred(OrigamiFieldsetLegendOptions);
  readonly #fieldset = inject(FieldsetContext, { optional: true });
  readonly #destroyRef = inject(DestroyRef);

  /** @internal Readonly effective host identity. */
  protected readonly effectiveId = computed(() => this.#options().id());

  /** @internal Joins the nearest Fieldset's Legends once Angular has set its inputs. */
  ngOnInit(): void {
    this.#fieldset?.registerLegend({ id: () => this.#options().id() }, this.#destroyRef);
  }
}
