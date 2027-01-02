import { Directive, Service, inject, input, signal } from "@angular/core";
import {
  OrigamiTabs,
  OrigamiTabsOptions,
  OrigamiTabsTrigger,
  OrigamiTabsTriggerOptions,
  type OrigamiTabsOrientation,
  type OrigamiTabsActivationMode,
} from "@loozo/origami-ui/tabs";

@Service()
export class SettingsNavigation {
  readonly section = signal<string | null>("profile");
  readonly saving = signal(false);
}

// Vertical, manually activated Tabs driven by an application service instead of the
// directive's own `value` model.
@Directive({
  selector: "[appSettingsTabs]",
  hostDirectives: [OrigamiTabs],
  providers: [
    OrigamiTabsOptions.provideFactory(() => {
      const navigation = inject(SettingsNavigation);

      return {
        value: navigation.section,
        orientation: signal<OrigamiTabsOrientation>("vertical"),
        activationMode: signal<OrigamiTabsActivationMode>("manual"),
      };
    }),
  ],
})
export class SettingsTabs {}

// Disable each tab while its settings are being saved.
@Directive({
  selector: "button[appSettingsTab]",
  hostDirectives: [{ directive: OrigamiTabsTrigger, inputs: ["value: appSettingsTab"] }],
  providers: [OrigamiTabsTriggerOptions.provideExisting(() => SettingsTab)],
})
export class SettingsTab implements OrigamiTabsTriggerOptions {
  readonly value = input.required<string>({ alias: "appSettingsTab" });
  readonly disabled = inject(SettingsNavigation).saving;
}
