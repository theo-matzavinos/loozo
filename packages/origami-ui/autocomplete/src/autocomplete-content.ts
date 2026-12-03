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
 * The Autocomplete's popup list: `role="listbox"`, composing Popover Content, so it is authored in
 * place, presented in the native top layer (`popover="manual"`) and `inert` while it doesn't
 * participate. Mount it by the root's request, `@if (ac.state.open())`, or keep it mounted, which
 * lets the Popover's Presence run its exit; it presents while the request stands. Render only the
 * items that match the text, with `@for` or `@if`: a hidden item that stays mounted can still be
 * highlighted and chosen. A press inside it keeps focus in the input, except a press on a text field inside it,
 * such as a nested Autocomplete's input, which takes focus and so ends the input's request. When the keys move the
 * highlight, the list scrolls its nearest scrolling box inside Content, or Content itself, to show
 * the item, never the page; the pointer doesn't scroll it. An empty Content still presents: render
 * a "No results" row, or mount it on results too.
 *
 * Its `aria-labelledby` is the registered input's while it has one: the Field's Labels inside a
 * Field, otherwise the input's static `aria-labelledby`. Otherwise it is Content's own static
 * `aria-labelledby` from the template, and absent without one. Its `aria-label` is its own static
 * `aria-label` from the template; without one, and while it has no `aria-labelledby`, the
 * registered input's static `aria-label`; otherwise absent.
 *
 * Like Popover Content, it exposes `--og-anchor-width` (the input's width) and
 * `--og-available-height` for consumer sizing and `data-side` for directional styling, retains its
 * children through Presence's exit and exposes that retention as `state.open()`. Scope a custom
 * `display` to `:popover-open` and use `gap`, not margins. Requires a nearest Autocomplete root;
 * a second mounted list, Content or List, fails.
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
