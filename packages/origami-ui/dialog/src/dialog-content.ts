import {
  DestroyRef,
  Directive,
  ElementRef,
  Service,
  computed,
  forwardRef,
  inject,
  input,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import {
  OrigamiPresence,
  OrigamiPresenceOptions,
  OrigamiPresenceState,
  ɵOrigamiPresencePresentation,
} from "@loozo/origami-ui/presence";
import { injectDeferred, injectUniqueId, ɵOrigamiDescribedBy } from "@loozo/origami-ui/utils";
import { DialogContext } from "./dialog";
import { DialogDescriptions } from "./dialog-description";
import { DialogSession } from "./dialog-session";

/** Whole, substitutable Content configuration, resolved after construction. */
export abstract class OrigamiDialogContentOptions {
  /** Effective reactive DOM ID; the Trigger's `aria-controls` names it while Content is mounted. */
  abstract readonly id: Signal<string>;
  /**
   * Where focus goes once the dialog has closed, default null. Read when the native session
   * ends; used only if focusing it then succeeds, so not when it's disabled, disconnected or
   * inert. While a dialog opened after this one is still open, nothing moves focus: this value is
   * kept and tried when focus returns down the stack past this dialog. Otherwise the browser
   * returns focus to what had it before the dialog opened, and if that left focus on the document
   * body or inside the closed dialog, the first that takes focus gets it: what had focus before
   * this dialog opened, then down the stack of dialogs it was opened over, then an eligible
   * Trigger.
   */
  abstract readonly returnFocus: Signal<HTMLElement | null>;

  /**
   * Replaces every Content Option with an existing compatible provider.
   * @param type - Supplier of a compatible concrete or abstract provider class; forward references
   *   are supported.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiDialogContentOptions> | AbstractType<OrigamiDialogContentOptions>,
  ): Provider {
    return { provide: OrigamiDialogContentOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces every Content Option, without merging unused directive defaults.
   * @param factory - Runs in injection context; supply `id` and `returnFocus` signals.
   * @returns A local provider.
   */
  static provideFactory(factory: () => OrigamiDialogContentOptions): Provider {
    return { provide: OrigamiDialogContentOptions, useFactory: factory };
  }
}

/** Local readonly observation of Content's composed Presence, not a separate writable alias. */
@Service({ autoProvided: false })
export class OrigamiDialogContentState {
  readonly #presence = inject(OrigamiPresenceState);
  /**
   * True while the dialog is requested open and through its exit, while it's still modal; gate
   * children on it to keep them through the exit. SSR retains initially-open children.
   */
  readonly open: Signal<boolean> = this.#presence.open;
}

/**
 * The native `<dialog>` of a Dialog, shown modally with `showModal()`: in the browser's top layer
 * with its `::backdrop`, the rest of the page inert. It stays where you author it. It belongs to
 * the nearest Dialog, on an ancestor or on its own element; without one, or as a second mounted
 * Content, it throws.
 *
 * It sets `id`, `aria-labelledby` (its Titles), `aria-describedby` (the Descriptions inside it,
 * next to other describers), `role="alertdialog"` under `ogAlertDialog`, and Presence's
 * `data-entering`, `data-present` and `data-leaving`. Without a Title, your own static
 * `aria-labelledby` is kept. Never author or bind `open`: it makes the dialog non-modal.
 *
 * Escape and the browser's close requests on the topmost dialog, such as the back gesture, ask the
 * topmost layer to close: an open Popover or Tooltip inside, otherwise the dialog. A click on the
 * backdrop asks an open Popover inside, otherwise the dialog, unless it's an alert dialog.
 * `dismissible` set to false keeps the dialog itself open. `<form method="dialog">` and a direct
 * `close()` always close it, without an exit animation.
 *
 * The browser chooses the initial focus: put `autofocus` on the element that should get it. The
 * dialog stays modal during its exit animation, which waits for Content's own animations and not
 * for `::backdrop`'s. When the topmost dialog has closed, focus goes to `returnFocus` if that can
 * take it, otherwise the browser puts it back where it was before the dialog opened. If it's lost,
 * Origami tries the opener, earlier dialogs' return targets and the Trigger.
 *
 * `<html>` has `overflow: hidden` while any Origami dialog is modal. In server HTML the dialog is
 * hidden; one that starts open is shown after hydration, without its entrance.
 *
 * Shadow DOM, nodes from another realm such as an iframe, and DOM named-access quirks aren't
 * supported.
 */
@Directive({
  selector: "dialog[ogDialogContent]",
  exportAs: "ogDialogContent",
  hostDirectives: [ɵOrigamiDescribedBy, OrigamiPresence],
  providers: [
    DialogSession,
    ɵOrigamiPresencePresentation,
    DialogDescriptions,
    OrigamiDialogContentState,
    OrigamiDialogContentOptions.provideExisting(() => OrigamiDialogContent),
    OrigamiPresenceOptions.provideFactory(() => ({ present: inject(DialogContext).desired })),
  ],
  host: {
    "[id]": "effectiveId()",
    "[attr.role]": "role",
    // The static default a consumer's static value overrides. Hydration writes the static
    // attributes onto the server's element before Content is created, so the element holds this
    // default rather than the server's naming of a Title.
    "aria-labelledby": "",
    "[attr.aria-labelledby]": "labelledBy()",
    "(cancel)": "cancel($event)",
    "(close)": "nativeClose($event)",
  },
})
export class OrigamiDialogContent implements OrigamiDialogContentOptions {
  /** Own ID input, default a generated opaque hosted identity, stable across hydration. Replaced Options supply the effective ID. */
  readonly id = input(injectUniqueId("dialog-content"));
  /**
   * Own focus-return input, default null: the element focused after the dialog closes when it
   * can take focus, such as a row's next action when the row that opened the
   * dialog is gone. Replaced Options supply the effective target.
   */
  readonly returnFocus = input<HTMLElement | null>(null);
  /** Readonly Presence retention: true while requested open and through the exit. */
  readonly state = inject(OrigamiDialogContentState);

  readonly #element = inject<ElementRef<HTMLDialogElement>>(ElementRef).nativeElement;
  readonly #context = inject(DialogContext);
  readonly #session = inject(DialogSession);
  readonly #describedBy = inject(ɵOrigamiDescribedBy);
  readonly #descriptions = inject(DialogDescriptions);
  readonly #options = injectDeferred(OrigamiDialogContentOptions);
  readonly #destroyRef = inject(DestroyRef);
  readonly #initialLabelledBy = this.#element.getAttribute("aria-labelledby");

  /** @internal Effective host identity. */
  protected readonly effectiveId = computed(() => this.#options().id());
  /** @internal An alert dialog's role; a dialog keeps the native one. */
  protected readonly role = this.#roleAttribute();
  /** @internal Registered Title IDs, or the static value while none is registered. */
  protected readonly labelledBy = computed(() => {
    const ids = this.#context.titleIds();

    if (ids !== "") {
      return ids;
    }

    // The empty default stands for no static value.
    return this.#initialLabelledBy || null;
  });

  /** @internal Registers Content and its Descriptions once Angular has set its inputs; a second mounted Content fails clearly. */
  ngOnInit(): void {
    this.#context.registerContent(this.#session.part, this.#destroyRef);
    this.#describedBy.register(() => this.#descriptions.ids(), this.#destroyRef);
  }

  /** @internal A native close request on this dialog; bubbled descendant events are ignored. */
  protected cancel(event: Event): void {
    if (event.target === this.#element) {
      this.#session.cancel(event);
    }
  }

  /** @internal A native close of this dialog; bubbled descendant events are ignored. */
  protected nativeClose(event: Event): void {
    if (event.target === this.#element) {
      this.#session.nativeClose();
    }
  }

  #roleAttribute(): string | null {
    if (this.#context.role === "alertdialog") {
      return "alertdialog";
    }

    return null;
  }
}
