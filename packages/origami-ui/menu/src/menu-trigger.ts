import {
  DestroyRef,
  Directive,
  ElementRef,
  booleanAttribute,
  computed,
  effect,
  forwardRef,
  inject,
  input,
  signal,
  untracked,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import {
  OrigamiPopoverAnchor,
  OrigamiPopoverAnchorOptions,
  OrigamiPopoverTrigger,
  OrigamiPopoverTriggerOptions,
} from "@loozo/origami-ui/popover";
import { injectDeferred, injectUniqueId } from "@loozo/origami-ui/utils";
import { OrigamiMenuState } from "./menu";
import { MenuContext } from "./menu-context";

/** Substitutable Trigger identity and disabled policy; it supplies the composed Popover Trigger's and Anchor's Options. */
export abstract class OrigamiMenuTriggerOptions {
  /** Effective reactive DOM ID, which also names the menu (Content's `aria-labelledby`). */
  abstract readonly id: Signal<string>;
  /**
   * Blocks this Trigger's user opening, combined with the Menu's disabled; direct default false.
   * Becoming true closes an open menu. Like the root's, it doesn't block authoritative writes.
   */
  abstract readonly disabled: Signal<boolean>;
  /**
   * While the Trigger is disabled, by the Menu or its own Options, it stays focusable:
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
    type: () => Type<OrigamiMenuTriggerOptions> | AbstractType<OrigamiMenuTriggerOptions>,
  ): Provider {
    return { provide: OrigamiMenuTriggerOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces the entire Trigger Options configuration without merging unused directive defaults.
   * @param factory - Injection-context factory supplying `id`, `disabled` and
   *   `focusableWhenDisabled`.
   * @returns A local provider.
   */
  static provideFactory(factory: () => OrigamiMenuTriggerOptions): Provider {
    return { provide: OrigamiMenuTriggerOptions, useFactory: factory };
  }
}

/**
 * The button that opens an `ogMenu`. It must be a `<button>` that belongs to an `ogMenu`; without
 * one, or as the Menu's second mounted opener, it throws. The menu is positioned against it and
 * named by it, so give an icon button an `aria-label`.
 *
 * It sets `type="button"`, `id`, `aria-haspopup="menu"`, `aria-expanded`, which is true from when
 * the browser shows the menu, just before it is positioned and visible, until it starts to close,
 * and `aria-controls` while Content is mounted. While it or the Menu is disabled it also sets
 * `aria-disabled="true"`, `data-disabled` and, unless `focusableWhenDisabled`, native `disabled`.
 * Becoming disabled closes an open menu.
 *
 * A click, Enter, Space and ArrowDown open the menu on its first item, ArrowUp on its last. While
 * the menu is open, a click, Enter and Space close it, unless a non-dismissible Popover inside it
 * is requested open, and the arrows focus its first or last item again. Enter and Space do nothing
 * until an opening menu has focused its item. Your `(click)` listeners don't run for the keys that
 * open it. Keys with Alt, Ctrl or Meta, keys already `defaultPrevented` and keys during IME
 * composition are ignored.
 *
 * In a toolbar use `ogToolbarMenuTrigger` from `@loozo/origami-ui/toolbar`, and in a menubar
 * `ogMenubarTrigger` from `@loozo/origami-ui/menubar`. Don't put another button primitive on the
 * same button.
 */
@Directive({
  selector: "button[ogMenuTrigger]",
  exportAs: "ogMenuTrigger",
  hostDirectives: [OrigamiPopoverTrigger, OrigamiPopoverAnchor],
  providers: [
    OrigamiMenuTriggerOptions.provideExisting(() => OrigamiMenuTrigger),
    OrigamiPopoverTriggerOptions.provideFactory(() => inject(OrigamiMenuTriggerOptions)),
    OrigamiPopoverAnchorOptions.provideFactory(() => ({
      id: inject(OrigamiMenuTriggerOptions).id,
    })),
  ],
  host: {
    "aria-haspopup": "menu",
    "(keydown)": "keydown($event)",
    "(keyup)": "keyup($event)",
    "(blur)": "blurred()",
    "(click)": "clicked()",
    "(pointerdown)": "pressed()",
  },
})
export class OrigamiMenuTrigger implements OrigamiMenuTriggerOptions {
  /** Own ID input, default a generated opaque hosted identity, stable across hydration. Replaced Options supply the effective ID. */
  readonly id = input(injectUniqueId("menu-trigger"));
  /** Own disabled input, default false with boolean-attribute coercion; replaced Options supply effective policy instead. */
  readonly disabled = input(false, { transform: booleanAttribute });
  /** Own input keeping the disabled Trigger focusable, default false with boolean-attribute coercion; replaced Options supply effective policy instead. */
  readonly focusableWhenDisabled = input(false, { transform: booleanAttribute });
  /** The Menu root's readonly State. */
  readonly state = inject(OrigamiMenuState);

  readonly #options = injectDeferred(OrigamiMenuTriggerOptions);
  readonly #context = inject(MenuContext);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);
  #destroyed = false;
  /**
   * The Space press this Trigger handled and is still held on it: its keyup must not click the
   * button. Only that press's own keyup is consumed.
   */
  #space = false;

  /** Menu or own disabled policy, the opening guard. */
  readonly #effectiveDisabled = computed(
    () => this.#context.disabled() || this.#options().disabled(),
  );

  constructor() {
    this.#destroyRef.onDestroy(() => {
      this.#destroyed = true;
    });

    // Disabling this Trigger closes an open menu; the root closes it for the Menu's disabled.
    let wasDisabled: boolean | null = null;

    effect(() => {
      const disabled = this.#options().disabled();

      if (wasDisabled === false && disabled) {
        untracked(() => this.#context.close());
      }

      wasDisabled = disabled;
    });

    // A close ends the handled press's guard too: a later Space is a press of its own.
    effect(() => {
      if (!this.#context.open()) {
        this.#space = false;
      }
    });
  }

  /** @internal Registers with the Menu once Angular has set its inputs. */
  ngOnInit(): void {
    this.#context.registerOpener(
      { element: signal(this.#element), id: computed(() => this.#options().id()) },
      this.#destroyRef,
    );
  }

  /** @internal The opening keys, and Enter and Space during an opening. Handled keys prevent their default, which keeps Enter and Space from clicking the button. */
  protected keydown(event: KeyboardEvent): void {
    // Every Space press decides for itself: one this Trigger leaves to the button clicks natively.
    if (event.key === " ") {
      this.#space = false;
    }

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

    const key = event.key;

    // A presented menu is a Popover layer, which takes Escape; one opened in this frame isn't yet,
    // so the Trigger closes it and consumes the key, which no enclosing layer then takes.
    if (key === "Escape") {
      if (this.#context.open() && !this.#context.participating()) {
        event.preventDefault();
        this.#context.close();
      }

      return;
    }

    const activating = key === "Enter" || key === " ";

    // An opening whose item hasn't taken focus yet keeps going: the button's click would close it.
    if (activating && this.#context.open() && this.#context.entry() !== null) {
      event.preventDefault();
      this.#context.keyed();

      if (key === " ") {
        this.#space = true;
      }

      return;
    }

    let edge: "first" | "last" | null = null;

    if (key === "ArrowDown") {
      edge = "first";
    } else if (key === "ArrowUp") {
      edge = "last";
    } else if (activating && (!this.#context.open() || this.#context.linked())) {
      // A menubar's open menu, as after a hover switch, is entered, never toggled closed by the key.
      edge = "first";
    }

    if (edge === null) {
      return;
    }

    event.preventDefault();
    this.#context.keyed();
    this.#context.enter(edge);

    if (key === " ") {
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

  /** @internal A handled Space released after focus left, such as on the item it focused, ends there. */
  protected blurred(): void {
    this.#space = false;
  }

  /** @internal A press is pointer input: hover may move focus in the menu again. */
  protected pressed(): void {
    this.#context.pointed();
  }

  /**
   * @internal Runs after the composed Popover Trigger toggled the menu. A click that opened it went
   * through the menu's opening, which requests the first item. One that closed it focuses the
   * Trigger when the engine didn't (macOS Safari), unless focus went elsewhere; an `ogMenubarTrigger`'s
   * bar owns that focus instead.
   */
  protected clicked(): void {
    // A menubar's trigger owns its click focus: the bar focuses it for a closing click and the
    // switch makes the opening's one focus attempt, which a refused switch doesn't repeat.
    const isLinked = this.#context.linked();

    if (this.#destroyed || this.#effectiveDisabled() || this.#context.open() || isLinked) {
      return;
    }

    const document = this.#element.ownerDocument;
    const focused = document.activeElement;

    if (focused === null || focused === document.body) {
      this.#element.focus();
    }
  }
}
