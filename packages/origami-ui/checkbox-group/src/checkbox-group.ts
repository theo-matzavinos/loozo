import {
  DestroyRef,
  Directive,
  ElementRef,
  booleanAttribute,
  inject,
  input,
  model,
} from "@angular/core";
import { outputFromObservable } from "@angular/core/rxjs-interop";
import type { FormValueControl } from "@angular/forms/signals";
import { ɵOrigamiDescribedBy } from "@loozo/origami-ui/utils";
import { CheckboxGroupContext } from "./checkbox-group-context";
import { OrigamiCheckboxGroupOptions } from "./checkbox-group-options";
import { OrigamiCheckboxGroupState } from "./checkbox-group-state";

/**
 * A group of checkboxes that binds one array of values: each `ogCheckboxGroupItem` is checked
 * while the array holds its value, and an optional `ogCheckboxGroupParent` checks or clears every
 * member it can change. A member's activation adds its value at the end or removes it, in a new
 * array that keeps every other value, including values no member has; the group never writes
 * without user action, and removing a member never prunes. Static `role="group"` (a consumer's
 * static `role` overrides it). Every member and the Parent is its own tab stop; there are no
 * arrow keys.
 *
 * It is an Angular Signal Forms value control: `[formField]` binds its `value` model, writes its
 * `disabled` input and listens to `touch`, which it emits when focus leaves the group, not while
 * focus moves between its checkboxes; `focusBoundControl()` calls `focus()`. User activation is
 * dropped while disabled and while the `[formField]` on the root is readonly. Use `minLength(1)`
 * for "pick at least one": `required()` accepts an empty array. It joins its nearest `ogField`
 * on its own, without `ogFieldControl`: inside a Field its `aria-labelledby` names the Field's
 * Labels, replacing a static value, and is absent while there is none, and its
 * `aria-describedby` names the Field's Descriptions, then its mounted Errors. The root binds no
 * `aria-invalid`, `aria-required`, `aria-readonly` or `data-disabled`; inside a Field every
 * member and the Parent carry `aria-invalid` and `aria-readonly`, and each carries its own
 * `data-disabled`. It registers once Angular has set its inputs. Outside a Field, and as a second
 * control the Field ignores, it keeps a static `aria-labelledby`, and a static
 * `aria-describedby` while no other describer on the element, such as a co-applied
 * `ogTooltipTrigger`, names an ID.
 * @example
 * ```html
 * <div ogField>
 *   <span ogFieldLabel>Toppings</span>
 *   <div ogCheckboxGroup [formField]="form.toppings">
 *     <label><button ogCheckboxGroupParent></button> All toppings</label>
 *     <label><button ogCheckboxGroupItem value="olive"></button> Olives</label>
 *     <label><button ogCheckboxGroupItem value="pepper"></button> Peppers</label>
 *   </div>
 * </div>
 * ```
 */
@Directive({
  selector: "[ogCheckboxGroup]",
  exportAs: "ogCheckboxGroup",
  hostDirectives: [ɵOrigamiDescribedBy],
  providers: [
    CheckboxGroupContext,
    OrigamiCheckboxGroupState,
    OrigamiCheckboxGroupOptions.provideExisting(() => OrigamiCheckboxGroup),
  ],
  host: {
    role: "group",
    "[attr.aria-labelledby]": "ariaLabelledBy()",
    "(focusout)": "focusLeft($event)",
  },
})
export class OrigamiCheckboxGroup
  implements OrigamiCheckboxGroupOptions, FormValueControl<readonly string[]>
{
  /**
   * Own readonly-array model, default empty; `valueChange` emits user activations written to
   * this model, and `[formField]` binds it. Replaced Options supply the effective value instead
   * and do not fabricate this output.
   */
  readonly value = model<readonly string[]>([]);
  /**
   * Own disabled input, default false with boolean-attribute coercion; `[formField]` writes it
   * from the field's `disabled()` rules. Replaced Options supply effective policy instead.
   */
  readonly disabled = input(false, { transform: booleanAttribute });
  /** This group's readonly effective Options observation, shared with its descendants. */
  readonly state = inject(OrigamiCheckboxGroupState);

  readonly #context = inject(CheckboxGroupContext);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);

  /**
   * Emits when focus leaves the group; `[formField]` marks its field touched. On engines where a
   * click doesn't focus a button (macOS Safari; macOS Firefox by default), clicking from one
   * checkbox to another moves focus to nothing first, so it emits. Removing or natively disabling
   * the focused member may emit nothing, depending on the engine.
   */
  readonly touch = outputFromObservable(this.#context.touches);

  /** @internal The Field's Label IDs inside a Field; otherwise the static value. */
  protected readonly ariaLabelledBy = this.#context.labelledBy;

  /** @internal Joins the nearest Field once Angular has set its inputs. */
  ngOnInit(): void {
    this.#context.registerWithField(this.#destroyRef);
  }

  /**
   * Focuses the first member, in DOM order, that takes focus: an enabled one, else a focusable
   * disabled one; never the Parent. It stops at the first one it tries that takes focus or already
   * has it. Does nothing while no member takes focus. Signal Forms' `focusBoundControl()` calls it.
   * A listener that destroys it, replaces its Options or parts, writes its state or moves focus
   * while it's still opening, closing, activating or dragging isn't supported (repository rule).
   * @param options - Passed to the member's native `focus()`.
   */
  focus(options?: FocusOptions): void {
    this.#context.focus(options);
  }

  /** @internal Touch notification for Signal Forms, only when focus leaves the root's element. */
  protected focusLeft(event: FocusEvent): void {
    const next = event.relatedTarget;

    if (next instanceof Node && this.#element.contains(next)) {
      return;
    }

    this.#context.left();
  }
}
