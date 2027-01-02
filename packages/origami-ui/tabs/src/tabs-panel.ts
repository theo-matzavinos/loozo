import { Directive, computed, inject, input } from "@angular/core";
import type { Provider, Signal } from "@angular/core";
import { injectDeferred, ɵReplaceableOptions } from "@loozo/origami-ui/utils";
import { TabsContext } from "./tabs";

/** Effective key of a Tabs Panel. */
export abstract class OrigamiTabsPanelOptions extends ɵReplaceableOptions {
  /** Nonempty, whitespace-free key of the Trigger that labels this Panel. */
  abstract readonly value: Signal<string>;

  /** Replaces Panel Options in the composing directive's injection context. */
  static provideFactory(factory: () => OrigamiTabsPanelOptions): Provider {
    return { provide: OrigamiTabsPanelOptions, useFactory: factory };
  }
}

/** Content labelled by the matching tab button. Unselected Panels stay mounted and hidden. */
@Directive({
  selector: "[ogTabsPanel]",
  providers: [OrigamiTabsPanelOptions.provideExisting(() => OrigamiTabsPanel)],
  host: {
    "[id]": "props().id",
    "[attr.role]": "props().role",
    "[attr.tabindex]": "props().tabindex",
    "[attr.aria-labelledby]": "props()['aria-labelledby']",
    "[attr.hidden]": "hiddenAttribute()",
    "[attr.data-scope]": "props()['data-scope']",
    "[attr.data-part]": "props()['data-part']",
    "[attr.data-ownedby]": "props()['data-ownedby']",
    "[attr.data-selected]": "props()['data-selected']",
    "[attr.data-orientation]": "props()['data-orientation']",
  },
})
export class OrigamiTabsPanel implements OrigamiTabsPanelOptions {
  /** Required nonempty, whitespace-free key shared with one Trigger in this root. */
  readonly value = input.required<string>();

  readonly #context = inject(TabsContext);
  readonly #options = injectDeferred(OrigamiTabsPanelOptions);
  /** @internal Attributes of the corresponding Zag content. */
  protected readonly props = computed(() =>
    this.#context.api().getContentProps({ value: this.#options().value() }),
  );
  /** @internal Remove the boolean attribute when the Panel is selected. */
  protected readonly hiddenAttribute = computed(() => {
    if (this.props().hidden) {
      return "";
    }
    return null;
  });
}
