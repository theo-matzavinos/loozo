import {
  DestroyRef,
  Directive,
  ElementRef,
  HostAttributeToken,
  computed,
  forwardRef,
  inject,
  input,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import {
  OrigamiPopoverContent,
  OrigamiPopoverContentOptions,
  OrigamiPopoverContentState,
  ɵOrigamiFloating,
} from "@loozo/origami-ui/popover";
import type { OrigamiPopoverAlign, OrigamiPopoverSide } from "@loozo/origami-ui/popover";
import { injectDeferred, injectUniqueId, ɵOrigamiPresentationScope } from "@loozo/origami-ui/utils";
import { AutocompleteContext } from "./autocomplete-context";
import { AutocompleteListScope } from "./autocomplete-list-scope";
import { listLabel, listLabelledBy } from "./list-name";
import { keepsFocus } from "./replayed";

/**
 * Whole Content configuration, the composed Popover Content's fields: every field is required,
 * and defaults on an unused directive never repair an incomplete replacement.
 */
export abstract class OrigamiAutocompleteContentOptions {
  /** Effective reactive DOM ID; the input's `aria-controls` names it while Content is mounted. */
  abstract readonly id: Signal<string>;
  /** Logical main side against the input, direct default `block-end`. */
  abstract readonly side: Signal<OrigamiPopoverSide>;
  /** Logical cross alignment, direct default `start`. */
  abstract readonly align: Signal<OrigamiPopoverAlign>;
  /**
   * Main-side separation in CSS pixels, direct default 0. Must be finite and nonnegative;
   * reading an invalid effective value throws `RangeError`.
   */
  abstract readonly gap: Signal<number>;

  /**
   * Replaces every Content Option with an existing compatible provider.
   * @param type - Supplier of a compatible concrete or abstract provider class whose instances
   *   supply all four signals; forward references are supported.
   * @returns A local provider.
   */
  static provideExisting(
    type: () =>
      | Type<OrigamiAutocompleteContentOptions>
      | AbstractType<OrigamiAutocompleteContentOptions>,
  ): Provider {
    return { provide: OrigamiAutocompleteContentOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces every Content Option.
   * @param factory - Runs in injection context; supply `id`, `side`, `align` and a finite
   *   nonnegative `gap`.
   * @returns A local provider.
   */
  static provideFactory(factory: () => OrigamiAutocompleteContentOptions): Provider {
    return { provide: OrigamiAutocompleteContentOptions, useFactory: factory };
  }
}

/**
 * The popup list of an `ogAutocomplete`. It composes Popover Content, so it stays where you author
 * it, is shown in the browser's top layer and is positioned next to the input. It belongs to the
 * nearest `ogAutocomplete`; without one, or as a second mounted list, Content or List, it throws.
 *
 * It sets `role="listbox"`, `aria-labelledby` and `aria-label`, and everything Popover Content
 * sets: `id`, `popover="manual"`, `inert` while it isn't shown and during its exit animation,
 * `data-side`, `--og-anchor-width` (the input's width), `--og-available-height` and Presence's
 * attributes. The Field's Labels or the input's static `aria-labelledby` name it; without them,
 * your own static name here does, or else the input's static `aria-label`.
 *
 * Mount it with `@if (ac.state.open())`, or keep it mounted so that it can run an exit animation;
 * either way it opens only when the root requests a list. Render only the items that match the
 * text, since a hidden item that stays mounted can still be chosen. An empty Content still shows,
 * so render a "No results" row.
 *
 * A press inside it keeps focus in the input, unless it lands on a text field. When the keys move
 * the highlight it scrolls its own scrolling box, never the page.
 *
 * You supply its size, overflow and styling. Scope a custom `display` to `:popover-open` and use
 * `gap` instead of margins.
 */
@Directive({
  selector: "[ogAutocompleteContent]",
  exportAs: "ogAutocompleteContent",
  hostDirectives: [OrigamiPopoverContent],
  providers: [
    OrigamiAutocompleteContentOptions.provideExisting(() => OrigamiAutocompleteContent),
    OrigamiPopoverContentOptions.provideFactory(() => inject(OrigamiAutocompleteContentOptions)),
    AutocompleteListScope,
  ],
  host: {
    role: "listbox",
    "[attr.aria-labelledby]": "labelledBy()",
    "[attr.aria-label]": "label()",
    "(mousedown)": "pressed($event)",
  },
})
export class OrigamiAutocompleteContent implements OrigamiAutocompleteContentOptions {
  /** Own ID input, default a generated opaque hosted identity. Replaced Options supply every effective field. */
  readonly id = input(injectUniqueId("autocomplete-content"));
  /** Own logical side input, default `block-end`. */
  readonly side = input<OrigamiPopoverSide>("block-end");
  /** Own logical cross alignment input, default `start`. */
  readonly align = input<OrigamiPopoverAlign>("start");
  /** Own main separation input in CSS pixels, default 0; finite and nonnegative. */
  readonly gap = input(0);
  /** Readonly Presence retention of the composed Popover Content, for gating children through an exit. */
  readonly state = inject(OrigamiPopoverContentState);

  readonly #options = injectDeferred(OrigamiAutocompleteContentOptions);
  readonly #context = inject(AutocompleteContext);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);
  readonly #floating: ɵOrigamiFloating;

  /** Content's template `aria-labelledby`, not the element's: under hydration it holds the server's bound value. */
  readonly #staticLabelledBy = inject(new HostAttributeToken("aria-labelledby"), {
    optional: true,
  });
  /** Content's template `aria-label`, read like its `aria-labelledby`. */
  readonly #staticLabel = inject(new HostAttributeToken("aria-label"), { optional: true });

  /** @internal The registered input's `aria-labelledby`, else Content's own static one. */
  protected readonly labelledBy = listLabelledBy(this.#context, this.#staticLabelledBy);
  /** @internal Content's own static `aria-label`, else the input's while nothing labels Content. */
  protected readonly label = listLabel(this.#context, this.#staticLabel, this.labelledBy);

  constructor() {
    const presentation = inject(ɵOrigamiPresentationScope, { self: true });

    if (!(presentation instanceof ɵOrigamiFloating)) {
      throw new Error("Autocomplete Content requires the Popover Content it composes.");
    }

    this.#floating = presentation;

    // After the reveal, so the list has its final size and position.
    this.#context.scrollReveals(this.#element, () => this.#floating.ready());
  }

  /** @internal Registers Content's participation and ID once Angular has set its inputs. */
  ngOnInit(): void {
    this.#context.registerList(
      {
        kind: "popup",
        participating: this.#floating.participating,
        id: computed(() => this.#options().id()),
      },
      this.#destroyRef,
    );
  }

  /** @internal Keeps focus in the input: a press inside the list doesn't move it, except to a text field. */
  protected pressed(event: MouseEvent): void {
    if (keepsFocus(event, this.#element)) {
      event.preventDefault();
    }
  }
}
