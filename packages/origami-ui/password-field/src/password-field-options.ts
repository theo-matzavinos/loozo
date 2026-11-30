import { forwardRef } from "@angular/core";
import type { AbstractType, Provider, Signal, Type, WritableSignal } from "@angular/core";

/**
 * Effective password field configuration, replaced as a whole rather than merged with unused
 * defaults.
 */
export abstract class OrigamiPasswordFieldOptions {
  /**
   * Whether the Input shows its text (`type="text"`); direct default false. A live Toggle press
   * writes its opposite once, and the root's remask writes false when the Input's form submits or
   * resets and when the page is hidden (`pagehide`); nothing else in Origami writes it. On the
   * server it is never read: the server always renders the password hidden.
   */
  abstract readonly visible: WritableSignal<boolean>;
  /**
   * Disables every Toggle of this root: natively `disabled`, and a press writes nothing. The Input
   * is unaffected. A Toggle is also disabled while the Input's bound `[formField]` is disabled.
   * Direct default false.
   */
  abstract readonly disabled: Signal<boolean>;

  /**
   * Replaces password field Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiPasswordFieldOptions> | AbstractType<OrigamiPasswordFieldOptions>,
  ): Provider {
    return { provide: OrigamiPasswordFieldOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all password field Options with a structurally compatible result, without merging
   * unused directive defaults.
   * @param factory - Executes in Angular injection context; supply `visible` and `disabled`. Its
   *   signals are first read by whichever comes first, a State read or a part's host bindings,
   *   which run in the first change detection at the latest, so they must hold their values by
   *   then. `visible` may be a plain writable signal: a Toggle's or the remask's write emits
   *   nothing from the unused directive's `visibleChange`, so observe the signal yourself; a custom
   *   `equal` on it is your own policy.
   * @returns A local provider.
   */
  static provideFactory(factory: () => OrigamiPasswordFieldOptions): Provider {
    return { provide: OrigamiPasswordFieldOptions, useFactory: factory };
  }
}
