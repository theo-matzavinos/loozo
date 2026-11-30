import { DestroyRef, Directive, computed, forwardRef, inject, input } from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import { injectDeferred, injectUniqueId } from "@loozo/origami-ui/utils";
import { FieldsetContext } from "./fieldset-context";

/** Effective Description identity, named by its Fieldset. */
export abstract class OrigamiFieldsetDescriptionOptions {
  /** Effective DOM ID; the Fieldset's `aria-describedby` names it while it is mounted. */
  abstract readonly id: Signal<string>;

  /**
   * Substitutes the Description's entire effective Options.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references.
   * @returns A local provider.
   */
  static provideExisting(
    type: () =>
      | Type<OrigamiFieldsetDescriptionOptions>
      | AbstractType<OrigamiFieldsetDescriptionOptions>,
  ): Provider {
    return { provide: OrigamiFieldsetDescriptionOptions, useExisting: forwardRef(type) };
  }

  /**
   * Substitutes reactive Description identity.
   * @param factory - Runs in injection context and supplies the required `id` signal.
   * @returns A local provider; defaults on an unused directive cannot repair missing Options.
   */
  static provideFactory(factory: () => OrigamiFieldsetDescriptionOptions): Provider {
    return { provide: OrigamiFieldsetDescriptionOptions, useFactory: factory };
  }
}

/**
 * Hint text for its nearest Fieldset as a whole, such as what the group is for. It binds its
 * effective `id`, and the Fieldset's `aria-describedby` names it while it is mounted, before every
 * `ogFieldsetError`, with several Descriptions in the order they registered. A hint for one
 * member is that member's `ogFieldDescription`. It registers once Angular has set its inputs.
 * Outside a Fieldset it binds only its `id`.
 * Co-applied with another Origami part that has an `id` input, such as `ogFieldDescription`,
 * both parts' effective IDs must be the same: an authored `id` that reaches both `id` inputs,
 * or replacement Options on both resolving the same ID (an authored `id` doesn't reach a
 * replacement); otherwise one association dangles.
 *
 * @example
 * ```html
 * <p ogFieldsetDescription>Where your card statements go.</p>
 * ```
 */
@Directive({
  selector: "[ogFieldsetDescription]",
  providers: [OrigamiFieldsetDescriptionOptions.provideExisting(() => OrigamiFieldsetDescription)],
  host: { "[id]": "effectiveId()" },
})
export class OrigamiFieldsetDescription implements OrigamiFieldsetDescriptionOptions {
  /** Own ID input, default opaque hydration-stable generated identity. Static/bound IDs drive default Options; replacements supply effective ID instead. */
  readonly id = input(injectUniqueId("fieldset-description"));

  readonly #options = injectDeferred(OrigamiFieldsetDescriptionOptions);
  readonly #fieldset = inject(FieldsetContext, { optional: true });
  readonly #destroyRef = inject(DestroyRef);

  /** @internal Readonly effective host identity. */
  protected readonly effectiveId = computed(() => this.#options().id());

  /** @internal Joins the nearest Fieldset's Descriptions once Angular has set its inputs. */
  ngOnInit(): void {
    this.#fieldset?.registerDescription({ id: () => this.#options().id() }, this.#destroyRef);
  }
}
