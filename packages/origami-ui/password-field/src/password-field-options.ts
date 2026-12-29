import type { Provider, Signal, WritableSignal } from "@angular/core";
import { ɵReplaceableOptions } from "@loozo/origami-ui/utils";

/**
 * Effective password field configuration, replaced as a whole rather than merged with unused
 * defaults.
 */
export abstract class OrigamiPasswordFieldOptions extends ɵReplaceableOptions {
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
   * Replaces these Options with the object `factory` returns; it may call `inject()`. A State read
   * or a part's host bindings first read its signals, in the first change detection at the latest,
   * so they must hold their values by then. A Toggle's or the remask's write to `visible` doesn't
   * emit the unused directive's `visibleChange`, so observe the signal yourself; a custom `equal`
   * on it is your own policy.
   */
  static provideFactory(factory: () => OrigamiPasswordFieldOptions): Provider {
    return { provide: OrigamiPasswordFieldOptions, useFactory: factory };
  }
}
