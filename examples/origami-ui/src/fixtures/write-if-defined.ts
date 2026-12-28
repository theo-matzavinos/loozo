import type { WritableSignal } from "@angular/core";

/** Writes the value a test hook was given, and leaves the signal alone when it was given none. */
export function writeIfDefined<T>(target: WritableSignal<T>, value: T | undefined): void {
  if (value !== undefined) {
    target.set(value);
  }
}
