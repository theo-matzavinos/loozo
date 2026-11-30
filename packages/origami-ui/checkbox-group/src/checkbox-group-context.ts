import { DestroyRef, ElementRef, Service, computed, inject, signal } from "@angular/core";
import type { Signal } from "@angular/core";
import { FORM_FIELD } from "@angular/forms/signals";
import { ɵdocumentOrder, ɵrequestMultipleSelection } from "@loozo/origami-ui/collection";
import { ɵOrigamiFieldMembership } from "@loozo/origami-ui/field";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { Subject } from "rxjs";
import { OrigamiCheckboxGroupOptions } from "./checkbox-group-options";

/** A member's live readers, registered from its `ngOnInit` and removed with its view. */
export interface CheckboxGroupMember {
  readonly element: HTMLElement;
  readonly value: Signal<string>;
  /** Effective: the root's or the member's own. */
  readonly disabled: Signal<boolean>;
  readonly focusableWhenDisabled: Signal<boolean>;
  readonly id: Signal<string>;
}

function inDocumentOrder(members: readonly CheckboxGroupMember[]): CheckboxGroupMember[] {
  return [...members].sort((left, right) => ɵdocumentOrder(left.element, right.element));
}

/** @internal Nearest logical Checkbox group owner. Not an application authoring API. */
@Service({ autoProvided: false })
export class CheckboxGroupContext {
  readonly #options = injectDeferred(OrigamiCheckboxGroupOptions);
  readonly #binding = inject(FORM_FIELD, { self: true, optional: true });
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #membership = new ɵOrigamiFieldMembership(() => this.#element.id, {
    labelable: false,
  });
  readonly #members = signal<readonly CheckboxGroupMember[]>([]);
  readonly #touches = new Subject<void>();
  #destroyed = false;

  readonly value = computed(() => this.#options().value());
  readonly disabled = computed(() => this.#options().disabled());
  /** The bound field's `readonly()`; false without `[formField]` on the root's element. */
  readonly readonly = computed(() => this.#binding?.state().readonly() ?? false);
  /** Registered members, in registration order. */
  readonly members = this.#members.asReadonly();
  /**
   * Members whose value no disabled member has: what a Parent shows and changes. A value shared
   * with a disabled member is locked, so a Parent never adds or removes it.
   */
  readonly changeable = computed(() => {
    const locked = new Set<string>();

    for (const member of this.#members()) {
      if (member.disabled()) {
        locked.add(member.value());
      }
    }

    const changeable: CheckboxGroupMember[] = [];

    for (const member of this.#members()) {
      if (!locked.has(member.value())) {
        changeable.push(member);
      }
    }

    return changeable;
  });
  /** The Field's Label IDs while the root is its Field's control; otherwise the static value. */
  readonly labelledBy = this.#membership.labelledBy;
  /**
   * The form ARIA of every member and Parent: managed while the root is its Field's control,
   * null (each part's static value) otherwise.
   */
  readonly partAria = {
    invalid: computed(() => {
      if (!this.#membership.managed()) {
        return null;
      }

      return this.#membership.invalid() === "true";
    }),
    readonly: computed(() => {
      if (!this.#membership.managed()) {
        return null;
      }

      return this.readonly();
    }),
  };
  /** Emits synchronously when focus leaves the root's element. */
  readonly touches = this.#touches.asObservable();

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.#destroyed = true;
    });
  }

  /** Joins the nearest Field; call from the root's `ngOnInit`. */
  registerWithField(destroyRef: DestroyRef): void {
    this.#membership.register(destroyRef);
  }

  /**
   * Registers a member from its `ngOnInit`, unless its view is already destroyed; `destroyRef`
   * removes exactly this record.
   */
  register(member: CheckboxGroupMember, destroyRef: DestroyRef): void {
    if (destroyRef.destroyed) {
      return;
    }

    this.#members.update((members) => [...members, member]);
    destroyRef.onDestroy(() => {
      const remaining: CheckboxGroupMember[] = [];

      for (const registered of this.#members()) {
        if (registered !== member) {
          remaining.push(registered);
        }
      }

      this.#members.set(remaining);
    });
  }

  /**
   * A member's user request; the member has already applied its own disabled policy. Dropped
   * while the root is destroyed or disabled, or while the bound field is readonly.
   */
  request(value: string, checked: boolean): void {
    if (this.#blocked()) {
      return;
    }

    ɵrequestMultipleSelection(this.#options().value, value, checked);
  }

  /**
   * A Parent's user request; the Parent has already applied its own disabled policy. Checking
   * appends every changeable member's missing value in DOM order; clearing removes every
   * changeable member's value. Locked values and values no member has stay in place. One write,
   * only if the array changed.
   */
  setAll(checked: boolean): void {
    if (this.#blocked()) {
      return;
    }

    const model = this.#options().value;
    const current = model();
    const changeable = inDocumentOrder(this.changeable());

    if (checked) {
      const next = [...current];
      const present = new Set(current);

      for (const member of changeable) {
        const value = member.value();

        if (!present.has(value)) {
          next.push(value);
          present.add(value);
        }
      }

      if (next.length !== current.length) {
        model.set(next);
      }

      return;
    }

    const cleared = new Set<string>();

    for (const member of changeable) {
      cleared.add(member.value());
    }

    const next: string[] = [];

    for (const value of current) {
      if (!cleared.has(value)) {
        next.push(value);
      }
    }

    if (next.length !== current.length) {
      model.set(next);
    }
  }

  /**
   * Focuses the first member, in DOM order, that takes focus: enabled members first, then
   * focusable disabled ones. Any focus change during an attempt ends it, so a member's focus
   * handler that moves focus elsewhere wins, and a member that already has focus keeps it.
   * @param options - Passed to the member's native `focus()`.
   */
  focus(options?: FocusOptions): void {
    if (this.#destroyed) {
      return;
    }

    const candidates: CheckboxGroupMember[] = [];
    const fallbacks: CheckboxGroupMember[] = [];

    for (const member of inDocumentOrder(this.#members())) {
      if (!member.disabled()) {
        candidates.push(member);
      } else if (member.focusableWhenDisabled()) {
        fallbacks.push(member);
      }
    }

    candidates.push(...fallbacks);

    const document = this.#element.ownerDocument;

    for (const { element } of candidates) {
      if (this.#destroyed) {
        return;
      }

      const before = document.activeElement;
      let focusMoved = false;
      const moved = (): void => {
        focusMoved = true;
      };

      document.addEventListener("focusin", moved, true);

      try {
        element.focus(options);
      } finally {
        document.removeEventListener("focusin", moved, true);
      }

      const isFocused = document.activeElement === element;
      const activeChanged = document.activeElement !== before;

      if (focusMoved || isFocused || activeChanged) {
        return;
      }
    }
  }

  /** Focus left the root's element. */
  left(): void {
    this.#touches.next();
  }

  #blocked(): boolean {
    return this.#destroyed || this.disabled() || this.readonly();
  }
}
