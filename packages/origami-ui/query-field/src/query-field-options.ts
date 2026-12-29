import { forwardRef } from "@angular/core";
import type { AbstractType, Provider, Signal, Type, WritableSignal } from "@angular/core";
import type { OrigamiQueryAnalysis, OrigamiQuerySuggestion } from "./query-analysis";

/**
 * Effective `ogQueryField` configuration, replaced as a whole rather than merged with unused
 * defaults. `S` is the consumer's suggestion type, which `state.suggestions()` returns.
 */
export abstract class OrigamiQueryFieldOptions<
  S extends OrigamiQuerySuggestion = OrigamiQuerySuggestion,
> {
  /**
   * Writable query, the input's whole text; the direct directive model defaults to `""`. Every
   * edit writes it in the edit's `input` event, before `caretChange`: typing, deleting, pasting,
   * undo, redo, a composition when it ends and a pick. A query written from outside shows in the
   * input after the next render, moves a focused input's caret to its end and closes the list.
   * It must not contain a line break: reading one throws `RangeError`.
   */
  abstract readonly query: WritableSignal<string>;
  /**
   * The consumer's analysis of the query at the caret, or null for none; the direct directive
   * input defaults to null. Its tokens apply while its `query` is the query, and its suggestions
   * while its `caret` is also the caret; reading a malformed one throws `RangeError` naming the
   * field.
   */
  abstract readonly analysis: Signal<OrigamiQueryAnalysis<S> | null>;
  /**
   * Natively disables the input and closes the list; no edit, pick or `search` happens. Direct
   * default false.
   */
  abstract readonly disabled: Signal<boolean>;

  /** Replaces these Options with another class on the same element, usually your own directive. */
  static provideExisting<S extends OrigamiQuerySuggestion>(
    type: () => Type<OrigamiQueryFieldOptions<S>> | AbstractType<OrigamiQueryFieldOptions<S>>,
  ): Provider {
    return { provide: OrigamiQueryFieldOptions, useExisting: forwardRef(type) };
  }

  /** Replaces these Options with the object `factory` returns; it may call `inject()`. */
  static provideFactory<S extends OrigamiQuerySuggestion>(
    factory: () => OrigamiQueryFieldOptions<S>,
  ): Provider {
    return { provide: OrigamiQueryFieldOptions, useFactory: factory };
  }
}
