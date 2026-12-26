import {
  DestroyRef,
  Directive,
  ElementRef,
  booleanAttribute,
  computed,
  forwardRef,
  inject,
  input,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import { OrigamiButton, OrigamiButtonOptions } from "@loozo/origami-ui/button";
import { injectDeferred, injectUniqueId } from "@loozo/origami-ui/utils";
import { PopoverContext } from "./popover";

/**
 * Configuration of a Popover's Trigger. By default `ogPopoverTrigger` provides it from its own
 * inputs.
 */
export abstract class OrigamiPopoverTriggerOptions {
  /** The Trigger's DOM ID, also when its element is the Anchor too. */
  abstract readonly id: Signal<string>;
  /**
   * Stops the Trigger from opening or closing the Popover, default false. The Popover's own
   * `disabled` does the same. Neither blocks Escape, an outside press or your own writes to `open`.
   */
  abstract readonly disabled: Signal<boolean>;
  /**
   * Keeps the Trigger focusable while it or the Popover is disabled, default false: it gets
   * `aria-disabled="true"` and `data-disabled`, but not native `disabled`. It still doesn't open the
   * Popover, but your own `(click)` listeners on it run.
   */
  abstract readonly focusableWhenDisabled: Signal<boolean>;

  /**
   * Replaces the Trigger's Options with another class on the same element.
   * @param type - Returns that class, which implements these Options; it may be declared later.
   */
  static provideExisting(
    type: () => Type<OrigamiPopoverTriggerOptions> | AbstractType<OrigamiPopoverTriggerOptions>,
  ): Provider {
    return { provide: OrigamiPopoverTriggerOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces the Trigger's Options.
   * @param factory - Builds all of them: `id`, `disabled` and `focusableWhenDisabled`. It may call
   *   `inject()`.
   */
  static provideFactory(factory: () => OrigamiPopoverTriggerOptions): Provider {
    return { provide: OrigamiPopoverTriggerOptions, useFactory: factory };
  }
}

/**
 * The button that opens and closes a Popover. It must be a `<button>` and belongs to the nearest
 * `ogPopover`; without one, or as a second mounted Trigger, it throws.
 *
 * It sets `type="button"`, `id`, `aria-expanded` and, while Content is mounted, `aria-controls` with
 * Content's current `id`. `aria-expanded` turns true when the browser shows Content and false as soon
 * as a close starts, before any exit animation. While the Trigger or the Popover is disabled it also
 * sets `aria-disabled="true"`, `data-disabled` and, unless `focusableWhenDisabled`, native
 * `disabled`.
 *
 * It doesn't set `aria-haspopup`: when Content has a popup role, add the matching value yourself,
 * such as `aria-haspopup="dialog"`.
 *
 * It can close its own Popover even when that one's `dismissible` is false, but not while a Popover
 * nested in it is requested open with `dismissible` false. In a toolbar use
 * `ogToolbarPopoverTrigger` from `@loozo/origami-ui/toolbar`; don't put another button primitive on
 * the same button.
 */
@Directive({
  selector: "button[ogPopoverTrigger]",
  hostDirectives: [OrigamiButton],
  providers: [
    OrigamiPopoverTriggerOptions.provideExisting(() => OrigamiPopoverTrigger),
    OrigamiButtonOptions.provideFactory(() => {
      const trigger = inject(OrigamiPopoverTriggerOptions);
      const context = inject(PopoverContext);

      return {
        disabled: computed(() => context.disabled() || trigger.disabled()),
        focusableWhenDisabled: trigger.focusableWhenDisabled,
      };
    }),
  ],
  host: {
    "[id]": "effectiveId()",
    "[attr.aria-expanded]": "participating()",
    "[attr.aria-controls]": "contentId()",
    "(click)": "activate()",
  },
})
export class OrigamiPopoverTrigger implements OrigamiPopoverTriggerOptions {
  /** The Trigger's DOM ID, default generated and the same after hydration. */
  readonly id = input(injectUniqueId("popover-trigger"));
  /**
   * Stops the Trigger from opening or closing the Popover, default false; a boolean attribute, so a
   * bare `disabled` turns it on. Escape, an outside press and your own writes to `open` still work.
   */
  readonly disabled = input(false, { transform: booleanAttribute });
  /**
   * Keeps the Trigger focusable while it or the Popover is disabled, default false; a boolean
   * attribute, so a bare `focusableWhenDisabled` turns it on. It still doesn't open the Popover,
   * but your own `(click)` listeners on it run.
   */
  readonly focusableWhenDisabled = input(false, { transform: booleanAttribute });

  readonly #options = injectDeferred(OrigamiPopoverTriggerOptions);
  readonly #context = inject(PopoverContext);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);
  #destroyed = false;

  /** @internal Effective host identity from the resolved Options token. */
  protected readonly effectiveId = computed(() => this.#options().id());
  /** Popover or own disabled policy, the activation guard. */
  readonly #effectiveDisabled = computed(
    () => this.#context.disabled() || this.#options().disabled(),
  );
  /** @internal Native participation, including transparent preparation but excluding exit. */
  protected readonly participating = this.#context.participating;
  /** @internal Mounted-only Content association. */
  protected readonly contentId = this.#context.contentId;
  /**
   * @internal Package-private: focus is inside this Trigger's own registered Content, from the
   * Content's own focus events; false without Content. Read by `ogToolbarPopoverTrigger` and, through
   * the Menu Trigger it composes, `ogToolbarMenuTrigger`. Not an application API.
   */
  readonly ɵcontentHasFocus: Signal<boolean> = this.#context.contentHasFocus;
  /**
   * @internal Package-private: Content natively participates, the signal `aria-expanded`
   * reports; false on the server, before the show and during an exit. Read by
   * `@loozo/origami-ui/date-picker` to move focus into Content once it is shown. Not an
   * application API.
   */
  readonly ɵparticipating: Signal<boolean> = this.#context.participating;

  constructor() {
    this.#destroyRef.onDestroy(() => {
      this.#destroyed = true;
    });
  }

  /** @internal Registers this Trigger once Angular has set its inputs; a second mounted Trigger fails clearly. */
  ngOnInit(): void {
    this.#context.registerTrigger(
      { element: this.#element, options: this.#options },
      this.#destroyRef,
    );
  }

  /** @internal Live native activation; disabled user input cannot write intent. */
  protected activate(): void {
    if (!this.#destroyed && !this.#effectiveDisabled()) {
      this.#context.activateTrigger();
    }
  }
}
