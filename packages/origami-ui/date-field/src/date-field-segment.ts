import {
  DestroyRef,
  Directive,
  ElementRef,
  HostAttributeToken,
  computed,
  forwardRef,
  inject,
  input,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import { EventPhase } from "@angular/core/primitives/event-dispatch";
import { injectDeferred, injectUniqueId } from "@loozo/origami-ui/utils";
import { DateFieldContext } from "./date-field-context";
import type { DateFieldSegmentRegistration } from "./date-field-context";
import type { OrigamiDateFieldSegmentType } from "./date-field-segment-type";

/** Substitutable segment configuration, replaced as a whole rather than merged with unused defaults. */
export abstract class OrigamiDateFieldSegmentOptions {
  /** The unit this segment edits; required on the direct directive. */
  abstract readonly segment: Signal<OrigamiDateFieldSegmentType>;
  /**
   * The text shown and announced (`aria-valuetext`) while the unit is empty, or null (the direct
   * directive's default) for one `–` per digit of the unit's width: `––––` for a year, `––`
   * otherwise.
   */
  abstract readonly placeholder: Signal<string | null>;

  /**
   * Replaces segment Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class; forward references
   *   are supported.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiDateFieldSegmentOptions> | AbstractType<OrigamiDateFieldSegmentOptions>,
  ): Provider {
    return { provide: OrigamiDateFieldSegmentOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces the entire segment Options configuration without merging unused directive defaults.
   * @param factory - Injection-context factory supplying `segment` and `placeholder`.
   * @returns A local provider.
   */
  static provideFactory(factory: () => OrigamiDateFieldSegmentOptions): Provider {
    return { provide: OrigamiDateFieldSegmentOptions, useFactory: factory };
  }
}

/**
 * Whether Angular is replaying an event that reached the server-rendered segment before it
 * hydrated: eager hydration marks it `EventPhase.REPLAY`, incremental hydration delivers it after
 * its dispatch ended, in phase `NONE`. The browser already applied its default, which can no longer
 * be prevented; the replayed `input` puts the segment's own text back.
 */
function replayed(event: Event): boolean {
  return event.eventPhase === EventPhase.REPLAY || event.eventPhase === Event.NONE;
}

/** Prevents a live event's default; a replayed one's already happened. */
function prevent(event: Event): void {
  if (!replayed(event)) {
    event.preventDefault();
  }
}

function flag(value: boolean): "true" | null {
  if (value) {
    return "true";
  }

  return null;
}

/**
 * One editable unit of a date, time or date-time field, usually a `<span>`. Render one for each
 * unit in the root's `state.segments()` and leave it empty: it writes its own text, the unit's
 * value or its placeholder. It must be inside a field root.
 *
 * Digits fill the unit, and focus moves to the next segment once no further digit fits. The day
 * period, AM or PM in the locale's words, takes the first letter of either; where both start with
 * the same letter it chooses AM, and the arrows reach PM. ArrowUp and ArrowDown step the unit,
 * wrapping within it. Home and End set its minimum and maximum. ArrowLeft and ArrowRight move
 * between segments. Backspace removes a digit and Delete empties the unit. Pasting a whole value
 * fills every segment.
 *
 * It is a `role="spinbutton"` and, unless disabled, its own tab stop, with the unit's localized
 * name as its `aria-label`. `aria-labelledby` adds the field's label when an `ogField` or the
 * Input's static `aria-labelledby` supplies one. It also sets `aria-valuenow`, `aria-valuemin`,
 * `aria-valuemax`, `aria-valuetext`, `aria-invalid`, `aria-required`, `aria-readonly`,
 * `aria-disabled`, `id`, `tabindex`, `contenteditable`, `inputmode`, `enterkeyhint`, `spellcheck`
 * and `autocorrect`.
 *
 * An empty segment has `data-placeholder`, and is announced by its placeholder, so choose one that
 * reads well aloud, such as `mm`.
 */
@Directive({
  selector: "[ogDateFieldSegment]",
  providers: [OrigamiDateFieldSegmentOptions.provideExisting(() => OrigamiDateFieldSegment)],
  host: {
    role: "spinbutton",
    enterkeyhint: "next",
    spellcheck: "false",
    autocorrect: "off",
    "[attr.id]": "id",
    "[attr.inputmode]": "inputMode()",
    "[attr.contenteditable]": "editable()",
    "[attr.tabindex]": "tabIndex()",
    "[attr.aria-label]": "label()",
    "[attr.aria-labelledby]": "labelledBy()",
    "[attr.aria-valuenow]": "valueNow()",
    "[attr.aria-valuemin]": "valueMin()",
    "[attr.aria-valuemax]": "valueMax()",
    "[attr.aria-valuetext]": "valueText()",
    "[attr.aria-readonly]": "ariaReadonly()",
    "[attr.aria-disabled]": "ariaDisabled()",
    "[attr.aria-invalid]": "ariaInvalid()",
    "[attr.aria-required]": "ariaRequired()",
    "[attr.data-placeholder]": "placeholderAttribute()",
    "[textContent]": "text()",
    "(focus)": "focused()",
    "(beforeinput)": "beforeInput($event)",
    "(input)": "restore()",
    "(compositionstart)": "compositionStart()",
    "(compositionend)": "compositionEnd($event)",
    "(keydown)": "keydown($event)",
    "(paste)": "pasted($event)",
  },
})
export class OrigamiDateFieldSegment implements OrigamiDateFieldSegmentOptions {
  /**
   * Own required unit input, the directive's selector: `"year"`, `"month"` or `"day"` in a date
   * field; `"hour"`, `"minute"`, `"second"` or `"dayPeriod"` in a time field; any of them in a
   * date-time field.
   */
  readonly segment = input.required<OrigamiDateFieldSegmentType>({ alias: "ogDateFieldSegment" });
  /**
   * Own placeholder input, shown and announced while the unit is empty; default null: one `–` per
   * digit of the unit's width.
   */
  readonly placeholder = input<string | null>(null);

  readonly #options = injectDeferred(OrigamiDateFieldSegmentOptions);
  readonly #context = inject(DateFieldContext);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);
  readonly #registration: DateFieldSegmentRegistration = {
    element: this.#element,
    unit: () => this.#options().segment(),
  };
  /** @internal A static `id` from the template, else a generated one kept through hydration. */
  protected readonly id =
    inject(new HostAttributeToken("id"), { optional: true }) ??
    injectUniqueId("date-field-segment");

  /** A composition started and hasn't ended: its text is typed once, when it ends. */
  #composing = false;
  /**
   * A replayed Backspace or Delete keydown erased, so the `beforeinput` the browser may have sent
   * for the same press doesn't erase again.
   */
  #erased = false;

  readonly #unit = computed(() => this.#options().segment());
  readonly #value = computed(() => this.#context.unitValue(this.#unit()));

  /** @internal The unit's digits, else the placeholder. */
  protected readonly text = computed(() =>
    this.#context.text(this.#unit(), this.#options().placeholder()),
  );
  /** @internal The unit's localized name. */
  protected readonly label = computed(() => this.#context.label(this.#unit()));
  /** @internal The Input group's labels, then this segment, absent while the group names none. */
  protected readonly labelledBy = computed(() => {
    const group = this.#context.group()?.labelledBy() ?? null;

    if (group === null) {
      return null;
    }

    return `${group} ${this.id}`;
  });
  /** @internal Numeric units take digits; the day period takes letters. */
  protected readonly inputMode = computed(() => {
    if (this.#unit() === "dayPeriod") {
      return "text";
    }

    return "numeric";
  });
  /** @internal Editable unless the root is disabled or readonly. */
  protected readonly editable = computed(() => {
    if (this.#context.disabled() || this.#context.readonly()) {
      return null;
    }

    return "true";
  });
  /** @internal Every segment is a tab stop unless the root is disabled. */
  protected readonly tabIndex = computed(() => {
    if (this.#context.disabled()) {
      return null;
    }

    return 0;
  });
  /** @internal */
  protected readonly valueNow = computed(() => this.#value()?.now ?? null);
  /** @internal */
  protected readonly valueMin = computed(() => this.#value()?.min ?? null);
  /** @internal */
  protected readonly valueMax = computed(() => this.#value()?.max ?? null);
  /**
   * @internal The month's and day period's names, else the segment's text: VoiceOver reads a
   * spinbutton without one as a percentage of its range.
   */
  protected readonly valueText = computed(() => this.#value()?.text ?? this.text());
  /** @internal */
  protected readonly ariaReadonly = computed(() => flag(this.#context.readonly()));
  /** @internal */
  protected readonly ariaDisabled = computed(() => flag(this.#context.disabled()));
  /** @internal The Input group's Field shows its errors. */
  protected readonly ariaInvalid = computed(() => this.#context.group()?.invalid() ?? null);
  /** @internal The Input group's bound field is required. */
  protected readonly ariaRequired = computed(() => this.#context.group()?.required() ?? null);
  /** @internal Present while the unit is empty. */
  protected readonly placeholderAttribute = computed(() => {
    if (this.#context.empty(this.#unit())) {
      return "";
    }

    return null;
  });

  /** @internal Registers with the root once Angular has set its inputs. */
  ngOnInit(): void {
    this.#context.registerSegment(this.#registration, this.#destroyRef);
  }

  /** @internal Entering the segment: the next digit starts its unit over. */
  protected focused(): void {
    this.#context.entered();
  }

  /**
   * @internal Every edit arrives here and is cancelled, then applied to the draft. Composition
   * can't be cancelled: its text is typed once, at `compositionend`, and `restore` removes what the
   * browser inserted meanwhile.
   */
  protected beforeInput(event: Event): void {
    if (!(event instanceof InputEvent)) {
      return;
    }

    if (
      event.isComposing ||
      event.inputType === "insertCompositionText" ||
      event.inputType === "insertFromComposition"
    ) {
      return;
    }

    // A paste arrives as its own `paste` event too, which `pasted` handles.
    prevent(event);

    const isErasure =
      event.inputType === "deleteContentBackward" || event.inputType === "deleteContentForward";

    if (isErasure && this.#erased && replayed(event)) {
      this.#erased = false;

      return;
    }

    switch (event.inputType) {
      case "insertText":
      case "insertReplacementText":
        this.#context.type(this.#registration, event.data ?? "");

        return;
      case "deleteContentBackward":
        this.#context.backspace(this.#registration);

        return;
      case "deleteContentForward":
      case "deleteWordBackward":
      case "deleteWordForward":
      case "deleteByCut":
        this.#context.emptyUnit(this.#registration);

        return;
    }
  }

  /** @internal A composition started. */
  protected compositionStart(): void {
    this.#composing = true;
  }

  /**
   * @internal A composition ended: its text is typed once, after removing what it inserted. Gecko
   * ends a composition a second time when focus moves while the first `compositionend` runs, as
   * typing's advance does; only the first one types.
   */
  protected compositionEnd(event: CompositionEvent): void {
    this.restore();

    if (!this.#composing) {
      return;
    }

    this.#composing = false;
    this.#context.type(this.#registration, event.data);
  }

  /** @internal Puts the segment's own text back after an edit the browser applied anyway. */
  protected restore(): void {
    const text = this.text();

    if (this.#element.textContent !== text) {
      this.#element.textContent = text;
    }
  }

  /** @internal Paste: the clipboard's text, never inserted as is. */
  protected pasted(event: ClipboardEvent): void {
    prevent(event);
    this.#context.paste(this.#registration, event.clipboardData?.getData("text/plain") ?? "");
  }

  /**
   * @internal The segment's keys; handled keys prevent their default. A replayed Backspace or
   * Delete erases here, not at its `beforeinput`: WebKit sends none when the caret has nothing to
   * erase, as after Tab.
   */
  protected keydown(event: KeyboardEvent): void {
    // Any key ends the wait for the last one's `beforeinput`, which WebKit may not have sent.
    this.#erased = false;

    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey
    ) {
      return;
    }

    if (event.key === "Backspace" || event.key === "Delete") {
      this.#erased = replayed(event);
    }

    switch (event.key) {
      case "ArrowUp":
        prevent(event);
        this.#context.step(this.#registration, 1);

        return;
      case "ArrowDown":
        prevent(event);
        this.#context.step(this.#registration, -1);

        return;
      case "Home":
        prevent(event);
        this.#context.edge(this.#registration, "min");

        return;
      case "End":
        prevent(event);
        this.#context.edge(this.#registration, "max");

        return;
      case "ArrowLeft":
      case "ArrowRight":
        prevent(event);
        this.#context.move(
          this.#registration,
          event.key,
          getComputedStyle(this.#element).direction === "rtl",
        );

        return;
      case "Backspace":
        prevent(event);
        this.#context.backspace(this.#registration);

        return;
      case "Delete":
        prevent(event);
        this.#context.emptyUnit(this.#registration);

        return;
    }
  }
}
