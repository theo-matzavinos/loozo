import { DestroyRef, ElementRef, Service, computed, inject, signal } from "@angular/core";
import type { Signal } from "@angular/core";
import { FORM_FIELD } from "@angular/forms/signals";
import type { FieldState } from "@angular/forms/signals";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { Subject } from "rxjs";
import type { Observable } from "rxjs";
import type { OrigamiColor } from "./color";
import type { ColorDraft } from "./color-draft";
import { OrigamiColorFieldOptions } from "./color-field-options";
import { ColorOwner } from "./color-owner";
import { ColorPickerContext } from "./color-picker-context";

/**
 * @internal The nearest Color field's private owner: the colour it edits (the nearest picker's,
 * or its own), its policy, its Input, its draft once the Input attached, its touches and its
 * commits. Not an application authoring API.
 */
@Service({ autoProvided: false })
export class ColorFieldContext {
  readonly #options = injectDeferred(OrigamiColorFieldOptions);
  readonly #binding = inject(FORM_FIELD, { self: true, optional: true });
  readonly #destroyRef = inject(DestroyRef);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #input = signal<HTMLInputElement | null>(null);
  readonly #draft = signal<ColorDraft | null>(null);
  readonly #touches = new Subject<void>();

  /** The nearest picker, which owns the colour, or null for a standalone field. */
  readonly picker = inject(ColorPickerContext, { optional: true });
  /** The picker's guard and commit route, or the field's own. */
  readonly owner: ColorOwner =
    this.picker?.owner ??
    new ColorOwner({
      value: () => this.#options().value,
      disabled: () => this.#options().disabled(),
      readonly: () => this.#binding?.state().readonly() ?? false,
      destroyRef: this.#destroyRef,
    });
  /** The picker's disabled or the field's own. */
  readonly disabled = computed(() => this.owner.disabled() || this.#options().disabled());
  /** The owner's readonly: the bound field's, the picker's inside a picker. */
  readonly readonly = this.owner.readonly;
  /** The field's text format. */
  readonly format = computed(() => this.#options().format());
  /** The mounted Input, or null. */
  readonly input: Signal<HTMLInputElement | null> = this.#input.asReadonly();
  /**
   * The text the Input shows, or would show: the draft's once an Input attached, else the
   * colour's in the format.
   */
  readonly text = computed(() => {
    const draft = this.#draft();

    if (draft !== null) {
      return draft.text().text;
    }

    return this.owner.color()?.toString(this.format()) ?? "";
  });
  /** Whether the draft holds a published parse error. */
  readonly invalid = computed(() => (this.#draft()?.parseErrors().length ?? 0) !== 0);
  /** Emits when focus leaves a standalone field; never inside a picker, whose touch emits instead. */
  readonly touches: Observable<void> = this.#touches.asObservable();
  /**
   * The field's own commits, completing when it is destroyed: the standalone owner's, or, inside a
   * picker, which commits instead, a stream that emits nothing.
   */
  readonly commits: Observable<OrigamiColor | null> = this.#ownRoute(this.owner.commits);

  constructor() {
    this.#destroyRef.onDestroy(() => {
      this.#touches.complete();
    });
  }

  /** Whether the field is still mounted. */
  get alive(): boolean {
    return !this.#destroyRef.destroyed;
  }

  /**
   * The Signal Forms state that governs a standalone field's Input: the `[formField]` on the
   * root's element, or null without one. Read only after the Input registered.
   */
  formState(): FieldState<unknown> | null {
    return this.#binding?.state() ?? null;
  }

  /**
   * Registers the root from its `ngOnInit`: inside a picker, as a part for the picker's `focus()`;
   * standalone the Input joins the nearest Field instead.
   * @param focus - The root's `focus()`.
   */
  register(focus: (options?: FocusOptions) => void): void {
    if (this.picker === null || this.#destroyRef.destroyed) {
      return;
    }

    this.picker.register(
      { element: this.#element, disabled: this.disabled, thumb: this.#input, focus },
      this.#destroyRef,
    );
  }

  /**
   * Registers the Input from its `ngOnInit`, with the draft it attached to, unless its view is
   * already destroyed; a second mounted Input throws.
   */
  registerInput(element: HTMLInputElement, draft: ColorDraft, destroyRef: DestroyRef): void {
    if (destroyRef.destroyed) {
      return;
    }

    if (this.#input() !== null) {
      throw new Error("ogColorField supports only one mounted ogColorFieldInput.");
    }

    this.#input.set(element);
    this.#draft.set(draft);
    destroyRef.onDestroy(() => {
      if (this.#input() === element) {
        this.#input.set(null);
      }
    });
  }

  /** Focuses the Input; does nothing after destruction, while disabled and without an Input. */
  focus(options?: FocusOptions): void {
    if (this.#destroyRef.destroyed || this.disabled()) {
      return;
    }

    this.#input()?.focus(options);
  }

  /** Commits the owner once, unless this field is destroyed, also when the picker survives it. */
  commit(): void {
    if (!this.#destroyRef.destroyed) {
      this.owner.commit();
    }
  }

  /** Focus left a standalone field's element. */
  left(event: FocusEvent): void {
    if (this.picker !== null) {
      return;
    }

    const next = event.relatedTarget;
    const isInside = next instanceof Node && this.#element.contains(next);

    if (!isInside) {
      this.#touches.next();
    }
  }

  /** A standalone field's own stream; inside a picker, a silent one that completes with it. */
  #ownRoute<T>(stream: Observable<T>): Observable<T> {
    if (this.picker === null) {
      return stream;
    }

    const silent = new Subject<T>();

    this.#destroyRef.onDestroy(() => {
      silent.complete();
    });

    return silent.asObservable();
  }
}
