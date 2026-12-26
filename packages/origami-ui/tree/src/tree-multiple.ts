import {
  DestroyRef,
  Directive,
  ElementRef,
  booleanAttribute,
  computed,
  forwardRef,
  inject,
  input,
  model,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type, WritableSignal } from "@angular/core";
import { outputFromObservable } from "@angular/core/rxjs-interop";
import type { FormValueControl } from "@angular/forms/signals";
import { ɵrequestMultipleSelection } from "@loozo/origami-ui/collection";
import { ɵOrigamiFieldMembership } from "@loozo/origami-ui/field";
import { injectDeferred, ɵOrigamiDescribedBy } from "@loozo/origami-ui/utils";
import { OrigamiTreeState, TreeContext, TreeRootOptions, ɵOrigamiTreeRoot } from "./tree";

/** Effective Multiple configuration, replaced as a whole rather than merged with unused defaults. */
export abstract class OrigamiTreeMultipleOptions {
  /**
   * Writable selected values; the direct directive model defaults to empty. Values no item has
   * persist in order and are never pruned; user selection writes new arrays. External writes
   * remain authoritative.
   */
  abstract readonly value: WritableSignal<readonly string[]>;
  /**
   * Writable expanded branch values; the direct directive model defaults to empty. Values no
   * mounted item has persist in order; expansion requests write new arrays. External writes
   * remain authoritative.
   */
  abstract readonly expanded: WritableSignal<readonly string[]>;
  /**
   * Blocks every item's user selection and expansion, not external configuration writes; default
   * false. Every item is disabled; the tab stop moves to the first visible
   * `focusableWhenDisabled` item, else there is none.
   */
  abstract readonly disabled: Signal<boolean>;

  /**
   * Replaces Multiple Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiTreeMultipleOptions> | AbstractType<OrigamiTreeMultipleOptions>,
  ): Provider {
    return { provide: OrigamiTreeMultipleOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all Multiple Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply value, expanded and disabled.
   * @returns A local provider. Ordinary writable signals do not emit an unused directive model's output.
   */
  static provideFactory(factory: () => OrigamiTreeMultipleOptions): Provider {
    return { provide: OrigamiTreeMultipleOptions, useFactory: factory };
  }
}

/**
 * A tree view in which any number of items can be selected: nested items that open and close. Put
 * `ogTreeItem`s inside it, and a branch's children in an `ogTreeGroup` inside its item. Every value
 * must be different across the whole tree, and you name each item.
 *
 * `value` holds the selected values and `expanded` the values of the open branches. Removing an
 * item removes its value from neither.
 *
 * A click, Enter or Space selects an item or deselects it. With Shift, a click adds the visible
 * enabled items from the anchor, where the range began, to the clicked one, and Up and Down add the
 * enabled item they move to. Ctrl+A or Cmd+A selects every visible enabled item, or deselects them
 * if all are. Up, Down, Home, End and typing a name move focus between the visible items. Right
 * opens a closed branch or enters an open one, Left closes it or moves to its parent, swapped in
 * right-to-left text, and `*` opens the focused item and its siblings, if they are enabled
 * branches. The items share one tab stop.
 *
 * It is an Angular Signal Forms control: put `[formField]` on the root, which emits `touch` when
 * focus leaves the tree. While the field is readonly the user can't change the value, but focus
 * still moves and branches still open. `required()` accepts an empty array, so use `minLength()`
 * with 1 to ask for a choice, and say so in a Field Description.
 *
 * Inside an `ogField` the tree is the Field's control: the Field's Labels name it, its Descriptions
 * and Errors describe it, and `aria-invalid` and `aria-required` follow it. Don't add
 * `ogFieldControl`. Outside one, name it with `aria-label` or `aria-labelledby`.
 *
 * It sets `role="tree"`, which your static `role` replaces, and `aria-multiselectable="true"`. It
 * has no `data-disabled`, which is on each item, no `name` and no native form value.
 *
 * @example
 * ```html
 * <ul ogTreeMultiple [(value)]="folders" [(expanded)]="open" aria-label="Folders">
 *   <li ogTreeItem value="docs" #docs="ogTreeItem" aria-label="Docs">
 *     <button ogTreeItemToggle aria-label="Toggle Docs">{{ docs.state.expanded() ? "▾" : "▸" }}</button>
 *     Docs
 *     <ul ogTreeGroup>
 *       <li ogTreeItem value="docs/guides">Guides</li>
 *     </ul>
 *   </li>
 * </ul>
 * ```
 */
@Directive({
  selector: "[ogTreeMultiple]",
  exportAs: "ogTreeMultiple",
  hostDirectives: [ɵOrigamiTreeRoot, ɵOrigamiDescribedBy],
  providers: [
    OrigamiTreeMultipleOptions.provideExisting(() => OrigamiTreeMultiple),
    TreeRootOptions.provideFactory(() => {
      const options = injectDeferred(OrigamiTreeMultipleOptions);

      return {
        disabled: computed(() => options().disabled()),
        expanded: options().expanded,
        selection: computed(() => options().value()),
        multiple: options().value,
        activate: (value) => {
          const selected = options().value().includes(value);

          ɵrequestMultipleSelection(options().value, value, !selected);
        },
      };
    }),
  ],
  host: {
    "aria-multiselectable": "true",
    "[attr.aria-labelledby]": "ariaLabelledBy()",
    "[attr.aria-invalid]": "ariaInvalid()",
    "[attr.aria-required]": "ariaRequired()",
    "(focusout)": "focusLeft($event)",
  },
})
export class OrigamiTreeMultiple
  implements OrigamiTreeMultipleOptions, FormValueControl<readonly string[]>
{
  /**
   * Own selected-values model, default empty; `valueChange` emits user selections written to this
   * model, and `[formField]` binds it. Replaced Options supply the effective value instead and do
   * not fabricate this output.
   */
  readonly value = model<readonly string[]>([]);
  /**
   * Own expanded-values model, default empty; `expandedChange` emits user expansion written to
   * this model. Replaced Options supply the effective expansion instead and do not fabricate this
   * output.
   */
  readonly expanded = model<readonly string[]>([]);
  /**
   * Own disabled input, default false with boolean-attribute coercion; `[formField]` writes it
   * from the field's `disabled()` rules. Replaced Options supply effective policy instead.
   */
  readonly disabled = input(false, { transform: booleanAttribute });
  /** This root's readonly effective Options observation, shared with its descendants. */
  readonly state = inject(OrigamiTreeState);

  readonly #context = inject(TreeContext);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);
  readonly #membership = new ɵOrigamiFieldMembership(() => this.#element.id, {
    labelable: false,
  });

  /** Emits when focus leaves the tree, not while focus moves between its items; `[formField]` marks its field touched. */
  readonly touch = outputFromObservable(this.#context.touches);

  /** @internal The Field's Label IDs inside a Field; otherwise the static value. */
  protected readonly ariaLabelledBy = this.#membership.labelledBy;
  /** @internal The Field's shown errors inside a Field; otherwise the static value. */
  protected readonly ariaInvalid = this.#membership.invalid;
  /** @internal The bound field's `required()` inside a Field; otherwise the static value. */
  protected readonly ariaRequired = this.#membership.required;

  /** @internal Joins the nearest Field once Angular has set its inputs. */
  ngOnInit(): void {
    this.#membership.register(this.#destroyRef);
  }

  /**
   * Focuses the item holding the tree's tab stop. Does nothing while no item can take focus or
   * while the tab stop is a foreign roving member. Signal Forms' `focusBoundControl()` calls it.
   * @param options - Passed to the item's native `focus()`.
   */
  focus(options?: FocusOptions): void {
    const stop = this.#context.roving.tabStop();

    if (stop !== null && this.#context.owns(stop)) {
      stop.focus(options);
    }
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
