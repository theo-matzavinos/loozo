/** What a reorder message describes: one item and its 1-based positions in the mounted order. */
export interface OrigamiReorderMessageEvent {
  /** The item's `label`, or its trimmed text when that's null. */
  readonly label: string;
  /** Where the item is, or would land: 1-based in the mounted order. */
  readonly position: number;
  /** How many items take part: the values that have a registered item. */
  readonly total: number;
  /**
   * Where the item was when the grab or drag started: 1-based, in the mounted order of that time,
   * so after rows join or leave it can differ from the current order, even exceed `total`.
   */
  readonly from: number;
}

/** A canceled grab or drag. */
export interface OrigamiReorderCancelEvent extends OrigamiReorderMessageEvent {
  /**
   * `"user"`: Escape, Tab, blur, a release outside the list or a drop on the starting slot; the
   * item is back at `from`. `"changed"`: the list, the item or the permissions changed
   * underneath, so `from` and `position` may no longer hold, or the owner answered a written move
   * by putting the item back at `from`.
   */
  readonly reason: "user" | "changed";
}

/**
 * The text a Reorder list's Status announces and its Instructions describe. Replace it whole to
 * translate it; there's no merge with the English defaults.
 */
export interface OrigamiReorderMessages {
  /** How to reorder with the keyboard; `ogReorderInstructions` shows it and every Grip names it. */
  readonly instructions: string;
  /** A keyboard grab or a pointer drag started. */
  readonly grabbed: (event: OrigamiReorderMessageEvent) => string;
  /** The grabbed or dragged item's candidate slot changed. */
  readonly moved: (event: OrigamiReorderMessageEvent) => string;
  /** A move was written and the item renders at `position`: the requested one, or the owner's. */
  readonly dropped: (event: OrigamiReorderMessageEvent) => string;
  /** A grab or drag ended without a write, or the owner put a written move back. */
  readonly canceled: (event: OrigamiReorderCancelEvent) => string;
}

/** @internal The English defaults of `OrigamiReorderMessages`. */
export const defaultReorderMessages: OrigamiReorderMessages = {
  instructions:
    "Press Space or Enter to pick up. Use the arrow keys to move, Space or Enter to drop, Escape to cancel.",
  grabbed: ({ label, position, total }) => `Picked up ${label}, position ${position} of ${total}.`,
  moved: ({ label, position, total }) => `${label}, position ${position} of ${total}.`,
  dropped: ({ label, position, total }) => `Moved ${label} to position ${position} of ${total}.`,
  canceled: ({ label, from, total, reason }) => {
    if (reason === "changed") {
      return `Reorder of ${label} canceled.`;
    }

    return `${label} returned to position ${from} of ${total}.`;
  },
};
