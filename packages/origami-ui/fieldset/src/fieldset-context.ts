import { Service, computed, signal } from "@angular/core";
import type { DestroyRef, WritableSignal } from "@angular/core";
import type { ValidationError } from "@angular/forms/signals";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { OrigamiFieldsetOptions } from "./fieldset-options";

type PartRegistration = { readonly id: () => string };

const noErrors: readonly ValidationError[] = [];

function marker(value: boolean): "" | null {
  if (value) {
    return "";
  }

  return null;
}

/** @internal Nearest logical Fieldset owner. Not an application authoring API. */
@Service({ autoProvided: false })
export class FieldsetContext {
  readonly #options = injectDeferred(OrigamiFieldsetOptions);
  readonly #legends = signal<readonly PartRegistration[]>([]);
  readonly #descriptions = signal<readonly PartRegistration[]>([]);
  readonly #errors = signal<readonly PartRegistration[]>([]);
  /** The effective tree's `FieldState`, read at render so replacement Options win. */
  readonly #formState = computed(() => {
    const field = this.#options().field();

    if (field === undefined) {
      return null;
    }

    return field();
  });

  /** Registered Legend IDs in registration order; the root's `aria-labelledby` names them. */
  readonly labelledBy = computed<readonly string[]>(() => {
    const ids: string[] = [];

    for (const part of this.#legends()) {
      ids.push(part.id());
    }

    return ids;
  });
  /** Registered Description IDs, then registered Error IDs, each in registration order. */
  readonly describedBy = computed<readonly string[]>(() => {
    const ids: string[] = [];

    for (const part of this.#descriptions()) {
      ids.push(part.id());
    }

    for (const part of this.#errors()) {
      ids.push(part.id());
    }

    return ids;
  });

  readonly disabled = computed(() => this.#formState()?.disabled() ?? false);
  readonly touched = computed(() => this.#formState()?.touched() ?? false);
  readonly errors = computed<readonly ValidationError[]>(
    () => this.#formState()?.errors() ?? noErrors,
  );
  readonly errorsShown = computed(() => this.errors().length > 0 && this.touched());

  readonly disabledAttribute = computed(() => marker(this.disabled()));
  readonly invalidAttribute = computed(() => marker(this.errorsShown()));

  /** Registers a Legend from its `ngOnInit`, unless its view is already destroyed; `destroyRef` removes it. */
  registerLegend(part: PartRegistration, destroyRef: DestroyRef): void {
    this.#register(this.#legends, part, destroyRef);
  }

  /** Registers a Description from its `ngOnInit`, unless its view is already destroyed; `destroyRef` removes it. */
  registerDescription(part: PartRegistration, destroyRef: DestroyRef): void {
    this.#register(this.#descriptions, part, destroyRef);
  }

  /** Registers an Error from its `ngOnInit`, unless its view is already destroyed; `destroyRef` removes it. */
  registerError(part: PartRegistration, destroyRef: DestroyRef): void {
    this.#register(this.#errors, part, destroyRef);
  }

  /** A hook earlier in the part's view can destroy that view before the part's `ngOnInit` runs. */
  #register(
    slot: WritableSignal<readonly PartRegistration[]>,
    part: PartRegistration,
    destroyRef: DestroyRef,
  ): void {
    if (destroyRef.destroyed) {
      return;
    }

    slot.update((parts) => [...parts, part]);
    destroyRef.onDestroy(() => {
      const remaining: PartRegistration[] = [];

      for (const mounted of slot()) {
        if (mounted !== part) {
          remaining.push(mounted);
        }
      }

      slot.set(remaining);
    });
  }
}
