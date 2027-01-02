import { Directive, booleanAttribute, computed, inject, input } from "@angular/core";
import type { Provider, Signal } from "@angular/core";
import { injectDeferred, ɵReplaceableOptions } from "@loozo/origami-ui/utils";
import { TabsContext } from "./tabs";

/** Effective key and availability of one tab button. */
export abstract class OrigamiTabsTriggerOptions extends ɵReplaceableOptions {
  /** Nonempty, whitespace-free key unique among this root's Triggers. */
  abstract readonly value: Signal<string>;
  /** Whether this native button is disabled. */
  abstract readonly disabled: Signal<boolean>;

  /** Replaces Trigger Options in the composing directive's injection context. */
  static provideFactory(factory: () => OrigamiTabsTriggerOptions): Provider {
    return { provide: OrigamiTabsTriggerOptions, useFactory: factory };
  }
}

/** Native tab button inside a List. Give the corresponding Panel the same key. */
@Directive({
  selector: "button[ogTabsTrigger]",
  providers: [OrigamiTabsTriggerOptions.provideExisting(() => OrigamiTabsTrigger)],
  host: {
    "[id]": "props().id",
    "[type]": "props().type",
    "[disabled]": "props().disabled",
    "[attr.role]": "props().role",
    "[attr.tabindex]": "tabIndex()",
    "[attr.aria-selected]": "props()['aria-selected']",
    "[attr.aria-controls]": "props()['aria-controls']",
    "[attr.aria-disabled]": "props()['aria-disabled']",
    "[attr.data-scope]": "props()['data-scope']",
    "[attr.data-part]": "props()['data-part']",
    "[attr.data-ownedby]": "props()['data-ownedby']",
    "[attr.data-value]": "props()['data-value']",
    "[attr.data-orientation]": "props()['data-orientation']",
    "[attr.data-selected]": "props()['data-selected']",
    "[attr.data-disabled]": "props()['data-disabled']",
    "[attr.data-focus]": "props()['data-focus']",
    "[attr.data-ssr]": "props()['data-ssr']",
    "(focusin)": "props().onfocusin($event)",
    "(focusout)": "props().onfocusout($event)",
    "(click)": "props().onclick($event)",
  },
})
export class OrigamiTabsTrigger implements OrigamiTabsTriggerOptions {
  /** Required nonempty, whitespace-free key. The visible label is independent of the key. */
  readonly value = input.required<string>();
  /** Excludes this button from activation and keyboard navigation. Defaults to false. */
  readonly disabled = input(false, { transform: booleanAttribute });

  readonly #context = inject(TabsContext);
  readonly #options = injectDeferred(OrigamiTabsTriggerOptions);
  /** @internal Manual navigation temporarily moves the tab stop without changing selection. */
  protected readonly tabIndex = computed(() =>
    this.#context.tabStop() === this.#options().value() ? 0 : -1,
  );

  /** @internal Button attributes and handlers for the effective Trigger. */
  protected readonly props = computed(() => {
    const options = this.#options();
    return this.#context.api().getTriggerProps({
      value: options.value(),
      disabled: options.disabled(),
    });
  });
}
