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
 * Checkboxes that share one array of values. Put an `ogCheckboxGroupItem` button inside it for each
 * choice, checked while the array holds its value, and optionally an `ogCheckboxGroupParent` that
 * checks or clears all the items it can change. Give each checkbox its own name, such as a
 * `<label>` around it.
 *
 * Checking an item adds its value at the end of a new array, and unchecking removes it. Values that
 * no item has are kept, and removing an item doesn't remove its value. Each enabled checkbox is its
 * own tab stop, and there are no arrow keys.
 *
 * It is an Angular Signal Forms control: put `[formField]` on the root, which emits `touch` when
 * focus leaves the group. For "pick at least one" use `minLength()` with 1, since `required()`
 * accepts an empty array. While the field is readonly the user can't change the value.
 *
 * Inside an `ogField` the group is the Field's control: the Field's Labels name it and its
 * Descriptions and Errors describe it, while `aria-invalid` and `aria-readonly` go on each
 * checkbox. Outside one, name the group with `aria-label` or `aria-labelledby`.
 *
 * It sets `role="group"` and no `data-disabled`, which is on each checkbox. It has no native form
 * submission.
 *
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
