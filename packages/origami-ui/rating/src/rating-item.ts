import {
  DestroyRef,
  Directive,
  ElementRef,
  computed,
  forwardRef,
  inject,
  input,
  numberAttribute,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import { EventPhase } from "@angular/core/primitives/event-dispatch";
import { OrigamiButton, OrigamiButtonOptions } from "@loozo/origami-ui/button";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { RatingContext } from "./rating";

/**
 * Whether Angular replays the event: one that reached the server-rendered item before it
 * hydrated. Eager hydration's replay marks it `EventPhase.REPLAY`; incremental hydration's
 * calls the listener with `Event.NONE`.
 */
function replayed(event: Event): boolean {
  return event.eventPhase === EventPhase.REPLAY || event.eventPhase === Event.NONE;
}

/** Whether `element` has focus now: its root node's active element. Browser only. */
function hasFocus(element: HTMLElement): boolean {
  const root = element.getRootNode();

  return "activeElement" in root && root.activeElement === element;
}

/**
 * Effective item configuration. Other items and the root read it only once the item has
 * registered with the roving focus in `ngOnInit`, after Angular set its inputs, so replacement
 * Options may use required inputs.
 */
export abstract class OrigamiRatingItemOptions {
  /**
   * The value this step checks and fills up to: finite, distinct within its root and ascending in
   * DOM order. Not validated: `NaN` never checks or fills.
   */
  abstract readonly value: Signal<number>;

  /**
   * Replaces item Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiRatingItemOptions> | AbstractType<OrigamiRatingItemOptions>,
  ): Provider {
    return { provide: OrigamiRatingItemOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all item Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply value.
   * @returns A local provider; unused directive defaults are not merged into the result.
   */
  static provideFactory(factory: () => OrigamiRatingItemOptions): Provider {
    return { provide: OrigamiRatingItemOptions, useFactory: factory };
  }
}

/**
 * One selectable step of a Rating: a native `type="button"` with `role="radio"` and
 * always-present `aria-checked`, checked while the root's value equals its own. Click, Enter or
 * Space focuses it and, if it is still mounted and user writes apply, checks its value once, or,
 * on the checked item, clears the value to null when the root is `clearable` and writes nothing
 * otherwise; it also ends the preview. A click Angular replays after hydration acts the same,
 * once, in the order the clicks were made. Arrow keys move focus in DOM order and check the
 * step they land on, stopping at the first and last: ArrowDown and ArrowRight to the next,
 * ArrowUp and ArrowLeft to the previous, with ArrowLeft and ArrowRight swapped in right-to-left
 * text; Home and End move to the first and last. A move never clears. A keydown Angular replays
 * is ignored. One item is the tab stop (`tabindex="0"`): the focused one, else the checked one,
 * else the first. `data-filled` marks it while its value is at or below the shown value, the
 * preview while there is one, else the value; `data-checked` while checked. A mouse or pen
 * entering it starts the preview; a live key press or focus on it ends it. The root's disabled
 * state makes the composed `ogButton` set native `disabled`, `aria-disabled` and
 * `data-disabled`; items have no disabled state of their own. Requires a nearest Rating root;
 * the consumer names every item, such as with `aria-label`.
 */
@Directive({
  selector: "button[ogRatingItem]",
  hostDirectives: [OrigamiButton],
  providers: [
    OrigamiRatingItemOptions.provideExisting(() => OrigamiRatingItem),
    OrigamiButtonOptions.provideFactory(() => {
      const context = inject(RatingContext);

      return {
        disabled: context.disabled,
        focusableWhenDisabled: computed(() => false),
      };
    }),
  ],
  host: {
    role: "radio",
    "[attr.tabindex]": "tabIndex()",
    "[attr.aria-checked]": "checked()",
    "[attr.data-checked]": "checkedAttribute()",
    "[attr.data-filled]": "filledAttribute()",
    "(click)": "activate()",
    "(keydown)": "keydown($event)",
    "(focus)": "focused($event)",
    "(blur)": "blurred()",
    "(pointerenter)": "pointerEntered($event)",
  },
})
export class OrigamiRatingItem implements OrigamiRatingItemOptions {
  /**
   * Own value input, required: a number, or a string `numberAttribute` converts, such as
   * `value="3"`; a string that isn't a number becomes `NaN`. Replaced Options supply the
   * effective value.
   */
  readonly value = input.required<number, number | string>({ transform: numberAttribute });

  readonly #options = injectDeferred(OrigamiRatingItemOptions);
  readonly #context = inject(RatingContext);
  /** The nearest Rating's own roving focus, through its Context, whatever lies between. */
  readonly #focus = this.#context.roving;
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);
  /** The effective value, read live: the preview's source while a pointer hovers this item. */
  readonly #own = computed(() => this.#options().value());
  #destroyed = false;

  /** @internal Checked ARIA observation, always `true` or `false`. */
  protected readonly checked = computed(() => this.#context.value() === this.#own());

  /** @internal Checked host marker. */
  protected readonly checkedAttribute = computed(() => {
    if (this.checked()) {
      return "";
    }

    return null;
  });

  /** @internal Filled host marker: at or below the preview, else the value. */
  protected readonly filledAttribute = computed(() => {
    const shown = this.#context.shown();

    if (shown !== null && this.#own() <= shown) {
      return "";
    }

    return null;
  });

  /** @internal Roving tab stop. */
  protected readonly tabIndex = computed(() => {
    if (this.#focus.tabStop() === this.#element) {
      return "0";
    }

    return "-1";
  });

  /** Resolves the nearest Rating root synchronously; an orphan fails Angular DI clearly. */
  constructor() {
    this.#destroyRef.onDestroy(() => {
      this.#destroyed = true;
      this.#context.endPreviewFrom(this.#own);
    });
  }

  /** @internal Registers this item for roving focus once Angular has set its inputs. */
  ngOnInit(): void {
    this.#context.registerStep(this.#element, this.#own, this.#destroyRef);
    this.#focus.register(
      {
        element: this.#element,
        value: computed(() => String(this.#own())),
        disabled: this.#context.disabled,
        focusable: computed(() => false),
      },
      this.#destroyRef,
    );
  }

  /**
   * @internal Native activation, live or replayed. Not every engine focuses a clicked button, so
   * activation focuses this item first, to make it the roving position; its focus handlers may
   * remove this item, so the mount check runs again before the write. A replayed click on an item
   * the browser now disables, such as inside a disabled `<fieldset>`, is dropped as a live one
   * would never fire.
   */
  protected activate(): void {
    if (this.#destroyed || this.#context.disabled() || this.#element.matches(":disabled")) {
      return;
    }

    this.#element.focus();
    this.#context.endPreview();

    if (this.#destroyed) {
      return;
    }

    this.#context.activate(this.#own());
  }

  /** @internal A live key ends the preview, then moves; a replayed key is ignored. */
  protected keydown(event: KeyboardEvent): void {
    if (replayed(event)) {
      return;
    }

    this.#context.endPreview();
    this.#focus.keydown(this.#element, event);
  }

  /**
   * @internal Focus tracking for the roving tab stop; a live focus ends the preview. A replayed
   * focus updates the roving record only while this item still has focus: one the user left
   * before Angular replayed it would otherwise make this item the tab stop. A replayed click
   * focuses the item live first, so its focus is recorded.
   */
  protected focused(event: FocusEvent): void {
    if (replayed(event)) {
      if (!hasFocus(this.#element)) {
        return;
      }
    } else {
      this.#context.endPreview();
    }

    this.#focus.focus(this.#element);
  }

  /** @internal Focus tracking for the roving tab stop. */
  protected blurred(): void {
    this.#focus.blur(this.#element);
  }

  /** @internal A mouse or pen entering the item previews its value; touch never previews. */
  protected pointerEntered(event: PointerEvent): void {
    const hovers = event.pointerType === "mouse" || event.pointerType === "pen";

    if (hovers) {
      this.#context.startPreview(this.#own);
    }
  }
}
