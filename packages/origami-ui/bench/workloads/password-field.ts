import { Component, signal } from "@angular/core";
import {
  OrigamiPasswordField,
  OrigamiPasswordFieldInput,
  OrigamiPasswordFieldToggle,
} from "@loozo/origami-ui/password-field";

@Component({
  selector: "bench-root, bench-password-field",
  imports: [OrigamiPasswordField, OrigamiPasswordFieldInput, OrigamiPasswordFieldToggle],
  template: `
    <form>
      <label for="bench-password">Password</label>
      <div ogPasswordField #pw="ogPasswordField" [(visible)]="shown">
        <input ogPasswordFieldInput id="bench-password" autocomplete="current-password" />
        <button ogPasswordFieldToggle aria-label="Show password">
          @if (pw.state.visible()) {
            <span aria-hidden="true">Hide</span>
          } @else {
            <span aria-hidden="true">Show</span>
          }
        </button>
      </div>
      <button type="submit">Sign in</button>
    </form>
  `,
})
export class Workload {
  readonly shown = signal(false);
}
