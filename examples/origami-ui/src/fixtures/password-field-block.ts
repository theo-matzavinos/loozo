import { isPlatformBrowser } from "@angular/common";
import { Component, Directive, PLATFORM_ID, inject, signal } from "@angular/core";
import {
  OrigamiPasswordField,
  OrigamiPasswordFieldInput,
  OrigamiPasswordFieldToggle,
} from "@loozo/origami-ui/password-field";

/**
 * A dormancy marker the fixture owns: `data-block-hydrated` is absent in server HTML and in a
 * still-dehydrated block, and set once the element's block renders in the browser.
 */
@Directive({
  selector: "[passwordBlockMarker]",
  host: { "[attr.data-block-hydrated]": "browser" },
})
export class PasswordBlockMarker {
  protected readonly browser = isPlatformBrowser(inject(PLATFORM_ID)) || null;
}

// PW14, PW15: roots whose Toggle, Input or whole unit sit in their own
// `@defer (hydrate on interaction)` blocks, with the controls that change them outside.
@Component({
  selector: "acceptance-password-field-block",
  imports: [
    OrigamiPasswordField,
    OrigamiPasswordFieldInput,
    OrigamiPasswordFieldToggle,
    PasswordBlockMarker,
  ],
  template: `
    <h1>Password field blocks</h1>
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach fixture
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>

    <section data-testid="split-toggle">
      <div ogPasswordField #toggleSplit="ogPasswordField" data-testid="split-toggle-root">
        <input ogPasswordFieldInput data-testid="split-toggle-input" aria-label="Toggle deferred" />
        @defer (hydrate on interaction) {
          <button
            ogPasswordFieldToggle
            passwordBlockMarker
            data-testid="split-toggle-toggle"
            aria-label="Show password"
          ></button>
        }
      </div>
      <output data-testid="split-toggle-visible">{{ toggleSplit.state.visible() }}</output>
    </section>

    <section data-testid="split-input">
      <div ogPasswordField #inputSplit="ogPasswordField" data-testid="split-input-root">
        @if (inputMounted()) {
          @defer (hydrate on interaction) {
            <input
              ogPasswordFieldInput
              passwordBlockMarker
              data-testid="split-input-input"
              aria-label="Input deferred"
            />
          }
        }
        <button
          ogPasswordFieldToggle
          data-testid="split-input-toggle"
          aria-label="Show password"
        ></button>
      </div>
      <output data-testid="split-input-visible">{{ inputSplit.state.visible() }}</output>
      <button type="button" data-testid="split-input-unmount" (click)="inputMounted.set(false)">
        Unmount
      </button>
      <button type="button" data-testid="split-input-mount" (click)="inputMounted.set(true)">
        Mount
      </button>
    </section>

    <section data-testid="units">
      @for (unit of units; track unit) {
        @defer (hydrate on interaction) {
          <div
            ogPasswordField
            #root="ogPasswordField"
            passwordBlockMarker
            [attr.data-testid]="unit + '-root'"
          >
            <input
              ogPasswordFieldInput
              [attr.data-testid]="unit + '-input'"
              [attr.aria-label]="'Unit ' + unit"
            />
            <button
              ogPasswordFieldToggle
              [attr.data-testid]="unit + '-toggle'"
              aria-label="Show password"
            ></button>
            <output [attr.data-testid]="unit + '-visible'">{{ root.state.visible() }}</output>
          </div>
        }
      }
    </section>

    <section data-testid="dormant-input">
      <div ogPasswordField #dormant="ogPasswordField" data-testid="dormant-input-root">
        @if (dormantMounted()) {
          @defer (hydrate on interaction) {
            <input
              ogPasswordFieldInput
              passwordBlockMarker
              data-testid="dormant-input-input"
              aria-label="Torn down while dormant"
            />
          }
        }
        <button
          ogPasswordFieldToggle
          data-testid="dormant-input-toggle"
          aria-label="Show password"
        ></button>
      </div>
      <output data-testid="dormant-input-visible">{{ dormant.state.visible() }}</output>
      <button type="button" data-testid="dormant-input-unmount" (click)="dormantMounted.set(false)">
        Unmount while dormant
      </button>
      <button type="button" data-testid="dormant-input-mount" (click)="dormantMounted.set(true)">
        Mount
      </button>
    </section>

    <section data-testid="replay">
      @defer (hydrate on interaction) {
        <div
          ogPasswordField
          #replayRoot="ogPasswordField"
          passwordBlockMarker
          data-testid="replay-root"
          (visibleChange)="replayChanges.set(replayChanges() + 1)"
          (mousedown)="replayMousedowns.set(replayMousedowns() + $any($event).eventPhase + ',')"
        >
          <input ogPasswordFieldInput data-testid="replay-input" aria-label="Replayed" />
          <button
            ogPasswordFieldToggle
            data-testid="replay-toggle"
            aria-label="Show password"
          ></button>
          <output data-testid="replay-visible">{{ replayRoot.state.visible() }}</output>
          <output data-testid="replay-changes">{{ replayChanges() }}</output>
          <output data-testid="replay-mousedowns">{{ replayMousedowns() || "none" }}</output>
        </div>
      }
    </section>
  `,
})
export class PasswordFieldBlockFixture {
  readonly attached = signal(false);

  protected readonly units = ["unit-a", "unit-b"];
  protected readonly inputMounted = signal(true);
  protected readonly dormantMounted = signal(true);
  protected readonly replayChanges = signal(0);
  protected readonly replayMousedowns = signal("");
}
