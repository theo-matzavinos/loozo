import { DestroyRef, Directive, computed, forwardRef, inject, input } from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import { injectDeferred, injectUniqueId } from "@loozo/origami-ui/utils";
import { FieldsetContext } from "./fieldset-context";

/** Effective Error identity, named by its Fieldset. */
export abstract class OrigamiFieldsetErrorOptions {
  /** Effective DOM ID; the Fieldset's `aria-describedby` names it while it is mounted. */
  abstract readonly id: Signal<string>;

  /**
   * Substitutes the Error's entire effective Options.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiFieldsetErrorOptions> | AbstractType<OrigamiFieldsetErrorOptions>,
  ): Provider {
    return { provide: OrigamiFieldsetErrorOptions, useExisting: forwardRef(type) };
  }

  /**
   * Substitutes reactive Error identity.
   * @param factory - Runs in injection context and supplies the required `id` signal.
   * @returns A local provider; defaults on an unused directive cannot repair missing Options.
   */
  static provideFactory(factory: () => OrigamiFieldsetErrorOptions): Provider {
    return { provide: OrigamiFieldsetErrorOptions, useFactory: factory };
  }
}

/**
 * A message about its nearest Fieldset's group as a whole, such as a rule across several members.
 * It binds its effective `id`, and the Fieldset's `aria-describedby` names it while it is mounted,
 * after every `ogFieldsetDescription`, with several Errors in the order they registered. Render it
 * inside the fieldset under `@if (fieldset.state.errorsShown())`: mounting and unmounting it adds
 * and removes it from `aria-describedby`. The message text is yours; `state.errors()` holds the
 * group's own Signal Forms errors. It registers once Angular has set its inputs. Outside a
 * Fieldset it binds only its `id`.
 * Co-applied with another Origami part that has an `id` input, such as `ogFieldError`,
 * both parts' effective IDs must be the same: an authored `id` that reaches both `id` inputs,
 * or replacement Options on both resolving the same ID (an authored `id` doesn't reach a
 * replacement); otherwise one association dangles.
 *
 * @example
 * ```html
 * @if (address.state.errorsShown()) {
 *   <p ogFieldsetError>{{ address.state.errors()[0]?.message }}</p>
 * }
 * ```
 */
@Directive({
  selector: "[ogFieldsetError]",
  providers: [OrigamiFieldsetErrorOptions.provideExisting(() => OrigamiFieldsetError)],
  host: { "[id]": "effectiveId()" },
})
export class OrigamiFieldsetError implements OrigamiFieldsetErrorOptions {
  /** Own ID input, default opaque hydration-stable generated identity. Static/bound IDs drive default Options; replacements supply effective ID instead. */
  readonly id = input(injectUniqueId("fieldset-error"));

  readonly #options = injectDeferred(OrigamiFieldsetErrorOptions);
  readonly #fieldset = inject(FieldsetContext, { optional: true });
  readonly #destroyRef = inject(DestroyRef);

  /** @internal Readonly effective host identity. */
  protected readonly effectiveId = computed(() => this.#options().id());

  /** @internal Joins the nearest Fieldset's Errors once Angular has set its inputs. */
  ngOnInit(): void {
    this.#fieldset?.registerError({ id: () => this.#options().id() }, this.#destroyRef);
  }
}
