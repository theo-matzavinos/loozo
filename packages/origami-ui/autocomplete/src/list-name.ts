import { computed } from "@angular/core";
import type { Signal } from "@angular/core";
import type { AutocompleteContext } from "./autocomplete-context";

/** A list's `aria-labelledby`: the registered input's, else the list's own static one. */
export function listLabelledBy(
  context: AutocompleteContext,
  staticLabelledBy: string | null,
): Signal<string | null> {
  return computed(() => context.labelledBy() ?? staticLabelledBy);
}

/**
 * A list's `aria-label`: its own static one, else the registered input's static one while
 * nothing names the list by `aria-labelledby`.
 */
export function listLabel(
  context: AutocompleteContext,
  staticLabel: string | null,
  labelledBy: Signal<string | null>,
): Signal<string | null> {
  return computed(() => {
    if (staticLabel !== null) {
      return staticLabel;
    }

    if (labelledBy() !== null) {
      return null;
    }

    return context.inputLabel();
  });
}
