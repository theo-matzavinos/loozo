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
 * Multiple-selection Tree root: an APG tree view whose nested `ogTreeItem`s expand and collapse
 * their `ogTreeGroup` and select any number of values, with `aria-multiselectable="true"`. A
 * click, Ctrl/Meta+click, Enter or Space toggles an item and makes it the anchor; Shift+click adds
 * every visible enabled item from the anchor to the clicked one; Shift+Down and Shift+Up move
 * focus and add the item they land on; Ctrl/Meta+A selects every visible enabled item, or
 * removes them when all are selected. Range gestures only add, keep every other value, and leave
 * the anchor where it is. Plain arrow keys, Home, End and typeahead only move focus: Down and Up
 * move between visible items in DOM order without wrapping; Right expands a closed branch, then
 * enters it; Left collapses an open branch, then moves to its parent, with Left and Right swapped
 * in right-to-left text; `*` expands every sibling branch. The root owns expansion as the
 * `expanded` array of branch values and selection as the `value` array; neither is pruned or
 * written without user action. Items share one tab stop, held by the focused item, else the
 * first visible enabled selected item in DOM order, else the first visible enabled item, else the
 * first visible focusable disabled one. Static `role="tree"` (a consumer's static `role`
 * overrides it); there is no `aria-orientation` and no root `data-disabled`, as each item carries
 * its own. Consumers own the accessible name, every item's content, the Toggles' names, glyphs
 * and styling. Item values must be distinct across the whole tree.
 *
 * It is an Angular Signal Forms value control: `[formField]` binds its `value` model, writes its
 * `disabled` input and listens to `touch`, which it emits when focus leaves the tree, not while
 * focus moves between its items; `focusBoundControl()` calls `focus()`. `required()` accepts an
 * empty array; use `minLength(path, 1)` to require a selection, which sets no `aria-required`, so
 * say it in a Field Description. User selection is dropped while disabled and while the
 * `[formField]` on the root is readonly; focus still moves, and readonly doesn't block expansion.
 * It joins its nearest `ogField` on its own, without `ogFieldControl`: inside a Field its
 * `aria-labelledby` names the Field's Labels, replacing a static value, and is absent while there
 * is none; its `aria-describedby` names the Field's Descriptions, then its mounted Errors; and
 * `aria-invalid` and `aria-required` follow the Field. ARIA has no `aria-readonly` on `tree`, so
 * readonly isn't announced. It registers once Angular has set its inputs. Outside a Field, and as
 * a second control the Field ignores, it keeps those attributes' static values. It has no `name`
 * or native form value.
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
