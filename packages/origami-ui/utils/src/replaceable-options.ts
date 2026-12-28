import { forwardRef } from "@angular/core";
import type { AbstractType, Provider, Type } from "@angular/core";

/**
 * @internal Package-private base of every Options class without type parameters; not an application
 * API. It holds the one `provideExisting` they share.
 */
export abstract class ɵReplaceableOptions {
  /**
   * Replaces these Options with another class on the same element, usually your own directive.
   * Call it on the Options class itself, not on a subclass or detached from the class: the class it
   * is called on is the one it replaces.
   * @param type - Returns that class, which must implement these Options; it may be declared later.
   * @returns The provider for that element.
   */
  static provideExisting<T>(
    this: abstract new () => T,
    type: () => Type<NoInfer<T>> | AbstractType<NoInfer<T>>,
  ): Provider {
    return { provide: this, useExisting: forwardRef(type) };
  }
}
