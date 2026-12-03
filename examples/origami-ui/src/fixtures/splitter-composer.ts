import { isPlatformBrowser } from "@angular/common";
import {
  Component,
  Directive,
  PLATFORM_ID,
  booleanAttribute,
  inject,
  input,
  signal,
} from "@angular/core";
import {
  OrigamiSplitter,
  OrigamiSplitterHandle,
  OrigamiSplitterHandleOptions,
  OrigamiSplitterPanel,
  OrigamiSplitterPanelOptions,
  type OrigamiSplitterHandlePrimary,
  type OrigamiSplitterLayout,
} from "@loozo/origami-ui/splitter";
import { describeLayout } from "./splitter.js";

// SR16. Consumer parts composing the Splitter's through `hostDirectives`:
// - `acceptanceSplitterPane` exposes the panel's own `value`, required `defaultSize` and `min`,
//   with the default Options;
// - `acceptanceFixedPane` takes its whole effective panel configuration from a factory, so its
//   exposed own `defaultSize`, which Angular still requires, is a decoy;
// - `acceptanceSplitterGrip` is a Handle whose existing Options are its own record: its primary
//   panel is fixed after it, and its `gripDisabled` input is the effective `disabled`.

/** A panel composed through `hostDirectives`, exposing its own inputs. */
@Directive({
  selector: "[acceptanceSplitterPane]",
  hostDirectives: [{ directive: OrigamiSplitterPanel, inputs: ["value", "defaultSize", "min"] }],
})
export class SplitterPane {}

/** A panel whose effective configuration is a factory's; its exposed `defaultSize` is a decoy. */
@Directive({
  selector: "[acceptanceFixedPane]",
  hostDirectives: [{ directive: OrigamiSplitterPanel, inputs: ["defaultSize: decoySize"] }],
  providers: [
    OrigamiSplitterPanelOptions.provideFactory(() => ({
      id: signal("fixed-pane"),
      value: signal<string | undefined>("fixed"),
      defaultSize: signal(40),
      min: signal(30),
      max: signal(100),
      collapsible: signal(false),
      collapsedSize: signal(0),
    })),
  ],
})
export class FixedPane {}

/** A Handle whose existing Options are its own: primary after, disabled by `gripDisabled`. */
@Directive({
  selector: "[acceptanceSplitterGrip]",
  hostDirectives: [OrigamiSplitterHandle],
  providers: [OrigamiSplitterHandleOptions.provideExisting(() => SplitterGrip)],
})
export class SplitterGrip implements OrigamiSplitterHandleOptions {
  readonly primary = signal<OrigamiSplitterHandlePrimary>("after");
  readonly disabled = input(false, { alias: "gripDisabled", transform: booleanAttribute });
}

@Component({
  selector: "acceptance-splitter-composer-fixture",
  host: { "[attr.data-client-rendered]": "clientRendered" },
  imports: [OrigamiSplitter, SplitterPane, FixedPane, SplitterGrip],
  styles: `
    .splitter {
      display: flex;
      inline-size: 808px;
      block-size: 6rem;
    }
    .panel {
      flex: var(--og-splitter-size) 1 0px;
      min-inline-size: 0;
      overflow: auto;
    }
    .handle {
      flex: none;
      inline-size: 8px;
      touch-action: none;
      background: #888;
    }
  `,
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach composed splitter behavior
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>

    <div
      ogSplitter
      #composed="ogSplitter"
      class="splitter"
      data-testid="composed"
      [(layout)]="layout"
      (layoutCommit)="commits.update(append(describe($event)))"
    >
      <section
        acceptanceSplitterPane
        value="p1"
        defaultSize="60"
        min="10"
        class="panel"
        data-testid="p1"
      >
        P1
      </section>
      <div
        acceptanceSplitterGrip
        [gripDisabled]="gripDisabled()"
        class="handle"
        data-testid="grip"
        aria-label="Resize P2"
      ></div>
      <section acceptanceFixedPane decoySize="99" class="panel" data-testid="p2">P2</section>
    </div>
    <output data-testid="composed-state">{{ describe(composed.state.layout()) }}</output>
    <output data-testid="composed-commits">{{ commits().join(" | ") }}</output>
    <button type="button" data-testid="grip-disable" (click)="gripDisabled.set(true)">
      Disable the grip
    </button>
  `,
})
export class SplitterComposerFixture {
  readonly clientRendered = isPlatformBrowser(inject(PLATFORM_ID)) || null;
  readonly attached = signal(false);
  readonly gripDisabled = signal(false);
  readonly layout = signal<OrigamiSplitterLayout>({});
  readonly commits = signal<readonly string[]>([]);
  protected readonly describe = describeLayout;
  protected readonly append =
    (entry: string) =>
    (entries: readonly string[]): readonly string[] => [...entries, entry];
}
