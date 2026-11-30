import { Component, Directive, signal } from "@angular/core";
import {
  OrigamiPasswordField,
  OrigamiPasswordFieldInput,
  OrigamiPasswordFieldOptions,
  OrigamiPasswordFieldToggle,
} from "@loozo/origami-ui/password-field";

/** PW1 in Node: a composer whose replacement Options start visible. */
@Directive({
  selector: "[serverPasswordComposer]",
  hostDirectives: [OrigamiPasswordField],
  providers: [
    OrigamiPasswordFieldOptions.provideFactory(() => ({
      visible: signal(true),
      disabled: signal(false).asReadonly(),
    })),
  ],
})
export class ServerPasswordComposer {}

/**
 * PW1 in Node, rendered with `renderApplication` by `password-field-checks.mjs`: roots that start
 * visible, through the model and through replacement Options, and Inputs with an authored `type`
 * (unsupported, but the server must still render `password`).
 */
@Component({
  selector: "password-field-server",
  imports: [
    OrigamiPasswordField,
    OrigamiPasswordFieldInput,
    OrigamiPasswordFieldToggle,
    ServerPasswordComposer,
  ],
  template: `
    <div ogPasswordField #model="ogPasswordField" data-server="model" [visible]="true">
      <input ogPasswordFieldInput data-server="model-input" aria-label="Model" />
      <button ogPasswordFieldToggle data-server="model-toggle" aria-label="Show password"></button>
      <output data-server="model-state">{{ model.state.visible() }}</output>
    </div>
    <div serverPasswordComposer data-server="composer">
      <input ogPasswordFieldInput data-server="composer-input" aria-label="Composer" />
      <button
        ogPasswordFieldToggle
        data-server="composer-toggle"
        aria-label="Show password"
      ></button>
    </div>
    <div ogPasswordField data-server="authored" [visible]="true">
      <input ogPasswordFieldInput type="text" data-server="authored-text" aria-label="Text" />
    </div>
    <div ogPasswordField data-server="authored-number">
      <input
        ogPasswordFieldInput
        type="number"
        data-server="authored-number-input"
        aria-label="Number"
      />
    </div>
  `,
})
export class PasswordFieldServer {}
