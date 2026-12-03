import { DestroyRef, ElementRef, Service, computed, inject, signal } from "@angular/core";
import type { Signal } from "@angular/core";
import { FORM_FIELD } from "@angular/forms/signals";
import { ɵdocumentOrder } from "@loozo/origami-ui/collection";
import { ɵOrigamiFieldMembership } from "@loozo/origami-ui/field";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { Subject } from "rxjs";
import { ColorOwner } from "./color-owner";
import { OrigamiColorPickerOptions } from "./color-picker-options";

/** A part's focus target, registered from its `ngOnInit` and removed with its view. */
export interface ColorPickerPart {
  readonly element: HTMLElement;
  /** The part's effective disabled: the picker's or its own. */
  readonly disabled: Signal<boolean>;
  /** The part's registered Thumb element, or null while it has none. */
  readonly thumb: Signal<HTMLElement | null>;
  focus(options?: FocusOptions): void;
}

/**
 * @internal The nearest Color picker's private owner: the colour its parts edit, its policy, its
 * Field membership as a group control, its parts for `focus()` and its touches. Not an
 * application authoring API.
 */
@Service({ autoProvided: false })
export class ColorPickerContext {
  readonly #options = injectDeferred(OrigamiColorPickerOptions);
  readonly #binding = inject(FORM_FIELD, { self: true, optional: true });
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #membership = new ɵOrigamiFieldMembership(() => this.#element.id, {
    labelable: false,
  });
  readonly #parts = signal<readonly ColorPickerPart[]>([]);
  readonly #touches = new Subject<void>();
  #destroyed = false;

  /** The guard and commit route every part inside this picker shares. */
  readonly owner = new ColorOwner({
    value: () => this.#options().value,
    disabled: () => this.#options().disabled(),
    readonly: () => this.#binding?.state().readonly() ?? false,
    destroyRef: inject(DestroyRef),
  });
  /** Whether the Field shows errors while the picker is its control; false otherwise. */
  readonly invalid = computed(() => {
    return this.#membership.managed() && this.#membership.invalid() === "true";
  });
  /**
   * The policy a composed part's Slider reads (`ɵOrigamiSliderPart`): readonly is managed while
   * the picker has a bound field and invalid while it is its Field's control; otherwise null, so
   * each Thumb keeps its own static attribute. A managed false removes an attribute the server
   * rendered for a state that has since cleared.
   */
  readonly sliderPart = {
    readonly: computed(() => {
      if (this.#binding === null) {
        return null;
      }

      return this.owner.readonly();
    }),
    invalid: computed(() => {
      if (!this.#membership.managed()) {
        return null;
      }

      return this.invalid();
    }),
  };
  /** The Field's Label IDs while the picker is its control; otherwise the static value. */
  readonly labelledBy = this.#membership.labelledBy;
  /** Emits synchronously when focus leaves the picker's element. */
  readonly touches = this.#touches.asObservable();

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.#destroyed = true;
    });
  }

  /** Joins the nearest Field as a group control; call from the root's `ngOnInit`. */
  registerWithField(destroyRef: DestroyRef): void {
    this.#membership.register(destroyRef);
  }

  /**
   * Registers a part from its `ngOnInit`, unless its view is already destroyed; `destroyRef`
   * removes exactly this record.
   */
  register(part: ColorPickerPart, destroyRef: DestroyRef): void {
    if (destroyRef.destroyed) {
      return;
    }

    this.#parts.update((parts) => [...parts, part]);
    destroyRef.onDestroy(() => {
      const remaining: ColorPickerPart[] = [];

      for (const registered of this.#parts()) {
        if (registered !== part) {
          remaining.push(registered);
        }
      }

      this.#parts.set(remaining);
    });
  }

  /**
   * Focuses the first enabled part, in DOM order at the call, that takes focus: it calls each
   * enabled part's `focus()` and stops once focus is on that part's Thumb, or once focus moved
   * anywhere during the attempt, so a focus handler that moves focus elsewhere wins. A disabled
   * part is never tried, and focus already on another element inside a part, such as a consumer
   * button, doesn't count as that part taking it, so a hidden or missing Thumb is passed over.
   * Does nothing while no part takes focus, such as when every part is disabled.
   * @param options - Passed to the part's `focus()`.
   */
  focus(options?: FocusOptions): void {
    if (this.#destroyed) {
      return;
    }

    const parts = this.#parts()
      .filter((part) => !part.disabled())
      .sort((left, right) => {
        return ɵdocumentOrder(left.element, right.element);
      });
    const document = this.#element.ownerDocument;

    for (const part of parts) {
      if (this.#destroyed) {
        return;
      }

      const before = document.activeElement;
      let focusMoved = false;
      const moved = (): void => {
        focusMoved = true;
      };

      document.addEventListener("focusin", moved, true);

      try {
        part.focus(options);
      } finally {
        document.removeEventListener("focusin", moved, true);
      }

      const active = document.activeElement;
      const isOnThumb = active !== null && active === part.thumb();

      if (focusMoved || isOnThumb || active !== before) {
        return;
      }
    }
  }

  /** Focus left the picker's element. */
  left(): void {
    this.#touches.next();
  }
}
