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
import { ɵOrigamiFieldMembership } from "@loozo/origami-ui/field";
import { OrigamiPopoverAnchor, OrigamiPopoverAnchorOptions } from "@loozo/origami-ui/popover";
import { injectDeferred, injectUniqueId, ɵOrigamiDescribedBy } from "@loozo/origami-ui/utils";
import { AutocompleteContext } from "./autocomplete-context";
import { replayed } from "./replayed";

/** Substitutable input identity; it supplies the composed Popover Anchor's Options. */
export abstract class OrigamiAutocompleteInputOptions {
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
    type: () =>
      | Type<OrigamiAutocompleteInputOptions>
      | AbstractType<OrigamiAutocompleteInputOptions>,
  ): Provider {
    return { provide: OrigamiAutocompleteInputOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces the input Options without merging unused directive defaults.
   * @param factory - Injection-context factory supplying `id`.
   * @returns A local provider.
   */
  static provideFactory(factory: () => OrigamiAutocompleteInputOptions): Provider {
    return { provide: OrigamiAutocompleteInputOptions, useFactory: factory };
  }
}

/**
 * The input of an `ogAutocomplete`: a native `<input>` with `role="combobox"`,
 * `aria-autocomplete="list"` and `autocomplete="off"` (a value written in the template wins),
 * which keeps focus while a list shows. It composes the Popover Anchor, so popup Content is
 * positioned against it. `aria-expanded` reports whether a list participates (popup Content
 * presenting, or an inline List mounted, also in server HTML), `aria-controls` names the mounted
 * list and `aria-activedescendant` the highlighted item while the list participates. Its `value`
 * is the root's `value`; typing, pasting and deleting write it, clear the highlight and request a
 * list for non-empty text, or none for `""`. Nothing reverts the text.
 *
 * The keys the input handles, with Ctrl and Meta ignored, as are keys already `defaultPrevented`,
 * keys during IME composition and keys while disabled; Alt only with ArrowDown and ArrowUp; Shift+ArrowDown,
 * Shift+ArrowUp, Shift+PageDown and Shift+PageUp, also with Alt, keep the browser's default. With
 * no list participating: ArrowDown and ArrowUp request a list and highlight its first or last
 * enabled item once its rows render; Alt+ArrowDown requests one with nothing highlighted (under
 * `autoHighlight` the first item); Enter emits the root's `submitted` and keeps its default;
 * Escape ends a standing request and keeps its default. With a list participating: ArrowDown and
 * ArrowUp move to the next or previous enabled item without wrapping, from none the first or
 * last, and keep the request; PageDown and PageUp move ten enabled items; Enter chooses the
 * highlighted item and is prevented, or, with nothing highlighted, emits `submitted` and keeps its
 * default; Alt+ArrowUp ends the request; Escape on participating popup Content isn't the
 * input's: its Popover layer closes it under the layer's own rules (SPEC section 10), and on an
 * inline List ends the request and keeps its default, so an enclosing Dialog
 * also closes. Tab ends the request and moves focus. An auto-repeated Enter is prevented and does
 * nothing, so a held Enter never submits twice. Home, End, Left, Right and Space stay native text
 * editing. Clicking or focusing the input doesn't request a list. Focus leaving it is the root's
 * `touch`; focus moving to another element also ends the request, while focus falling to nothing,
 * as when another window takes it or a script calls `blur()`, keeps it.
 *
 * After each render, outside an IME composition, the input shows `value`, also when the consumer,
 * from `valueChange`, wrote back the text the input showed before an edit. During a composition
 * the keys, choosing and every write of `value` into the input wait for it to end. Text typed
 * into the server-rendered input before hydration is kept: the input reads it once Angular has set
 * its inputs and adopts it as `value` without requesting a list. Events Angular replays after
 * hydration (`input`, `keydown`, `blur`) are ignored, so a pre-hydration Enter neither submits
 * through the root nor chooses.
 *
 * It is the control of its nearest `ogField`, governed by the `[formField]` on the Autocomplete
 * root, and registers with the Field and the root once Angular has set its inputs: the Field's
 * `<label for>` names it, its `aria-describedby` names the Field's Descriptions, then its mounted
 * Errors, `aria-invalid="true"` follows the Field's shown errors and `aria-required="true"` the
 * bound field, and it is natively `readonly` while the bound field is readonly. Outside a Field,
 * name it yourself with `aria-label` or `aria-labelledby`. Requires a nearest Autocomplete root; a
 * second mounted input fails. It has no `state`: read the root's.
 */
@Directive({
  selector: "input[ogAutocompleteInput]",
  exportAs: "ogAutocompleteInput",
  hostDirectives: [OrigamiPopoverAnchor, ɵOrigamiDescribedBy],
  providers: [
    OrigamiAutocompleteInputOptions.provideExisting(() => OrigamiAutocompleteInput),
    OrigamiPopoverAnchorOptions.provideFactory(() => ({
      id: inject(OrigamiAutocompleteInputOptions).id,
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
    "(input)": "edited($event)",
    "(keydown)": "keydown($event)",
    "(blur)": "blurred($event)",
    "(compositionstart)": "composition(true, $event)",
    "(compositionend)": "composition(false, $event)",
  },
})
export class OrigamiAutocompleteInput implements OrigamiAutocompleteInputOptions {
  /** Own ID input, default a generated opaque hosted identity, stable across hydration. Replaced Options supply the effective ID. */
  readonly id = input(injectUniqueId("autocomplete-input"));

  readonly #options = injectDeferred(OrigamiAutocompleteInputOptions);
  readonly #context = inject(AutocompleteContext);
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
   * @internal The input's `value`: the root's text, held at the text the input has while a
   * composition runs, so no write reaches the input until it ends.
   */
  protected readonly shown = computed(() => {
    if (this.#composing()) {
      return untracked(() => this.#element.value);
    }

    return this.#context.value();
  });
  /** @internal Natively disabled with the root. */
  protected readonly disabled = this.#context.disabled;
  /** @internal Natively readonly while the bound field is. */
  protected readonly readonly = this.#context.readonly;
  /** @internal Whether a list participates. */
  protected readonly expanded = computed(() => String(this.#context.participating()));
  /** @internal The mounted list's ID. */
  protected readonly controls = this.#context.listId;
  /** @internal The highlighted item's ID while the list participates. */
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
   * @internal Adopts text typed before hydration, then, unless that write's `valueChange`
   * destroyed the input's view, starts reconciling the input's text with the value, joins the
   * nearest Field and registers with the Autocomplete, once Angular has set its inputs and before
   * the first `[value]` write. Does nothing when an earlier hook already destroyed the view:
   * Angular still calls this, and the view takes no after-render effect.
   */
  ngOnInit(): void {
    if (this.#destroyed) {
      return;
    }

    // Under hydration the element holds what was typed into the server's input, which the first
    // `[value]` write would replace; the server's `value` attribute is what it rendered. Read here,
    // not at construction: a key typed in between left its text in the element.
    const draft = this.#element.value;

    if (this.#browser && draft !== (this.#element.getAttribute("value") ?? "")) {
      this.#context.adopt(draft);

      if (this.#destroyed) {
        return;
      }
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
   * @internal Typing, pasting or deleting changed the text. Ignored before `ngOnInit`, as the
   * root's inputs aren't set yet, and when Angular replays it after hydration, as `ngOnInit`
   * adopted that text already.
   */
  protected edited(event: Event): void {
    if (this.#initialized && !this.#destroyed && !replayed(event)) {
      this.#context.edited(this.#element.value);
    }
  }

  /** @internal Focus left the input. Ignored before `ngOnInit` and when replayed, like an edit. */
  protected blurred(event: FocusEvent): void {
    if (this.#initialized && !this.#destroyed && !replayed(event)) {
      this.#context.left(event.relatedTarget);
    }
  }

  /**
   * @internal A composition started or ended. Its end releases the held `value` binding, and the
   * input is reconciled after the next render, so an engine's last `input` event, which may follow
   * `compositionend`, writes its own text first. Ignored when replayed, like an edit: a start
   * Angular replays after a live end would hold the input in a composition that already ended.
   */
  protected composition(composing: boolean, event: Event): void {
    if (!this.#destroyed && !replayed(event)) {
      this.#composing.set(composing);
    }
  }

  /**
   * @internal The Autocomplete's keys; a key that moves or chooses prevents its default. Ignored
   * before `ngOnInit` and when replayed, like an edit, and during a composition: also a key with
   * `keyCode` 229, as WebKit sends the Enter that confirms a candidate after `compositionend`, with
   * `isComposing` false.
   */
  protected keydown(event: KeyboardEvent): void {
    if (
      !this.#initialized ||
      this.#destroyed ||
      replayed(event) ||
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

    // Any later key retires a waiting opening target, also one that keeps its native default.
    this.#context.dropTarget();

    const key = event.key;

    // Shift with an arrow or a page key, with or without Alt, keeps the browser's default: text
    // selection where supported.
    if (
      event.shiftKey &&
      (key === "ArrowDown" || key === "ArrowUp" || key === "PageDown" || key === "PageUp")
    ) {
      return;
    }

    const participating = this.#context.participating();

    if (event.altKey) {
      this.#altKey(event, participating);

      return;
    }

    switch (key) {
      case "ArrowDown":
      case "ArrowUp":
        event.preventDefault();

        if (participating) {
          this.#context.move(key === "ArrowDown" ? "next" : "previous", true);
        } else {
          this.#context.openAt(key === "ArrowDown" ? "first" : "last");
        }

        return;
      case "PageDown":
      case "PageUp":
        if (participating) {
          event.preventDefault();
          this.#context.move(key === "PageDown" ? "pageDown" : "pageUp", false);
        }

        return;
      case "Enter":
        // A held Enter would submit or choose on every repeat: only the first press acts.
        if (event.repeat) {
          event.preventDefault();

          return;
        }

        if (this.#context.enter()) {
          event.preventDefault();
        }

        return;
      case "Escape":
        // Participating popup Content is a Popover layer, which takes Escape itself; otherwise the
        // request ends and the key keeps its default.
        this.#context.escape();

        return;
      case "Tab":
        this.#context.close();
    }
  }

  /**
   * Reconciles the input's text with the value after each render in which the value or the
   * composition changed, when its text differs, outside a composition. The `value` binding writes
   * only a value that differs from the last one it wrote, so it misses a native edit that the
   * consumer undid, from `valueChange`, by writing back the text it last wrote.
   */
  #reconcileAfterRenders(): void {
    afterRenderEffect(
      () => {
        const value = this.#context.value();

        if (!this.#composing() && !this.#destroyed && this.#element.value !== value) {
          this.#element.value = value;
        }
      },
      { injector: this.#injector },
    );
  }

  #altKey(event: KeyboardEvent, participating: boolean): void {
    if (event.key === "ArrowDown" && !participating) {
      event.preventDefault();
      this.#context.openAt(null);

      return;
    }

    if (event.key === "ArrowUp" && participating) {
      event.preventDefault();
      this.#context.close();
    }
  }
}
