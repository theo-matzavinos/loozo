import {
  DestroyRef,
  Directive,
  Service,
  afterNextRender,
  afterRenderEffect,
  computed,
  inject,
  input,
  model,
  signal,
  untracked,
} from "@angular/core";
import type { Provider, Signal, WritableSignal } from "@angular/core";
import { injectDeferred, injectUniqueId, ɵReplaceableOptions } from "@loozo/origami-ui/utils";
import * as tabs from "@zag-js/tabs";
import { VanillaMachine, normalizeProps } from "@zag-js/vanilla";

/** Horizontal lists follow the reading direction. Vertical lists use Up and Down. */
export type OrigamiTabsOrientation = "horizontal" | "vertical";

/** Automatic navigation selects the destination. Manual navigation moves focus until activation. */
export type OrigamiTabsActivationMode = "automatic" | "manual";

/** Effective selection and navigation settings for a Tabs root. */
export abstract class OrigamiTabsOptions extends ɵReplaceableOptions {
  /** Keep an enabled Trigger's nonempty, whitespace-free key selected whenever one is available. */
  abstract readonly value: WritableSignal<string | null>;
  /** Axis used by the List and its arrow keys. */
  abstract readonly orientation: Signal<OrigamiTabsOrientation>;
  /** Whether keyboard navigation also selects the focused tab. */
  abstract readonly activationMode: Signal<OrigamiTabsActivationMode>;

  /** Replaces root Options in the composing directive's injection context. */
  static provideFactory(factory: () => OrigamiTabsOptions): Provider {
    return { provide: OrigamiTabsOptions, useFactory: factory };
  }
}

// Keep the Panel's native tabindex stable, including a consumer's explicit opt-out.
const machine = {
  ...tabs.machine,
  implementations: {
    ...tabs.machine.implementations,
    actions: {
      ...tabs.machine.implementations?.actions,
      syncTabIndex() {},
    },
  },
};

/** @internal One controlled Zag machine per Tabs root. */
@Service({ autoProvided: false })
export class TabsContext {
  readonly #options = injectDeferred(OrigamiTabsOptions);
  // During hydration injectUniqueId reads Zag's rendered root ID, including its prefix.
  readonly #id = injectUniqueId("tabs").replace(/^tabs:/, "");
  readonly #revision = signal(0);
  #direction: "ltr" | "rtl" = "ltr";

  readonly value = computed(() => this.#options().value());

  // The constructor reads props immediately. Wait for the first binding, then keep the
  // same machine when its getter reads new Angular inputs.
  readonly #machine = computed(() => untracked(() => this.#createMachine()));

  readonly api: Signal<tabs.Api> = computed(() => {
    this.#revision();
    return tabs.connect(this.#machine().service, normalizeProps);
  });

  constructor() {
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const machine = this.#machine();
      machine.subscribe(() => this.#revision.update((revision) => revision + 1));
      machine.start();
      destroy.onDestroy(() => machine.stop());
    });

    // Getter-backed props are live. Notify Zag's placement and selection watchers
    // after Angular has rendered the corresponding Triggers and Panels.
    afterRenderEffect(() => {
      this.value();
      this.#options().orientation();
      untracked(() => this.#machine().updateProps({}));
    });
  }

  #createMachine() {
    return new VanillaMachine(machine, () => ({
      id: this.#id,
      value: this.value(),
      orientation: this.#options().orientation(),
      activationMode: this.#options().activationMode(),
      dir: this.#direction,
      onValueChange: ({ value }: tabs.ValueChangeDetails) => this.#options().value.set(value),
    }));
  }

  readonly tabStop = computed(() => {
    if (this.#options().activationMode() === "manual") {
      return this.api().focusedValue ?? this.value();
    }
    return this.value();
  });

  // Zag treats any destination with role="tab" as a move within the same List.
  leaveList(): void {
    this.#machine().send({ type: "TAB_BLUR" });
  }

  readDirection(event: KeyboardEvent, list: HTMLElement): void {
    const horizontalArrow = event.key === "ArrowLeft" || event.key === "ArrowRight";
    if (horizontalArrow && this.#options().orientation() === "horizontal") {
      this.#direction = directionOf(list);
    }
  }

  syncIndicatorDirection(list: HTMLElement): void {
    const direction = directionOf(list);
    if (direction !== this.#direction) {
      this.#direction = direction;
      this.#machine().updateProps({});
    }
  }
}

function directionOf(element: HTMLElement): "rtl" | "ltr" {
  if (getComputedStyle(element).direction === "rtl") {
    return "rtl";
  }
  return "ltr";
}

/** Readonly selection of the nearest Tabs root, including replacement Options. */
@Service({ autoProvided: false })
export class OrigamiTabsState {
  /** Effective key, or null when no tab is selected. */
  readonly value: Signal<string | null> = inject(TabsContext).value;
}

/**
 * Groups one List with the Panels its Triggers select. Supply an enabled key whenever
 * there are enabled Triggers, including when removing or disabling the selected tab.
 *
 * @example
 * ```html
 * <section ogTabs value="summary">
 *   <div ogTabsList aria-label="Report">
 *     <button ogTabsTrigger value="summary">Summary</button>
 *     <button ogTabsTrigger value="details">Details</button>
 *   </div>
 *   <div ogTabsPanel value="summary">Totals</div>
 *   <div ogTabsPanel value="details">Entries</div>
 * </section>
 * ```
 */
@Directive({
  selector: "[ogTabs]",
  exportAs: "ogTabs",
  providers: [TabsContext, OrigamiTabsState, OrigamiTabsOptions.provideExisting(() => OrigamiTabs)],
  host: {
    "[id]": "props().id",
    "[attr.data-scope]": "props()['data-scope']",
    "[attr.data-part]": "props()['data-part']",
    "[attr.data-orientation]": "props()['data-orientation']",
    "[attr.data-focus]": "props()['data-focus']",
  },
})
export class OrigamiTabs implements OrigamiTabsOptions {
  /** Selected key, initially null. Replacement Options can supply selection instead. */
  readonly value = model<string | null>(null);
  /** List axis, horizontal by default. */
  readonly orientation = input<OrigamiTabsOrientation>("horizontal");
  /** Keyboard selection policy, automatic by default. */
  readonly activationMode = input<OrigamiTabsActivationMode>("automatic");
  /** Effective selection for template and directive consumers. */
  readonly state = inject(OrigamiTabsState);

  readonly #context = inject(TabsContext);
  /** @internal Root attributes from the current machine snapshot. */
  protected readonly props = computed(() => this.#context.api().getRootProps());
}
