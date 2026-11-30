import { Component, signal } from "@angular/core";
import { FormField, FormRoot, form, minLength, required } from "@angular/forms/signals";
import {
  OrigamiField,
  OrigamiFieldDescription,
  OrigamiFieldError,
  OrigamiFieldLabel,
} from "@loozo/origami-ui/field";
import {
  OrigamiPasswordField,
  OrigamiPasswordFieldInput,
  OrigamiPasswordFieldToggle,
} from "@loozo/origami-ui/password-field";

// A sign-in form whose password can be shown while typing. The Toggle keeps one name, "Show
// password", and says whether it is shown through `aria-pressed`; the icon swaps with State.
// Pressing it while typing keeps the caret in the input. Submitting the form hides the password
// (`type="password"`) before the form's own submit listeners run.
@Component({
  selector: "app-sign-in",
  imports: [
    FormField,
    FormRoot,
    OrigamiField,
    OrigamiFieldLabel,
    OrigamiFieldDescription,
    OrigamiFieldError,
    OrigamiPasswordField,
    OrigamiPasswordFieldInput,
    OrigamiPasswordFieldToggle,
  ],
  template: `
    <!-- Signal Forms gives the input a native name, so a submit before the page hydrates is a
         native one: method="post" keeps the password out of the URL. -->
    <form [formRoot]="login" method="post">
      <div ogField #field="ogField">
        <label ogFieldLabel>Password</label>
        <div ogPasswordField #pw="ogPasswordField" class="row">
          <input
            ogPasswordFieldInput
            autocomplete="current-password"
            [formField]="login.password"
            (input)="signedIn.set(false)"
          />
          <button ogPasswordFieldToggle aria-label="Show password">
            @if (pw.state.visible()) {
              <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20">
                <path
                  d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A10 10 0 0 1 22 12a10.4 10.4 0 0 1-2.2 3.1M6.6 6.6A10.4 10.4 0 0 0 2 12a10 10 0 0 0 13.4 5.9"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                />
              </svg>
            } @else {
              <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20">
                <path
                  d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                />
                <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2" />
              </svg>
            }
          </button>
        </div>
        <p ogFieldDescription>At least 12 characters.</p>
        @if (field.state.errorsShown()) {
          <p ogFieldError>Enter a password of at least 12 characters.</p>
        }
      </div>
      <button type="submit">Sign in</button>
      @if (signedIn()) {
        <p role="status">Signed in.</p>
      }
    </form>
  `,
  styles: `
    .row {
      display: flex;
      gap: 4px;
    }
    .row:has(:focus-visible) {
      outline: 2px solid currentColor;
    }
    [ogPasswordFieldToggle][aria-pressed="true"] {
      opacity: 0.8;
    }
  `,
})
export class SignIn {
  // `[formRoot]` submits through this action, which Signal Forms runs only while the form is
  // valid; an invalid submit touches every field instead, so the Error shows.
  protected readonly login = form(
    signal({ password: "" }),
    (path) => {
      required(path.password);
      minLength(path.password, 12);
    },
    {
      submission: {
        action: async () => {
          this.signedIn.set(true);

          return undefined;
        },
        // An invalid attempt clears an earlier success.
        onInvalid: () => {
          this.signedIn.set(false);
        },
      },
    },
  );
  protected readonly signedIn = signal(false);
}
