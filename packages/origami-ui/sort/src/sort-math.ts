// Sort's package-private cycle: the effective sort and what activating a column writes.
// Framework-free, so the Node checks import it from source; the entry point exports only its types.

/** A sort direction, as the `aria-sort` tokens name it. */
export type OrigamiSortDirection = "ascending" | "descending";

/** The active sort: one column and its direction. */
export interface OrigamiSortDescriptor {
  /** The consumer's column key, as a header's `column` names it. */
  readonly column: string;
  /** The column's direction. */
  readonly direction: OrigamiSortDirection;
}

/**
 * The effective sort: the value when it is an object whose `column` is a string and whose
 * `direction` is `"ascending"` or `"descending"`; otherwise null. A valid value is returned as is.
 */
export function effectiveSort(value: unknown): OrigamiSortDescriptor | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }

  const { column, direction } = value as Record<string, unknown>;
  const valid =
    typeof column === "string" && (direction === "ascending" || direction === "descending");

  if (!valid) {
    return null;
  }

  return value as OrigamiSortDescriptor;
}

/** The effective first direction: `"descending"` when it is exactly that, else `"ascending"`. */
export function effectiveStart(start: unknown): OrigamiSortDirection {
  if (start === "descending") {
    return "descending";
  }

  return "ascending";
}

/**
 * What activating `column` writes, from the effective `current` sort: an inactive column starts
 * at `start`; an active column in its `start` direction goes to the opposite one; an active column
 * in the opposite direction goes back to `start`, or to null when `clearable`. The result never
 * equals `current`, so every activation writes.
 */
export function nextSort(
  current: OrigamiSortDescriptor | null,
  column: string,
  start: OrigamiSortDirection,
  clearable: boolean,
): OrigamiSortDescriptor | null {
  if (current === null || current.column !== column) {
    return { column, direction: start };
  }

  if (current.direction === start) {
    return { column, direction: opposite(start) };
  }

  if (clearable) {
    return null;
  }

  return { column, direction: start };
}

function opposite(direction: OrigamiSortDirection): OrigamiSortDirection {
  if (direction === "ascending") {
    return "descending";
  }

  return "ascending";
}
