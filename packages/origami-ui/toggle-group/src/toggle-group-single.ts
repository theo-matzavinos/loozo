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
import { ɵOrigamiRovingFocusContext, ɵrequestSingleSelection } from "@loozo/origami-ui/collection";
import { ɵOrigamiFieldMembership } from "@loozo/origami-ui/field";
import { injectDeferred, ɵOrigamiDescribedBy } from "@loozo/origami-ui/utils";
import {
  OrigamiToggleGroupState,
  ownRovingFocus,
  ɵOrigamiToggleGroupRoot,
  ToggleGroupContext,
  ToggleGroupRootOptions,
} from "./toggle-group";
import type { OrigamiToggleGroupOrientation } from "./toggle-group";

/** Effective Single configuration, replaced as a whole rather than merged with unused defaults. */
export abstract class OrigamiToggleGroupSingleOptions {
  /**
   * Writable pressed value; the direct directive model defaults to null. Null or a value no item
   * has presses nothing and is never normalized. External writes remain authoritative.
   */
  abstract readonly value: WritableSignal<string | null>;
  /**
   * Blocks every item's user activation, not external configuration writes; default false. It
   * removes the group's tab stop unless an item is `focusableWhenDisabled`; then the focused such
   * item, else the first, keeps it. In a Toolbar group, only such items stay tab-stop candidates.
   */
  abstract readonly disabled: Signal<boolean>;
  /** Arrow-key axis; default `horizontal`. Has no effect on a Toolbar Toggle Group, whose Toolbar's orientation applies. */
  abstract readonly orientation: Signal<OrigamiToggleGroupOrientation>;
  /** Whether activating the pressed item clears the value to null; default false, when it writes nothing. */
  abstract readonly deselectable: Signal<boolean>;

  /**
   * Replaces Single Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () =>
      | Type<OrigamiToggleGroupSingleOptions>
      | AbstractType<OrigamiToggleGroupSingleOptions>,
  ): Provider {
    return { provide: OrigamiToggleGroupSingleOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all Single Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply all four required signals.
   * @returns A local provider. Ordinary writable signals do not emit an unused directive model's output.
   */
  static provideFactory(factory: () => OrigamiToggleGroupSingleOptions): Provider {
    return { provide: OrigamiToggleGroupSingleOptions, useFactory: factory };
  }

  /**
   * @internal Providers for a Single root directive that composes `ɵOrigamiToggleGroupRoot`:
   * its Options default and the root Options derived from these Options.
   * @param type - Deferred same-host directive supplying the default Options.
   * @param orientation - Supplies the effective axis in the root's injection context; omitted,
   *   these Options' orientation applies.
   * @returns Local providers for the Single root directive.
   */
  static ɵprovideRoot(
    type: () =>
      | Type<OrigamiToggleGroupSingleOptions>
      | AbstractType<OrigamiToggleGroupSingleOptions>,
    orientation?: () => Signal<OrigamiToggleGroupOrientation>,
  ): Provider[] {
    return [
      OrigamiToggleGroupSingleOptions.provideExisting(type),
      ToggleGroupRootOptions.provideFactory(() => {
        const options = injectDeferred(OrigamiToggleGroupSingleOptions);
        let effectiveOrientation: Signal<OrigamiToggleGroupOrientation> = computed(() =>
          options().orientation(),
        );

        if (orientation !== undefined) {
          effectiveOrientation = orientation();
        }

        return {
          disabled: computed(() => options().disabled()),
          orientation: effectiveOrientation,
          values: computed(() => {
            const value = options().value();

            if (value === null) {
              return [];
            }

            return [value];
          }),
          request: (value, pressed) => {
            const current = options();

            ɵrequestSingleSelection(current.value, value, pressed, current.deselectable());
          },
        };
      }),
    ];
  }
}

/**
 * A set of buttons of which at most one is pressed, such as a text alignment. Put an
 * `ogToggleGroupItem` inside it for each choice. For radio buttons, where moving with the arrow
 * keys also chooses, use `ogRadioGroup`.
 *
 * Pressing an item writes its value. Pressing the pressed one does nothing, or writes null with
 * `deselectable`. While the value is null or no item has it, none is pressed and the value is kept.
 * The items share one tab stop, and arrow keys, Home and End move focus without pressing.
 *
 * It is an Angular Signal Forms control: put `[formField]` on the root, which emits `touch` when
 * focus leaves the group. While the field is readonly the user can't change the value, but focus
 * still moves.
 *
 * Inside an `ogField` the group is the Field's control: the Field's Labels name it, and its
 * Descriptions and Errors describe it. Don't add `ogFieldControl`. Outside one, name it with
 * `aria-label` or `aria-labelledby`. It has no `aria-invalid`, `aria-required` or `aria-readonly`,
 * which a `group` can't carry: show those from the Field.
 *
 * It sets `role="group"`, which your static `role` replaces, `data-orientation` and
 * `data-disabled`. Inside an `ogToolbar` it keeps its own tab stop: to share the Toolbar's use
 * `ogToolbarToggleGroupSingle`.
 *
 * @example
 * ```html
 * <div ogToggleGroupSingle [(value)]="alignment" aria-label="Text alignment">
 *   <button ogToggleGroupItem value="start">Start</button>
 *   <button ogToggleGroupItem value="center">Center</button>
 * </div>
 * ```
 */
@Directive({
  selector: "[ogToggleGroupSingle]",
  exportAs: "ogToggleGroupSingle",
  hostDirectives: [ɵOrigamiToggleGroupRoot, ɵOrigamiDescribedBy],
  providers: [
    OrigamiToggleGroupSingleOptions.ɵprovideRoot(() => OrigamiToggleGroupSingle),
    ownRovingFocus,
  ],
  host: {
    "[attr.aria-labelledby]": "ariaLabelledBy()",
    "(focusout)": "focusLeft($event)",
  },
})
export class OrigamiToggleGroupSingle
  implements OrigamiToggleGroupSingleOptions, FormValueControl<string | null>
{
  /**
   * Own pressed-value model, default null; `valueChange` emits user activations written to this
   * model, and `[formField]` binds it. Replaced Options supply the effective value instead and do
   * not fabricate this output.
   */
  readonly value = model<string | null>(null);
  /**
   * Own disabled input, default false with boolean-attribute coercion; `[formField]` writes it
   * from the field's `disabled()` rules. Replaced Options supply effective policy instead.
   */
  readonly disabled = input(false, { transform: booleanAttribute });
  /** Own orientation input, default `horizontal`; replaced Options supply effective orientation instead. */
  readonly orientation = input<OrigamiToggleGroupOrientation>("horizontal");
  /**
   * Own clearing-policy input, default false with boolean-attribute coercion; replaced Options
   * supply effective policy instead. A pressed item that cannot clear stays an ordinary enabled
   * pressed button: activating it writes and emits nothing.
   */
  readonly deselectable = input(false, { transform: booleanAttribute });
  /** This root's readonly effective Options observation, shared with its descendants. */
  readonly state = inject(OrigamiToggleGroupState);

  readonly #context = inject(ToggleGroupContext);
  readonly #focus = inject(ɵOrigamiRovingFocusContext, { self: true });
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);
  readonly #membership = new ɵOrigamiFieldMembership(() => this.#element.id, {
    labelable: false,
  });

  /**
   * Emits when focus leaves the group; `[formField]` marks its field touched. On engines where a
   * click doesn't focus a button (macOS Safari; macOS Firefox by default), clicking from one item
   * to another moves focus to nothing first, so it emits.
   */
  readonly touch = outputFromObservable(this.#context.touches);

  /** @internal The Field's Label IDs inside a Field; otherwise the static value. */
  protected readonly ariaLabelledBy = this.#membership.labelledBy;

  /** @internal Joins the nearest Field once Angular has set its inputs. */
  ngOnInit(): void {
    this.#membership.register(this.#destroyRef);
  }

  /**
   * Focuses the item holding the group's tab stop: the focused item, else the first pressed one,
   * else the first enabled one. Does nothing while no item can take focus. Signal Forms'
   * `focusBoundControl()` calls it.
   * @param options - Passed to the item's native `focus()`.
   */
  focus(options?: FocusOptions): void {
    this.#focus.tabStop()?.focus(options);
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
