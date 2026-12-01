import {
  Directive,
  Service,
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
import {
  OrigamiPopover,
  OrigamiPopoverOptions,
  ɵOrigamiPopoverInputOwner,
} from "@loozo/origami-ui/popover";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { ComboboxContext, ComboboxRootOptions } from "./combobox-context";
import type { ComboboxValue } from "./combobox-context";

/**
 * Effective multiple-value root configuration, replaced as a whole rather than merged with unused
 * defaults. `T` is the value type, a string, number or boolean, compared with `===`.
 */
export abstract class OrigamiComboboxMultipleOptions<
  T extends string | number | boolean = string | number | boolean,
> {
  /**
   * Writable chosen values in their own order; the direct directive model defaults to empty.
   * Values no option has are kept in order and never normalized: `"1"` and `1` are different
   * values. External writes remain authoritative and don't change the input's text. Only a user's
   * choice, which toggles one value, and a chip's removal write it, a new array each time, and not
   * while the `[formField]` on the root is readonly; emptying the input writes nothing.
   */
  abstract readonly value: WritableSignal<readonly T[]>;
  /**
   * Writable text of the input, the query the consumer filters options by; the direct directive
   * model defaults to `""`. Typing writes it, a choice clears it to `""`, and closing without a
   * choice writes the committed text back: `""` after a choice or once the input was emptied, or
   * the last value written from outside.
   */
  abstract readonly query: WritableSignal<string>;
  /**
   * Requested open state of the list, writable by behavior; direct model default false. Typing,
   * the opening keys and the Trigger open it; a choice keeps it open; Escape, Tab, focus moving
   * from the input to another element, the chips included, an outside press and the Trigger
   * close it.
   */
  abstract readonly open: WritableSignal<boolean>;
  /**
   * Natively disables the input, the Trigger and the chips' Remove buttons, and blocks opening,
   * choosing and removing; default false. Disabling an open Combobox closes it. External writes
   * remain authoritative.
   */
  abstract readonly disabled: Signal<boolean>;

  /**
   * Replaces multiple Combobox Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting<T extends string | number | boolean>(
    type: () =>
      | Type<OrigamiComboboxMultipleOptions<T>>
      | AbstractType<OrigamiComboboxMultipleOptions<T>>,
  ): Provider {
    return { provide: OrigamiComboboxMultipleOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all multiple Combobox Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply value, query, open and
   *   disabled.
   * @returns A local provider. Ordinary writable signals do not emit an unused directive model's
   *   output.
   */
  static provideFactory<T extends string | number | boolean>(
    factory: () => OrigamiComboboxMultipleOptions<T>,
  ): Provider {
    return { provide: OrigamiComboboxMultipleOptions, useFactory: factory };
  }
}

/**
 * Locally provided readonly facade for the nearest multiple Combobox root; nested roots have
 * independent owners.
 */
@Service({ autoProvided: false })
export class OrigamiComboboxMultipleState<
  T extends string | number | boolean = string | number | boolean,
> {
  readonly #options = injectDeferred<OrigamiComboboxMultipleOptions<T>>(
    OrigamiComboboxMultipleOptions,
  );
  readonly #context = inject(ComboboxContext);

  /**
   * Effective chosen values in their own order, including values no option has, which the chips
   * render from. No writable alias is exposed; its `length` is the number of chosen values.
   */
  readonly value: Signal<readonly T[]> = computed(() => this.#options().value());
  /** Effective text of the input. */
  readonly query: Signal<string> = computed(() => this.#options().query());
  /**
   * Whether the list is actually presented and interactive: the composed Popover's native
   * participation, not the requested `open`. False without Content, on the server and during
   * an exit.
   */
  readonly open: Signal<boolean> = this.#context.participating;
  /** Effective root disabled policy. External Options/model writes remain authoritative while disabled. */
  readonly disabled: Signal<boolean> = computed(() => this.#options().disabled());
}

/**
 * Multiple-value Combobox root: the Combobox's text input and popup list, sharing
 * `ogComboboxInput`, `ogComboboxTrigger`, `ogComboboxContent` and `ogComboboxOption` with
 * `ogCombobox`, whose value is an array shown as chips. Typing writes `query` and opens the list;
 * you filter the options by `query` and render only the matches. Content is
 * `aria-multiselectable="true"`. Enter or a click toggles the highlighted or clicked option: the
 * list stays open, the query clears to `""` and the option stays highlighted, scrolled into
 * view again in the longer list; a held Enter toggles once. A toggle appends a value at the end
 * of a new array or removes it into a new array, keeping every other value, including values no
 * option has, in order. Typing an option's label never toggles it, and an option's `label` is
 * unused.
 *
 * Render the chosen values as `ogComboboxChip`s from `state.value()`, keyed by value, inside one
 * `ogComboboxChips`, with the input inside it too. An unmodified Backspace in the empty input or
 * the arrow toward the chips at the input's start focuses the last chip; the arrows walk the
 * chips, and Backspace or Delete on a chip removes its value. `ogComboboxChipRemove` removes its
 * chip's value by pointer. Opening by ArrowDown or ArrowUp highlights the first enabled selected
 * option in DOM order, else the first or last enabled one.
 *
 * `T` is the value type, a string, number or boolean, inferred from the `value` binding; values
 * compare with `===` and are expected to be distinct. The root composes `ogPopover`, as
 * `ogCombobox` does, and the input is its Anchor, so presses on the chips are outside the list.
 *
 * It is an Angular Signal Forms value control for an array field: `[formField]` on the root binds
 * its `value` model, writes its `disabled` input and listens to `touch`, which it emits when focus
 * leaves the input and the chips for another element or for nothing, not when focus moves
 * between them; `focusBoundControl()` calls `focus()`, which focuses the input. `required()`
 * doesn't count an empty array as missing: use `minLength(path, 1)`. While the bound field is
 * readonly the list still opens and the highlight moves, but choosing and removing write nothing.
 * The input is the control of its nearest `ogField`, as under `ogCombobox`.
 *
 * @example
 * ```html
 * <div ogComboboxMultiple [(value)]="countries" [(query)]="query" #box="ogComboboxMultiple">
 *   <div ogComboboxChips aria-label="Chosen countries">
 *     @for (code of box.state.value(); track code) {
 *       <span ogComboboxChip [value]="code">
 *         {{ nameOf(code) }}
 *         <button ogComboboxChipRemove [attr.aria-label]="'Remove ' + nameOf(code)">×</button>
 *       </span>
 *     }
 *     <input ogComboboxInput aria-label="Countries" />
 *   </div>
 *   <div ogComboboxContent>
 *     @for (c of matches(); track c.code) {
 *       <div ogComboboxOption [value]="c.code">{{ c.name }}</div>
 *     }
 *   </div>
 * </div>
 * ```
 */
@Directive({
  selector: "[ogComboboxMultiple]",
  exportAs: "ogComboboxMultiple",
  hostDirectives: [OrigamiPopover],
  providers: [
    OrigamiComboboxMultipleOptions.provideExisting(() => OrigamiComboboxMultiple),
    ComboboxRootOptions.provideFactory(() => {
      const options = inject(OrigamiComboboxMultipleOptions);
      // `===`, as the write rule's removal, not `includes`, whose SameValueZero would select a NaN
      // option that no toggle could then remove.
      const selected = (value: ComboboxValue) => options.value().some((entry) => entry === value);

      return {
        multiple: true,
        // Read at each access, as the Options object's own properties are, so a replacement whose
        // properties are getters keeps its read timing.
        get query() {
          return options.query;
        },
        get open() {
          return options.open;
        },
        get disabled() {
          return options.disabled;
        },
        selected,
        choose: (value) => {
          ɵrequestMultipleSelection(options.value, value, !selected(value));
        },
        remove: (value) => {
          ɵrequestMultipleSelection(options.value, value, false);
        },
        emptied: () => {},
      };
    }),
    ComboboxContext,
    OrigamiComboboxMultipleState,
    OrigamiPopoverOptions.provideFactory(() => {
      const options = inject(OrigamiComboboxMultipleOptions);

      return {
        get open() {
          return options.open;
        },
        get disabled() {
          return options.disabled;
        },
        dismissible: computed(() => true),
      };
    }),
    {
      provide: ɵOrigamiPopoverInputOwner,
      useFactory: () => ({ input: inject(ComboboxContext).inputElement }),
    },
  ],
})
export class OrigamiComboboxMultiple<T extends string | number | boolean>
  implements OrigamiComboboxMultipleOptions<T>, FormValueControl<readonly T[]>
{
  /**
   * Own chosen-values model, default empty; `valueChange` emits the toggles and removals written
   * to this model, and `[formField]` binds it. Replaced Options supply the effective value
   * instead and do not fabricate this output.
   */
  readonly value = model<readonly T[]>([]);
  /**
   * Own input-text model, default `""`; `queryChange` emits typing, the clear after a choice when
   * the query wasn't already empty, and the committed text a close writes back. Replaced Options
   * supply the effective query instead.
   */
  readonly query = model("");
  /**
   * Own requested open-state model, default false; `openChange` emits the writes of opening and
   * dismissal. Replaced Options supply the effective state instead.
   */
  readonly open = model(false);
  /**
   * Own disabled input, default false with boolean-attribute coercion; `[formField]` writes it
   * from the field's `disabled()` rules. Replaced Options supply effective policy instead.
   */
  readonly disabled = input(false, { transform: booleanAttribute });
  /** This root's readonly effective observation, shared with its descendants. */
  readonly state = inject<OrigamiComboboxMultipleState<T>>(OrigamiComboboxMultipleState);

  readonly #context = inject(ComboboxContext);

  /**
   * Emits when focus leaves the input and the chips, also to another window; `[formField]` marks
   * its field touched. Focus moving between the input and the chips, opening, browsing, choosing
   * and Escape don't emit.
   */
  readonly touch = outputFromObservable(this.#context.touches);

  /**
   * Focuses the input once it has registered, in its `ngOnInit`; does nothing before. Signal
   * Forms' `focusBoundControl()` calls it. Call it yourself after removing a focused chip's value
   * from outside.
   * @param options - Passed to the input's native `focus()`.
   */
  focus(options?: FocusOptions): void {
    this.#context.focus(options);
  }
}
