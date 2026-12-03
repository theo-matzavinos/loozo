import {
  DestroyRef,
  Service,
  afterEveryRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from "@angular/core";
import type { Signal, WritableSignal } from "@angular/core";
import { FORM_FIELD } from "@angular/forms/signals";
import type { FieldState } from "@angular/forms/signals";
import { ɵOrigamiListbox, ɵmoveActiveOption } from "@loozo/origami-ui/collection";
import type { ɵActiveOptionMove, ɵOrigamiListboxOption } from "@loozo/origami-ui/collection";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { Subject } from "rxjs";
import { OrigamiAutocompleteOptions } from "./autocomplete-options";

/** What an Item registers, through its list, from its `ngOnInit`; every signal reads its effective Options. */
export interface AutocompleteItemRegistration extends ɵOrigamiListboxOption {
  /** The text a choice writes, or null for an item that only acts. */
  readonly value: Signal<string | null>;
  /** Emits the Item's `chosen`; the Context calls it last in a choice. */
  readonly chosen: () => void;
}

/** What popup Content or an inline List registers from its `ngOnInit`. */
export interface AutocompleteListRegistration {
  /** Popup Content or an inline List. */
  readonly kind: "popup" | "inline";
  /** Its effective ID, which the input's `aria-controls` names. */
  readonly id: Signal<string>;
  /**
   * Whether it is presented and interactive: Content's composed Popover's native participation,
   * always true for a mounted List.
   */
  readonly participating: Signal<boolean>;
}

/** What the input registers from its `ngOnInit`. */
export interface AutocompleteInputRegistration {
  readonly element: HTMLInputElement;
  /** Its Field's Label IDs while it is the Field's control, else its static `aria-labelledby`. */
  readonly labelledBy: Signal<string | null>;
  /** Its template's static `aria-label`, or null; a bound one isn't read. */
  readonly label: string | null;
  /** Whether an IME composition runs in it. */
  readonly composing: Signal<boolean>;
}

/**
 * Where an opening key puts the active item once the list's rows exist: its first or last enabled
 * item.
 */
export type AutocompleteOpeningTarget = "first" | "last";

/**
 * @internal The Autocomplete's private owner: the text policy, the request to show a list, the
 * keys' effects, choosing and the highlight mode, over the shared listbox core
 * (`ɵOrigamiListbox` from /collection, which holds the item registrations, the active item and the
 * pending reveal). Focus stays on the input; the active item is only highlighted
 * (`aria-activedescendant`). The root's `value` is the only text: no query, committed text or
 * selected value.
 *
 * The request is private: the composed Popover reads and writes it as its `open`, and the root's
 * State exposes it read-only, so the consumer mounts a list by it. Nothing outside writes it.
 *
 * Two counters stop a step that a consumer callback superseded. The opening number advances on
 * every edit, choice, key, close, blur and submission: an edit opens only while its number is
 * still the latest. The choice number advances on choices only: a choice closes and emits only
 * while its number is still the latest. So a `valueChange` listener that moves focus away ends an
 * edit's opening but not a choice's `chosen`, and a newer choice supersedes an older one. An edit
 * whose input a listener destroyed doesn't open either.
 */
@Service({ autoProvided: false })
export class AutocompleteContext {
  readonly #root = injectDeferred(OrigamiAutocompleteOptions);
  readonly #binding = inject(FORM_FIELD, { self: true, optional: true });
  readonly #touches = new Subject<void>();
  readonly #submissions = new Subject<string>();
  readonly #request = signal(false);
  readonly #list = signal<AutocompleteListRegistration | null>(null);
  readonly #input = signal<AutocompleteInputRegistration | null>(null);
  #destroyed = false;
  #opening = 0;
  #choice = 0;
  /**
   * `user` once a key or the pointer activated a row: that row stays while it is registered and
   * enabled. `automatic` otherwise: under `autoHighlight` the first enabled row, else nothing.
   */
  #mode: "automatic" | "user" = "automatic";
  /** The row the automatic highlight last activated, so turning `autoHighlight` off ends it. */
  #automatic: AutocompleteItemRegistration | null = null;
  /** An opening key's target, waiting for the list's rows; any later interaction drops it. */
  #target: AutocompleteOpeningTarget | null = null;
  /** Whether the list participated since it last stopped, so losing participation clears. */
  #participated = false;

  /** The request to show a list, writable for the composed Popover only. */
  readonly request: WritableSignal<boolean> = this.#request;
  /** The request to show a list, read-only: what the root's State exposes. */
  readonly open = this.#request.asReadonly();
  /**
   * The root's text, read from its own signal rather than through a memo, so a reader also reruns
   * after a write that restores the text it last read.
   */
  readonly value = (): string => this.#root().value();
  readonly disabled = computed(() => this.#root().disabled());
  readonly autoHighlight = computed(() => this.#root().autoHighlight());
  /** Whether the `[formField]` on the root's element is readonly; read after the parts' `ngOnInit`. */
  readonly readonly = computed(() => this.formState()?.readonly() ?? false);
  /** Whether the registered list is presented and interactive; false without one. */
  readonly participating = computed(() => this.#list()?.participating() ?? false);
  /** The registered list's ID, while one is mounted. */
  readonly listId = computed(() => this.#list()?.id() ?? null);
  /** The registered list's kind, null while none is mounted. */
  readonly listKind = computed(() => this.#list()?.kind ?? null);
  readonly #listbox = new ɵOrigamiListbox<AutocompleteItemRegistration>(this.participating);
  /** The highlighted item while the list participates. */
  readonly highlighted = this.#listbox.highlighted;
  /** The input's `aria-activedescendant`: the highlighted item's ID. */
  readonly activeDescendant = this.#listbox.activeDescendant;
  /** The registered input element, for the composed Popover's presentation and focus restore. */
  readonly inputElement = computed(() => this.#input()?.element ?? null);
  /** The registered input's `aria-labelledby`, null until it registers and while it has none. */
  readonly labelledBy = computed(() => this.#input()?.labelledBy() ?? null);
  /** The registered input's static `aria-label`, null until it registers and while it has none. */
  readonly inputLabel = computed(() => this.#input()?.label ?? null);
  /** Emits synchronously when focus leaves the input; the root reports it as `touch`. */
  readonly touches = this.#touches.asObservable();
  /** Emits the text when Enter submits with nothing highlighted. */
  readonly submissions = this.#submissions.asObservable();

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.#destroyed = true;
    });

    // A close the composed Popover makes itself (an outside press, its layer's Escape) also ends
    // the popup's highlight; the Context's own closes clear at once. An inline List keeps its row.
    effect(() => {
      const open = this.open();
      const kind = this.listKind();

      if (!open && kind !== "inline") {
        untracked(() => this.#clearActive());
      }
    });

    // Losing participation while the request stands, such as by an enclosing layer's close, also
    // clears the active item.
    effect(() => {
      const participating = this.participating();
      const lost = this.#participated && !participating;

      this.#participated = participating;

      if (lost) {
        untracked(() => this.#clearActive());
      }
    });

    // Disabling closes.
    let wasDisabled: boolean | null = null;

    effect(() => {
      const disabled = this.disabled();

      if (wasDisabled === false && disabled) {
        untracked(() => this.close());
      }

      wasDisabled = disabled;
    });

    // After every render, read in DOM order: a waiting opening target lands on the rows that now
    // exist, and the automatic highlight follows the first enabled row. A keyed reorder changes
    // DOM order without changing the registrations, so this can't be a signal effect. The core's
    // `activate()` runs only on a change, so an unrelated render never scrolls the list.
    afterEveryRender({ read: () => this.#afterRender() });
  }

  /** Registers the input from its `ngOnInit`; its composed Popover Anchor rejects a second one first. */
  registerInput(input: AutocompleteInputRegistration, destroyRef: DestroyRef): void {
    if (destroyRef.destroyed || this.#destroyed) {
      return;
    }

    this.#input.set(input);
    destroyRef.onDestroy(() => {
      if (this.#input() === input) {
        this.#input.set(null);
      }
    });
  }

  /**
   * Registers popup Content or an inline List from its `ngOnInit`.
   * @throws While another list is registered.
   */
  registerList(list: AutocompleteListRegistration, destroyRef: DestroyRef): void {
    if (destroyRef.destroyed || this.#destroyed) {
      return;
    }

    if (this.#list() !== null) {
      throw new Error("Autocomplete supports only one mounted list.");
    }

    this.#list.set(list);
    destroyRef.onDestroy(() => {
      if (this.#list() === list) {
        this.#list.set(null);
      }
    });
  }

  /** Registers an Item from its `ngOnInit`, unless its view is already destroyed. */
  registerItem(item: AutocompleteItemRegistration, destroyRef: DestroyRef): void {
    this.#listbox.register(item, destroyRef);
  }

  /** Scrolls each keyboard or opening activation into view; called once by the list element. */
  scrollReveals(element: HTMLElement, ready: () => boolean): void {
    this.#listbox.scrollReveals(element, ready);
  }

  /**
   * The Signal Forms state bound on the root's element, or null without `[formField]`; read only
   * after the parts' `ngOnInit`, once Angular has set that binding.
   */
  formState(): FieldState<unknown> | null {
    return this.#binding?.state() ?? null;
  }

  /** Focuses the registered input; nothing while none is registered. */
  focus(options?: FocusOptions): void {
    this.#input()?.element.focus(options);
  }

  /**
   * Text typed before the input hydrated: written as the text without opening. The caller checks
   * its own view after this returns, as the write runs `valueChange`.
   */
  adopt(text: string): void {
    if (this.#destroyed) {
      return;
    }

    this.#opening++;
    this.#target = null;
    this.#write(text);
  }

  /**
   * An edit: writes the text, then, unless a `valueChange` listener superseded it, clears the
   * highlight and requests a list for non-empty text, or none for `""`.
   */
  edited(text: string): void {
    if (this.#destroyed) {
      return;
    }

    const opening = ++this.#opening;
    const requested = this.#request();
    const input = this.#input();

    this.#target = null;
    this.#write(text);

    // A `valueChange` listener superseded the edit: it moved focus, destroyed the input that made
    // it, or closed a participating popup through the Popover, whose own close writes the request
    // without a number.
    if (
      this.#destroyed ||
      opening !== this.#opening ||
      this.#input() !== input ||
      (requested && !this.#request())
    ) {
      return;
    }

    this.#clearActive();
    this.#request.set(text !== "" && !this.disabled());
  }

  /**
   * An opening key while no list participates: requests a list and puts the active item on its
   * first or last enabled row, at once when rows are registered (Content kept mounted), else after
   * the render that mounts them. With no target, nothing is active (under `autoHighlight` the
   * first row, automatically).
   */
  openAt(target: AutocompleteOpeningTarget | null): void {
    if (this.#destroyed || this.disabled()) {
      return;
    }

    this.#opening++;
    this.#target = null;
    // A new opening, as Combobox's: participation lost before it, such as by an Escape in the same
    // dispatch, doesn't clear what this key activates.
    this.#participated = false;
    this.#request.set(true);
    this.#clearActive();

    if (target === null) {
      return;
    }

    if (this.#listbox.options().length > 0) {
      this.#land(target);

      return;
    }

    this.#target = target;
  }

  /** A later key drops a waiting opening target, so its rows don't take an old highlight. */
  dropTarget(): void {
    this.#target = null;
  }

  /**
   * A key in a participating list moves the active item.
   * @param requests - Whether the key also asks for a list, as the arrows do; the Page keys only
   *   move.
   */
  move(move: ɵActiveOptionMove, requests: boolean): void {
    if (this.#destroyed || this.disabled()) {
      return;
    }

    this.#opening++;
    this.#target = null;

    if (requests) {
      this.#request.set(true);
    }

    const target = ɵmoveActiveOption(this.#listbox.ordered(), this.#listbox.active(), move);

    if (target !== null) {
      this.#mode = "user";
      this.#listbox.activate(target);
    }
  }

  /** A pointer moved over an item: it becomes active while the list participates. */
  point(item: AutocompleteItemRegistration): void {
    if (this.#destroyed || !this.participating() || item.disabled()) {
      return;
    }

    this.#mode = "user";
    this.#listbox.point(item);
  }

  /**
   * Ends the request: Escape, Tab, Alt+ArrowUp, focus moving to another element, disabling. The
   * popup's highlight ends with it; a mounted inline List keeps its row.
   */
  close(): void {
    this.#opening++;
    this.#target = null;
    this.#request.set(false);

    if (this.listKind() !== "inline") {
      this.#clearActive();
    }
  }

  /**
   * Escape on the input, never consumed here: participating popup Content's layer closes it
   * instead; otherwise a standing request ends and the key keeps its default, so an enclosing
   * Dialog closes too.
   * @returns Whether the Autocomplete acted on it.
   */
  escape(): boolean {
    if (this.listKind() === "popup" && this.participating()) {
      return false;
    }

    if (!this.#request()) {
      return false;
    }

    this.close();

    return true;
  }

  /**
   * Enter's first press: chooses the highlighted item, or, with none, ends the request and emits
   * the text as a submission, keeping the key's native default.
   * @returns Whether the key chose an item, so the input prevents its default.
   */
  enter(): boolean {
    const highlighted = this.highlighted();

    if (highlighted !== null) {
      this.choose(highlighted);

      return true;
    }

    this.#opening++;
    this.#target = null;
    this.#request.set(false);
    this.#clearActive();
    this.#submissions.next(this.value());

    return false;
  }

  /**
   * Focus left the input. Focus moving to another element ends the request; focus falling to
   * nothing (another window, a script `blur()`) keeps it. The root reports `touch` either way.
   * @param target - The blur's `relatedTarget`: where focus went, or null.
   */
  left(target: EventTarget | null): void {
    this.#opening++;
    this.#target = null;

    if (target !== null) {
      this.close();
    }

    this.#touches.next();
  }

  /**
   * A choice: writes a valued item's value as the text, ends the request, then emits the item's
   * `chosen`. Dropped while disabled or readonly, during a composition, for a disabled or
   * unregistered item, and while the list doesn't participate. A step a consumer callback
   * superseded stops: a newer choice or the root's destruction.
   */
  choose(item: AutocompleteItemRegistration): void {
    if (
      this.#destroyed ||
      this.disabled() ||
      this.readonly() ||
      item.disabled() ||
      !this.participating() ||
      !this.#listbox.options().includes(item) ||
      (this.#input()?.composing() ?? false)
    ) {
      return;
    }

    const choice = ++this.#choice;
    const value = item.value();

    this.#opening++;
    this.#target = null;

    if (value !== null) {
      this.#write(value);
    }

    if (this.#destroyed || choice !== this.#choice) {
      return;
    }

    // A valued choice under an inline List starts over from the first row; an action keeps its row.
    if (value !== null || this.listKind() !== "inline") {
      this.#clearActive();
    }

    this.#request.set(false);

    // A `chosen` listener that submits the input's form reads the chosen text, not the last render's.
    const element = this.#input()?.element;

    if (value !== null && element !== undefined && element.value !== this.value()) {
      element.value = this.value();
    }

    if (this.#listbox.options().includes(item)) {
      item.chosen();
    }
  }

  /** Writes the text, only on a change. */
  #write(text: string): void {
    const value = this.#root().value;

    if (value() !== text) {
      value.set(text);
    }
  }

  #clearActive(): void {
    this.#mode = "automatic";
    this.#automatic = null;
    this.#listbox.activate(null);
  }

  /** Puts the active item on the first or last enabled row; nothing when none is enabled. */
  #land(target: AutocompleteOpeningTarget): void {
    const item = ɵmoveActiveOption(this.#listbox.ordered(), null, target);

    if (item !== null) {
      this.#mode = "user";
      this.#listbox.activate(item);
    }
  }

  #afterRender(): void {
    if (this.#destroyed) {
      return;
    }

    if (!this.#request()) {
      this.#target = null;
    }

    const target = this.#target;

    if (target !== null && this.#listbox.options().length > 0) {
      this.#target = null;
      this.#land(target);
    }

    if (!this.participating()) {
      return;
    }

    const active = this.#listbox.active();

    if (this.#mode === "user") {
      // A key or the pointer owns the highlight now, even on the row the policy chose.
      this.#automatic = null;

      if (active !== null && !active.disabled()) {
        return;
      }

      this.#mode = "automatic";
    }

    if (!this.autoHighlight()) {
      // Without the policy, automatic means nothing active: a row the policy highlighted ends with
      // it. A key's row that turned disabled keeps its place until the next move, as in Combobox.
      if (active !== null && active === this.#automatic) {
        this.#listbox.activate(null);
      }

      this.#automatic = null;

      return;
    }

    const first = this.#listbox.ordered().find((item) => !item.disabled()) ?? null;

    this.#automatic = first;

    if (first !== active) {
      this.#listbox.activate(first);
    }
  }
}
