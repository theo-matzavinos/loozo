import {
  Directive,
  ElementRef,
  booleanAttribute,
  computed,
  inject,
  input,
  model,
} from "@angular/core";
import { outputFromObservable } from "@angular/core/rxjs-interop";
import type { FormValueControl } from "@angular/forms/signals";
import { ReorderContext } from "./reorder-context";
import { OrigamiReorderListOptions } from "./reorder-list-options";
import { OrigamiReorderListState } from "./reorder-list-state";
import { defaultReorderMessages } from "./reorder-messages";
import type { OrigamiReorderMessages } from "./reorder-messages";

/**
 * A vertical list whose items a user reorders: by dragging an item's `ogReorderGrip`, by a
 * keyboard grab on it, or with `ogReorderMove` buttons. It binds one array of item values; each
 * `ogReorderItem` names its value, and you render the items from `state.value()` in that order,
 * keyed by value (`track id`; a list holding both `0` and `-0` needs a key that tells them apart,
 * as the readme's Value section shows), so a row and its buttons move with their item rather than
 * being rebound to another one (filtering is fine; re-sorting isn't, and a filtered-out row isn't
 * rendered as an item). A completed move writes one new array; nothing is written during a drag.
 *
 * It is an Angular Signal Forms value control: `[formField]` binds its `value` model, writes its
 * `disabled` input and listens to `touch`, which it emits when focus leaves the list;
 * `focusBoundControl()` calls `focus()`. User moves are dropped while disabled and while the
 * `[formField]` on the root is readonly. The root writes no `role` or `aria-*`; it binds
 * `data-disabled`, and `data-dragging` during a pointer drag.
 * @example
 * ```html
 * <div ogReorderList [(value)]="ids" #list="ogReorderList">
 *   <ul>
 *     @for (id of list.state.value(); track id) {
 *       <li ogReorderItem [value]="id">
 *         <button ogReorderGrip aria-label="Reorder {{ id }}">⠿</button>
 *         {{ id }}
 *       </li>
 *     }
 *   </ul>
 *   <p ogReorderInstructions class="sr-only"></p>
 *   <div ogReorderStatus class="sr-only"></div>
 * </div>
 * ```
 */
@Directive({
  selector: "[ogReorderList]",
  exportAs: "ogReorderList",
  providers: [
    ReorderContext,
    OrigamiReorderListState,
    OrigamiReorderListOptions.provideExisting(() => OrigamiReorderList),
  ],
  host: {
    "[attr.data-disabled]": "disabledState() ? '' : null",
    "[attr.data-dragging]": "draggingState() ? '' : null",
    "(focusout)": "focusLeft($event)",
  },
})
export class OrigamiReorderList<T extends string | number | boolean>
  implements OrigamiReorderListOptions<T>, FormValueControl<readonly T[]>
{
  /**
   * Own item-values model, default empty; `valueChange` emits each completed move, and
   * `[formField]` binds it. Replaced Options supply the effective value instead and do not
   * fabricate this output.
   */
  readonly value = model<readonly T[]>([]);
  /**
   * Own disabled input, default false with boolean-attribute coercion; `[formField]` writes it
   * from the field's `disabled()` rules. Replaced Options supply effective policy instead.
   */
  readonly disabled = input(false, { transform: booleanAttribute });
  /** Own messages input, default the English messages. Replaced Options supply them instead. */
  readonly messages = input<OrigamiReorderMessages>(defaultReorderMessages);
  /** This list's readonly effective observation, shared with its descendants. */
  readonly state = inject<OrigamiReorderListState<T>>(OrigamiReorderListState);

  readonly #context = inject(ReorderContext);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** Emits when focus leaves the list; `[formField]` marks its field touched. */
  readonly touch = outputFromObservable(this.#context.touches);

  /** @internal The effective root disabled policy, for `data-disabled`. */
  protected readonly disabledState = this.#context.disabled;
  /** @internal While a pointer drag is active, not while a press is pending. */
  protected readonly draggingState = computed(() => this.#context.dragging() !== null);

  /**
   * Focuses the first item's Grip, in the value's order, that a user may move. Does nothing
   * while there is none. Signal Forms' `focusBoundControl()` calls it.
   * @param options - Passed to the Grip's native `focus()`.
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

    this.#context.left(next);
  }
}
