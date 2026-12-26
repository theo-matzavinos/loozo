import {
  DestroyRef,
  Directive,
  ElementRef,
  HostAttributeToken,
  Injector,
  PLATFORM_ID,
  afterRenderEffect,
  computed,
  forwardRef,
  inject,
  input,
  signal,
  untracked,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import { isPlatformBrowser } from "@angular/common";
import { EventPhase } from "@angular/core/primitives/event-dispatch";
import { ɵOrigamiFieldMembership } from "@loozo/origami-ui/field";
import { OrigamiPopoverAnchor, OrigamiPopoverAnchorOptions } from "@loozo/origami-ui/popover";
import { injectDeferred, injectUniqueId, ɵOrigamiDescribedBy } from "@loozo/origami-ui/utils";
import { ComboboxContext } from "./combobox-context";

/** Substitutable input identity; it supplies the composed Popover Anchor's Options. */
export abstract class OrigamiComboboxInputOptions {
  /**
   * Effective reactive DOM ID, also the composed Popover Anchor's; a Field's `<label for>` names
   * it. Generated identity is only the direct directive's default.
   */
  abstract readonly id: Signal<string>;

  /**
   * Replaces input Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class; forward references
   *   are supported.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiComboboxInputOptions> | AbstractType<OrigamiComboboxInputOptions>,
  ): Provider {
    return { provide: OrigamiComboboxInputOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces the input Options without merging unused directive defaults.
   * @param factory - Injection-context factory supplying `id`.
   * @returns A local provider.
   */
  static provideFactory(factory: () => OrigamiComboboxInputOptions): Provider {
    return { provide: OrigamiComboboxInputOptions, useFactory: factory };
  }
}

/**
 * The text input of an `ogCombobox` or `ogComboboxMultiple`, which keeps focus while the list is
 * open. It must be an `<input>` that belongs to one of them; without one, or as its second mounted
 * input, it throws. The list is positioned against it.
 *
 * It sets `role="combobox"`, `aria-autocomplete="list"`, `autocomplete="off"` unless your template
 * has another value, `id`, `value` (the root's `query`), `aria-expanded`, `aria-controls` while
 * Content is mounted, `aria-activedescendant` while an option is highlighted in the shown list, and
 * native `disabled` and `readonly`.
 *
 * Editing the text writes `query` and requests the list; focusing or clicking the input doesn't.
 * ArrowDown and ArrowUp open the list, then move the highlight without wrapping; PageUp and
 * PageDown move it ten options. While the list is requested, Enter chooses the active option, if
 * there is one, and never submits a form. Tab and moving focus to another element close without a
 * choice, and Escape asks the topmost layer, usually the list, to close. Home, End, Left, Right and
 * Space edit the text. Under `ogComboboxMultiple`, Backspace in the empty input, or the arrow
 * toward the chips with the caret at the start and nothing selected, focuses the last chip, both
 * without modifiers.
 *
 * Keys with Ctrl or Meta, and keys during IME composition, are ignored. During a composition
 * nothing can be chosen, and a `query` you write waits until it ends, when text the user commits
 * can replace it. Text typed before hydration is kept and becomes `query`.
 *
 * Inside an `ogField` it is the Field's control: a `<label ogFieldLabel>` names it, and the Field
 * sets `aria-describedby`, `aria-invalid` and `aria-required`. Outside one, name it with
 * `aria-label` or `aria-labelledby`.
 *
 * It has no `state`: read the root's.
 */
@Directive({
  selector: "input[ogComboboxInput]",
  exportAs: "ogComboboxInput",
  hostDirectives: [OrigamiPopoverAnchor, ɵOrigamiDescribedBy],
  providers: [
    OrigamiComboboxInputOptions.provideExisting(() => OrigamiComboboxInput),
    OrigamiPopoverAnchorOptions.provideFactory(() => ({
      id: inject(OrigamiComboboxInputOptions).id,
    })),
  ],
  host: {
    role: "combobox",
    "aria-autocomplete": "list",
    autocomplete: "off",
    "[value]": "shown()",
    "[disabled]": "disabled()",
    "[readOnly]": "readonly()",
    "[attr.aria-expanded]": "expanded()",
    "[attr.aria-controls]": "controls()",
    "[attr.aria-activedescendant]": "activeDescendant()",
    "[attr.aria-invalid]": "ariaInvalid()",
    "[attr.aria-required]": "ariaRequired()",
    "(input)": "edited()",
    "(keydown)": "keydown($event)",
    "(blur)": "blurred($event)",
    "(compositionstart)": "composition(true)",
    "(compositionend)": "composition(false)",
  },
})
export class OrigamiComboboxInput implements OrigamiComboboxInputOptions {
  /** Own ID input, default a generated opaque hosted identity, stable across hydration. Replaced Options supply the effective ID. */
  readonly id = input(injectUniqueId("combobox-input"));

  readonly #options = injectDeferred(OrigamiComboboxInputOptions);
  readonly #context = inject(ComboboxContext);
  readonly #element = inject<ElementRef<HTMLInputElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);
  readonly #injector = inject(Injector);
  readonly #browser = isPlatformBrowser(inject(PLATFORM_ID));
  readonly #membership = new ɵOrigamiFieldMembership(() => this.#options().id(), {
    labelable: true,
    formState: () => this.#context.formState(),
  });
  /** The template's static `aria-label`, which also names a list without its own name. */
  readonly #staticLabel = inject(new HostAttributeToken("aria-label"), { optional: true });
  /** An IME composition started and hasn't ended. */
  readonly #composing = signal(false);
  /** `ngOnInit` ran: Angular has set the root's inputs, so edits may run the text policy. */
  #initialized = false;
  #destroyed = false;

  /**
   * @internal The input's `value`: the root's query, held at the text the input has while a
   * composition runs, so no write reaches the input until it ends.
   */
  protected readonly shown = computed(() => {
    if (this.#composing()) {
      return untracked(() => this.#element.value);
    }

    return this.#context.query();
  });
  /** @internal Natively disabled with the root. */
  protected readonly disabled = this.#context.disabled;
  /** @internal Natively readonly while the bound field is. */
  protected readonly readonly = computed(() => this.#context.formState()?.readonly() ?? false);
  /** @internal The list's participation. */
  protected readonly expanded = computed(() => String(this.#context.participating()));
  /** @internal Mounted Content's ID. */
  protected readonly controls = this.#context.contentId;
  /** @internal The highlighted option's ID while the list participates. */
  protected readonly activeDescendant = this.#context.activeDescendant;
  /** @internal The Field's shown errors inside a Field; otherwise the static value. */
  protected readonly ariaInvalid = this.#membership.invalid;
  /** @internal The bound field's `required()` inside a Field; otherwise the static value. */
  protected readonly ariaRequired = this.#membership.required;

  constructor() {
    this.#destroyRef.onDestroy(() => {
      this.#destroyed = true;
    });
  }

  /**
   * @internal Adopts text typed before hydration, starts reconciling the input's text with the
   * query, then joins the nearest Field and registers with the Combobox once Angular has set its
   * inputs, before the first `[value]` write. Does nothing when an earlier hook already destroyed
   * the input's view: Angular still calls this, and the view takes no after-render effect.
   */
  ngOnInit(): void {
    if (this.#destroyed) {
      return;
    }

    // Under hydration the element holds what was typed into the server's input, which the first
    // `[value]` write would replace; the server's `value` attribute is what it rendered. Read here,
    // not at construction: a key typed in between left its text in the element, and a construction
    // snapshot would drop it.
    const draft = this.#element.value;

    if (this.#browser && draft !== (this.#element.getAttribute("value") ?? "")) {
      this.#context.adopt(draft);
    }

    this.#initialized = true;
    this.#reconcileAfterRenders();

    this.#membership.register(this.#destroyRef);
    this.#context.registerInput(
      {
        element: this.#element,
        labelledBy: this.#membership.labelledBy,
        label: this.#staticLabel,
        composing: this.#composing.asReadonly(),
      },
      this.#destroyRef,
    );
  }

  /**
   * @internal Typing, pasting or deleting changed the text. Ignored before `ngOnInit`: the root's
   * inputs aren't set yet, so the text policy would read and write its defaults, and the text
   * stays in the element for adoption.
   */
  protected edited(): void {
    if (this.#initialized && !this.#destroyed) {
      this.#context.edited(this.#element.value);
    }
  }

  /**
   * @internal Focus left the input, to another element or to nothing (another window). Ignored
   * before `ngOnInit`, like an edit: the root's inputs aren't set yet.
   */
  protected blurred(event: FocusEvent): void {
    if (this.#initialized && !this.#destroyed) {
      this.#context.left(event.relatedTarget);
    }
  }

  /**
   * @internal A composition started or ended. Its end releases the held `value` binding, and the
   * input is reconciled after the next render, so an engine's last `input` event, which may follow
   * `compositionend`, writes its own text first.
   */
  protected composition(composing: boolean): void {
    this.#composing.set(composing);
  }

  /**
   * @internal The Combobox's keys; handled keys prevent their default. Ignored before `ngOnInit`,
   * like an edit: the root's inputs aren't set yet. A key whose `keyCode` is 229 is the
   * composition's: WebKit sends the Enter that confirms a candidate after `compositionend`, with
   * `isComposing` false.
   */
  protected keydown(event: KeyboardEvent): void {
    if (
      !this.#initialized ||
      this.#destroyed ||
      event.defaultPrevented ||
      event.isComposing ||
      event.keyCode === 229 ||
      this.#composing() ||
      event.ctrlKey ||
      event.metaKey ||
      this.#context.disabled()
    ) {
      return;
    }

    const key = event.key;

    // Shift with an arrow or a page key, with or without Alt, keeps the browser's default: text
    // selection where supported.
    if (
      event.shiftKey &&
      (key === "ArrowDown" || key === "ArrowUp" || key === "PageDown" || key === "PageUp")
    ) {
      return;
    }

    if (this.#context.multiple() && this.#enteredChips(event)) {
      return;
    }

    if (event.altKey) {
      this.#altKey(event);

      return;
    }

    if (this.#context.open()) {
      this.#openKey(event);
    } else {
      this.#closedKey(event);
    }
  }

  /**
   * Writes the query into the element after each render in which the query or the composition
   * changed, when its text differs, outside a composition. The `value` binding writes only a query
   * that differs from the last one it wrote, so it misses a native edit that the consumer undid,
   * from `queryChange` or later before the next render, by writing back the text it last wrote.
   * The query is read from the root's own signal, so a write that restores it still reruns this.
   */
  #reconcileAfterRenders(): void {
    afterRenderEffect(
      () => {
        const query = this.#context.query();

        if (!this.#composing() && !this.#destroyed && this.#element.value !== query) {
          this.#element.value = query;
        }
      },
      { injector: this.#injector },
    );
  }

  /**
   * Under the multiple root, an unmodified Backspace in the empty input, or the arrow toward the
   * chips with a collapsed caret at the start, focuses the last chip. An auto-repeated Backspace
   * and an event Angular replays after hydration do nothing, so a held key or a key pressed before
   * hydration never reaches the chips.
   * @returns Whether the key went to the chips.
   */
  #enteredChips(event: KeyboardEvent): boolean {
    const isModified = event.shiftKey || event.altKey;
    // Eager hydration's replay marks it `EventPhase.REPLAY`; incremental hydration's calls the
    // listener after the browser's dispatch ended, when its phase is `NONE`.
    const isReplayed = event.eventPhase === EventPhase.REPLAY || event.eventPhase === Event.NONE;

    if (isModified || isReplayed) {
      return false;
    }

    if (event.key === "Backspace") {
      const isEmpty = this.#element.value === "";

      if (!isEmpty || event.repeat || !this.#context.focusLastChip()) {
        return false;
      }

      event.preventDefault();

      return true;
    }

    const towardChips = this.#context.chipsRightToLeft() ? "ArrowRight" : "ArrowLeft";
    const caretAtStart = this.#element.selectionStart === 0 && this.#element.selectionEnd === 0;

    if (event.key !== towardChips || !caretAtStart || !this.#context.focusLastChip()) {
      return false;
    }

    event.preventDefault();

    return true;
  }

  #altKey(event: KeyboardEvent): void {
    if (event.key === "ArrowDown" && !this.#context.open()) {
      event.preventDefault();
      this.#context.openAt("none");

      return;
    }

    if (event.key === "ArrowUp" && this.#context.open()) {
      event.preventDefault();
      this.#context.close();
    }
  }

  #closedKey(event: KeyboardEvent): void {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      this.#context.openAt("first");

      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      this.#context.openAt("last");
    }
  }

  #openKey(event: KeyboardEvent): void {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        this.#context.move("next");

        return;
      case "ArrowUp":
        event.preventDefault();
        this.#context.move("previous");

        return;
      case "PageDown":
        event.preventDefault();
        this.#context.move("pageDown");

        return;
      case "PageUp":
        event.preventDefault();
        this.#context.move("pageUp");

        return;
      case "Enter": {
        event.preventDefault();

        // A held Enter under the multiple root would toggle the same option on every repeat, so
        // its final value would depend on when the key is released: only the first press chooses.
        const isRepeatedToggle = this.#context.multiple() && event.repeat;

        if (isRepeatedToggle) {
          return;
        }

        const active = this.#context.active();

        if (active !== null) {
          this.#context.choose(active, true);
        }

        return;
      }
      case "Tab":
        this.#context.close();

        return;
      case "Escape":
        // A presented list is a Popover layer, which takes Escape; one opened in this frame isn't
        // yet, so the input closes it and consumes the key, which no enclosing layer then takes.
        if (!this.#context.participating()) {
          event.preventDefault();
          this.#context.close();
        }

        return;
    }
  }
}
