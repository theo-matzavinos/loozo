import { Component, signal } from "@angular/core";
import {
  OrigamiToggleGroupIndicator,
  OrigamiToggleGroupItem,
  OrigamiToggleGroupSingle,
} from "@loozo/origami-ui/toggle-group";

// A segmented control whose pill slides behind the pressed segment. The root is the pill's frame,
// and the pill comes first so the labels paint over it. It shows only while exactly one segment
// is pressed: deselecting the pressed segment hides it, and the pressed segment's own
// background stands in for it before hydration.
@Component({
  selector: "app-segmented-alignment",
  imports: [OrigamiToggleGroupSingle, OrigamiToggleGroupItem, OrigamiToggleGroupIndicator],
  template: `
    <div
      ogToggleGroupSingle
      [(value)]="alignment"
      deselectable
      aria-label="Text alignment"
      class="segments"
    >
      <span ogToggleGroupIndicator class="pill"></span>
      <button ogToggleGroupItem value="start">Start</button>
      <button ogToggleGroupItem value="center">Center</button>
      <button ogToggleGroupItem value="end">End</button>
    </div>
  `,
  styles: `
    .segments {
      position: relative;
      display: inline-flex;
      padding: 0.25rem;
      border-radius: 0.5rem;
      background: color-mix(in srgb, currentColor 10%, transparent);
    }

    button {
      position: relative;
      padding: 0.375rem 0.875rem;
      border: 0;
      border-radius: 0.375rem;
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
      border-radius: 0.375rem;
      background: color-mix(in srgb, currentColor 22%, transparent);
      transition:
        left 180ms ease,
        width 180ms ease;
    }

    .segments:has(> .pill[hidden]) > [data-pressed] {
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

      .segments:has(> .pill[hidden]) > [data-pressed] {
        text-decoration: underline 3px;
      }
    }
  `,
})
export class SegmentedAlignment {
  readonly alignment = signal<string | null>("start");
}
