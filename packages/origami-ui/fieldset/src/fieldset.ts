import { DestroyRef, Directive, HostAttributeToken, computed, inject, input } from "@angular/core";
import type { FieldTree } from "@angular/forms/signals";
import { ɵOrigamiDescribedBy } from "@loozo/origami-ui/utils";
import { FieldsetContext } from "./fieldset-context";
import { OrigamiFieldsetOptions } from "./fieldset-options";
import { OrigamiFieldsetState } from "./fieldset-state";

/**
 * Groups related controls on a native `<fieldset>` under a name, with group hints and the group's
 * own Signal Forms errors: its `aria-labelledby` names every `ogFieldsetLegend`, and its
 * `aria-describedby` names every `ogFieldsetDescription`, then every mounted `ogFieldsetError`,
 * each in registration order. With `[field]` bound to a group's tree, such as `checkout.address`,
 * it exposes that tree's `disabled`, `touched` and own `errors` as `state`, with `errorsShown` for
 * gating the group's Errors, and binds empty `data-disabled` and `data-invalid` (errors shown).
 *
 * It isn't a Field: it has no control, and each member keeps its own Field, Label and Errors.
 * Disabled reaches members through Signal Forms (a disabled group disables the controls bound to
 * its children), never through the DOM: it binds no native `disabled`, `aria-disabled`,
 * `aria-invalid` or `aria-required`. While no Legend is registered, its `aria-labelledby` is the
 * template's static value, else absent; a static `aria-describedby` is kept only while no
 * Description or Error is registered. Parts join the nearest Fieldset, so a nested one is
 * independent. A directive that composes it through `hostDirectives` must itself match only
 * `<fieldset>`; a Fieldset on an element where another Origami part writes `aria-labelledby`,
 * `data-disabled` or `data-invalid`, such as a Stepper Step, a Collapsible or a Field, is
 * unsupported: put the fieldset inside it.
 *
 * @example
 * ```html
 * <fieldset ogFieldset [field]="checkout.address" #address="ogFieldset">
 *   <div ogFieldsetLegend>Billing address</div>
 *   <p ogFieldsetDescription>Where your card statements go.</p>
 *   …member Fields…
 *   @if (address.state.errorsShown()) {
 *     <p ogFieldsetError>{{ address.state.errors()[0]?.message }}</p>
 *   }
 * </fieldset>
 * ```
 */
@Directive({
  selector: "fieldset[ogFieldset]",
  exportAs: "ogFieldset",
  hostDirectives: [ɵOrigamiDescribedBy],
  providers: [
    FieldsetContext,
    OrigamiFieldsetState,
    OrigamiFieldsetOptions.provideExisting(() => OrigamiFieldset),
  ],
  host: {
    "[attr.aria-labelledby]": "labelledBy()",
    "[attr.data-disabled]": "disabledAttribute()",
    "[attr.data-invalid]": "invalidAttribute()",
  },
})
export class OrigamiFieldset implements OrigamiFieldsetOptions {
  /**
   * Own Signal Forms tree of the group, default undefined, read at render; replaced Options
   * supply the effective tree instead.
   */
  readonly field = input<FieldTree<unknown> | undefined>(undefined);
  /** This Fieldset's readonly form state, also injectable by its descendants. */
  readonly state = inject(OrigamiFieldsetState);

  readonly #context = inject(FieldsetContext);
  readonly #describedBy = inject(ɵOrigamiDescribedBy, { self: true });
  readonly #destroyRef = inject(DestroyRef);
  /**
   * The template's `aria-labelledby`. The template, not the element: under hydration the element
   * holds the server's bound value, which can name a Legend that is gone.
   */
  readonly #staticLabelledBy = inject(new HostAttributeToken("aria-labelledby"), {
    optional: true,
  });

  /** @internal Every registered Legend's ID, else the template's static value, else absent. */
  protected readonly labelledBy = computed(() => {
    const ids = this.#context.labelledBy();

    if (ids.length > 0) {
      return ids.join(" ");
    }

    return this.#staticLabelledBy;
  });
  /** @internal Disabled marker. */
  protected readonly disabledAttribute = this.#context.disabledAttribute;
  /** @internal Errors-shown marker. */
  protected readonly invalidAttribute = this.#context.invalidAttribute;

  /** @internal Names the registered Descriptions, then Errors, in the shared `aria-describedby`. */
  ngOnInit(): void {
    this.#describedBy.register(() => this.#context.describedBy(), this.#destroyRef);
  }
}
