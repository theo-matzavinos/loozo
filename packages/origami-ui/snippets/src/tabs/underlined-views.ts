import { Component, signal } from "@angular/core";
import {
  OrigamiTabs,
  OrigamiTabsIndicator,
  OrigamiTabsList,
  OrigamiTabsPanel,
  OrigamiTabsTrigger,
} from "@loozo/origami-ui/tabs";

// An underline that slides to the selected tab. The List is the Indicator's frame: its
// `position: relative` makes it the underline's containing block, and the Indicator's
// `--og-indicator-*` variables are offsets from its padding edge. The motion is plain CSS.
// Before hydration, and whenever the Indicator is hidden, the selected Trigger draws its own
// underline, so the first paint is never unmarked.
@Component({
  selector: "app-underlined-views",
  imports: [
    OrigamiTabs,
    OrigamiTabsList,
    OrigamiTabsTrigger,
    OrigamiTabsPanel,
    OrigamiTabsIndicator,
  ],
  template: `
    <section ogTabs [(value)]="view">
      <div ogTabsList aria-label="Report views" class="list">
        <button ogTabsTrigger value="summary">Summary</button>
        <button ogTabsTrigger value="details">Details</button>
        <button ogTabsTrigger value="history">Change history</button>
        <span ogTabsIndicator class="underline"></span>
      </div>
      <div ogTabsPanel value="summary">Three checks failed.</div>
      <div ogTabsPanel value="details">The failing checks and their logs.</div>
      <div ogTabsPanel value="history">Who changed what, and when.</div>
    </section>
  `,
  styles: `
    .list {
      position: relative;
      display: flex;
      gap: 0.25rem;
      border-block-end: 1px solid color-mix(in srgb, currentColor 25%, transparent);
    }

    button {
      padding: 0.5rem 0.75rem;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
    }

    .underline {
      position: absolute;
      left: var(--og-indicator-left);
      top: calc(var(--og-indicator-top) + var(--og-indicator-height) - 2px);
      width: var(--og-indicator-width);
      height: 2px;
      background: currentColor;
      transition:
        left 200ms ease,
        width 200ms ease;
    }

    .list:has(> .underline[hidden]) > [data-selected] {
      box-shadow: inset 0 -2px currentColor;
    }

    @media (prefers-reduced-motion: reduce) {
      .underline {
        transition: none;
      }
    }

    /* Forced colors drop box shadows and repaint backgrounds: keep both cues in system colors. */
    @media (forced-colors: active) {
      .underline {
        forced-color-adjust: none;
        background: Highlight;
      }

      .list:has(> .underline[hidden]) > [data-selected] {
        box-shadow: none;
        text-decoration: underline 2px;
      }
    }
  `,
})
export class UnderlinedViews {
  readonly view = signal<string | null>("summary");
}
