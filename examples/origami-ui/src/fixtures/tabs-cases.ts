import { Component, Directive, inject, signal } from "@angular/core";
import {
  OrigamiTabs,
  OrigamiTabsList,
  OrigamiTabsTrigger,
  OrigamiTabsPanel,
  OrigamiTabsState,
} from "@loozo/origami-ui/tabs";

// S3 manual vertical, S4 reading direction and the S6 nested owner, beside the core seed's
// automatic horizontal Tabs. Each case is identified by `data-tabs-case`.

@Directive({ selector: "[tabsProbe]", exportAs: "tabsProbe" })
export class TabsProbe {
  readonly state = inject(OrigamiTabsState);
}

@Component({
  selector: "acceptance-tabs-cases",
  imports: [OrigamiTabs, OrigamiTabsList, OrigamiTabsTrigger, OrigamiTabsPanel, TabsProbe],
  template: `
    <h2>Manual vertical Tabs</h2>
    <button type="button" data-testid="before-manual" (click)="manual.set('security')">
      Select Security
    </button>
    <section
      ogTabs
      [(value)]="manual"
      orientation="vertical"
      activationMode="manual"
      (valueChange)="manualOutputs.update(increment)"
      data-tabs-case="manual"
    >
      <div ogTabsList aria-label="Settings" data-role="list">
        <button ogTabsTrigger value="profile" data-role="profile">Profile</button>
        <button ogTabsTrigger value="billing" disabled data-role="billing">Billing</button>
        @if (showSecurity()) {
          <button ogTabsTrigger value="security" data-role="security">Security</button>
        }
      </div>
      <div ogTabsPanel value="profile" data-role="panel-profile">
        Profile settings <button type="button">Edit profile</button>
      </div>
      <div ogTabsPanel value="billing" data-role="panel-billing">Billing settings</div>
      <div ogTabsPanel value="security" data-role="panel-security">
        Security settings <button type="button" tabindex="-1">Edit security</button>
      </div>
      <output data-role="value">{{ manual() }}</output>
      <output data-role="outputs">{{ manualOutputs() }}</output>
    </section>
    <button type="button" data-testid="remove-security" (click)="showSecurity.set(false)">
      Remove Security
    </button>
    <button type="button" data-testid="manual-tabs-after">After manual Tabs</button>

    <h2>Right-to-left Tabs</h2>
    <div dir="rtl">
      <section ogTabs [(value)]="rtl" data-tabs-case="rtl">
        <div ogTabsList aria-label="Right-to-left" data-role="list">
          <button ogTabsTrigger value="first" data-role="first">First</button>
          <button ogTabsTrigger value="monthly-reports" data-role="second">Monthly reports</button>
          <button ogTabsTrigger value="third" data-role="third">Third</button>
        </div>
        <div ogTabsPanel value="first">First content</div>
        <div ogTabsPanel value="monthly-reports">Reports</div>
        <div ogTabsPanel value="third">Third content</div>
        <output data-role="value">{{ rtl() }}</output>
      </section>
      <section ogTabs [(value)]="rtlVertical" orientation="vertical" data-tabs-case="rtl-vertical">
        <div ogTabsList aria-label="Right-to-left vertical" data-role="list">
          <button ogTabsTrigger value="first" data-role="first">First</button>
          <button ogTabsTrigger value="monthly-reports" data-role="second">Monthly reports</button>
        </div>
        <div ogTabsPanel value="first">First content</div>
        <div ogTabsPanel value="monthly-reports">Reports</div>
        <output data-role="value">{{ rtlVertical() }}</output>
      </section>
    </div>

    <h2>Nested Tabs</h2>
    <section ogTabs #outerTabs="ogTabs" [(value)]="outer" data-tabs-case="nested">
      <div ogTabsList aria-label="Outer" data-role="outer-list">
        <button ogTabsTrigger value="a" data-role="outer-a">Outer A</button>
        <button ogTabsTrigger value="b" data-role="outer-b">Outer B</button>
      </div>
      <div ogTabsPanel value="a" data-role="outer-panel-a">
        <section ogTabs #innerTabs="ogTabs" [(value)]="inner" orientation="vertical">
          <div ogTabsList aria-label="Inner" data-role="inner-list">
            <button ogTabsTrigger value="x" data-role="inner-x">Inner X</button>
            <button ogTabsTrigger value="y" data-role="inner-y">Inner Y</button>
          </div>
          <div ogTabsPanel value="x" tabsProbe #innerProbe="tabsProbe" data-role="inner-panel-x">
            Inner X content
          </div>
          <div ogTabsPanel value="y">Inner Y content</div>
          <output data-role="inner-shared">{{ innerTabs.state === innerProbe.state }}</output>
          <output data-role="independent">{{ innerTabs.state !== outerTabs.state }}</output>
        </section>
      </div>
      <div ogTabsPanel value="b" data-role="outer-panel-b">Outer B content</div>
      <output data-role="outer-value">{{ outer() }}</output>
      <output data-role="inner-value">{{ inner() }}</output>
    </section>
  `,
})
export class TabsCases {
  readonly manual = signal<string | null>("profile");
  readonly showSecurity = signal(true);
  readonly manualOutputs = signal(0);
  readonly rtl = signal<string | null>("first");
  readonly rtlVertical = signal<string | null>("first");
  readonly outer = signal<string | null>("a");
  readonly inner = signal<string | null>("x");
  readonly increment = (value: number): number => value + 1;
}
