import { computed } from "@angular/core";
import type { DestroyRef, Signal, WritableSignal } from "@angular/core";
import { Subject } from "rxjs";
import type { Observable } from "rxjs";
import { OrigamiColor, identicalColors } from "./color";

/**
 * What parts render while the value is null: opaque black with every channel at its minimum,
 * `hsb(0 0% 0%)`. The first write is the first user edit that moves a coordinate away from it.
 */
export const NULL_BASE = OrigamiColor.hsb(0, 0, 0);

/**
 * @internal The colour a part edits and the policy that guards it: the nearest picker's, or a
 * standalone part's own. Every user write goes through `write`, and every finished edit's
 * commit through `commit`, so a picker's parts share one guard and one commit route.
 */
export class ColorOwner {
  readonly #value: () => WritableSignal<OrigamiColor | null>;
  readonly #disabled: () => boolean;
  readonly #readonly: () => boolean;
  readonly #commits = new Subject<OrigamiColor | null>();
  #destroyed = false;

  /** The effective value, as it is. */
  readonly color: Signal<OrigamiColor | null> = computed(() => this.#value()());
  /**
   * The effective value, with a new version after every change of the model, also one that
   * returns to the same object before anything reads it: a reader that must react to each write,
   * such as the draft, which replaces its text after any write.
   */
  readonly changes: Signal<OrigamiColor | null> = computed(() => this.#value()(), {
    equal: () => false,
  });
  /** The owner's disabled policy; a part adds its own on top. */
  readonly disabled: Signal<boolean> = computed(() => this.#disabled());
  /** The owner's bound field's `readonly()`; false without `[formField]`. */
  readonly readonly: Signal<boolean> = computed(() => this.#readonly());
  /** Finished edits' values; completes when the owner is destroyed. */
  readonly commits: Observable<OrigamiColor | null> = this.#commits.asObservable();

  /**
   * @param readers - `value`: the effective Options' value model, read at each use. `disabled`
   *   and `readonly`: the owner's policy, read at each use. `destroyRef`: the owner root's.
   */
  constructor({
    value,
    disabled,
    readonly,
    destroyRef,
  }: {
    readonly value: () => WritableSignal<OrigamiColor | null>;
    readonly disabled: () => boolean;
    readonly readonly: () => boolean;
    readonly destroyRef: DestroyRef;
  }) {
    this.#value = value;
    this.#disabled = disabled;
    this.#readonly = readonly;
    destroyRef.onDestroy(() => {
      this.#destroyed = true;
      this.#commits.complete();
    });
  }

  /**
   * A user write: dropped after destruction, while disabled or readonly, and when `next` is the
   * same stored state as the current value (same space and every channel `===`, or both null).
   * @param onAdmitted - Runs once the write is admitted, before the model's `set` runs its
   *   `valueChange` handlers, so a part can mark its edit as written before a handler ends it.
   * @returns Whether it was written.
   */
  write(next: OrigamiColor | null, onAdmitted?: () => void): boolean {
    const isBlocked = this.#destroyed || this.#disabled() || this.#readonly();

    if (isBlocked) {
      return false;
    }

    const model = this.#value();

    if (identicalColors(model(), next)) {
      return false;
    }

    onAdmitted?.();
    model.set(next);

    return true;
  }

  /** Emits the current value as a finished edit's commit, read once for every subscriber. */
  commit(): void {
    if (this.#destroyed) {
      return;
    }

    this.#commits.next(this.#value()());
  }
}
