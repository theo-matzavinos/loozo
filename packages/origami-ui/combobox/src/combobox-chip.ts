import {
  DestroyRef,
  Directive,
  ElementRef,
  Service,
  computed,
  forwardRef,
  inject,
  input,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import { EventPhase } from "@angular/core/primitives/event-dispatch";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { ComboboxChipsOwner } from "./combobox-chips";
import type { ComboboxChipRegistration } from "./combobox-context";

/**
 * Effective chip configuration. The Combobox reads it only once the chip has registered in
 * `ngOnInit`, after Angular set its inputs, so replacement Options may use required inputs. `T` is
 * the value type, compared with the Combobox's values by `===`.
 */
export abstract class OrigamiComboboxChipOptions<
  T extends string | number | boolean = string | number | boolean,
> {
  /** The chosen value this chip shows, which removing it removes. Required: there is no default. */
  abstract readonly value: Signal<T>;

  /**
   * Replaces chip Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting<T extends string | number | boolean>(
    type: () => Type<OrigamiComboboxChipOptions<T>> | AbstractType<OrigamiComboboxChipOptions<T>>,
  ): Provider {
    return { provide: OrigamiComboboxChipOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all chip Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply value.
   * @returns A local provider.
   */
  static provideFactory<T extends string | number | boolean>(
    factory: () => OrigamiComboboxChipOptions<T>,
  ): Provider {
    return { provide: OrigamiComboboxChipOptions, useFactory: factory };
  }
}

/**
 * @internal One chip's registration with the root its Chips registered with, shared with the
 * chip's Remove button.
 */
@Service({ autoProvided: false })
export class ComboboxChipContext {
  readonly #options = injectDeferred(OrigamiComboboxChipOptions);
  /** The Context of the root the nearest Chips registered with. */
  readonly context = inject(ComboboxChipsOwner);
  readonly registration: ComboboxChipRegistration = {
    element: inject<ElementRef<HTMLElement>>(ElementRef).nativeElement,
    value: computed(() => this.#options().value()),
  };
}

/**
 * Whether Angular is replaying an event that reached the server-rendered element before it
 * hydrated: eager hydration's replay marks it `EventPhase.REPLAY`; incremental hydration's calls
 * the listeners with the browser's event after its dispatch has ended, when its phase is `NONE`.
 */
export function replayed(event: Event): boolean {
  return event.eventPhase === EventPhase.REPLAY || event.eventPhase === Event.NONE;
}

/**
 * One chosen value of an `ogComboboxMultiple`, inside its `ogComboboxChips`: render one per value
 * from the root's `state.value()`, keyed by value, with the value's text as its content. It has a
 * static `tabindex="-1"`, so it is focusable but never a Tab stop, and no role: the Chips toolbar
 * holds it. Empty `data-disabled` while the root is disabled and `data-readonly` while its bound
 * field is readonly.
 *
 * Keys, only when the chip itself is focused (keys from inside it, such as its Remove button, stay
 * theirs), unmodified, not already `defaultPrevented` and not replayed after hydration: the arrow
 * toward the chips focuses the previous chip in DOM order, nothing at the first; the other arrow
 * the next chip, and past the last one the input with the caret at its start, while it is
 * enabled. The arrows follow the Chips' computed `direction`. Backspace and Delete remove its
 * value, except while the root is disabled or the bound field readonly, and an auto-repeat does
 * nothing; focus then moves to the next chip whose value is still chosen, else the previous one,
 * else the input.
 *
 * A listener that destroys the root, replaces its Options or parts, writes its state or moves
 * focus while it's still opening, closing or activating isn't supported.
 *
 * Requires a nearest `ogComboboxChips`, and belongs to its root: a chip between a nested root and
 * that root's own Chips is unsupported placement. It registers once Angular has set its inputs.
 *
 * @example
 * ```html
 * <span ogComboboxChip [value]="code">{{ nameOf(code) }}</span>
 * ```
 */
@Directive({
  selector: "[ogComboboxChip]",
  exportAs: "ogComboboxChip",
  providers: [
    OrigamiComboboxChipOptions.provideExisting(() => OrigamiComboboxChip),
    ComboboxChipContext,
  ],
  host: {
    tabindex: "-1",
    "[attr.data-disabled]": "disabledAttribute()",
    "[attr.data-readonly]": "readonlyAttribute()",
    "(keydown)": "keydown($event)",
  },
})
export class OrigamiComboboxChip<
  T extends string | number | boolean,
> implements OrigamiComboboxChipOptions<T> {
  /** Own value input, required; replaced Options supply the effective value. */
  readonly value = input.required<T>();

  readonly #entry = inject(ComboboxChipContext);
  readonly #context = this.#entry.context;
  readonly #destroyRef = inject(DestroyRef);

  /** @internal Disabled host marker: the root's. */
  protected readonly disabledAttribute = computed(() => {
    if (this.#context.disabled()) {
      return "";
    }

    return null;
  });
  /** @internal Readonly host marker: the bound field's. */
  protected readonly readonlyAttribute = computed(() => {
    if (this.#context.readonly()) {
      return "";
    }

    return null;
  });

  /** @internal Registers with the root once Angular has set the inputs. */
  ngOnInit(): void {
    this.#context.registerChip(this.#entry.registration, this.#destroyRef);
  }

  /** @internal The chip's keys; handled keys prevent their default. */
  protected keydown(event: KeyboardEvent): void {
    const registration = this.#entry.registration;
    const isOwnKey = event.target === registration.element;
    const isModified = event.shiftKey || event.altKey || event.ctrlKey || event.metaKey;

    // Native until the chip has registered in `ngOnInit`: nothing is handled, so nothing is prevented.
    const isLive = this.#context.isChipRegistered(registration);

    if (
      !isOwnKey ||
      isModified ||
      replayed(event) ||
      event.defaultPrevented ||
      event.isComposing ||
      !isLive
    ) {
      return;
    }

    if (event.key === "Backspace" || event.key === "Delete") {
      event.preventDefault();

      if (!event.repeat) {
        this.#context.removeChip(registration, "key");
      }

      return;
    }

    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
      return;
    }

    event.preventDefault();

    const towardChips = this.#context.chipsRightToLeft() ? "ArrowRight" : "ArrowLeft";

    if (event.key === towardChips) {
      this.#context.stepFromChip(registration, -1);

      return;
    }

    this.#context.stepFromChip(registration, 1);
  }
}
