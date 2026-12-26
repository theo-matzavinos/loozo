import {
  DestroyRef,
  Directive,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
} from "@angular/core";
import { ɵOrigamiFieldMembership } from "@loozo/origami-ui/field";
import { injectUniqueId, ɵOrigamiDescribedBy } from "@loozo/origami-ui/utils";
import { PasswordFieldContext } from "./password-field-context";

/**
 * The input of an `ogPasswordField`, on a native `<input>` whose text the root shows or hides. It
 * must be inside one; without one, or as its second mounted Input, it throws. The value is its own:
 * put `[formField]` on it, not on the root.
 *
 * Its `type` is `"password"` while hidden and `"text"` while shown, and always `"password"` in
 * server HTML. Don't write a `type` yourself. Always write `autocomplete`, `current-password` or
 * `new-password`.
 *
 * The password is hidden again when the Input's form submits or resets, and when the user leaves
 * the page. `form.submit()` and a Signal Forms `reset()` don't hide it, since neither sends the
 * event it listens for. Keep the Input, its form and its root in one hydration block.
 *
 * It is the control of the `ogField` around it: a `<label ogFieldLabel>` names it, and the Field
 * sets `aria-describedby` and `aria-invalid`. Don't add `ogFieldControl`. While its bound field is
 * disabled the Toggles are disabled too; while it is readonly they still work.
 *
 * It sets `type`, `id`, yours if it is static or else a generated one, `data-visible` while shown,
 * and `spellcheck="false"`, `autocapitalize="off"` and `autocorrect="off"`, so a shown password
 * isn't sent to a spelling service. It has no `state`: read the root's.
 *
 * @example
 * ```html
 * <div ogPasswordField>
 *   <input ogPasswordFieldInput aria-label="Password" autocomplete="new-password" />
 *   <button ogPasswordFieldToggle aria-label="Show password">…</button>
 * </div>
 * ```
 */
@Directive({
  selector: "input[ogPasswordFieldInput]",
  hostDirectives: [ɵOrigamiDescribedBy],
  host: {
    // Static: the element is `password` from its creation, before any binding or effect runs,
    // also for a second Input whose registration fails before its first update pass.
    type: "password",
    spellcheck: "false",
    autocapitalize: "off",
    autocorrect: "off",
    "[attr.type]": "initialType",
    "[attr.id]": "id",
    "[attr.data-visible]": "visibleAttribute()",
    "[attr.aria-invalid]": "invalid()",
  },
})
export class OrigamiPasswordFieldInput {
  readonly #context = inject(PasswordFieldContext);
  readonly #element = inject<ElementRef<HTMLInputElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);

  /**
   * @internal The element's own `id` (Angular has written the template's and a composing
   * directive's static attributes before creating its directives), else a generated one kept
   * through hydration.
   */
  protected readonly id =
    this.#element.getAttribute("id") ?? injectUniqueId("password-field-input");
  /**
   * @internal The server's `type`, a binding that never changes, so Angular writes it once and an
   * authored `type` never reaches server HTML; the browser's `type` effect writes after it.
   */
  protected readonly initialType = "password";

  readonly #membership = new ɵOrigamiFieldMembership(() => this.id, { labelable: true });

  /** @internal Visible marker, absent on the server. */
  protected readonly visibleAttribute = computed(() => {
    if (this.#context.visible()) {
      return "";
    }

    return null;
  });
  /** @internal `"true"` while the Field shows its errors. */
  protected readonly invalid = this.#membership.invalid;

  constructor() {
    // Browser-only: render effects never run on the server. It re-runs after any render in which
    // the visibility, the remask count or the registration changed since its last run, and always
    // writes, so a remask undone in the same task still ends with the restored type. Only the
    // Input the root accepted shows text: a second Input, which the root rejected and the remask
    // doesn't cover, stays `password`.
    afterRenderEffect({
      write: () => {
        this.#context.remasks();

        const accepted = this.#context.input()?.element === this.#element;

        if (accepted && this.#context.visible()) {
          this.#element.type = "text";
        } else {
          this.#element.type = "password";
        }
      },
    });
  }

  /**
   * @internal Registers with the root, then joins the nearest Field, once Angular has set its
   * inputs; a second Input fails before joining.
   */
  ngOnInit(): void {
    if (this.#destroyRef.destroyed) {
      return;
    }

    this.#context.registerInput(
      {
        element: this.#element,
        id: this.id,
        disabled: () => this.#membership.formState()?.disabled() ?? false,
      },
      this.#destroyRef,
    );
    this.#membership.register(this.#destroyRef);
  }
}
