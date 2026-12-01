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
  model,
  signal,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type, WritableSignal } from "@angular/core";
import { outputFromObservable } from "@angular/core/rxjs-interop";
import { FORM_FIELD } from "@angular/forms/signals";
import type { FormValueControl } from "@angular/forms/signals";
import {
  ɵOrigamiRovingFocusContext,
  ɵOrigamiRovingFocusOptions,
  ɵrequestSingleSelection,
} from "@loozo/origami-ui/collection";
import { ɵOrigamiFieldMembership } from "@loozo/origami-ui/field";
import { injectDeferred, ɵOrigamiDescribedBy } from "@loozo/origami-ui/utils";
import { Subject } from "rxjs";

/** Effective root configuration, replaced as a whole rather than merged with unused defaults. */
export abstract class OrigamiRatingOptions {
  /**
   * Writable checked value; the direct directive model defaults to null. Null checks and fills
   * nothing; a value no item has checks nothing and fills the items at or below it. It is never
   * normalized, and external writes remain authoritative.
   */
  abstract readonly value: WritableSignal<number | null>;
  /**
   * Blocks every item's user writes and hides the hover preview, not external configuration
   * writes; default false. It disables every item natively and removes the tab stop.
   */
  abstract readonly disabled: Signal<boolean>;
  /** Whether activating the checked item clears the value to null; default false. */
  abstract readonly clearable: Signal<boolean>;

  /**
   * Replaces Rating Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiRatingOptions> | AbstractType<OrigamiRatingOptions>,
  ): Provider {
    return { provide: OrigamiRatingOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all Rating Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply value, disabled and clearable.
   * @returns A local provider. Ordinary writable signals do not emit an unused directive model's output.
   */
  static provideFactory(factory: () => OrigamiRatingOptions): Provider {
    return { provide: OrigamiRatingOptions, useFactory: factory };
  }
}

@Service({ autoProvided: false })
export class RatingContext {
  readonly #options = injectDeferred(OrigamiRatingOptions);
  readonly #binding = inject(FORM_FIELD, { self: true, optional: true });
  readonly #touches = new Subject<void>();
  /** The hovering item's live value reader, set by a mouse or pen `pointerenter`, or null. */
  readonly #source = signal<Signal<number> | null>(null);
  /** This root's own steps, by element, with their live values; foreign roving members aren't. */
  readonly #steps = new Map<HTMLElement, Signal<number>>();
  #destroyed = false;

  readonly value = computed(() => this.#options().value());
  readonly disabled = computed(() => this.#options().disabled());
  /** Emits synchronously when focus leaves the root's element; only `OrigamiRating` reports it. */
  readonly touches = this.#touches.asObservable();
  /**
   * This root's own roving focus, provided on its element. Items reach it only through this
   * Context, never by injecting the roving token, so a Toolbar or another roving widget between
   * the root and an item can't take the item's registration, keys or focus tracking.
   */
  readonly roving = inject(ɵOrigamiRovingFocusContext, { self: true });

  /**
   * Whether user writes apply: not disabled and not readonly through the `[formField]` on the
   * root's element. Read only at event time and by `preview` while a source is held, so never
   * before `[formField]` has set its input.
   */
  readonly #writable = computed(() => {
    const formReadonly = this.#binding?.state().readonly() ?? false;

    return !this.disabled() && !formReadonly;
  });

  /**
   * The step the pointer last entered inside the root, while user writes apply; null without a
   * source, without reading anything else, and while user writes don't apply.
   */
  readonly preview = computed(() => {
    const source = this.#source();

    if (source === null) {
      return null;
    }

    if (!this.#writable()) {
      return null;
    }

    return source();
  });

  /** What the items fill up to: the preview, else the value. */
  readonly shown = computed(() => this.preview() ?? this.value());

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.#destroyed = true;
    });
    // A keyboard move checks the step it lands on, writing that step's own value. A foreign
    // roving part inside the root, such as a Toolbar control, joins the arrow sequence but isn't
    // a step: a move onto it writes nothing.
    this.roving.navigations.subscribe((value) => {
      const step = this.#focusedStep(value);

      if (step !== null) {
        this.#write(step, true, false);
      }
    });
  }

  /**
   * @internal Records one of this root's own steps, with its live value, until `destroyRef`
   * runs; called from the item's `ngOnInit`.
   */
  registerStep(element: HTMLElement, value: Signal<number>, destroyRef: DestroyRef): void {
    if (destroyRef.destroyed) {
      return;
    }

    this.#steps.set(element, value);
    destroyRef.onDestroy(() => {
      this.#steps.delete(element);
    });
  }

  /** Whether `element` is one of this root's own registered steps. */
  ownsStep(element: HTMLElement): boolean {
    return this.#steps.has(element);
  }

  /**
   * An item's activation: an unchecked step writes its value; the checked step writes null when
   * clearable and nothing otherwise. Dropped after destruction and while user writes don't apply.
   */
  activate(own: number): void {
    const checked = this.value() === own;

    this.#write(own, !checked, this.#options().clearable());
  }

  /** A mouse or pen entered an item: it previews that item's live value. */
  startPreview(reader: Signal<number>): void {
    this.#source.set(reader);
  }

  /** The pointer left the root, a live key or focus reached an item, or an item was activated. */
  endPreview(): void {
    this.#source.set(null);
  }

  /** The item behind `reader` was destroyed: ends the preview only if it came from that item. */
  endPreviewFrom(reader: Signal<number>): void {
    if (this.#source() === reader) {
      this.#source.set(null);
    }
  }

  /** Focus left the root's element. */
  left(): void {
    this.#touches.next();
  }

  /**
   * The value of this root's own step a keyboard navigation landed on: the focused registered
   * step whose value the navigation named, or null for a foreign roving member.
   */
  #focusedStep(navigated: string): number | null {
    for (const [element, value] of this.#steps) {
      const root = element.getRootNode();
      const focused = "activeElement" in root && root.activeElement === element;

      if (focused && String(value()) === navigated) {
        return value();
      }
    }

    return null;
  }

  #write(own: number, wanted: boolean, clearable: boolean): void {
    if (this.#destroyed || !this.#writable()) {
      return;
    }

    ɵrequestSingleSelection(this.#options().value, own, wanted, clearable);
  }
}

/** Locally provided readonly facade for the nearest Rating root; nested roots have independent owners. */
@Service({ autoProvided: false })
export class OrigamiRatingState {
  readonly #context = inject(RatingContext);

  /** Effective checked value, including null and values no mounted item has. No writable alias is exposed. */
  readonly value: Signal<number | null> = this.#context.value;
  /**
   * The value of the step a mouse or pen last entered inside the root, read live, while user
   * writes apply; otherwise null, and always null on the server and on the first client render.
   * It never changes `value`, `aria-checked` or the tab stop.
   */
  readonly preview: Signal<number | null> = this.#context.preview;
  /** Effective root disabled policy. External Options/model writes remain authoritative while disabled. */
  readonly disabled: Signal<boolean> = this.#context.disabled;
}

/**
 * Rating root: a radio group with one `ogRatingItem` radio per selectable step, such as five
 * stars, or ten half stars. The value is the checked step's number or null; the user checks a
 * step by click, Enter, Space or an arrow key, and with `clearable` clears it by activating the
 * checked step again. Every item at or below the shown value carries `data-filled`; while a mouse
 * or pen hovers a step, the shown value is that step's (the preview, with `data-previewing` on
 * the root), else the value. The preview never changes the value, `aria-checked` or the tab stop.
 * Items share one tab stop, held by the focused item, else the checked one, else the first, and
 * all four arrow keys move along rendered DOM order and stop at the ends. The model is never
 * written without user action. User writes are dropped while disabled and while the
 * `[formField]` on the root is readonly; focus still moves, and the preview is hidden. Static
 * `role="radiogroup"` (a consumer's static `role` overrides it). The root binds no
 * `data-disabled`; each item carries its own. Consumers own the accessible name, every item's
 * label, the glyphs, layout and styling.
 *
 * It is an Angular Signal Forms value control: `[formField]` binds its `value` model, writes its
 * `disabled` input and listens to `touch`, which it emits when focus leaves the root, not while
 * focus moves between its items; `focusBoundControl()` calls `focus()`. It joins its nearest
 * `ogField` on its own, without `ogFieldControl`: inside a Field its `aria-labelledby` names the
 * Field's Labels, replacing a static value, and is absent while there is none; its
 * `aria-describedby` names the Field's Descriptions, then its mounted Errors; and
 * `aria-invalid`, `aria-required` and `aria-readonly` follow the Field. It registers once Angular
 * has set its inputs. Outside a Field, and as a second control the Field ignores, it keeps those
 * attributes' static values. It has no `name` or native form value.
 *
 * @example
 * ```html
 * <div ogRating [(value)]="stars" aria-label="Your rating">
 *   @for (n of [1, 2, 3, 4, 5]; track n) {
 *     <button ogRatingItem [value]="n" [attr.aria-label]="n + ' stars'"></button>
 *   }
 * </div>
 * ```
 */
@Directive({
  selector: "[ogRating]",
  exportAs: "ogRating",
  hostDirectives: [ɵOrigamiDescribedBy],
  providers: [
    OrigamiRatingOptions.provideExisting(() => OrigamiRating),
    RatingContext,
    OrigamiRatingState,
    ɵOrigamiRovingFocusContext,
    ɵOrigamiRovingFocusOptions.provideFactory(() => {
      const context = inject(RatingContext);

      return {
        orientation: computed<"both">(() => "both"),
        // Agrees with `checked` (`===`): `String` is injective on numbers except -0 and 0,
        // which `===` equates too, and `NaN`, which checks nothing, so it prefers nothing.
        preferred: computed(() => {
          const value = context.value();
          const checksNothing = value === null || Number.isNaN(value);

          if (checksNothing) {
            return [];
          }

          return [String(value)];
        }),
        rovingTabIndex: true,
        wrap: false,
      };
    }),
  ],
  host: {
    role: "radiogroup",
    "[attr.data-previewing]": "previewing()",
    "[attr.aria-labelledby]": "ariaLabelledBy()",
    "[attr.aria-invalid]": "ariaInvalid()",
    "[attr.aria-required]": "ariaRequired()",
    "[attr.aria-readonly]": "ariaReadonly()",
    "(focusout)": "focusLeft($event)",
    "(pointerleave)": "pointerLeft()",
  },
})
export class OrigamiRating implements OrigamiRatingOptions, FormValueControl<number | null> {
  /**
   * Own checked-value model, default null; `valueChange` emits user writes to this model, and
   * `[formField]` binds it. Replaced Options supply the effective value instead and do not
   * fabricate this output.
   */
  readonly value = model<number | null>(null);
  /**
   * Own disabled input, default false with boolean-attribute coercion; `[formField]` writes it
   * from the field's `disabled()` rules. Replaced Options supply effective policy instead.
   */
  readonly disabled = input(false, { transform: booleanAttribute });
  /**
   * Own input letting the user clear the value by activating the checked item, default false
   * with boolean-attribute coercion; replaced Options supply effective policy instead.
   */
  readonly clearable = input(false, { transform: booleanAttribute });
  /** This root's readonly effective Options observation, shared with its descendants. */
  readonly state = inject(OrigamiRatingState);

  readonly #context = inject(RatingContext);
  readonly #focus = this.#context.roving;
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);
  readonly #membership = new ɵOrigamiFieldMembership(() => this.#element.id, {
    labelable: false,
  });

  /**
   * Emits when focus leaves the root; `[formField]` marks its field touched. On engines where a
   * click doesn't focus a button (macOS Safari; macOS Firefox by default), clicking from one item
   * to another moves focus to nothing first, so it emits.
   */
  readonly touch = outputFromObservable(this.#context.touches);

  /** @internal Present and empty while a preview shows. */
  protected readonly previewing = computed(() => {
    if (this.#context.preview() === null) {
      return null;
    }

    return "";
  });
  /** @internal The Field's Label IDs inside a Field; otherwise the static value. */
  protected readonly ariaLabelledBy = this.#membership.labelledBy;
  /** @internal The Field's shown errors inside a Field; otherwise the static value. */
  protected readonly ariaInvalid = this.#membership.invalid;
  /** @internal The bound field's `required()` inside a Field; otherwise the static value. */
  protected readonly ariaRequired = this.#membership.required;
  /** @internal The bound field's `readonly()` inside a Field; otherwise the static value. */
  protected readonly ariaReadonly = this.#membership.readonly;

  /** @internal Joins the nearest Field once Angular has set its inputs. */
  ngOnInit(): void {
    this.#membership.register(this.#destroyRef);
  }

  /**
   * Focuses the item holding the root's tab stop: the focused item, else the checked one, else
   * the first. Does nothing while disabled, without items, or while the tab stop is a foreign
   * roving member such as a Toolbar control inside the root. Signal Forms' `focusBoundControl()`
   * calls it.
   * @param options - Passed to the item's native `focus()`.
   */
  focus(options?: FocusOptions): void {
    const stop = this.#focus.tabStop();

    if (stop !== null && this.#context.ownsStep(stop)) {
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

  /** @internal The pointer left the root: the preview ends. */
  protected pointerLeft(): void {
    this.#context.endPreview();
  }
}
