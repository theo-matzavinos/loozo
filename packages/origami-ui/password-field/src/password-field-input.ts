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
 * The password input of a password field: a native `<input>` whose `type` is `password` while the
 * root is hidden and `text` while it shows. It has no inputs and no `state`: read the root's.
 * Requires a nearest password field root, which supports one mounted Input; a second fails when
 * it registers, adds no listener and stays `password`. Don't write a `type` on it: the server renders `password`
 * whatever the template says, and in the browser an authored `type` other than `password` is
 * re-applied for one pass at hydration (a `number` type drops a non-numeric value typed before
 * hydration), so it is unsupported.
 *
 * `type`: `password` from the element's creation and on the server, always; in the browser, after
 * every render in which the visibility, the remask count or the registration changed, `text` while
 * visible and this Input is the registered one, else `password`. The remask (the Input's form
 * submits or resets, or the page is hidden) writes `password` synchronously, before the form's own
 * listeners run, then the root's `visible` false. A submit handler that sets it visible again ends
 * with `text` after the next render. An Input that stops being the registered one (destroyed,
 * including during a leave animation that keeps its node connected) is set to `password` at that
 * moment. The same node is kept throughout and only its `type` changes; how a browser, a password
 * manager or an extension classifies it is unverified. Always set `autocomplete`
 * (`current-password` or `new-password`).
 *
 * Host semantics: static `type="password"`, `spellcheck="false"`, `autocapitalize="off"` and `autocorrect="off"`, so a
 * revealed password isn't sent to a spellcheck service or changed by the keyboard; its static
 * `id`, from the template or a composing directive's `host`, else a generated one kept through
 * hydration; an empty `data-visible` while the password shows in the browser. It has no ARIA role
 * while hidden (a revealed one is a textbox), so name it with a label and find it by that label.
 * The value, `required`, `readonly` and native `disabled` are the element's or
 * its `[formField]`'s: Origami never reads or writes them.
 *
 * Field: inside an `ogField` it is the Field's control, governed by the `[formField]` on its own
 * element; don't add `ogFieldControl`. The Field's Labels name it with `for`, and its
 * `aria-describedby` names the Field's Descriptions, then its mounted Errors, merged with the IDs
 * of a co-applied `ogTooltipTrigger` in the order they initialize. It carries
 * `aria-invalid="true"` while the Field shows its errors, absent otherwise; no `aria-required` or
 * `aria-readonly`, which `[formField]` sets natively. Outside a Field, and as a second control the
 * Field ignores, it keeps its static ARIA attributes. While its `[formField]` is disabled every
 * Toggle of its root is disabled; readonly doesn't disable them.
 *
 * Keep the Input, its form and its root in one hydration unit: an Input still dehydrated in a
 * `@defer` block hasn't registered, so its form's submit and `pagehide` don't hide it. A Signal
 * Forms `reset()` dispatches no DOM `reset`, so it doesn't hide the password; neither does
 * `form.submit()`, which dispatches no `submit`.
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
