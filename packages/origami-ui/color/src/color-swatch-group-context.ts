import {
  DestroyRef,
  ElementRef,
  Service,
  computed,
  inject,
  signal,
  untracked,
} from "@angular/core";
import type { Signal, WritableSignal } from "@angular/core";
import { FORM_FIELD } from "@angular/forms/signals";
import { ɵdocumentOrder } from "@loozo/origami-ui/collection";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { Subject } from "rxjs";
import type { Observable } from "rxjs";
import type { OrigamiColor } from "./color";
import { ColorOwner } from "./color-owner";
import { ColorPickerContext } from "./color-picker-context";
import { OrigamiColorSwatchGroupOptions } from "./color-swatch-group-options";

/** A mounted swatch: its generated radio value, its element and its colour. */
export interface ColorSwatchRecord {
  readonly id: string;
  readonly element: HTMLElement;
  readonly color: Signal<OrigamiColor>;
}

/**
 * @internal The nearest Color swatch group's private owner: the colour it edits (the nearest
 * picker's, or its own), its swatches, the projection of the colour onto one swatch's radio value
 * that its Radio Group checks, its touches and its commits. Not an application authoring API.
 */
@Service({ autoProvided: false })
export class ColorSwatchGroupContext {
  readonly #options = injectDeferred(OrigamiColorSwatchGroupOptions);
  readonly #binding = inject(FORM_FIELD, { self: true, optional: true });
  readonly #destroyRef = inject(DestroyRef);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #swatches = signal<readonly ColorSwatchRecord[]>([]);
  /** The last swatch a user activated, until the next unblocked activation or its unregistration. */
  readonly #lastActivated = signal<string | null>(null);
  readonly #touches = new Subject<void>();

  /** The nearest picker, which owns the colour, or null for a standalone group. */
  readonly picker = inject(ColorPickerContext, { optional: true });
  /** The picker's guard and commit route, or the group's own. */
  readonly owner: ColorOwner =
    this.picker?.owner ??
    new ColorOwner({
      value: () => this.#options().value,
      disabled: () => this.#options().disabled(),
      readonly: () => this.#binding?.state().readonly() ?? false,
      destroyRef: this.#destroyRef,
    });
  /** The picker's disabled or the group's own. */
  readonly disabled = computed(() => this.owner.disabled() || this.#options().disabled());
  /**
   * The checked swatch's radio value: the last one a user activated while its colour still
   * renders as the value, else the first in DOM order that does, else null. Writing a swatch's
   * value writes its colour through the owner and commits once; Radio Group writes it only for
   * another swatch than the projected one.
   */
  readonly projection: WritableSignal<string | null>;
  /** Emits when focus leaves a standalone group; never inside a picker, whose touch emits instead. */
  readonly touches: Observable<void> = this.#touches.asObservable();
  /**
   * The group's own commits, completing when it is destroyed: the standalone owner's, or, inside a
   * picker, which commits instead, a stream that emits nothing.
   */
  readonly commits: Observable<OrigamiColor | null> = this.#ownRoute(this.owner.commits);

  constructor() {
    const read = computed(() => {
      const value = this.owner.color();

      if (value === null) {
        return null;
      }

      // Sorted at each recomputation, so a colour change also picks up moved swatches.
      const swatches = [...this.#swatches()].sort((left, right) => {
        return ɵdocumentOrder(left.element, right.element);
      });
      const last = this.#lastActivated();
      const activated = swatches.find((swatch) => swatch.id === last);

      if (activated !== undefined && activated.color().equals(value)) {
        return activated.id;
      }

      return swatches.find((swatch) => swatch.color().equals(value))?.id ?? null;
    });
    const projection = Object.assign(read, {
      set: (id: string | null): void => {
        this.#activate(id);
      },
      update: (update: (value: string | null) => string | null): void => {
        this.#activate(update(untracked(read)));
      },
      asReadonly: () => read,
    });

    this.projection = projection as unknown as WritableSignal<string | null>;
    this.#destroyRef.onDestroy(() => {
      this.#touches.complete();
    });
  }

  /**
   * Registers the root from its `ngOnInit`, inside a picker, as a part for the picker's `focus()`.
   * @param tabStop - The group's roving tab stop.
   * @param focus - The root's `focus()`.
   */
  register(tabStop: Signal<HTMLElement | null>, focus: (options?: FocusOptions) => void): void {
    if (this.picker === null || this.#destroyRef.destroyed) {
      return;
    }

    this.picker.register(
      { element: this.#element, disabled: this.disabled, thumb: tabStop, focus },
      this.#destroyRef,
    );
  }

  /**
   * Registers a swatch from its `ngOnInit`, unless its view is already destroyed; `destroyRef`
   * removes exactly this record and ends it as the last activated one.
   */
  registerSwatch(swatch: ColorSwatchRecord, destroyRef: DestroyRef): void {
    if (destroyRef.destroyed) {
      return;
    }

    this.#swatches.update((swatches) => [...swatches, swatch]);
    destroyRef.onDestroy(() => {
      this.#swatches.update((swatches) => swatches.filter((registered) => registered !== swatch));

      if (this.#lastActivated() === swatch.id) {
        this.#lastActivated.set(null);
      }
    });
  }

  /** Focus left a standalone group's element. */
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

  /**
   * A user activation of another swatch than the projected one: dropped for a value no swatch has
   * and while the owner is blocked; otherwise the swatch becomes the last activated one and its
   * colour is written once, committing once when admitted.
   */
  #activate(id: string | null): void {
    const swatch = untracked(this.#swatches).find((registered) => registered.id === id);
    const isBlocked =
      this.#destroyRef.destroyed || untracked(this.disabled) || untracked(this.owner.readonly);

    if (swatch === undefined || isBlocked) {
      return;
    }

    let admitted = false;

    this.#lastActivated.set(swatch.id);
    this.owner.write(untracked(swatch.color), () => {
      admitted = true;
    });

    if (admitted && !this.#destroyRef.destroyed) {
      this.owner.commit();
    }
  }

  /** A standalone group's own stream; inside a picker, a silent one that completes with it. */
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
