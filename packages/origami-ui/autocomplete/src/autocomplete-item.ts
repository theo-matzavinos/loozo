import {
  DestroyRef,
  Directive,
  ElementRef,
  Service,
  booleanAttribute,
  computed,
  forwardRef,
  inject,
  input,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import { outputFromObservable } from "@angular/core/rxjs-interop";
import { injectDeferred, injectUniqueId } from "@loozo/origami-ui/utils";
import { Subject } from "rxjs";
import type { Observable } from "rxjs";
import type { AutocompleteItemRegistration } from "./autocomplete-context";
import { injectItemContext } from "./autocomplete-list-scope";
import { replayed } from "./replayed";

/** Effective Item configuration, replaced as a whole rather than merged with unused defaults. */
export abstract class OrigamiAutocompleteItemOptions {
  /**
   * The text choosing this item writes as the root's value; default null, an item that only acts
   * through `chosen` and leaves the text as it is.
   */
  abstract readonly value: Signal<string | null>;
  /** Keeps the item from being chosen or highlighted by keys or the pointer; default false. */
  abstract readonly disabled: Signal<boolean>;
  /** Effective reactive DOM ID, which the input's `aria-activedescendant` names while it is highlighted. */
  abstract readonly id: Signal<string>;

  /**
   * Replaces Item Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiAutocompleteItemOptions> | AbstractType<OrigamiAutocompleteItemOptions>,
  ): Provider {
    return { provide: OrigamiAutocompleteItemOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all Item Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply value, disabled and id.
   * @returns A local provider; unused directive defaults are not merged into the result.
   */
  static provideFactory(factory: () => OrigamiAutocompleteItemOptions): Provider {
    return { provide: OrigamiAutocompleteItemOptions, useFactory: factory };
  }
}

/** @internal The Item's private choice notifications, which its State exposes read-only. */
@Service({ autoProvided: false })
export class AutocompleteItemChoices {
  readonly subject = new Subject<void>();
}

/** Locally provided readonly facade for one Item. */
@Service({ autoProvided: false })
export class OrigamiAutocompleteItemState {
  readonly #options = injectDeferred(OrigamiAutocompleteItemOptions);
  readonly #context = injectItemContext();
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** Whether this is the highlighted item; false while the list doesn't participate. */
  readonly active: Signal<boolean> = computed(
    () => this.#context.highlighted()?.element === this.#element,
  );
  /** The item's own effective disabled state. */
  readonly disabled: Signal<boolean> = computed(() => this.#options().disabled());
  /**
   * Emits when the item is chosen, last in the choice: after a valued item's text is written, also
   * to the input element, and the request ended, so a handler reads the new text, may submit the
   * input's form with it and may close an enclosing Dialog.
   */
  readonly chosen: Observable<void> = inject(AutocompleteItemChoices).subject.asObservable();
}

/**
 * An Autocomplete item: `role="option"` inside popup Content or an inline List. Choosing it, by
 * Enter while it is highlighted or a click, writes its `value`, if it has one, as the root's text,
 * ends the request and emits `chosen`; an item without a value only emits `chosen`. Choosing is
 * dropped while it or the root is disabled, while the root's bound field is readonly and while the
 * list doesn't participate. Moving the pointer over it highlights it, without scrolling.
 *
 * `aria-selected` is `"true"` on the highlighted item, `"false"` otherwise: there is no selected
 * value. It marks `data-active` while highlighted and `data-disabled` with `aria-disabled="true"`
 * while disabled. A click or pointer move that Angular replays after hydration does nothing: a
 * click made before its row hydrated is dropped, so click again; a live click after an earlier
 * press hydrated the block acts. Navigate from `chosen` rather than rendering the item as a link,
 * which would navigate natively too. Requires a nearest Autocomplete list.
 */
@Directive({
  selector: "[ogAutocompleteItem]",
  exportAs: "ogAutocompleteItem",
  providers: [
    OrigamiAutocompleteItemOptions.provideExisting(() => OrigamiAutocompleteItem),
    AutocompleteItemChoices,
    OrigamiAutocompleteItemState,
  ],
  host: {
    role: "option",
    "[id]": "effectiveId()",
    "[attr.aria-selected]": "state.active()",
    "[attr.aria-disabled]": "ariaDisabled()",
    "[attr.data-active]": "activeAttribute()",
    "[attr.data-disabled]": "disabledAttribute()",
    "(click)": "clicked($event)",
    "(pointermove)": "pointed($event)",
  },
})
export class OrigamiAutocompleteItem implements OrigamiAutocompleteItemOptions {
  // First, so an Item outside its list fails with the placement error before anything else resolves.
  readonly #context = injectItemContext();
  /** Own value input, default null: choosing then leaves the text as it is. */
  readonly value = input<string | null>(null);
  /** Own disabled input, default false with boolean-attribute coercion. */
  readonly disabled = input(false, { transform: booleanAttribute });
  /** Own ID input, default a generated opaque hosted identity, stable across hydration. */
  readonly id = input(injectUniqueId("autocomplete-item"));
  /** This item's readonly State. */
  readonly state = inject(OrigamiAutocompleteItemState);
  /** Emits when the item is chosen, after the text write and the end of the request. */
  readonly chosen = outputFromObservable(this.state.chosen);

  readonly #options = injectDeferred(OrigamiAutocompleteItemOptions);
  readonly #destroyRef = inject(DestroyRef);
  readonly #choices = inject(AutocompleteItemChoices);
  #destroyed = false;

  readonly #registration: AutocompleteItemRegistration = {
    element: inject<ElementRef<HTMLElement>>(ElementRef).nativeElement,
    id: computed(() => this.#options().id()),
    value: computed(() => this.#options().value()),
    disabled: computed(() => this.#options().disabled()),
    chosen: () => this.#choices.subject.next(),
  };

  /** @internal Effective host identity. */
  protected readonly effectiveId = this.#registration.id;
  /** @internal `"true"` while disabled, otherwise absent. */
  protected readonly ariaDisabled = computed(() => (this.state.disabled() ? "true" : null));
  /** @internal Active host marker. */
  protected readonly activeAttribute = computed(() => (this.state.active() ? "" : null));
  /** @internal Disabled host marker. */
  protected readonly disabledAttribute = computed(() => (this.state.disabled() ? "" : null));

  constructor() {
    this.#destroyRef.onDestroy(() => {
      this.#destroyed = true;
    });
  }

  /** @internal Registers this item once Angular has set its inputs. */
  ngOnInit(): void {
    this.#context.registerItem(this.#registration, this.#destroyRef);
  }

  /** @internal A live click chooses this item. */
  protected clicked(event: MouseEvent): void {
    if (!this.#destroyed && !replayed(event)) {
      this.#context.choose(this.#registration);
    }
  }

  /** @internal A live pointer move highlights an enabled item. */
  protected pointed(event: PointerEvent): void {
    if (!this.#destroyed && !replayed(event)) {
      this.#context.point(this.#registration);
    }
  }
}
