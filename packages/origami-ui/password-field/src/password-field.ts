import { Directive, booleanAttribute, computed, inject, input, model } from "@angular/core";
import { PasswordFieldContext } from "./password-field-context";
import { OrigamiPasswordFieldOptions } from "./password-field-options";
import { OrigamiPasswordFieldState } from "./password-field-state";

/**
 * Password field root: owns whether one `input[ogPasswordFieldInput]` shows its text, which a
 * `button[ogPasswordFieldToggle]` flips. It is usually the wrapper around the Input and its
 * Toggle. Nothing is validated, thrown or logged, but for a second Input.
 *
 * Origami flips the Input's `type` between `password` and `text`, keeps focus and the selection in
 * the Input when the Toggle is pressed with a pointer while typing, marks the Toggle pressed, and
 * hides the password again at the moments a revealed password could be stored or seen later: when
 * the Input's form submits or resets and when the page is hidden (`pagehide`), the type changing
 * before the form's own listeners run. The server always renders it hidden. The value is never
 * Origami's: it is the native input's or its `[formField]`'s.
 *
 * Host semantics: an empty `data-visible` while the password shows in the browser, absent
 * otherwise and on the server; nothing else. The consumer owns the label, the Toggle's name, the
 * icons, `autocomplete` and all styling.
 *
 * @example
 * ```html
 * <div ogField>
 *   <label ogFieldLabel>Password</label>
 *   <div ogPasswordField>
 *     <input ogPasswordFieldInput autocomplete="current-password" [formField]="login.password" />
 *     <button ogPasswordFieldToggle aria-label="Show password">…</button>
 *   </div>
 * </div>
 * ```
 */
@Directive({
  selector: "[ogPasswordField]",
  exportAs: "ogPasswordField",
  providers: [
    OrigamiPasswordFieldOptions.provideExisting(() => OrigamiPasswordField),
    PasswordFieldContext,
    OrigamiPasswordFieldState,
  ],
  host: {
    "[attr.data-visible]": "visibleAttribute()",
  },
})
export class OrigamiPasswordField implements OrigamiPasswordFieldOptions {
  /**
   * Own visibility model, default false (hidden). A live Toggle press writes its opposite once and
   * the remask writes false once per submit, reset or `pagehide` that reaches it; `visibleChange`
   * emits once per such write, synchronously after the value is set, and not for a write of the
   * value it already holds. A new value through the incoming `[visible]` or `[(visible)]` binding
   * emits nothing; calling `.set()` on this model yourself emits, as with any Angular model. A
   * start of true renders hidden on the server and shows the text once the root hydrates.
   * Replaced Options supply the effective writable visibility instead, and a write to a
   * replacement's plain signal emits nothing from this unused model.
   */
  readonly visible = model(false);
  /**
   * Own disabled state, default false: disables every Toggle of this root, natively `disabled`;
   * the Input is unaffected. Replaced Options supply it instead.
   */
  readonly disabled = input(false, { transform: booleanAttribute });
  /**
   * This root's readonly observation, shared with its descendants. Evaluate its signals in a
   * template or host binding inside or after the root, a composer's template, a lazy `computed`,
   * `ngOnInit` or later, never in a constructor or field initializer.
   */
  readonly state = inject(OrigamiPasswordFieldState);

  /** @internal Visible marker, absent on the server. */
  protected readonly visibleAttribute = computed(() => {
    if (this.state.visible()) {
      return "";
    }

    return null;
  });
}
