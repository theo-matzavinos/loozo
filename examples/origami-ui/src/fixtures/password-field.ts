import { isPlatformBrowser } from "@angular/common";
import {
  Component,
  DOCUMENT,
  Directive,
  ElementRef,
  PLATFORM_ID,
  inject,
  signal,
} from "@angular/core";
import { FormField, FormRoot, disabled, form, readonly, required } from "@angular/forms/signals";
import {
  OrigamiField,
  OrigamiFieldDescription,
  OrigamiFieldError,
  OrigamiFieldLabel,
} from "@loozo/origami-ui/field";
import {
  OrigamiPasswordField,
  OrigamiPasswordFieldInput,
  OrigamiPasswordFieldOptions,
  OrigamiPasswordFieldState,
  OrigamiPasswordFieldToggle,
} from "@loozo/origami-ui/password-field";
import {
  OrigamiTooltip,
  OrigamiTooltipContent,
  OrigamiTooltipTrigger,
} from "@loozo/origami-ui/tooltip";

/** A descendant reading its nearest password field State through DI: `shown|hidden enabled|disabled`. */
@Directive({
  selector: "[passwordStateProbe]",
  host: { "[attr.data-state]": "describe()" },
})
export class PasswordStateProbe {
  readonly #state = inject(OrigamiPasswordFieldState);

  protected describe(): string {
    const visibility = this.#state.visible() ? "shown" : "hidden";
    const availability = this.#state.disabled() ? "disabled" : "enabled";

    return `${visibility} ${availability}`;
  }
}

/**
 * PW13: a composer owning the visibility through a factory over its own signals. When armed, a
 * capture `mousedown` and `click` on its element disable it in the same task, before the Toggle's
 * own listeners read the Context; a bubbling listener records whether the Toggle prevented the
 * `mousedown`.
 */
@Directive({
  selector: "[passwordFactoryComposer]",
  exportAs: "passwordFactoryComposer",
  hostDirectives: [OrigamiPasswordField],
  providers: [
    OrigamiPasswordFieldOptions.provideFactory(() => {
      const composer = inject(PasswordFactoryComposer);

      return { visible: composer.shown, disabled: composer.locked.asReadonly() };
    }),
  ],
  host: {
    "(mousedown)": "pressed($event)",
  },
})
export class PasswordFactoryComposer {
  readonly shown = signal(false);
  readonly locked = signal(false);
  readonly armed = signal(false);
  readonly armedClick = signal(false);
  /** Clicks the consumer's own listener on the Toggle received: the delivery witness. */
  readonly clicks = signal(0);
  readonly prevented = signal<string[]>([]);

  constructor() {
    const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

    if (!isPlatformBrowser(inject(PLATFORM_ID))) {
      return;
    }

    const lock = (): void => {
      if (this.armed()) {
        this.locked.set(true);
      }
    };
    // PW5: a click-only lock, so a click reaches a Toggle whose native `disabled` isn't set yet.
    const lockClick = (): void => {
      if (this.armed() || this.armedClick()) {
        this.locked.set(true);
      }
    };

    element.addEventListener("mousedown", lock, true);
    element.addEventListener("click", lockClick, true);
  }

  protected pressed(event: MouseEvent): void {
    const onToggle = event.target instanceof Element && event.target.closest("button") !== null;

    if (!onToggle) {
      return;
    }

    this.prevented.update((list) => [...list, String(event.defaultPrevented)]);
  }
}

/** PW13: a composer that is its own Options through `provideExisting`, with plain signals. */
@Directive({
  selector: "[passwordExistingComposer]",
  exportAs: "passwordExistingComposer",
  hostDirectives: [OrigamiPasswordField],
  providers: [OrigamiPasswordFieldOptions.provideExisting(() => PasswordExistingComposer)],
})
export class PasswordExistingComposer implements OrigamiPasswordFieldOptions {
  readonly visible = signal(false);
  readonly disabled = signal(false);
}

/**
 * PW6: a form that is its own password field root through `provideExisting`, whose submit
 * handler shows the password again in the same task as the remask (a save-and-continue form).
 * Two-way `[(visible)]` can't do that: Angular doesn't push an unchanged binding again.
 */
@Directive({
  selector: "form[passwordKeepComposer]",
  exportAs: "passwordKeepComposer",
  hostDirectives: [OrigamiPasswordField],
  providers: [OrigamiPasswordFieldOptions.provideExisting(() => PasswordKeepComposer)],
  host: { "(submit)": "submitted($event)" },
})
export class PasswordKeepComposer implements OrigamiPasswordFieldOptions {
  readonly visible = signal(false);
  readonly disabled = signal(false);
  readonly seen = signal<string[]>([]);
  readonly #form = inject<ElementRef<HTMLFormElement>>(ElementRef).nativeElement;

  protected submitted(event: Event): void {
    event.preventDefault();

    const input = this.#form.querySelector("input");

    this.seen.update((list) => [...list, `${input?.type}:${this.visible()}`]);
    this.visible.set(true);
  }
}

/** PW4: a composer of the Input whose static host `id` the Input takes. */
@Directive({
  selector: "input[passwordComposedInput]",
  hostDirectives: [OrigamiPasswordFieldInput],
  host: { id: "pw-composed-input", autocomplete: "new-password" },
})
export class PasswordComposedInput {}

/** PW11: an Input in a child component's own view, its field disabled from the start. */
@Component({
  selector: "password-child-input",
  imports: [OrigamiPasswordFieldInput, FormField],
  template: `<input
    ogPasswordFieldInput
    data-testid="child-input"
    aria-label="Child password"
    autocomplete="new-password"
    [formField]="fields.password"
  />`,
})
export class PasswordChildInput {
  protected readonly fields = form(signal({ password: "" }), (path) => {
    disabled(path.password);
  });
}

// PW1–PW13: every unit renders under the route component; `routes.ts` wraps it in an
// interaction-triggered `@defer` block for incremental hydration.
@Component({
  selector: "acceptance-password-field-fixture",
  imports: [
    OrigamiField,
    OrigamiFieldLabel,
    OrigamiFieldDescription,
    OrigamiFieldError,
    OrigamiPasswordField,
    OrigamiPasswordFieldInput,
    OrigamiPasswordFieldToggle,
    OrigamiTooltip,
    OrigamiTooltipTrigger,
    OrigamiTooltipContent,
    FormField,
    FormRoot,
    PasswordStateProbe,
    PasswordFactoryComposer,
    PasswordExistingComposer,
    PasswordChildInput,
    PasswordComposedInput,
    PasswordKeepComposer,
  ],
  template: `
    <h1>Password field</h1>
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach fixture
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>

    <section data-testid="login">
      <form
        data-testid="login-form"
        [formRoot]="login"
        (submit)="loginSubmitted()"
        (reset)="loginReset($event)"
      >
        <div ogField #loginField="ogField">
          <label ogFieldLabel data-testid="login-label">Password</label>
          <div
            ogPasswordField
            #pw="ogPasswordField"
            data-testid="login-root"
            [(visible)]="loginShown"
            (visibleChange)="loginChanges.update((list) => [...list, $event])"
          >
            <input
              ogPasswordFieldInput
              data-testid="login-input"
              autocomplete="current-password"
              [formField]="login.password"
            />
            <button ogPasswordFieldToggle data-testid="login-toggle" aria-label="Show password">
              @if (pw.state.visible()) {
                <span aria-hidden="true">hide</span>
              } @else {
                <span aria-hidden="true">show</span>
              }
            </button>
            <output data-testid="login-probe" passwordStateProbe></output>
          </div>
          <p ogFieldDescription data-testid="login-description">At least 12 characters.</p>
          @if (loginField.state.errorsShown()) {
            <p ogFieldError data-testid="login-error">Enter your password.</p>
          }
        </div>
        <button type="submit" data-testid="login-submit">Sign in</button>
        <button type="reset" data-testid="login-native-reset">Reset</button>
      </form>
      <output data-testid="login-visible">{{ pw.state.visible() }}</output>
      <output data-testid="login-changes">{{ loginChanges().join(",") || "none" }}</output>
      <output data-testid="login-submits">{{ loginSubmits().join(",") || "none" }}</output>
      <output data-testid="login-resets">{{ loginResets().join(",") || "none" }}</output>
      <output data-testid="login-value">{{ loginModel().password }}</output>
      <button type="button" data-testid="login-cancel-reset" (click)="cancelReset.set(true)">
        Cancel resets
      </button>
      <button type="button" data-testid="login-sf-reset" (click)="signalFormsReset(false)">
        Signal Forms reset
      </button>
      <button type="button" data-testid="login-sf-recipe" (click)="signalFormsReset(true)">
        Clear and hide
      </button>
      <button type="button" data-testid="login-same" (click)="loginShown.set(loginShown())">
        Write the same visibility
      </button>
      <button type="button" data-testid="login-flip" (click)="loginShown.set(!loginShown())">
        Write the other visibility
      </button>
      <button type="button" data-testid="login-model-same" (click)="pw.visible.set(pw.visible())">
        Set the root's model to its value
      </button>
      <button type="button" data-testid="login-model-flip" (click)="pw.visible.set(!pw.visible())">
        Set the root's model to the other value
      </button>
    </section>

    <section data-testid="keep">
      <form passwordKeepComposer #keep="passwordKeepComposer" data-testid="keep-root">
        <input
          ogPasswordFieldInput
          data-testid="keep-input"
          aria-label="Saved and kept"
          autocomplete="new-password"
        />
        <button ogPasswordFieldToggle data-testid="keep-toggle" aria-label="Show password"></button>
        <button type="submit" data-testid="keep-submit">Save and continue</button>
      </form>
      <output data-testid="keep-seen">{{ keep.seen().join(",") || "none" }}</output>
    </section>

    <section data-testid="owner">
      <form id="pw-owner-a" data-testid="owner-a" (submit)="ownerSubmitted($event, 'a')"></form>
      <form id="pw-owner-b" data-testid="owner-b" (submit)="ownerSubmitted($event, 'b')"></form>
      <form data-testid="unrelated" (submit)="ownerSubmitted($event, 'unrelated')">
        <button type="submit" data-testid="unrelated-submit">Unrelated</button>
      </form>
      <div
        ogPasswordField
        #owner="ogPasswordField"
        data-testid="owner-root"
        [(visible)]="ownerShown"
      >
        <input
          ogPasswordFieldInput
          data-testid="owner-input"
          aria-label="Owned password"
          autocomplete="new-password"
          value="server-secret"
          [attr.form]="ownerForm()"
        />
        <button
          ogPasswordFieldToggle
          data-testid="owner-toggle"
          aria-label="Show password"
        ></button>
      </div>
      <output data-testid="owner-visible">{{ owner.state.visible() }}</output>
      <output data-testid="owner-submits">{{ ownerSubmits().join(",") || "none" }}</output>
      <button type="button" data-testid="owner-move" (click)="ownerForm.set('pw-owner-b')">
        Move to form B
      </button>
    </section>

    <section data-testid="availability">
      <div ogPasswordField data-testid="root-disabled-root" [disabled]="rootDisabled()">
        <input ogPasswordFieldInput data-testid="root-disabled-input" aria-label="Root disabled" />
        <button
          ogPasswordFieldToggle
          data-testid="root-disabled-toggle"
          aria-label="Show password"
        ></button>
        <output data-testid="root-disabled-probe" passwordStateProbe></output>
      </div>
      <button type="button" data-testid="root-enable" (click)="rootDisabled.set(!rootDisabled())">
        Toggle root disabled
      </button>
      <div ogPasswordField data-testid="field-disabled-root">
        <input
          ogPasswordFieldInput
          data-testid="field-disabled-input"
          aria-label="Field disabled"
          [formField]="availability.locked"
        />
        <button
          ogPasswordFieldToggle
          data-testid="field-disabled-toggle"
          aria-label="Show password"
        ></button>
        <output data-testid="field-disabled-probe" passwordStateProbe></output>
      </div>
      <fieldset disabled>
        <div ogPasswordField data-testid="fieldset-root">
          <input ogPasswordFieldInput data-testid="fieldset-input" aria-label="In a fieldset" />
          <button
            ogPasswordFieldToggle
            data-testid="fieldset-toggle"
            aria-label="Show password"
          ></button>
          <output data-testid="fieldset-probe" passwordStateProbe></output>
        </div>
      </fieldset>
      <div ogPasswordField #readonlyRoot="ogPasswordField" data-testid="readonly-root">
        <input
          ogPasswordFieldInput
          data-testid="readonly-input"
          aria-label="Generated key"
          [formField]="availability.key"
        />
        <button ogPasswordFieldToggle data-testid="readonly-toggle" aria-label="Show key"></button>
      </div>
      <output data-testid="readonly-visible">{{ readonlyRoot.state.visible() }}</output>
    </section>

    <section data-testid="composers">
      <div passwordFactoryComposer #factory="passwordFactoryComposer" data-testid="factory-root">
        <input ogPasswordFieldInput data-testid="factory-input" aria-label="Factory" />
        <button
          ogPasswordFieldToggle
          data-testid="factory-toggle"
          aria-label="Show password"
          (click)="factory.clicks.set(factory.clicks() + 1)"
        ></button>
        <output data-testid="factory-probe" passwordStateProbe></output>
      </div>
      <output data-testid="factory-shown">{{ factory.shown() }}</output>
      <output data-testid="factory-prevented">{{ factory.prevented().join(",") || "none" }}</output>
      <output data-testid="factory-clicks">{{ factory.clicks() }}</output>
      <button type="button" data-testid="factory-arm" (click)="factory.armed.set(true)">Arm</button>
      <button type="button" data-testid="factory-arm-click" (click)="factory.armedClick.set(true)">
        Arm the click lock
      </button>
      <button
        type="button"
        data-testid="factory-unlock"
        (click)="factory.locked.set(false); factory.armed.set(false); factory.armedClick.set(false)"
      >
        Unlock
      </button>
      <div
        passwordExistingComposer
        #existing="passwordExistingComposer"
        data-testid="existing-root"
      >
        <input ogPasswordFieldInput data-testid="existing-input" aria-label="Existing" />
        <button
          ogPasswordFieldToggle
          data-testid="existing-toggle"
          aria-label="Show password"
        ></button>
        <output data-testid="existing-probe" passwordStateProbe></output>
      </div>
      <output data-testid="existing-shown">{{ existing.visible() }}</output>
      <button type="button" data-testid="existing-lock" (click)="existing.disabled.set(true)">
        Lock
      </button>

      <div ogPasswordField data-testid="outer-root">
        <input ogPasswordFieldInput data-testid="outer-input" aria-label="Outer" />
        <div ogPasswordField data-testid="inner-root">
          <input ogPasswordFieldInput data-testid="inner-input" aria-label="Inner" />
          <button ogPasswordFieldToggle data-testid="inner-toggle" aria-label="Show inner"></button>
          <output data-testid="inner-probe" passwordStateProbe></output>
        </div>
        <button ogPasswordFieldToggle data-testid="outer-toggle" aria-label="Show outer"></button>
        <output data-testid="outer-probe" passwordStateProbe></output>
      </div>
    </section>

    <section data-testid="field">
      <div ogField>
        <div ogPasswordField data-testid="authored-root">
          <span ogTooltip [openDelay]="0">
            <input
              ogPasswordFieldInput
              ogTooltipTrigger
              id="pw-authored"
              data-testid="authored-input"
              autocomplete="new-password"
            />
            <span ogTooltipContent id="pw-authored-tip">Use a passphrase</span>
          </span>
          <button
            ogPasswordFieldToggle
            data-testid="authored-toggle"
            aria-label="Show password"
          ></button>
        </div>
        <label ogFieldLabel data-testid="authored-label">New password</label>
        <p ogFieldDescription id="pw-authored-description">Twelve characters or more.</p>
      </div>
      <div ogField>
        <label ogFieldLabel data-testid="composed-label">Recovery password</label>
        <div ogPasswordField data-testid="composed-root">
          <input passwordComposedInput data-testid="composed-input" />
          <button
            ogPasswordFieldToggle
            data-testid="composed-toggle"
            aria-label="Show password"
          ></button>
        </div>
      </div>
    </section>

    <section data-testid="orders">
      <div ogPasswordField data-testid="before-root">
        <button
          ogPasswordFieldToggle
          data-testid="before-toggle"
          aria-label="Show password"
        ></button>
        <input ogPasswordFieldInput data-testid="before-input" aria-label="Toggle first" />
      </div>
      <div ogPasswordField data-testid="after-root">
        <input ogPasswordFieldInput data-testid="after-input" aria-label="Input first" />
        <button
          ogPasswordFieldToggle
          data-testid="after-toggle"
          aria-label="Show password"
        ></button>
      </div>
      <div ogPasswordField data-testid="child-root">
        <button
          ogPasswordFieldToggle
          data-testid="child-toggle"
          aria-label="Show password"
        ></button>
        <password-child-input />
      </div>
      <div ogPasswordField data-testid="two-root">
        <input ogPasswordFieldInput data-testid="two-input" aria-label="Two toggles" />
        <button ogPasswordFieldToggle data-testid="two-first" aria-label="Show password"></button>
        <button ogPasswordFieldToggle data-testid="two-second" aria-label="Show password"></button>
      </div>
    </section>

    <section data-testid="mount">
      <form data-testid="mount-form" (submit)="$event.preventDefault()">
        <div ogPasswordField #mounted="ogPasswordField" data-testid="mount-root">
          @if (mountShown()) {
            @for (key of [mountKey()]; track key) {
              <input
                ogPasswordFieldInput
                data-testid="mount-input"
                [attr.data-key]="key"
                aria-label="Mounted later"
              />
            }
          }
          <button
            ogPasswordFieldToggle
            data-testid="mount-toggle"
            aria-label="Show password"
          ></button>
        </div>
        <button type="submit" data-testid="mount-submit">Submit</button>
      </form>
      <output data-testid="mount-visible">{{ mounted.state.visible() }}</output>
      <button type="button" data-testid="mount-show" (click)="mountShown.set(true)">Mount</button>
      <button type="button" data-testid="mount-replace" (click)="mountKey.set(mountKey() + 1)">
        Replace
      </button>
      @if (secondShown()) {
        <div ogPasswordField data-testid="second-root">
          <input ogPasswordFieldInput data-testid="second-first" aria-label="First" />
          <input ogPasswordFieldInput data-testid="second-extra" aria-label="Second" />
          <button
            ogPasswordFieldToggle
            data-testid="second-toggle"
            aria-label="Show password"
          ></button>
        </div>
      }
      <button type="button" data-testid="second-show" (click)="secondShown.set(true)">
        Mount two Inputs
      </button>
    </section>

    <section data-testid="leave">
      <div ogPasswordField #leaving="ogPasswordField" data-testid="leave-root">
        @if (leaveShown()) {
          <input
            ogPasswordFieldInput
            data-testid="leave-input"
            aria-label="Leaves with an animation"
            animate.leave="pw-leaving"
          />
        }
        <button
          ogPasswordFieldToggle
          data-testid="leave-toggle"
          aria-label="Show password"
        ></button>
      </div>
      <output data-testid="leave-visible">{{ leaving.state.visible() }}</output>
      <button type="button" data-testid="leave-close" (click)="leaveShown.set(false)">Close</button>
    </section>

    <section data-testid="start">
      <div ogPasswordField #start="ogPasswordField" data-testid="start-root" [visible]="true">
        <input ogPasswordFieldInput data-testid="start-input" aria-label="Shown from the start" />
        <button ogPasswordFieldToggle data-testid="start-toggle" aria-label="Show password">
          @if (start.state.visible()) {
            <span aria-hidden="true" data-icon="shown">hide</span>
          } @else {
            <span aria-hidden="true" data-icon="hidden">show</span>
          }
        </button>
      </div>
      <output data-testid="start-visible">{{ start.state.visible() }}</output>
    </section>
  `,
  styles: `
    /* PW11: a leave animation long enough to sample the outgoing Input while it's connected. */
    .pw-leaving {
      animation: pw-leave 600ms linear;
    }

    @keyframes pw-leave {
      to {
        opacity: 0;
      }
    }
  `,
})
export class PasswordFieldFixture {
  readonly #document = inject(DOCUMENT);

  readonly attached = signal(false);

  protected readonly loginModel = signal({ password: "" });
  protected readonly login = form(this.loginModel, (path) => {
    required(path.password);
  });
  protected readonly loginShown = signal(false);
  protected readonly loginChanges = signal<boolean[]>([]);
  protected readonly loginSubmits = signal<string[]>([]);
  protected readonly loginResets = signal<string[]>([]);
  protected readonly cancelReset = signal(false);

  protected readonly ownerShown = signal(false);
  protected readonly ownerForm = signal("pw-owner-a");
  protected readonly ownerSubmits = signal<string[]>([]);

  protected readonly rootDisabled = signal(true);
  protected readonly availability = form(
    signal({ locked: "fixed", key: "k3y-generated" }),
    (path) => {
      disabled(path.locked);
      readonly(path.key);
    },
  );

  protected readonly mountShown = signal(false);
  protected readonly mountKey = signal(0);
  protected readonly secondShown = signal(false);
  protected readonly leaveShown = signal(true);

  /** Records the Input's `type` the consumer's own submit handler sees, then the visibility. */
  protected loginSubmitted(): void {
    const input = this.#document.querySelector<HTMLInputElement>('[data-testid="login-input"]');

    this.loginSubmits.update((list) => [...list, `${input?.type}:${this.loginShown()}`]);
  }

  protected loginReset(event: Event): void {
    const input = this.#document.querySelector<HTMLInputElement>('[data-testid="login-input"]');

    this.loginResets.update((list) => [...list, `${input?.type}`]);

    if (this.cancelReset()) {
      event.preventDefault();
    }
  }

  /** A Signal Forms reset: bare, or the README's clear-and-hide recipe. */
  protected signalFormsReset(recipe: boolean): void {
    if (recipe) {
      this.login.password().reset("");
      this.loginShown.set(false);

      return;
    }

    this.login.password().reset();
  }

  protected ownerSubmitted(event: Event, name: string): void {
    event.preventDefault();

    const input = this.#document.querySelector<HTMLInputElement>('[data-testid="owner-input"]');

    this.ownerSubmits.update((list) => [...list, `${name}:${input?.type}`]);
  }
}
