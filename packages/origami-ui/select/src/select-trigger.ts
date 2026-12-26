import {
  DestroyRef,
  Directive,
  ElementRef,
  HostAttributeToken,
  booleanAttribute,
  computed,
  forwardRef,
  inject,
  input,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import { ɵOrigamiFieldMembership } from "@loozo/origami-ui/field";
import {
  OrigamiPopoverAnchor,
  OrigamiPopoverAnchorOptions,
  OrigamiPopoverTrigger,
  OrigamiPopoverTriggerOptions,
} from "@loozo/origami-ui/popover";
import { injectDeferred, injectUniqueId, ɵOrigamiDescribedBy } from "@loozo/origami-ui/utils";
import { SelectContext } from "./select-context";

/** Substitutable Trigger identity and disabled policy; it supplies the composed Popover Trigger's and Anchor's Options. */
export abstract class OrigamiSelectTriggerOptions {
  /** Effective reactive DOM ID. Generated identity is only the direct directive's default. */
  abstract readonly id: Signal<string>;
  /**
   * Blocks this Trigger's user opening, combined with the Select's disabled; direct default
   * false. Like the root's, it doesn't block authoritative writes.
   */
  abstract readonly disabled: Signal<boolean>;
  /**
   * While the Trigger is disabled, by the Select or its own Options, it stays focusable:
   * `aria-disabled="true"` and `data-disabled` without native `disabled`. Opening stays
   * blocked, but the button's own `(click)` listeners still run. Default false.
   */
  abstract readonly focusableWhenDisabled: Signal<boolean>;

  /**
   * Replaces Trigger Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class; forward references
   *   are supported.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiSelectTriggerOptions> | AbstractType<OrigamiSelectTriggerOptions>,
  ): Provider {
    return { provide: OrigamiSelectTriggerOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces the entire Trigger Options configuration without merging unused directive defaults.
   * @param factory - Injection-context factory supplying `id`, `disabled` and
   *   `focusableWhenDisabled`.
   * @returns A local provider.
   */
  static provideFactory(factory: () => OrigamiSelectTriggerOptions): Provider {
    return { provide: OrigamiSelectTriggerOptions, useFactory: factory };
  }
}

/** A key that types a character: one code point, such as a letter, digit or symbol. */
function printable(key: string): boolean {
  return key !== " " && /^.$/su.test(key);
}

/**
 * The button that opens an `ogSelect` or `ogSelectMultiple`, and keeps focus while the list is
 * open. It must be a `<button>` that belongs to one of them; without one, or as its second mounted
 * Trigger, it throws. The list is positioned against it.
 *
 * It sets `type="button"`, `role="combobox"`, `id`, `aria-expanded`, `aria-controls` while Content
 * is mounted, `aria-activedescendant` while an option is highlighted in the shown list, and
 * `data-placeholder` while the value is `null` or an empty array. While it or the Select is
 * disabled it also sets `aria-disabled="true"`, `data-disabled` and, unless
 * `focusableWhenDisabled`, native `disabled`.
 *
 * Closed, Enter, Space, ArrowDown and ArrowUp open the list on the selected option or the first
 * enabled one, Home and End on the first or last, and a character on its first match, or without
 * one where Enter would. Open, the arrows, Home, End, PageUp and PageDown move the highlight past
 * disabled options without wrapping, and typing finds an option, cycling through the matches. Enter
 * and Space choose, except that Space joins a running search. Tab closes without choosing, and
 * Escape asks the topmost layer, usually the list, to close. Keys with Alt, Ctrl or Meta are
 * ignored.
 *
 * Inside an `ogField` it is the Field's control, unless the Field already has one: the Field's
 * Labels, Descriptions, shown Errors and state set `aria-labelledby`, `aria-describedby`,
 * `aria-invalid`, `aria-required` and `aria-readonly`. Clicking a Label does nothing.
 *
 * You supply its text, such as the selected option's label or a placeholder, and outside a Field
 * its name. The Field's Labels or a static `aria-labelledby` also name the list, and so does a
 * static `aria-label` when Content has no name of its own. A bound name isn't copied: name Content
 * yourself then.
 *
 * It has no `state`: read the root's.
 */
@Directive({
  selector: "button[ogSelectTrigger]",
  exportAs: "ogSelectTrigger",
  hostDirectives: [OrigamiPopoverTrigger, OrigamiPopoverAnchor, ɵOrigamiDescribedBy],
  providers: [
    OrigamiSelectTriggerOptions.provideExisting(() => OrigamiSelectTrigger),
    OrigamiPopoverTriggerOptions.provideFactory(() => inject(OrigamiSelectTriggerOptions)),
    OrigamiPopoverAnchorOptions.provideFactory(() => ({
      id: inject(OrigamiSelectTriggerOptions).id,
    })),
  ],
  host: {
    role: "combobox",
    "[attr.aria-activedescendant]": "activeDescendant()",
    "[attr.data-placeholder]": "placeholder()",
    "[attr.aria-labelledby]": "ariaLabelledBy()",
    "[attr.aria-invalid]": "ariaInvalid()",
    "[attr.aria-required]": "ariaRequired()",
    "[attr.aria-readonly]": "ariaReadonly()",
    "(keydown)": "keydown($event)",
    "(keyup)": "keyup($event)",
    "(click)": "clicked()",
    "(blur)": "blurred()",
  },
})
export class OrigamiSelectTrigger implements OrigamiSelectTriggerOptions {
  /** Own ID input, default a generated opaque hosted identity, stable across hydration. Replaced Options supply the effective ID. */
  readonly id = input(injectUniqueId("select-trigger"));
  /** Own disabled input, default false with boolean-attribute coercion; replaced Options supply effective policy instead. */
  readonly disabled = input(false, { transform: booleanAttribute });
  /** Own input keeping the disabled Trigger focusable, default false with boolean-attribute coercion; replaced Options supply effective policy instead. */
  readonly focusableWhenDisabled = input(false, { transform: booleanAttribute });

  readonly #options = injectDeferred(OrigamiSelectTriggerOptions);
  readonly #context = inject(SelectContext);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);
  readonly #membership = new ɵOrigamiFieldMembership(() => this.#options().id(), {
    labelable: false,
    formState: () => this.#context.formState(),
  });
  /**
   * The template's static `aria-label`, which also names a list without its own name. The template,
   * not the element, like Content's static names.
   */
  readonly #staticLabel = inject(new HostAttributeToken("aria-label"), { optional: true });
  #destroyed = false;
  /** A Space keydown this Trigger handled: its keyup must not click the button. */
  #space = false;

  /** Select or own disabled policy, the opening guard. */
  readonly #effectiveDisabled = computed(
    () => this.#context.disabled() || this.#options().disabled(),
  );
  /** @internal The active option's ID while the list participates. */
  protected readonly activeDescendant = this.#context.activeDescendant;
  /** @internal Present while nothing is selected. */
  protected readonly placeholder = computed(() => {
    if (this.#context.empty()) {
      return "";
    }

    return null;
  });
  /** @internal The Field's Label IDs inside a Field; otherwise the static value. */
  protected readonly ariaLabelledBy = this.#membership.labelledBy;
  /** @internal The Field's shown errors inside a Field; otherwise the static value. */
  protected readonly ariaInvalid = this.#membership.invalid;
  /** @internal The bound field's `required()` inside a Field; otherwise the static value. */
  protected readonly ariaRequired = this.#membership.required;
  /** @internal The bound field's `readonly()` inside a Field; otherwise the static value. */
  protected readonly ariaReadonly = this.#membership.readonly;

  constructor() {
    this.#destroyRef.onDestroy(() => {
      this.#destroyed = true;
    });
  }

  /** @internal Joins the nearest Field and registers with the Select once Angular has set its inputs. */
  ngOnInit(): void {
    this.#membership.register(this.#destroyRef);
    this.#context.registerTrigger(
      { element: this.#element, labelledBy: this.#membership.labelledBy, label: this.#staticLabel },
      this.#destroyRef,
    );
  }

  /** @internal Focus left the Trigger: the root's `touch`. */
  protected blurred(): void {
    this.#context.left();
  }

  /**
   * @internal The Select's keys. Handled keys prevent their default, which also keeps Enter and
   * Space from clicking the button, so the composed Popover Trigger never toggles the list again.
   */
  protected keydown(event: KeyboardEvent): void {
    if (
      this.#destroyed ||
      event.defaultPrevented ||
      event.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      this.#effectiveDisabled()
    ) {
      return;
    }

    if (this.#context.open()) {
      this.#openKey(event);
    } else {
      this.#closedKey(event);
    }

    if (event.key === " " && event.defaultPrevented) {
      this.#space = true;
    }
  }

  /** @internal A handled Space would click the button on keyup in some engines. */
  protected keyup(event: KeyboardEvent): void {
    if (event.key === " " && this.#space) {
      this.#space = false;
      event.preventDefault();
    }
  }

  /**
   * @internal Runs after the composed Popover Trigger toggled the list: focuses the Trigger, and
   * a list it opened starts on the selected option.
   */
  protected clicked(): void {
    if (this.#destroyed || this.#effectiveDisabled()) {
      return;
    }

    if (this.#element.ownerDocument.activeElement !== this.#element) {
      this.#element.focus();
    }

    this.#context.opened();
  }

  #closedKey(event: KeyboardEvent): void {
    const key = event.key;

    if (key === "Enter" || key === " " || key === "ArrowDown" || key === "ArrowUp") {
      event.preventDefault();
      this.#context.openAt("selected");

      return;
    }

    if (key === "Home" || key === "End") {
      event.preventDefault();

      if (key === "Home") {
        this.#context.openAt("first");
      } else {
        this.#context.openAt("last");
      }

      return;
    }

    if (printable(key)) {
      event.preventDefault();
      this.#context.openWithTypeahead(key, event.timeStamp);
    }
  }

  #openKey(event: KeyboardEvent): void {
    const key = event.key;

    switch (key) {
      case "ArrowDown":
        event.preventDefault();
        this.#context.move("next");

        return;
      case "ArrowUp":
        event.preventDefault();
        this.#context.move("previous");

        return;
      case "Home":
        event.preventDefault();
        this.#context.move("first");

        return;
      case "End":
        event.preventDefault();
        this.#context.move("last");

        return;
      case "PageDown":
        event.preventDefault();
        this.#context.move("pageDown");

        return;
      case "PageUp":
        event.preventDefault();
        this.#context.move("pageUp");

        return;
      case "Enter":
        event.preventDefault();
        this.#context.choose();

        return;
      case " ":
        event.preventDefault();

        if (this.#context.typeaheadRunning(event.timeStamp)) {
          this.#context.typeahead(key, event.timeStamp);
        } else {
          this.#context.choose();
        }

        return;
      case "Tab":
        this.#context.close();

        return;
      case "Escape":
        // A presented list is a Popover layer, which takes Escape; one opened in this frame isn't
        // yet, so the Trigger closes it and consumes the key, which no enclosing layer then takes.
        if (!this.#context.participating()) {
          event.preventDefault();
          this.#context.close();
        }

        return;
    }

    if (printable(key)) {
      event.preventDefault();
      this.#context.typeahead(key, event.timeStamp);
    }
  }
}
