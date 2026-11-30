import { Component, signal } from "@angular/core";
import {
  OrigamiRadioGroup,
  OrigamiRadioGroupIndicator,
  OrigamiRadioGroupItem,
} from "@loozo/origami-ui/radio-group";

// Radios drawn as a segmented control with a sliding pill behind the checked option. The root is
// the pill's frame, and the pill comes first so the labels paint over it. Arrows check as they
// move, so the pill follows the keyboard too. The checked option's own background stands in for
// the pill before hydration.
@Component({
  selector: "app-segmented-speed",
  imports: [OrigamiRadioGroup, OrigamiRadioGroupItem, OrigamiRadioGroupIndicator],
  template: `
    <div ogRadioGroup [(value)]="speed" aria-label="Shipping speed" class="segments">
      <span ogRadioGroupIndicator class="pill"></span>
      <button ogRadioGroupItem value="standard">Standard</button>
      <button ogRadioGroupItem value="express">Express</button>
      <button ogRadioGroupItem value="overnight">Overnight</button>
    </div>
  `,
  styles: `
    .segments {
      position: relative;
      display: inline-flex;
      padding: 0.25rem;
      border-radius: 999px;
      background: color-mix(in srgb, currentColor 10%, transparent);
    }

    button {
      position: relative;
      padding: 0.375rem 1rem;
      border: 0;
      border-radius: 999px;
      background: none;
      color: inherit;
      font: inherit;
    }

    .pill {
      position: absolute;
      left: var(--og-indicator-left);
      top: var(--og-indicator-top);
      width: var(--og-indicator-width);
      height: var(--og-indicator-height);
      border-radius: 999px;
      background: color-mix(in srgb, currentColor 22%, transparent);
      transition:
        left 180ms ease,
        width 180ms ease;
    }

    .segments:has(> .pill[hidden]) > [data-checked] {
      background: color-mix(in srgb, currentColor 22%, transparent);
    }

    @media (prefers-reduced-motion: reduce) {
      .pill {
        transition: none;
      }
    }

    /* Forced colors repaint backgrounds: mark the selection with an underline in a system color,
       and leave \`outline\` to the browser's focus ring. */
    @media (forced-colors: active) {
      .pill {
        forced-color-adjust: none;
        box-sizing: border-box;
        background: none;
        border-block-end: 3px solid Highlight;
      }

      .segments:has(> .pill[hidden]) > [data-checked] {
        text-decoration: underline 3px;
      }
    }
  `,
})
export class SegmentedSpeed {
  readonly speed = signal<string | null>("standard");
}
