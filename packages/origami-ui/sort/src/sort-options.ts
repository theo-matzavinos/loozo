import { forwardRef } from "@angular/core";
import type { AbstractType, Provider, Signal, Type, WritableSignal } from "@angular/core";
import type { OrigamiSortDescriptor, OrigamiSortDirection } from "./sort-math";

/** Effective Sort configuration, replaced as a whole rather than merged with unused defaults. */
export abstract class OrigamiSortOptions {
  /**
   * The active sort, or null for none; direct default null. A Sort Button's activation assigns its
   * header's next sort here, once per activation; nothing else in Origami writes it. A value that
   * isn't a descriptor (a `column` string and an `"ascending"` or `"descending"` direction) marks
   * nothing and the next press starts its column at `start`; it is never corrected.
   */
  abstract readonly sort: WritableSignal<OrigamiSortDescriptor | null>;
  /**
   * The direction an inactive column starts at when activated; direct default `"ascending"`.
   * Anything but `"descending"` counts as `"ascending"`.
   */
  abstract readonly start: Signal<OrigamiSortDirection>;
  /**
   * Whether activating the active column in the direction opposite to `start` clears the sort
   * (writes null) instead of going back to `start`; direct default false.
   */
  abstract readonly clearable: Signal<boolean>;
  /**
   * Disables every Sort Button of this root: focusable (`aria-disabled="true"`, `data-disabled`, no
   * native `disabled`), and an activation writes nothing. Headers keep their marks, and links,
   * which are the consumer's, aren't affected. Direct default false.
   */
  abstract readonly disabled: Signal<boolean>;

  /**
   * Replaces Sort Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiSortOptions> | AbstractType<OrigamiSortOptions>,
  ): Provider {
    return { provide: OrigamiSortOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all Sort Options with a structurally compatible result, without merging unused
   * directive defaults.
   * @param factory - Executes in Angular injection context; supply `sort`, `start`, `clearable`
   *   and `disabled`. Its signals are first read by whichever comes first, a State read or a
   *   header's or button's host bindings, which run in the first change detection at the latest,
   *   so they must hold their values by then. `sort` may be a plain writable signal: a Sort
   *   Button's write emits nothing from the unused directive's `sortChange`, so observe the signal
   *   yourself.
   * @returns A local provider.
   */
  static provideFactory(factory: () => OrigamiSortOptions): Provider {
    return { provide: OrigamiSortOptions, useFactory: factory };
  }
}
