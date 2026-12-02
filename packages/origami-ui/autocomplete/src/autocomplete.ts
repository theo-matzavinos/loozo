import {
  Directive,
  ElementRef,
  Service,
  booleanAttribute,
  computed,
  inject,
  input,
  model,
} from "@angular/core";
import type { Signal } from "@angular/core";
import { outputFromObservable } from "@angular/core/rxjs-interop";
import type { FormValueControl } from "@angular/forms/signals";
import {
  OrigamiPopover,
  OrigamiPopoverOptions,
  ɵOrigamiPopoverBoundary,
  ɵOrigamiPopoverInputOwner,
} from "@loozo/origami-ui/popover";
import type { Observable } from "rxjs";
import { AutocompleteContext } from "./autocomplete-context";
import { OrigamiAutocompleteOptions } from "./autocomplete-options";

/** Locally provided readonly facade for the nearest Autocomplete root; nested roots have independent owners. */
@Service({ autoProvided: false })
export class OrigamiAutocompleteState {
  readonly #context = inject(AutocompleteContext);

  /** Effective text of the input. No writable alias is exposed. */
  readonly value: Signal<string> = computed(() => this.#context.value());
  /**
   * The request to show a list, read-only: true once typing non-empty text or an opening key asks
   * for one, false after emptying the input, a choice, Enter, Escape, Tab, focus moving to another
   * element, the dismissal of a participating popup (an outside press, its Escape) or disabling. A
   * request whose list doesn't participate, such as a deferred popup, survives an outside press
   * that keeps focus in the input. Mount a list by it, `@if (ac.state.open())`, or keep it
   * mounted. It is the request, not participation (unlike Combobox's `open`): a list behind
   * `@if` can't participate before it mounts. False on the server.
   */
  readonly open: Signal<boolean> = this.#context.open;
  /** Effective root disabled policy. */
  readonly disabled: Signal<boolean> = this.#context.disabled;
  /** Emits the text when Enter is pressed with nothing highlighted; the key keeps its default. */
  readonly submitted: Observable<string> = this.#context.submissions;
}

/**
 * Autocomplete root: a free-text input whose text is its value, with a list of suggestions or
 * actions, the APG editable combobox with list autocomplete and manual selection. Typing writes
 * `value` and asks for a list (`state.open()`); you filter the items by `value` and render only
 * the matches, and mount the list by `state.open()` or keep it mounted. Focus stays in the input
 * while the arrows and the pointer move a highlight through the items, named by the input's
 * `aria-activedescendant`. Choosing an item, by Enter or a click, writes its `value`, if it has
 * one, as the text, ends the request and emits the item's `chosen`. Nothing reverts the text:
 * Escape, Tab and an outside press only end the request. Enter with nothing highlighted keeps its
 * native default, so a form submits, and emits `submitted`.
 *
 * The list is popup Content, a Popover (native top layer, Escape and outside dismissal, nesting
 * in a Dialog or Popover; the input is its Anchor), or an inline List, such as a command palette
 * in a Dialog. The root is a Popover boundary: another Popover authored inside it but outside its
 * popup Content nests under the root's own parent.
 *
 * It is an Angular Signal Forms value control: `[formField]` on the root binds its `value` model,
 * writes its `disabled` input and listens to `touch`, which it emits when focus leaves the input;
 * `focusBoundControl()` calls `focus()`. While the bound field is readonly the input is natively
 * readonly and choosing writes nothing. The input is the control of its nearest `ogField`.
 *
 * @example
 * ```html
 * <div ogAutocomplete #ac="ogAutocomplete" [(value)]="query">
 *   <input ogAutocompleteInput aria-label="Search" />
 *   @if (ac.state.open()) {
 *     <div ogAutocompleteContent>
 *       @for (s of matches(); track s) {
 *         <div ogAutocompleteItem [value]="s">{{ s }}</div>
 *       }
 *     </div>
 *   }
 * </div>
 * ```
 */
@Directive({
  selector: "[ogAutocomplete]",
  exportAs: "ogAutocomplete",
  hostDirectives: [OrigamiPopover],
  providers: [
    OrigamiAutocompleteOptions.provideExisting(() => OrigamiAutocomplete),
    AutocompleteContext,
    OrigamiAutocompleteState,
    OrigamiPopoverOptions.provideFactory(() => {
      const context = inject(AutocompleteContext);

      return {
        open: context.request,
        disabled: context.disabled,
        dismissible: computed(() => true),
      };
    }),
    {
      provide: ɵOrigamiPopoverInputOwner,
      useFactory: () => ({ input: inject(AutocompleteContext).inputElement }),
    },
    // As the context-menu point anchor's (`popover-point-anchor.ts`): a Popover authored inside the
    // root but outside its popup Content takes the root's parent; `outer` keeps an enclosing
    // boundary in the chain.
    {
      provide: ɵOrigamiPopoverBoundary,
      useFactory: (): ɵOrigamiPopoverBoundary => ({
        host: inject<ElementRef<HTMLElement>>(ElementRef).nativeElement,
        outer: inject(ɵOrigamiPopoverBoundary, { optional: true, skipSelf: true }),
      }),
    },
  ],
})
export class OrigamiAutocomplete implements OrigamiAutocompleteOptions, FormValueControl<string> {
  /**
   * Own text model, default `""`; `valueChange` emits typing and valued choices written to this
   * model, and `[formField]` binds it. Replaced Options supply the effective value instead and do
   * not fabricate this output.
   */
  readonly value = model("");
  /**
   * Own disabled input, default false with boolean-attribute coercion; `[formField]` writes it
   * from the field's `disabled()` rules. Replaced Options supply effective policy instead.
   */
  readonly disabled = input(false, { transform: booleanAttribute });
  /**
   * Own auto-highlight input, default false with boolean-attribute coercion. Replaced Options
   * supply effective policy instead.
   */
  readonly autoHighlight = input(false, { transform: booleanAttribute });
  /** This root's readonly effective observation, shared with its descendants. */
  readonly state = inject(OrigamiAutocompleteState);

  readonly #context = inject(AutocompleteContext);

  /**
   * Emits the text when Enter is pressed with nothing highlighted, after the request ends; the key
   * keeps its native default, so an enclosing form submits too. Named `submitted`, not `submit`,
   * which would also bind the native `submit` event bubbling to the root's element.
   */
  readonly submitted = outputFromObservable(this.state.submitted);

  /**
   * Emits when focus leaves the input, also to another window; `[formField]` marks its field
   * touched. Browsing and choosing keep focus in the input, so they don't emit.
   */
  readonly touch = outputFromObservable(this.#context.touches);

  /**
   * Focuses the input once it has registered, in its `ngOnInit`; does nothing before. Signal
   * Forms' `focusBoundControl()` calls it.
   * @param options - Passed to the input's native `focus()`.
   */
  focus(options?: FocusOptions): void {
    this.#context.focus(options);
  }
}
