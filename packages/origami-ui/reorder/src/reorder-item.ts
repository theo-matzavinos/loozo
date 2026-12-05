import {
  DestroyRef,
  Directive,
  ElementRef,
  Service,
  booleanAttribute,
  computed,
  inject,
  input,
  signal,
} from "@angular/core";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { ReorderContext } from "./reorder-context";
import type { ReorderItemRecord } from "./reorder-context";
import { OrigamiReorderItemOptions } from "./reorder-item-options";

/** @internal The nearest item's registry record, for its Grip and Move buttons. */
@Service({ autoProvided: false })
export class ReorderItemContext {
  readonly #record = signal<ReorderItemRecord | null>(null);

  /** The item's record once it registered in `ngOnInit`; null before and after. */
  readonly record = this.#record.asReadonly();

  /** @internal */
  set(record: ReorderItemRecord | null): void {
    this.#record.set(record);
  }
}

/**
 * An item of the nearest Reorder list, standing for one value of the list's value. Its
 * `ogReorderGrip` and `ogReorderMove` buttons move it. It binds no `role`; it binds `data-disabled`
 * while it or the list is disabled, `data-grabbed` while a keyboard grab holds it, `data-dragging`
 * and `--og-reorder-offset` while a pointer drags it, and `data-drop` while a grab or drag lands
 * beside it. While dragged, translate the item itself by exactly that offset along
 * the block axis (`translate: 0 var(--og-reorder-offset)`), with no transition and no scaled
 * ancestor: the drag measures the item's layout as its rendered box less that offset. While
 * dragged it also sets its own `overflow-anchor: none`, so an engine's scroll anchoring doesn't
 * scroll to follow that translation. Render items
 * in the list's value order, keyed by value (`track id`, or a key that tells `0` from `-0` when
 * the list holds both, as the readme's Value section shows):
 * an element rebound to another value isn't the item that moved, so neither its announcement nor
 * its focus follows. An item rendered with a value the list doesn't hold takes no part. Requires a
 * nearest Reorder list; values should be distinct within it.
 * @example
 * ```html
 * <li ogReorderItem [value]="task.id" [label]="task.title">…</li>
 * ```
 */
@Directive({
  selector: "[ogReorderItem]",
  exportAs: "ogReorderItem",
  providers: [
    ReorderItemContext,
    OrigamiReorderItemOptions.provideExisting(() => OrigamiReorderItem),
  ],
  host: {
    "[attr.data-disabled]": "disabledState() ? '' : null",
    "[attr.data-grabbed]": "grabbed() ? '' : null",
    "[attr.data-drop]": "drop()",
    "[attr.data-dragging]": "dragged() !== null ? '' : null",
    "[style.--og-reorder-offset]": "offsetProperty()",
    "[style.overflow-anchor]": "dragged() !== null ? 'none' : null",
  },
})
export class OrigamiReorderItem<
  T extends string | number | boolean,
> implements OrigamiReorderItemOptions<T> {
  /**
   * Own value input, required: a generated value could never match the list's value. Replaced
   * Options supply the effective value.
   */
  readonly value = input.required<T>();
  /** Own label input, default null (the element's trimmed text). */
  readonly label = input<string | null>(null);
  /** Own disabled input, default false with boolean-attribute coercion; combined with the root's disabled policy. */
  readonly disabled = input(false, { transform: booleanAttribute });

  readonly #options = injectDeferred<OrigamiReorderItemOptions<T>>(OrigamiReorderItemOptions);
  readonly #root = inject(ReorderContext);
  readonly #item = inject(ReorderItemContext);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);

  /** @internal The root's or the item's own disabled policy. */
  protected readonly disabledState = computed(
    () => this.#root.disabled() || this.#options().disabled(),
  );

  /** @internal While a keyboard grab of this item holds. */
  protected readonly grabbed = computed(() => {
    const session = this.#root.activeSession();

    return session !== null && session.mode === "keyboard" && session.item === this.#item.record();
  });
  /** @internal The active pointer drag of this item, or null. */
  protected readonly dragged = computed(() => {
    const session = this.#root.dragging();

    if (session === null || session.item !== this.#item.record()) {
      return null;
    }

    return session;
  });
  /** @internal The drag's translation while this item is dragged; absent otherwise. */
  protected readonly offsetProperty = computed(() => {
    const session = this.dragged();

    if (session === null) {
      return null;
    }

    return `${session.offset}px`;
  });
  /** @internal `before` or `after` while a move would land beside this item. */
  protected readonly drop = computed(() => {
    const record = this.#item.record();

    if (record === null) {
      return null;
    }

    return this.#root.dropMark(record);
  });

  /** @internal Joins the list once Angular has set its inputs. */
  ngOnInit(): void {
    if (this.#destroyRef.destroyed) {
      return;
    }

    const record: ReorderItemRecord = {
      element: this.#element,
      value: computed(() => this.#options().value()),
      label: computed(() => this.#options().label()),
      disabled: computed(() => this.#options().disabled()),
      grip: signal(null),
    };

    this.#root.register(record, this.#destroyRef);
    this.#item.set(record);
    this.#destroyRef.onDestroy(() => {
      this.#item.set(null);
    });
  }
}
