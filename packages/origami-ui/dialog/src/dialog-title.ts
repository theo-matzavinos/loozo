import { DestroyRef, Directive, computed, inject, input } from "@angular/core";
import type { Provider, Signal } from "@angular/core";
import { injectDeferred, injectUniqueId, ɵReplaceableOptions } from "@loozo/origami-ui/utils";
import { DialogContext } from "./dialog";

/** Effective Title identity, named by its Dialog's Content. */
export abstract class OrigamiDialogTitleOptions extends ɵReplaceableOptions {
  /** Effective DOM ID; Content's `aria-labelledby` names it while the Title is mounted. */
  abstract readonly id: Signal<string>;

  /**
   * Substitutes reactive Title identity.
   * @param factory - Runs in injection context and supplies the required `id` signal.
   * @returns A local provider; defaults on an unused directive cannot repair missing Options.
   */
  static provideFactory(factory: () => OrigamiDialogTitleOptions): Provider {
    return { provide: OrigamiDialogTitleOptions, useFactory: factory };
  }
}

/**
 * The dialog's accessible name, usually its heading. It binds its effective `id`, and Content's
 * `aria-labelledby` names it while it is mounted, with several Titles in the order they
 * registered. It registers once Angular has set its inputs, so a Title rendered by a child
 * component works too. Requires a nearest Dialog.
 *
 * @example
 * ```html
 * <h2 ogDialogTitle>Delete invoice?</h2>
 * ```
 */
@Directive({
  selector: "[ogDialogTitle]",
  providers: [OrigamiDialogTitleOptions.provideExisting(() => OrigamiDialogTitle)],
  host: { "[id]": "effectiveId()" },
})
export class OrigamiDialogTitle implements OrigamiDialogTitleOptions {
  /** Own ID input, default opaque hydration-stable generated identity. Replaced Options supply the effective ID. */
  readonly id = input(injectUniqueId("dialog-title"));

  readonly #options = injectDeferred(OrigamiDialogTitleOptions);
  readonly #context = inject(DialogContext);
  readonly #destroyRef = inject(DestroyRef);

  /** @internal Readonly effective host identity. */
  protected readonly effectiveId = computed(() => this.#options().id());

  /** @internal Joins its Dialog's Titles once Angular has set its inputs. */
  ngOnInit(): void {
    this.#context.registerTitle({ id: () => this.#options().id() }, this.#destroyRef);
  }
}
